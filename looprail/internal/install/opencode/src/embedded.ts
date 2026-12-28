// Embedded is the server part's hold on looprail's own front ends for the
// embedded panels: a `looprail runs status --web` process per web view,
// serving the run's page on a loopback address, and a `looprail runs
// status` process per terminal view, in a PTY this process reads into a
// Screen and sends on as frames. Closing either sends the process SIGINT,
// which detaches it and leaves the run going.
//
// A view lives while its client holds it: the client calls keepViews with
// the ids it holds at least every KEEP_MS, and a call on a PTY keeps it
// too. A view no call kept for lease ms is closed, as its client crashed,
// reloaded or lost the server. At most maxViews are open at once, those
// still starting counted: one more open is refused, as closing a view
// another client keeps would take it from that client.
//
// It imports only node, ./runs.ts, ./schemas.ts and ./terminal.ts, and
// takes the PTY as an option, so the tests run it under node against a
// stand-in.

import { type ChildProcess, spawn } from "node:child_process";
import { checkId, RpcError } from "./runs.ts";
import { KEEP_MS } from "./schemas.ts";
import { type Cursor, type PtyRow, Screen } from "./terminal.ts";

export type PtyFrame = { ptyId: string; seq: number; rows: PtyRow[]; cursor: Cursor };

export type EmbeddedListener = {
	frame(frame: PtyFrame): void;
	closed(ptyId: string, exitCode: number): void;
};

// Pty is a process on a pseudo-terminal: what is written goes to its
// input, and spawn's data hears what it prints.
export type Pty = {
	write(data: string): void;
	resize(cols: number, rows: number): void;
	signal(sig: "SIGINT" | "SIGTERM" | "SIGKILL"): void;
	close(): void;
};

export type PtySpawn = (
	argv: string[],
	opts: { cwd: string; env: Record<string, string | undefined>; cols: number; rows: number; data(chunk: string): void; exit(code: number): void },
) => Promise<Pty>;

export type EmbeddedOptions = {
	command: string[];
	project: string;
	listener: EmbeddedListener;
	// pty starts a process on a PTY; the default is Bun's, then node-pty's.
	pty?: PtySpawn;
	// wait is how long a process has to serve its page, print its first
	// screen or exit once told to, in ms.
	wait?: number;
	// frameMs is the least time between two frames of one PTY.
	frameMs?: number;
	// lease is how long a view lives with no call that keeps it, in ms.
	lease?: number;
	// maxViews is how many views, web and terminal together, are open at
	// once, those still starting counted.
	maxViews?: number;
};

// SERVING is the line runs status --web prints once its page is up.
const SERVING = /following the run at (\S+)/;

type View = { child: ChildProcess; exited: Promise<void>; kept: number };
type Session = { pty?: Pty; screen: Screen; seq: number; timer?: ReturnType<typeof setTimeout>; printed: boolean; exited: Promise<number>; kept: number; closed?: boolean };

const size = (n: number, def: number) => (Number.isFinite(n) && n >= 1 ? Math.min(1000, Math.floor(n)) : def);

export class Embedded {
	readonly opts: Required<Omit<EmbeddedOptions, "pty">> & { pty: PtySpawn };
	private readonly views = new Map<string, View>();
	private readonly ptys = new Map<string, Session>();
	private next = 0;
	private sweeper?: ReturnType<typeof setInterval>;

	constructor(opts: EmbeddedOptions) {
		this.opts = { wait: 15000, frameMs: 33, lease: 4 * KEEP_MS, maxViews: 16, pty: defaultPty, ...opts };
	}

	// keepViews keeps each view of ids open for another lease, and gives
	// those still open.
	keepViews(ids: string[]): { open: string[] } {
		const now = Date.now();
		const open: string[] = [];
		for (const id of ids) {
			const v = this.views.get(id) ?? this.ptys.get(id);
			if (!v) continue;
			v.kept = now;
			open.push(id);
		}
		return { open };
	}

	// openWebView serves the run's page on a free loopback port, with no
	// browser opened, and gives its address with the page's token.
	async openWebView(runId: string): Promise<{ url: string; viewId: string }> {
		checkId(runId);
		this.reserve();
		const [bin, ...pre] = this.opts.command;
		const child = spawn(bin, [...pre, "runs", "status", "--web", "--addr", "127.0.0.1:0", "--project", this.opts.project, "--", runId], {
			cwd: this.opts.project,
			stdio: ["ignore", "ignore", "pipe"],
			env: { ...process.env, BROWSER: "true" },
		});
		const viewId = `web-${++this.next}`;
		const exited = new Promise<void>((resolve) => child.on("close", () => resolve()));
		// The view counts from now, in the tick that reserved it, so opens
		// that overlap see it.
		const view: View = { child, exited, kept: Date.now() };
		this.views.set(viewId, view);
		this.sweep();
		void exited.then(() => {
			if (this.views.get(viewId) === view) this.views.delete(viewId);
		});
		let stderr = "";
		const url = await new Promise<string>((resolve, reject) => {
			const fail = (message: string) => {
				clearTimeout(timer);
				if (this.views.get(viewId) === view) this.views.delete(viewId);
				reject(new RpcError("process_error", message, { stderr }));
			};
			const timer = setTimeout(() => {
				child.kill("SIGINT");
				fail(`looprail runs status --web served no page for ${runId} in ${this.opts.wait} ms`);
			}, this.opts.wait);
			child.stderr?.setEncoding("utf8");
			child.stderr?.on("data", (chunk: string) => {
				stderr = (stderr + chunk).slice(-4000);
				const m = SERVING.exec(stderr);
				if (m?.[1]) {
					clearTimeout(timer);
					resolve(m[1]);
				}
			});
			child.on("error", (err) => fail(err.message));
			child.on("close", (code) => fail(stderr.trim().split("\n").pop() || `looprail runs status --web ended with ${code}`));
		});
		return { url, viewId };
	}

	async closeWebView(viewId: string): Promise<{ closed: boolean }> {
		const v = this.views.get(viewId);
		if (!v) return { closed: false };
		this.views.delete(viewId);
		v.child.kill("SIGINT");
		if (!(await this.within(v.exited))) v.child.kill("SIGKILL");
		return { closed: true };
	}

	// tuiCommand is how a terminal runs the run's terminal UI: looprail as
	// the plugin runs it, under the project, for a host that runs it in a
	// terminal of its own, as Desktop's terminal surface does.
	tuiCommand(runId: string): { command: string[]; cwd: string } {
		checkId(runId);
		return { command: [...this.opts.command, "runs", "status", "--project", this.opts.project, "--", runId], cwd: this.opts.project };
	}

	// openTuiPty starts looprail runs status on a PTY of cols by rows, and
	// gives the screen once it printed, or once wait passed, with the seq
	// of the last frame sent before it: a frame of a higher seq is newer.
	async openTuiPty(runId: string, cols: number, rows: number): Promise<{ ptyId: string; seq: number; rows: PtyRow[] }> {
		const { command: argv } = this.tuiCommand(runId);
		this.reserve();
		cols = size(cols, 80);
		rows = size(rows, 24);
		const ptyId = `pty-${++this.next}`;
		let ended: (code: number) => void = () => {};
		const s: Session = {
			screen: new Screen(cols, rows, (d) => s.pty?.write(d)),
			seq: 0,
			printed: false,
			kept: Date.now(),
			exited: new Promise((resolve) => {
				ended = resolve;
			}),
		};
		const env = { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor", BROWSER: "true" };
		this.ptys.set(ptyId, s);
		this.sweep();
		try {
			s.pty = await this.opts.pty(argv, {
				cwd: this.opts.project,
				env,
				cols,
				rows,
				data: (chunk) => {
					s.printed = true;
					s.screen.write(chunk);
					this.schedule(ptyId, s);
				},
				exit: (code) => {
					this.flush(ptyId, s);
					if (this.ptys.get(ptyId) === s) this.ptys.delete(ptyId);
					ended(code);
					this.opts.listener.closed(ptyId, code);
				},
			});
		} catch (e) {
			this.ptys.delete(ptyId);
			if (e instanceof RpcError) throw e;
			throw new RpcError("process_error", e instanceof Error ? e.message : String(e));
		}
		// A view closed while its process started, to make room, detaches
		// that process now.
		if (s.closed) {
			s.pty.signal("SIGINT");
			void this.within(s.exited).then(() => s.pty?.close());
			throw new RpcError("not_found", `terminal view ${ptyId} was closed while it opened`);
		}
		const started = Date.now();
		while (!s.printed && this.ptys.has(ptyId) && Date.now() - started < Math.min(this.opts.wait, 1000)) await new Promise((r) => setTimeout(r, 20));
		return { ptyId, seq: s.seq, rows: s.screen.snapshot() };
	}

	resizeTuiPty(ptyId: string, cols: number, rows: number): { ok: boolean } {
		const s = this.session(ptyId);
		cols = size(cols, s.screen.cols);
		rows = size(rows, s.screen.rows);
		if (cols === s.screen.cols && rows === s.screen.rows) return { ok: true };
		s.screen.resize(cols, rows);
		s.pty?.resize(cols, rows);
		this.schedule(ptyId, s);
		return { ok: true };
	}

	sendTuiPtyInput(ptyId: string, data: string): { ok: boolean } {
		this.session(ptyId).pty?.write(data);
		return { ok: true };
	}

	// closeTuiPty sends the process SIGINT, so it leaves the run going, and
	// closes the PTY once it exited, or once wait passed.
	async closeTuiPty(ptyId: string): Promise<{ closed: boolean }> {
		const s = this.ptys.get(ptyId);
		if (!s) return { closed: false };
		this.ptys.delete(ptyId);
		s.closed = true;
		s.pty?.signal("SIGINT");
		if (!(await this.within(s.exited))) s.pty?.signal("SIGKILL");
		s.pty?.close();
		return { closed: true };
	}

	// close detaches every view this process holds.
	close(): void {
		clearInterval(this.sweeper);
		this.sweeper = undefined;
		for (const v of this.views.values()) v.child.kill("SIGINT");
		this.views.clear();
		for (const s of this.ptys.values()) {
			s.closed = true;
			s.pty?.signal("SIGINT");
			void this.within(s.exited).then(() => s.pty?.close());
		}
	}

	private session(ptyId: string): Session {
		const s = this.ptys.get(ptyId);
		if (!s) throw new RpcError("not_found", `no terminal view ${ptyId}`);
		s.kept = Date.now();
		return s;
	}

	// closeView closes the web or terminal view id.
	private closeView(id: string): Promise<{ closed: boolean }> {
		return this.views.has(id) ? this.closeWebView(id) : this.closeTuiPty(id);
	}

	// reserve makes room for one more view, which its caller adds in the
	// same tick: it closes the views no call kept for a lease, and refuses
	// the open while maxViews are still open.
	private reserve(): void {
		this.reap();
		const open = this.views.size + this.ptys.size;
		if (open >= this.opts.maxViews) {
			throw new RpcError("refused", `${open} looprail views are open on this server, the most it holds: close one, or wait for a gone client's to close`);
		}
	}

	// reap closes each view no call kept for a lease. A closed view leaves
	// its map at once.
	private reap(): void {
		const stale = Date.now() - this.opts.lease;
		for (const [id, v] of [...this.views.entries(), ...this.ptys.entries()]) if (v.kept < stale) void this.closeView(id);
	}

	// sweep reaps every quarter lease while any view is open. It holds no
	// process open.
	private sweep(): void {
		if (this.sweeper) return;
		this.sweeper = setInterval(() => {
			this.reap();
			if (this.views.size === 0 && this.ptys.size === 0) {
				clearInterval(this.sweeper);
				this.sweeper = undefined;
			}
		}, Math.max(10, this.opts.lease / 4));
		(this.sweeper as { unref?: () => void }).unref?.();
	}

	private schedule(ptyId: string, s: Session): void {
		if (s.timer) return;
		s.timer = setTimeout(() => {
			s.timer = undefined;
			this.emit(ptyId, s);
		}, this.opts.frameMs);
	}

	private flush(ptyId: string, s: Session): void {
		if (!s.timer) return;
		clearTimeout(s.timer);
		s.timer = undefined;
		this.emit(ptyId, s);
	}

	private emit(ptyId: string, s: Session): void {
		this.opts.listener.frame({ ptyId, seq: ++s.seq, rows: s.screen.snapshot(), cursor: s.screen.cursor() });
	}

	private within(p: Promise<unknown>): Promise<boolean> {
		return new Promise((resolve) => {
			const timer = setTimeout(() => resolve(false), Math.min(this.opts.wait, 3000));
			void p.then(() => {
				clearTimeout(timer);
				resolve(true);
			});
		});
	}
}

type BunTerminal = { write(data: string): void; resize(cols: number, rows: number): void; close(): void };
type BunLike = {
	spawn(
		argv: string[],
		opts: { cwd: string; env: Record<string, string | undefined>; terminal: { cols: number; rows: number; data(t: unknown, chunk: Uint8Array): void } },
	): { terminal?: BunTerminal; exited: Promise<number | null>; kill(sig?: string): void };
};
type NodePty = {
	spawn(
		file: string,
		args: string[],
		opts: { name: string; cols: number; rows: number; cwd: string; env: Record<string, string | undefined> },
	): { write(d: string): void; resize(c: number, r: number): void; kill(sig?: string): void; onData(fn: (d: string) => void): void; onExit(fn: (e: { exitCode: number }) => void): void };
};

// defaultPty is a PTY from OpenCode's runtime, Bun, or else from node-pty
// when the host has it.
const defaultPty: PtySpawn = async (argv, o) => {
	const bun = (globalThis as { Bun?: BunLike }).Bun;
	if (bun?.spawn) {
		const decoder = new TextDecoder();
		const proc = bun.spawn(argv, { cwd: o.cwd, env: o.env, terminal: { cols: o.cols, rows: o.rows, data: (_t, chunk) => o.data(decoder.decode(chunk, { stream: true })) } });
		const term = proc.terminal;
		if (term) {
			void proc.exited.then((code) => o.exit(code ?? 1));
			return { write: (d) => term.write(d), resize: (c, r) => term.resize(c, r), signal: (sig) => proc.kill(sig), close: () => term.close() };
		}
		proc.kill("SIGKILL");
	}
	const name = "node-pty";
	let mod: NodePty;
	try {
		mod = (await import(name)) as NodePty;
	} catch {
		throw new RpcError("process_error", "the terminal view needs a PTY: run OpenCode on Bun 1.3.5 or later, or install node-pty");
	}
	const [file = "looprail", ...args] = argv;
	const p = mod.spawn(file, args, { name: "xterm-256color", cols: o.cols, rows: o.rows, cwd: o.cwd, env: o.env });
	p.onData(o.data);
	p.onExit((e) => o.exit(e.exitCode));
	return { write: (d) => p.write(d), resize: (c, r) => p.resize(c, r), signal: (sig) => p.kill(sig), close: () => p.kill("SIGHUP") };
};
