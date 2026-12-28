// The embedded panels' side of the views the server part holds for them:
// PtyFollower follows one terminal view at a time, PtyPanel is the TUI
// panel's terminal of the selected run, and keep keeps the views a panel
// holds, so the server closes them once the panel is gone, as
// src/embedded.ts says.
//
// It imports only types, ./schemas.ts and ./terminal.ts, and takes the RPC
// call as an argument, so the tests run it under node.

import type { PtyFrame } from "./embedded.ts";
import { KEEP_MS } from "./schemas.ts";
import { type Key, keyBytes, type PtyRow } from "./terminal.ts";

// Call is a panel's call of the server part's RPC: undefined when it
// failed.
export type Call = <T>(method: string, input: unknown) => Promise<T | undefined>;

// Invoke calls one method of the server part's RPC, and throws when the
// call failed.
export type Invoke = (method: string, input: unknown) => Promise<unknown>;

// Quiet is a Call that shows no failure. Only calls makes one, so a panel
// cannot keep its views with a call that shows failures, nor show a
// person's failures with one that hides them: either swap fails to
// type-check.
export type Quiet = Call & { readonly quiet: true };

// Calls is a panel's two calls of the server part's RPC.
export type Calls = { call: Call; quiet: Quiet };

// calls gives two calls of invoke: call shows each failure with fail, for
// what a person asked for, and quiet shows none, for what a panel does on
// its own, as keeping its views: a failed keepViews says nothing of them.
export function calls(invoke: Invoke, fail: (message: string) => void): Calls {
	const make =
		(show: boolean): Call =>
		async <T>(method: string, input: unknown): Promise<T | undefined> => {
			try {
				return (await invoke(method, input)) as T;
			} catch (e) {
				if (show) fail((e as { message?: string } | undefined)?.message ?? String(e));
				return undefined;
			}
		};
	return { call: make(true), quiet: Object.assign(make(false), { quiet: true as const }) };
}

// PtyScreen is what a PtyFollower draws on: the screen's rows, and the end
// of its process.
export type PtyScreen = {
	rows(rows: PtyRow[]): void;
	ended(exitCode: number): void;
};

// Early holds, while an openTuiPty waits for its reply, the newest frame
// and the exit code of each PTY the follower does not know: the server
// sends them for the PTY it opens before the reply that names it can
// arrive.
type Early = { frames: Map<string, PtyFrame>; exits: Map<string, number> };

// PtyFollower holds one terminal view at a time and draws its frames.
export class PtyFollower {
	// ptyId is the view it holds, "" for none.
	ptyId = "";
	private seq = 0;
	private opening = 0;
	private early?: Early;
	private readonly call: Call;
	private readonly screen: PtyScreen;

	constructor(call: Call, screen: PtyScreen) {
		this.call = call;
		this.screen = screen;
	}

	// frame takes a pty.frame event.
	frame(f: PtyFrame): void {
		if (f.ptyId !== this.ptyId) {
			if (this.early && f.seq > (this.early.frames.get(f.ptyId)?.seq ?? 0)) this.early.frames.set(f.ptyId, f);
			return;
		}
		if (f.seq <= this.seq) return;
		this.seq = f.seq;
		this.screen.rows(f.rows);
	}

	// closed takes a pty.closed event.
	closed(ptyId: string, exitCode: number): void {
		if (ptyId !== this.ptyId) {
			this.early?.exits.set(ptyId, exitCode);
			return;
		}
		this.ptyId = "";
		this.screen.ended(exitCode);
	}

	// lost lets go of ptyId, which the server no longer holds, when it is
	// the view it holds, and says whether it was.
	lost(ptyId: string): boolean {
		if (!ptyId || ptyId !== this.ptyId) return false;
		this.ptyId = "";
		return true;
	}

	// close closes the view it holds, and drops any open on the way.
	close(): void {
		this.opening++;
		if (this.ptyId) void this.call("closeTuiPty", { ptyId: this.ptyId });
		this.ptyId = "";
	}

	// open closes the view it holds and opens one of runId, of cols by
	// rows. It gives "open" once it holds it, "failed" when the call
	// failed, and "dropped" when a close or another open came first, which
	// closes the new view, if any.
	async open(runId: string, cols: number, rows: number): Promise<"open" | "failed" | "dropped"> {
		this.close();
		this.seq = 0;
		const mine = ++this.opening;
		const early: Early = { frames: new Map(), exits: new Map() };
		this.early = early;
		const out = await this.call<{ ptyId: string; seq: number; rows: PtyRow[] }>("openTuiPty", { runId, cols, rows });
		if (this.early === early) this.early = undefined;
		if (mine !== this.opening) {
			if (out) void this.call("closeTuiPty", { ptyId: out.ptyId });
			return "dropped";
		}
		if (!out) return "failed";
		this.ptyId = out.ptyId;
		// The reply's screen is newer than its seq's frame, and older than
		// any later one.
		const f = early.frames.get(out.ptyId);
		const newer = f !== undefined && f.seq > out.seq;
		this.seq = newer ? f.seq : out.seq;
		this.screen.rows(newer ? f.rows : out.rows);
		const exit = early.exits.get(out.ptyId);
		if (exit !== undefined) this.closed(out.ptyId, exit);
		return "open";
	}
}

// DISCONNECTED is the panel's note once the server no longer holds its
// terminal.
export const DISCONNECTED = "Terminal disconnected. [Enter] Open it again";

// PanelText is what a PtyPanel draws: the terminal's rows, and the note
// under them, "" for none.
export type PanelText = { rows(rows: PtyRow[]): void; note(text: string): void };

// PtyPanel is the TUI panel's terminal of the selected run: it opens it,
// sends it the panel's keys and size, and, once it ended or the server no
// longer holds it, says so and opens a new one on Enter. rpc's call is for
// what the person does, its quiet for keeping the terminal.
export class PtyPanel {
	// runId is the run it shows, "" for none.
	runId = "";
	private size = { cols: 0, rows: 0 };
	// sent keeps the keys in order: each waits for the one before it.
	private sent: Promise<unknown> = Promise.resolve();
	private readonly pty: PtyFollower;
	private readonly call: Call;
	private readonly quiet: Quiet;
	private readonly text: PanelText;

	constructor(rpc: Calls, text: PanelText) {
		this.call = rpc.call;
		this.quiet = rpc.quiet;
		this.text = text;
		this.pty = new PtyFollower(rpc.call, {
			rows: (rows) => text.rows(rows),
			ended: (exitCode) => text.note(`looprail runs status ${this.runId} ended (exit ${exitCode}). [Enter] Open it again`),
		});
	}

	// ptyId is the terminal it holds, "" for none.
	get ptyId(): string {
		return this.pty.ptyId;
	}

	frame(f: PtyFrame): void {
		this.pty.frame(f);
	}

	closed(ptyId: string, exitCode: number): void {
		this.pty.closed(ptyId, exitCode);
	}

	// show shows runId, or, with none, says the project has no runs.
	async show(runId: string | undefined): Promise<void> {
		if (runId === this.runId) return;
		if (runId) return this.open(runId);
		this.pty.close();
		this.runId = "";
		this.text.rows([]);
		this.text.note("No looprail runs in this project. /looprail-start starts one.");
	}

	// open opens a new terminal of runId.
	async open(runId: string): Promise<void> {
		this.runId = runId;
		this.text.rows([]);
		this.text.note(`Opening looprail runs status ${runId}…`);
		const cols = this.size.cols || 80;
		const rows = this.size.rows || 24;
		const got = await this.pty.open(runId, cols, rows);
		if (got === "dropped") return;
		if (got === "failed") return this.text.note(`Could not open looprail runs status ${runId}. [Enter] Try again`);
		const ptyId = this.pty.ptyId;
		if (!ptyId) return;
		this.text.note("");
		if (this.size.cols && (this.size.cols !== cols || this.size.rows !== rows)) void this.call("resizeTuiPty", { ptyId, ...this.size });
	}

	// resize sizes the terminal to the panel's cols by rows.
	resize(cols: number, rows: number): void {
		if (cols < 1 || rows < 1 || (cols === this.size.cols && rows === this.size.rows)) return;
		this.size = { cols, rows };
		if (this.pty.ptyId) void this.call("resizeTuiPty", { ptyId: this.pty.ptyId, cols, rows });
	}

	// key sends key to the terminal, or, with none, opens a new one on
	// Enter. It says whether it took the key.
	key(key: Key): boolean {
		const to = this.pty.ptyId;
		if (!to) {
			if ((key.name === "return" || key.name === "enter") && this.runId) {
				void this.open(this.runId);
				return true;
			}
			return false;
		}
		const data = keyBytes(key);
		if (!data) return false;
		this.sent = this.sent.then(() => this.call("sendTuiPtyInput", { ptyId: to, data }));
		return true;
	}

	// lost takes a terminal the server no longer holds: when it is the one
	// it holds, it clears the screen and offers to open a new one.
	lost(ptyId: string): void {
		if (!this.pty.lost(ptyId)) return;
		this.text.rows([]);
		this.text.note(DISCONNECTED);
	}

	// renew keeps the terminal once, as keep does each time.
	renew(): Promise<void> {
		return renew(this.quiet, () => this.held(), (id) => this.lost(id));
	}

	// keep keeps the terminal every ms; it gives the function that stops
	// it.
	keep(ms = KEEP_MS): () => void {
		return keep(this.quiet, () => this.held(), (id) => this.lost(id), ms);
	}

	// close closes the terminal.
	close(): void {
		this.pty.close();
	}

	private held(): string[] {
		return this.pty.ptyId ? [this.pty.ptyId] : [];
	}
}

// renew calls keepViews once with the ids held gives, if any, and hands
// gone each id the server no longer holds that held still gives. A failed
// call says nothing of them.
export async function renew(call: Call, held: () => string[], gone: (id: string) => void): Promise<void> {
	const ids = held();
	if (ids.length === 0) return;
	const out = await call<{ open: string[] }>("keepViews", { ids });
	if (!out) return;
	for (const id of ids) if (!out.open.includes(id) && held().includes(id)) gone(id);
}

// keep renews the ids held gives every ms. It gives the function that
// stops it.
export function keep(call: Call, held: () => string[], gone: (id: string) => void, ms = KEEP_MS): () => void {
	const timer = setInterval(() => void renew(call, held, gone), ms);
	return () => clearInterval(timer);
}
