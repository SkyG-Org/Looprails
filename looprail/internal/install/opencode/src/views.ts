// The embedded panels' side of the views the server part holds for them:
// PtyFollower follows one terminal view at a time for the TUI panel, and
// keep keeps the views a panel holds, so the server closes them once the
// panel is gone, as src/embedded.ts says.
//
// It imports only types and ./schemas.ts, and takes the RPC call as an
// argument, so the tests run it under node.

import type { PtyFrame } from "./embedded.ts";
import { KEEP_MS } from "./schemas.ts";
import type { PtyRow } from "./terminal.ts";

// Call is a panel's call of the server part's RPC: undefined when it
// failed.
export type Call = <T>(method: string, input: unknown) => Promise<T | undefined>;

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

	// close closes the view it holds, and drops any open on the way.
	close(): void {
		this.opening++;
		if (this.ptyId) void this.call("closeTuiPty", { ptyId: this.ptyId });
		this.ptyId = "";
	}

	// open closes the view it holds and opens one of runId, of cols by
	// rows. It gives "open" once it holds it, "failed" when the call
	// failed, and "dropped" when a close or another open came first, which
	// closes the new view.
	async open(runId: string, cols: number, rows: number): Promise<"open" | "failed" | "dropped"> {
		this.close();
		this.seq = 0;
		const mine = ++this.opening;
		const early: Early = { frames: new Map(), exits: new Map() };
		this.early = early;
		const out = await this.call<{ ptyId: string; seq: number; rows: PtyRow[] }>("openTuiPty", { runId, cols, rows });
		if (this.early === early) this.early = undefined;
		if (!out) return "failed";
		if (mine !== this.opening) {
			void this.call("closeTuiPty", { ptyId: out.ptyId });
			return "dropped";
		}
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

// keep calls keepViews with the ids held gives, every ms while it gives
// any, and hands gone each id the server no longer holds. It gives the
// function that stops it.
export function keep(call: Call, held: () => string[], gone: (id: string) => void, ms = KEEP_MS): () => void {
	const timer = setInterval(async () => {
		const ids = held();
		if (ids.length === 0) return;
		const out = await call<{ open: string[] }>("keepViews", { ids });
		if (!out) return;
		for (const id of ids) if (!out.open.includes(id) && held().includes(id)) gone(id);
	}, ms);
	return () => clearInterval(timer);
}
