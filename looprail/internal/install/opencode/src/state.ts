// The run state the plugin keeps: what looprail's --std events say of one
// run, reduced to what the panels show. It imports nothing, so node runs it
// in the tests as it is. Go (internal/front/model) stays the source of
// truth for a run; this keeps only enough to draw it and answer it.

export type StepSummary = {
	name: string;
	kind: string;
	status: string;
	model?: string;
	tokensIn?: number;
	tokensOut?: number;
	durationMs?: number;
	startedAt?: string;
	waiting?: string;
	note?: string;
	error?: string;
	log?: string;
};

// The kinds of request a run waits on a person for.
export const REQUEST_KINDS = ["inputs", "question", "confirm", "checkpoint", "proceed", "authorize", "migrate"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

export type RequestField = {
	name: string;
	description?: string;
	default?: unknown;
	schema?: Record<string, unknown>;
};

export type PendingRequest = {
	id: string;
	kind: RequestKind;
	step?: string;
	ask: string;
	// A typed question's kind: text, confirm, choice, multi_choice or form.
	// It takes its answer in values; any other question in text, or in
	// action as one of its choices.
	questionKind?: string;
	choices?: string[];
	// An authorize request's sign-in links, and the actions it takes:
	// retry, cancel and paste, and skip on a form of harnesses.
	links?: string[];
	actions?: string[];
	options?: { id: string; label?: string; description?: string }[];
	fields?: RequestField[];
	schema?: unknown;
	default?: unknown;
};

export type RunDetail = {
	id: string;
	looprail: string;
	title?: string;
	file?: string;
	dir?: string;
	state: string;
	controls: boolean;
	operator: boolean;
	startedAt?: string;
	steps: StepSummary[];
	pending: PendingRequest[];
	exit?: number;
	end?: string;
	summary?: string;
	lastError?: string;
	sessionId?: string;
	// previousId is the id the run went by before it had its folder, as
	// starting-1 for one the plugin started: a front end that holds the run
	// under that id drops it.
	previousId?: string;
};

export type RunSummary = {
	id: string;
	looprail: string;
	title?: string;
	state: string;
	steps: number;
	passed: number;
	running: number;
	pending: number;
	tokens: number;
	startedAt?: string;
};

// A change is what one event did that a front end hears of.
export type Change =
	| { type: "updated" }
	| { type: "opened"; request: PendingRequest }
	| { type: "closed"; requestId: string }
	| { type: "ended"; state: string; exit: number; summary: string };

type Json = Record<string, unknown>;

const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);

// The requests that are the run's own, before or between its steps: they
// close once the run moves on, as no closed event names them.
const RUN_LEVEL: RequestKind[] = ["inputs", "confirm", "checkpoint", "proceed", "migrate"];

export function newRun(id: string, looprail = ""): RunDetail {
	return { id, looprail, state: "starting", controls: false, operator: false, steps: [], pending: [] };
}

// The run's id is its folder's name, as looprail runs lists it.
export function runIdOf(dir: string): string {
	const parts = dir.split(/[\\/]+/).filter(Boolean);
	return parts[parts.length - 1] ?? dir;
}

// apply folds one --std event into run and says what changed.
export function apply(run: RunDetail, event: Json): Change[] {
	const changes: Change[] = [];
	const closeRunLevel = () => {
		for (const r of run.pending.filter((p) => RUN_LEVEL.includes(p.kind))) {
			changes.push({ type: "closed", requestId: r.id });
		}
		run.pending = run.pending.filter((p) => !RUN_LEVEL.includes(p.kind));
	};
	const open = (r: PendingRequest) => {
		const at = run.pending.findIndex((p) => p.id === r.id);
		if (at >= 0) {
			run.pending[at] = r;
		} else {
			run.pending.push(r);
			changes.push({ type: "opened", request: r });
		}
	};
	switch (event.event) {
		case "run": {
			const dir = str(event.dir);
			if (dir) {
				run.dir = dir;
				const id = runIdOf(dir);
				if (id !== run.id) {
					run.previousId = run.id;
					run.id = id;
				}
			}
			const state = str(event.state) ?? run.state;
			if (state === "starting" && run.state !== "starting") {
				// A resume begins a new session after the run's last, as
				// internal/front/model has it: the run is live again, and
				// what it waited on closes, as the new session numbers its
				// requests afresh.
				run.exit = undefined;
				run.end = undefined;
				run.summary = undefined;
				for (const r of run.pending) changes.push({ type: "closed", requestId: r.id });
				run.pending = [];
			}
			const pause = str(event.pause);
			run.state = state === "running" && pause ? pause : state;
			if (typeof event.title === "string") run.title = event.title || undefined;
			run.controls = event.controls === true;
			run.operator = event.operator === true;
			if (state === "running") closeRunLevel();
			break;
		}
		case "design": {
			run.looprail = str(event.looprail) ?? run.looprail;
			run.file = str(event.path) ?? run.file;
			const steps = Array.isArray(event.steps) ? (event.steps as Json[]) : [];
			const known = new Map(run.steps.map((s) => [s.name, s]));
			run.steps = steps.map((s) => {
				const name = String(s.step ?? "");
				return known.get(name) ?? { name, kind: String(s.kind ?? ""), status: "pending" };
			});
			closeRunLevel();
			break;
		}
		case "step": {
			const name = String(event.step ?? "");
			// A for_each item or a nested looprail's step shows under its own step.
			if (event.item !== undefined || str(event.loop_path) || name.includes("/")) return changes;
			let step = run.steps.find((s) => s.name === name);
			if (!step) {
				step = { name, kind: "", status: "pending" };
				run.steps.push(step);
			}
			step.status = str(event.status) ?? step.status;
			step.model = str(event.model) ?? step.model;
			const tokens = event.tokens as Json | undefined;
			if (tokens) {
				step.tokensIn = num(tokens.in);
				step.tokensOut = num(tokens.out);
			}
			const started = str(event.started_at);
			const finished = str(event.finished_at);
			step.startedAt = started ?? step.startedAt;
			step.durationMs = started && finished ? Date.parse(finished) - Date.parse(started) : undefined;
			step.waiting = str(event.waiting);
			step.note = str(event.note) ?? step.note;
			step.error = str(event.error);
			step.log = str(event.log) ?? step.log;
			if (!run.startedAt && started) run.startedAt = started;
			closeRunLevel();
			break;
		}
		case "question": {
			const id = str(event.id);
			if (!id || event.waiting_on === "wait") break;
			open({
				id,
				kind: "question",
				step: str(event.step),
				ask: String(event.ask ?? ""),
				questionKind: str(event.kind),
				choices: Array.isArray(event.choices) ? (event.choices as string[]) : undefined,
				options: Array.isArray(event.options) ? (event.options as PendingRequest["options"]) : undefined,
				schema: event.schema,
				default: event.default,
			});
			break;
		}
		case "closed": {
			const id = str(event.id);
			if (id && run.pending.some((p) => p.id === id)) {
				run.pending = run.pending.filter((p) => p.id !== id);
				changes.push({ type: "closed", requestId: id });
			}
			break;
		}
		case "inputs": {
			const fields = Array.isArray(event.fields) ? (event.fields as RequestField[]) : [];
			open({ id: "inputs", kind: "inputs", ask: `The run needs ${fields.map((f) => f.name).join(", ") || "its inputs"}.`, fields });
			break;
		}
		case "confirm": {
			const fields = Array.isArray(event.inputs) ? (event.inputs as RequestField[]) : [];
			open({ id: "confirm", kind: "confirm", ask: `Start ${str(event.file) ?? "the run"}?`, fields });
			break;
		}
		case "checkpoint": {
			const finished = Array.isArray(event.finished) ? (event.finished as string[]) : [];
			open({ id: "checkpoint", kind: "checkpoint", ask: `Continue from the checkpoint (${finished.length} steps finished)?` });
			break;
		}
		case "proceed":
			open({ id: "proceed", kind: "proceed", ask: `The checkpoint no longer matches: ${String(event.why ?? "")}. Continue anyway?` });
			break;
		case "migrate":
			open({ id: "migrate", kind: "migrate", ask: `Update ${str(event.file) ?? "the looprail"} from spec ${String(event.from_version ?? "")} to ${String(event.to_version ?? "")}?` });
			break;
		case "authorize": {
			const id = str(event.id) ?? "authorize";
			const servers = Array.isArray(event.servers) ? (event.servers as Json[]) : [];
			const harnesses = Array.isArray(event.harnesses) ? (event.harnesses as Json[]) : [];
			const pending = [...servers, ...harnesses].filter((s) => s.state !== "signed-in" && s.state !== "skipped");
			const names = pending.map((s) => String(s.name ?? "")).filter(Boolean);
			const links = pending.map((s) => str(s.link)).filter((l): l is string => l !== undefined);
			open({
				id,
				kind: "authorize",
				step: str(event.step),
				ask: `Sign in to ${names.join(", ") || "the run's servers"}${links.length ? `: open ${links.join(" , ")}` : ""}.`,
				links,
				actions: harnesses.length > 0 ? ["retry", "skip", "cancel", "paste"] : ["retry", "cancel", "paste"],
			});
			break;
		}
		case "error":
			run.lastError = [str(event.error), str(event.message)].filter(Boolean).join(": ");
			break;
		case "done": {
			const exit = num(event.exit) ?? 1;
			run.exit = exit;
			run.end = str(event.end) ?? (exit === 0 ? "passed" : "failed");
			run.state = run.end;
			const closing = run.pending.map((p) => p.id);
			run.pending = [];
			for (const id of closing) changes.push({ type: "closed", requestId: id });
			run.summary = summaryOf(run);
			changes.push({ type: "ended", state: run.end, exit, summary: run.summary });
			break;
		}
		default:
			return changes;
	}
	changes.unshift({ type: "updated" });
	return changes;
}

export function tokensOf(run: RunDetail): number {
	return run.steps.reduce((n, s) => n + (s.tokensIn ?? 0) + (s.tokensOut ?? 0), 0);
}

export function summarize(run: RunDetail): RunSummary {
	return {
		id: run.id,
		looprail: run.looprail,
		title: run.title,
		state: run.state,
		steps: run.steps.length,
		passed: run.steps.filter((s) => s.status === "passed").length,
		running: run.steps.filter((s) => s.status === "running").length,
		pending: run.pending.length,
		tokens: tokensOf(run),
		startedAt: run.startedAt,
	};
}

// summaryOf is one line on how the run stands, as the session's
// instructions and the end message give it.
export function summaryOf(run: RunDetail): string {
	const s = summarize(run);
	const name = run.title ? `${run.looprail} "${run.title}"` : run.looprail;
	let line = `${run.id} (${name}): ${run.state}, ${s.passed}/${s.steps} steps passed`;
	const failed = run.steps.filter((x) => x.status === "failed");
	if (failed.length > 0) {
		line += `; failed: ${failed.map((x) => (x.error ? `${x.name} (${x.error})` : x.name)).join(", ")}`;
	}
	if (run.pending.length > 0) {
		line += `; waiting on a person: ${run.pending.map((p) => `${p.id} ${p.ask}`).join(" | ")}`;
	}
	return line;
}

// isLive says the run can still change.
export function isLive(run: RunDetail): boolean {
	return run.exit === undefined && run.state !== "interrupted";
}

// replyFor is the --std reply that answers the request with payload, the
// reply's own fields: what each kind of request takes, with what a front
// end leaves out filled in.
//
// A question takes values when it is typed, action when payload names one
// of its choices, and text otherwise; a front end that gives only text has
// it read as the kind wants. A migrate takes update, a checkpoint or a
// proceed continue, and an authorize the action it names, paste with the
// url, or retry.
export function replyFor(request: PendingRequest, payload: Record<string, unknown>, id: string): Record<string, unknown> {
	const yes = (v: unknown, otherwise: boolean) => (typeof v === "boolean" ? v : typeof v === "string" ? /^(y|yes|true|1|ok|continue|update)$/i.test(v.trim()) : otherwise);
	switch (request.kind) {
		case "question": {
			const reply: Record<string, unknown> = { id, answer: request.id };
			for (const k of ["action", "text", "values", "files"]) if (payload[k] !== undefined) reply[k] = payload[k];
			if (reply.values === undefined && reply.action === undefined && typeof reply.text === "string") {
				if (request.questionKind) {
					reply.values = valuesOf(request, reply.text);
					delete reply.text;
				} else if (request.choices?.includes(reply.text)) {
					reply.action = reply.text;
					delete reply.text;
				}
			}
			return reply;
		}
		case "inputs":
			return { id, inputs: payload.inputs ?? payload };
		case "confirm":
			return { id, confirm: payload.confirm ?? { start: payload.start !== false, ...(payload.inputs ? { inputs: payload.inputs } : {}) } };
		case "checkpoint":
		case "proceed":
			return { id, continue: yes(payload.continue ?? payload.accept ?? payload.text, true), question: request.kind };
		case "migrate": {
			const m = payload.migrate as Record<string, unknown> | undefined;
			return { id, migrate: { update: yes(m?.update ?? payload.update ?? payload.continue ?? payload.text, true) } };
		}
		case "authorize": {
			const a = (payload.authorize as Record<string, unknown> | undefined) ?? payload;
			const url = str(a.url);
			const action = str(a.action) ?? (url ? "paste" : "retry");
			const choice: Record<string, unknown> = { form: request.id, action };
			for (const k of ["url", "method", "text"]) if (str(a[k])) choice[k] = a[k];
			return { id, authorize: choice };
		}
	}
}

// valuesOf reads a typed question's answer from text: confirm a yes or no,
// choice an option by its id or label, multi_choice a comma-separated list
// of them, form a JSON object, and text as it is.
export function valuesOf(request: PendingRequest, text: string): unknown {
	const option = (t: string) => {
		const s = t.trim();
		return request.options?.find((o) => o.id === s || o.label === s)?.id ?? s;
	};
	switch (request.questionKind) {
		case "confirm":
			return /^(y|yes|true|1|ok)$/i.test(text.trim());
		case "choice":
			return option(text);
		case "multi_choice":
			return text
				.split(",")
				.map((t) => t.trim())
				.filter(Boolean)
				.map(option);
		case "form":
			try {
				const v = JSON.parse(text);
				return v && typeof v === "object" ? v : {};
			} catch {
				return {};
			}
		default:
			return text;
	}
}

// The steps' table line, as the TUI panel draws it.
export function duration(ms: number | undefined): string {
	if (ms === undefined || ms < 0) return "-";
	const s = Math.round(ms / 1000);
	if (s < 60) return `${s}s`;
	const m = Math.floor(s / 60);
	if (m < 60) return `${m}m${String(s % 60).padStart(2, "0")}s`;
	return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
}

export function tokenText(n: number): string {
	if (n <= 0) return "-";
	if (n < 1000) return String(n);
	return `${(n / 1000).toFixed(1)}k`;
}

// footerText is the line of the prompt's and home's footer: the live runs,
// and those that wait on a person.
export function footerText(runs: RunDetail[]): string {
	const live = runs.filter(isLive);
	if (live.length === 0) return "";
	const waiting = live.filter((r) => r.pending.length > 0).length;
	return `lr: ${live.length} running${waiting > 0 ? ` · ${waiting} needs input` : ""}`;
}
