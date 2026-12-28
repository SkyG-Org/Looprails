// Runs is the server part's hold on the project's looprail runs: one
// looprail --std process per run it follows, the run's state reduced from
// that process's stdout, and replies written to its stdin. A run started
// here is followed by its own `looprail run --std`, a resumed one by
// `looprail runs resume --std`, and any other live run of the project, one
// the CLI or a detached run started, by `looprail runs status --std`. Go
// keeps the rules: what a reply may say, who answered first, what a control
// does; this only passes them on and says what the run's events said.
//
// It imports only node and ./state.ts, so the tests run it under node
// against a stand-in looprail.

import { type ChildProcess, execFile, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { type Change, isLive, newRun, type PendingRequest, type RunDetail, type RunSummary, replyFor, summarize, apply } from "./state.ts";

export type ErrorCode = "not_found" | "refused" | "process_error";

// RpcError is a failure the contract names: the RPC layer hands its code
// and data to the caller.
export class RpcError extends Error {
	code: ErrorCode;
	data: Record<string, unknown>;
	constructor(code: ErrorCode, message: string, data: Record<string, unknown> = {}) {
		super(message);
		this.code = code;
		this.data = { message, ...data };
	}
}

export type Listener = {
	updated(run: RunDetail): void;
	opened(runId: string, request: PendingRequest): void;
	closed(runId: string, requestId: string): void;
	ended(runId: string, state: string, exit: number, summary: string): void;
};

export type Looprail = {
	name: string;
	file: string;
	scope: string;
	description?: string;
	inputs?: { name: string; description?: string; default?: unknown; schema?: object }[];
};

type Followed = {
	run: RunDetail;
	child?: ChildProcess;
	// waiters hear each event of the run until they say they are done.
	waiters: Set<(event: Record<string, unknown>) => boolean>;
	// lastLine is when the process last printed, for getRun to know it
	// caught up.
	lastLine: number;
	exited: boolean;
	// held keeps what a probe's events change, for the panels to hear only
	// once the probe takes the place of the entry it checks.
	held?: Change[];
	// recheckAt is when listRuns next checks an entry whose process ended,
	// and checking is the probe that checks it now, if one does.
	recheckAt: number;
	checking?: { probe: Followed; done: Promise<Followed> };
	// started is when the run the entry follows started, as its record and
	// looprail runs --json give it: read from the record once the entry
	// hears the run end, or from a list that shows the run live. A resume
	// starts the run again, so a later start says that the run ran again
	// since, even when it ended as it had.
	started?: string;
	// endedAt is when the entry heard the run end, in ms: a run that a list
	// shows starting later ran again since.
	endedAt?: number;
};

export type Options = {
	// command is how looprail starts: its binary and any arguments before
	// the command's own.
	command: string[];
	// project is the folder whose runs these are.
	project: string;
	listener: Listener;
	// wait is how long a reply waits for the run's word on it, in ms.
	wait?: number;
	// recheck is how long a run whose process ended, one that died or
	// ended, waits before listRuns checks it again, in ms: another process
	// may have resumed it since.
	recheck?: number;
};

// LIVE_STATES are the states looprail runs --json gives a run that may be
// live: unfinished is one that is not paused, live or interrupted, which
// runs status --std tells apart by ending at once.
// RUN_ID is what a run id is: the name of its folder under the project's
// runs folder, or the key of a run the plugin started before it had one.
// A path, or a word looprail would read as a flag, is none.
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// checkId refuses a run id that is not one, before it reaches looprail's
// command line.
export function checkId(runId: string): void {
	if (!RUN_ID.test(runId)) throw new RpcError("not_found", `${JSON.stringify(runId)} is not a run id`);
}

const LIVE_STATES = new Set(["unfinished", "running", "starting", "paused", "pausing"]);

export class Runs {
	readonly opts: Required<Options>;
	readonly followed = new Map<string, Followed>();
	private replies = 0;
	private starts = 0;
	private discovering?: ReturnType<typeof setInterval>;

	constructor(opts: Options) {
		this.opts = { wait: 5000, recheck: 15000, ...opts };
	}

	// exec runs a looprail command to its end and gives its stdout.
	exec(args: string[], okExits: number[] = [0]): Promise<{ stdout: string; exit: number }> {
		const [bin, ...pre] = this.opts.command;
		return new Promise((resolve, reject) => {
			execFile(bin, [...pre, ...args], { cwd: this.opts.project, maxBuffer: 64 << 20 }, (err, stdout, stderr) => {
				const exit = err ? (typeof err.code === "number" ? err.code : -1) : 0;
				if (err && !okExits.includes(exit)) {
					reject(new RpcError("process_error", (stderr || err.message).trim(), { exit, stderr }));
					return;
				}
				resolve({ stdout, exit });
			});
		});
	}

	async listLooprails(): Promise<{ looprails: Looprail[] }> {
		const { stdout } = await this.exec(["list", "--json", "--project", this.opts.project]);
		const listing = JSON.parse(stdout) as { loops?: (Looprail & { errors?: unknown[] })[] };
		return {
			looprails: (listing.loops ?? []).map((l) => ({ name: l.name, file: l.file, scope: l.scope, description: l.description, inputs: l.inputs })),
		};
	}

	// listRuns lists the project's runs, and follows each live one it does
	// not follow yet, so its requests reach the panels. A run it followed
	// whose process ended is checked again, so one resumed elsewhere, from a
	// terminal, a detached run or another front end, is followed again, and
	// one that ended again since, between two lists, is heard to end again.
	async listRuns(): Promise<{ runs: RunSummary[] }> {
		const { stdout } = await this.exec(["runs", "--json", "--project", this.opts.project]);
		const rows = (JSON.parse(stdout || "[]") ?? []) as { run: string; loop: string; state: string; steps: string; started: string }[];
		const out: RunSummary[] = [];
		for (const row of rows) {
			let f = this.followed.get(row.run);
			if (!f && LIVE_STATES.has(row.state)) {
				// Until its events come, the run is as the list has it.
				f = this.attach(row.run);
				f.run.looprail = row.loop;
				f.run.state = row.state;
				f.run.startedAt = row.started;
			}
			let again = false;
			if (f && !f.exited && LIVE_STATES.has(row.state)) {
				// The run the entry follows, live.
				f.started = row.started;
			} else if (f?.exited && f.run.exit !== undefined && f.started === undefined) {
				// Its record could not say when the run that ended started.
				// The list's start is that run's, unless it came after the
				// entry heard the run end: then the run ran again since.
				if (f.endedAt !== undefined && Date.parse(row.started) > f.endedAt) again = true;
				else f.started = row.started;
			}
			if (f?.exited && (f.run.exit === undefined || LIVE_STATES.has(row.state) || again || row.started !== f.started) && Date.now() >= f.recheckAt) {
				// It died, ended, or ran again since it ended, and the list
				// may know better: what the check finds reaches the panels.
				this.recheck(row.run, f, row.started, again).catch(() => {});
			}
			if (f) {
				out.push(summarize(f.run));
				continue;
			}
			const [passed, steps] = row.steps.split("/").map((n) => Number.parseInt(n, 10));
			out.push({ id: row.run, looprail: row.loop, state: row.state, steps: steps || 0, passed: passed || 0, running: 0, pending: 0, tokens: 0, startedAt: row.started });
		}
		for (const f of this.followed.values()) {
			if (!out.some((r) => r.id === f.run.id)) out.push(summarize(f.run));
		}
		return { runs: out };
	}

	// getRun gives the run as its events say, once the process following it
	// printed what was written so far.
	async getRun(runId: string): Promise<{ run: RunDetail }> {
		checkId(runId);
		let f = this.followed.get(runId) ?? (await this.known(runId)) ?? this.attach(runId);
		if (f.exited && f.run.exit === undefined && Date.now() >= f.recheckAt) f = await this.recheck(runId, f);
		await this.caughtUp(f);
		if (f.exited && f.run.steps.length === 0 && f.run.state === "starting") {
			this.followed.delete(runId);
			throw new RpcError("not_found", `no run ${runId} in ${this.opts.project}${f.run.lastError ? `: ${f.run.lastError}` : ""}`);
		}
		return { run: f.run };
	}

	async startRun(file: string, inputs?: Record<string, unknown>, sessionId?: string): Promise<{ run: RunDetail }> {
		const args = ["run", "--std", "--", file];
		if (inputs && Object.keys(inputs).length > 0) args.push(JSON.stringify(inputs));
		const f = this.follow(`starting-${++this.starts}`, args);
		f.run.sessionId = sessionId;
		await this.until(f, (e) => (e.event === "run" && typeof e.dir === "string") || ["inputs", "confirm", "checkpoint", "proceed", "migrate", "authorize", "done", "error"].includes(String(e.event)));
		if (f.exited && f.run.exit === undefined) throw new RpcError("process_error", f.run.lastError || `looprail run ${file} ended before it started`);
		return { run: f.run };
	}

	async controlRun(runId: string, control: "pause" | "resume" | "kill"): Promise<{ run: RunDetail }> {
		const f = await this.live(runId);
		if (!f.run.controls) throw new RpcError("refused", `${runId} takes no controls now`);
		await this.reply(f, { control }, (e) => e.event === "run" || e.event === "done");
		return { run: f.run };
	}

	// resumeRun continues a run that is not live from its checkpoint; a
	// paused live run resumes through its controls.
	async resumeRun(runId: string, force?: boolean): Promise<{ run: RunDetail }> {
		checkId(runId);
		const f = this.followed.get(runId);
		if (f && !f.exited && isLive(f.run)) {
			if (f.run.state === "paused" || f.run.state === "pausing") return this.controlRun(runId, "resume");
			throw new RpcError("refused", `${runId} is running`);
		}
		const args = ["runs", "resume", "--std", "--project", this.opts.project];
		if (force) args.push("--force");
		args.push("--", runId);
		const sessionId = f?.run.sessionId;
		this.followed.delete(runId);
		const next = this.follow(runId, args);
		next.run.sessionId = sessionId;
		await this.until(next, (e) => e.event === "run" && e.state === "running");
		if (next.exited && next.run.exit === undefined) throw new RpcError("refused", next.run.lastError || `${runId} could not resume`);
		return { run: next.run };
	}

	async answerRequest(runId: string, requestId: string, payload: Record<string, unknown>): Promise<{ run: RunDetail }> {
		const f = await this.live(runId);
		const request = f.run.pending.find((p) => p.id === requestId);
		if (!request) throw new RpcError("not_found", `${runId} waits on no request ${requestId}`);
		await this.reply(f, payload, (e) => (e.event === "closed" && e.id === requestId) || !f.run.pending.some((p) => p.id === requestId), request);
		return { run: f.run };
	}

	async signalStep(runId: string, step: string, fail?: boolean, message?: string): Promise<{ outcome: string; text: string }> {
		checkId(runId);
		const args = ["runs", "signal", "--json", "--project", this.opts.project, "--", runId, step, fail ? "fail" : "release"];
		if (message) args.push(message);
		const { stdout } = await this.exec(args, [0, 1]);
		const out = JSON.parse(stdout) as { outcome: string; text: string; reason?: string };
		if (out.outcome === "refused") throw new RpcError("refused", out.reason || out.text);
		return { outcome: out.outcome, text: out.text };
	}

	async askOperator(runId: string, question: string): Promise<{ answer: string }> {
		checkId(runId);
		const { stdout, exit } = await this.exec(["runs", "ask", "--project", this.opts.project, "--", runId, question], [0, 1]);
		if (exit !== 0) throw new RpcError("refused", stdout.trim() || `${runId}'s operator gave no answer`);
		return { answer: stdout.trim() };
	}

	// getStepLogs gives the last records of the step's latest log, one line
	// each, with the text of one block, a thought or a message, joined.
	async getStepLogs(runId: string, step: string, tail = 50): Promise<{ lines: string[] }> {
		const { run } = await this.getRun(runId);
		const s = run.steps.find((x) => x.name === step);
		if (!s) throw new RpcError("not_found", `${runId} has no step ${step}`);
		if (!s.log || !run.dir) return { lines: [] };
		const dir = path.join(run.dir, s.log);
		let files: string[] = [];
		try {
			files = fs.readdirSync(dir).filter((n) => n.endsWith(".jsonl")).sort();
		} catch {
			return { lines: [] };
		}
		const lines: string[] = [];
		let block = "";
		let kind = "";
		for (const name of files) {
			for (const raw of fs.readFileSync(path.join(dir, name), "utf8").split("\n")) {
				if (!raw.trim()) continue;
				let r: { kind?: string; text?: string; block?: string };
				try {
					r = JSON.parse(raw);
				} catch {
					continue;
				}
				const text = (r.text ?? "").replace(/\s+$/, "");
				// A thought or a message comes a few words at a time; a call's
				// result follows the call.
				if (r.block && r.block === block && lines.length > 0) {
					lines[lines.length - 1] += r.kind === kind ? text : ` → ${text}`;
					continue;
				}
				block = r.block ?? "";
				kind = r.kind ?? "";
				lines.push(`${r.kind ?? ""}: ${text}`);
			}
		}
		return { lines: lines.slice(-Math.max(1, tail)).map((l) => l.split("\n")[0] ?? "") };
	}

	// close stops following every run: a run this process started goes on
	// until its stdin's end reaches it, as with run --std.
	close(): void {
		if (this.discovering) clearInterval(this.discovering);
		this.discovering = undefined;
		for (const f of this.followed.values()) {
			f.child?.stdin?.end();
			f.checking?.probe.child?.stdin?.end();
		}
	}

	// discover lists the project's runs now and every everyMs after, so a
	// run a terminal, a detached run or another front end starts later is
	// followed too, and its events reach the panels. A listing still going
	// when the next is due is not started again.
	discover(everyMs = 3000): void {
		if (this.discovering) return;
		let listing = false;
		const list = () => {
			if (listing) return;
			listing = true;
			this.listRuns()
				.catch(() => {})
				.finally(() => {
					listing = false;
				});
		};
		list();
		this.discovering = setInterval(list, everyMs);
		this.discovering.unref?.();
	}

	// attach follows a run another process runs.
	attach(runId: string, probe = false): Followed {
		checkId(runId);
		return this.follow(runId, ["runs", "status", "--std", "--project", this.opts.project, "--", runId], probe);
	}

	// recheck follows the run of old, an entry whose process ended, again,
	// with a probe whose events the panels do not hear yet. Unless something
	// else follows the run by then, the probe takes old's place, live or
	// not, as the newer word on the run. The panels heard of old already, so
	// they hear only how the probe differs: that the run changed, each
	// request it waits on that old did not, each of old's that it does not
	// wait on any more, and, when it ended since old's process died or ran
	// again since old saw it end, that it ended. The run ran again when the
	// probe's start is not old's: as the probe's record gives it, or else as
	// started, the start that the list that asked for the check gives, or
	// when ranAgain says the list found it ran again. It gives the entry
	// that follows the run now.
	private recheck(key: string, old: Followed, started?: string, ranAgain = false): Promise<Followed> {
		if (old.checking) return old.checking.done;
		const probe = this.attach(key, true);
		const done = (async () => {
			await this.caughtUp(probe);
			old.checking = undefined;
			old.recheckAt = Date.now() + this.opts.recheck;
			const held = probe.held ?? [];
			if (this.followed.get(key) !== old || probe.lastLine === 0) {
				// The run is followed otherwise now, or the probe said nothing.
				probe.child?.stdin?.end();
				return this.followed.get(key) ?? old;
			}
			probe.run.sessionId = old.run.sessionId;
			probe.held = undefined;
			probe.recheckAt = old.recheckAt;
			probe.started ??= started;
			this.followed.set(key, probe);
			const again = old.run.exit !== undefined && (ranAgain || (old.started !== undefined && probe.started !== undefined && probe.started !== old.started));
			if (old.run.exit !== undefined && !ranAgain && old.started === undefined) {
				// Nothing says when the run old saw end started: the next list
				// tells whether it ran again since old heard it end.
				probe.started = undefined;
				probe.endedAt = old.endedAt;
			}
			const was = new Set(old.run.pending.map((p) => p.id));
			const is = new Set(probe.run.pending.map((p) => p.id));
			const requests: Change[] = [
				...old.run.pending.filter((p) => !is.has(p.id)).map((p): Change => ({ type: "closed", requestId: p.id })),
				...probe.run.pending.filter((p) => !was.has(p.id)).map((p): Change => ({ type: "opened", request: p })),
			];
			const ended = (old.run.exit === undefined || again) && probe.run.exit !== undefined ? held.filter((c) => c.type === "ended") : [];
			if (!probe.exited || requests.length > 0 || ended.length > 0 || JSON.stringify(summarize(old.run)) !== JSON.stringify(summarize(probe.run))) {
				this.dispatch(probe, [{ type: "updated" }, ...requests, ...ended]);
			}
			return probe;
		})();
		old.checking = { probe, done };
		return done;
	}

	// known is a run this process follows under another key: one it started
	// before the run had its folder.
	private async known(runId: string): Promise<Followed | undefined> {
		for (const f of this.followed.values()) if (f.run.id === runId) return f;
		return undefined;
	}

	private async live(runId: string): Promise<Followed> {
		checkId(runId);
		let f = this.followed.get(runId) ?? (await this.known(runId));
		if (!f) {
			f = this.attach(runId);
			await this.caughtUp(f);
		} else if (f.exited) {
			// Another process may have resumed it since its own ended.
			f = await this.recheck(runId, f);
		}
		if (f.exited || !isLive(f.run)) throw new RpcError("refused", `${runId} is not live`);
		return f;
	}

	// follow starts a looprail --std process for the run keyed key. A probe
	// is not followed yet: its changes are held, for recheck.
	private follow(key: string, args: string[], probe = false): Followed {
		const [bin, ...pre] = this.opts.command;
		const f: Followed = { run: newRun(key), waiters: new Set(), lastLine: 0, exited: false, recheckAt: 0, held: probe ? [] : undefined };
		if (!probe) this.followed.set(key, f);
		const child = spawn(bin, [...pre, ...args], { cwd: this.opts.project, stdio: ["pipe", "pipe", "pipe"] });
		f.child = child;
		let buf = "";
		let stderr = "";
		child.stdout?.setEncoding("utf8");
		child.stdout?.on("data", (chunk: string) => {
			buf += chunk;
			for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
				const line = buf.slice(0, i);
				buf = buf.slice(i + 1);
				if (line.trim()) this.event(f, line);
			}
		});
		child.stderr?.setEncoding("utf8");
		child.stderr?.on("data", (chunk: string) => {
			stderr = (stderr + chunk).slice(-4000);
		});
		child.stdin?.on("error", () => {});
		child.on("error", (err) => {
			f.run.lastError = err.message;
		});
		child.on("close", () => {
			f.exited = true;
			if (!f.run.lastError && stderr.trim()) f.run.lastError = stderr.trim().split("\n").pop();
			if (f.run.exit === undefined && f.lastLine > 0) {
				// Its process died before its done event, or it was never live.
				f.run.state = "interrupted";
				this.tell(f, [{ type: "updated" }]);
			}
			for (const w of [...f.waiters]) w({ event: "exit" });
			f.waiters.clear();
		});
		return f;
	}

	private event(f: Followed, line: string): void {
		let e: Record<string, unknown>;
		try {
			e = JSON.parse(line);
		} catch {
			return;
		}
		f.lastLine = Date.now();
		const before = f.run.id;
		const changes: Change[] = apply(f.run, e);
		if (f.run.id !== before && !f.held) {
			// The run has its folder now: it goes by the folder's name.
			for (const [k, v] of this.followed) if (v === f) this.followed.delete(k);
			this.followed.set(f.run.id, f);
		}
		// The record says when the run that ended started, for a resume
		// elsewhere to be told from it.
		if (changes.some((c) => c.type === "ended")) {
			f.started = this.startOf(f.run.dir) ?? f.started;
			f.endedAt = Date.now();
		}
		this.tell(f, changes);
		for (const w of [...f.waiters]) if (w(e)) f.waiters.delete(w);
	}

	// startOf is when the run in dir started, as its record, state.json,
	// holds it and looprail runs --json lists it, or undefined when the
	// record cannot say.
	private startOf(dir: string | undefined): string | undefined {
		if (!dir) return undefined;
		try {
			const record = JSON.parse(fs.readFileSync(path.join(path.resolve(this.opts.project, dir), "state.json"), "utf8")) as { started?: unknown };
			return typeof record.started === "string" ? record.started : undefined;
		} catch {
			return undefined;
		}
	}

	// tell has the panels hear changes, or holds them while f is a probe.
	private tell(f: Followed, changes: Change[]): void {
		if (f.held) f.held.push(...changes);
		else this.dispatch(f, changes);
	}

	private dispatch(f: Followed, changes: Change[]): void {
		const { listener } = this.opts;
		for (const c of changes) {
			if (c.type === "updated") listener.updated(f.run);
			if (c.type === "opened") listener.opened(f.run.id, c.request);
			if (c.type === "closed") listener.closed(f.run.id, c.requestId);
			if (c.type === "ended") listener.ended(f.run.id, c.state, c.exit, c.summary);
		}
	}

	// until waits for an event done says is the one, the process's end, or
	// opts.wait.
	private until(f: Followed, done: (e: Record<string, unknown>) => boolean): Promise<void> {
		if (f.exited) return Promise.resolve();
		return new Promise((resolve) => {
			const timer = setTimeout(() => {
				f.waiters.delete(waiter);
				resolve();
			}, this.opts.wait);
			const waiter = (e: Record<string, unknown>) => {
				if (e.event !== "exit" && !done(e)) return false;
				clearTimeout(timer);
				resolve();
				return true;
			};
			f.waiters.add(waiter);
		});
	}

	// caughtUp waits until the process printed what the run wrote so far:
	// it ended, or a moment passed with no line after its first.
	private async caughtUp(f: Followed): Promise<void> {
		const started = Date.now();
		while (!f.exited && Date.now() - started < this.opts.wait) {
			if (f.lastLine > 0 && Date.now() - f.lastLine > 150) return;
			await new Promise((r) => setTimeout(r, 25));
		}
	}

	// reply writes one --std reply, the payload for request or a reply of
	// its own, and waits for the run's word on it: an error that names it
	// is a refusal, and taken says what else ends the wait.
	private async reply(f: Followed, payload: Record<string, unknown>, taken: (e: Record<string, unknown>) => boolean, request?: PendingRequest): Promise<void> {
		const id = `oc-${process.pid}-${++this.replies}`;
		const line = request ? replyFor(request, payload, id) : { id, ...payload };
		let refusal = "";
		const word = this.until(f, (e) => {
			if (e.event === "error" && e.reply === id) {
				refusal = [e.error, e.message].filter(Boolean).join(": ");
				return true;
			}
			return taken(e);
		});
		if (!f.child?.stdin?.writable) throw new RpcError("process_error", `nothing follows ${f.run.id} to take the reply`);
		f.child.stdin.write(`${JSON.stringify(line)}\n`);
		await word;
		if (refusal) throw new RpcError("refused", refusal);
	}
}
