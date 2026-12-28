// The JSON Schemas of looprail's Plugin RPC contract, "looprail": each
// method's input and output, and each live event's payload. src/rpc.ts
// registers them; they import nothing, so the tests read them under node.

const str = { type: "string" } as const;
const num = { type: "number" } as const;
const bool = { type: "boolean" } as const;
// Objects take keys they do not name, so a newer looprail's events, which
// may carry more, still pass.
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required }) as const;
const open = { type: "object", additionalProperties: true } as const;

export const StepSummarySchema = obj(
	{
		name: str,
		kind: str,
		status: str,
		model: str,
		tokensIn: num,
		tokensOut: num,
		durationMs: num,
		startedAt: str,
		waiting: str,
		note: str,
		error: str,
		log: str,
	},
	["name", "kind", "status"],
);

export const PendingRequestSchema = obj(
	{
		id: str,
		kind: { type: "string", enum: ["inputs", "question", "confirm", "checkpoint", "proceed", "authorize", "migrate"] },
		step: str,
		ask: str,
		questionKind: str,
		choices: { type: "array", items: str },
		links: { type: "array", items: str },
		actions: { type: "array", items: str },
		options: { type: "array", items: obj({ id: str, label: str, description: str }, ["id"]) },
		fields: { type: "array", items: obj({ name: str, description: str, default: {}, schema: open }, ["name"]) },
		schema: {},
		default: {},
	},
	["id", "kind", "ask"],
);

export const RunDetailSchema = obj(
	{
		id: str,
		looprail: str,
		title: str,
		file: str,
		dir: str,
		state: str,
		controls: bool,
		operator: bool,
		startedAt: str,
		steps: { type: "array", items: StepSummarySchema },
		pending: { type: "array", items: PendingRequestSchema },
		exit: num,
		end: str,
		summary: str,
		lastError: str,
		sessionId: str,
		previousId: str,
	},
	["id", "looprail", "state", "controls", "steps", "pending"],
);

export const RunSummarySchema = obj(
	{ id: str, looprail: str, title: str, state: str, steps: num, passed: num, running: num, pending: num, tokens: num, startedAt: str },
	["id", "looprail", "state", "steps", "passed", "running", "pending", "tokens"],
);

// A PTY row is the screen's line as spans of one style each, colors as
// #rrggbb.
export const PtyRowSchema = obj(
	{ spans: { type: "array", items: obj({ text: str, fg: str, bg: str, bold: bool, dim: bool, underline: bool }, ["text"]) } },
	["spans"],
);

const run = obj({ run: RunDetailSchema }, ["run"]);
const rows = { type: "array", items: PtyRowSchema } as const;
const input = obj({ name: str, description: str, default: {}, schema: open }, ["name"]);

// KEEP_MS is how often a client calls keepViews with the web and terminal
// views it holds; the server closes a view no call kept for four times as
// long.
export const KEEP_MS = 15000;

export const METHODS = {
	listLooprails: {
		input: obj({}),
		output: obj({ looprails: { type: "array", items: obj({ name: str, file: str, scope: str, description: str, inputs: { type: "array", items: input } }, ["name", "file", "scope"]) } }, ["looprails"]),
	},
	listRuns: { input: obj({}), output: obj({ runs: { type: "array", items: RunSummarySchema } }, ["runs"]) },
	getRun: { input: obj({ runId: str }, ["runId"]), output: run },
	startRun: { input: obj({ file: str, inputs: open, sessionId: str }, ["file"]), output: run },
	controlRun: { input: obj({ runId: str, control: { type: "string", enum: ["pause", "resume", "kill"] } }, ["runId", "control"]), output: run },
	resumeRun: { input: obj({ runId: str, force: bool }, ["runId"]), output: run },
	answerRequest: { input: obj({ runId: str, requestId: str, payload: open }, ["runId", "requestId", "payload"]), output: run },
	signalStep: { input: obj({ runId: str, step: str, fail: bool, message: str }, ["runId", "step"]), output: obj({ outcome: str, text: str }, ["outcome", "text"]) },
	askOperator: { input: obj({ runId: str, question: str }, ["runId", "question"]), output: obj({ answer: str }, ["answer"]) },
	getStepLogs: { input: obj({ runId: str, step: str, tail: num }, ["runId", "step"]), output: obj({ lines: { type: "array", items: str } }, ["lines"]) },
	openWebView: { input: obj({ runId: str }, ["runId"]), output: obj({ url: str, viewId: str }, ["url", "viewId"]) },
	closeWebView: { input: obj({ viewId: str }, ["viewId"]), output: obj({ closed: bool }, ["closed"]) },
	tuiCommand: { input: obj({ runId: str }, ["runId"]), output: obj({ command: { type: "array", items: str }, cwd: str }, ["command", "cwd"]) },
	openTuiPty: { input: obj({ runId: str, cols: num, rows: num }, ["runId", "cols", "rows"]), output: obj({ ptyId: str, seq: num, rows }, ["ptyId", "seq", "rows"]) },
	resizeTuiPty: { input: obj({ ptyId: str, cols: num, rows: num }, ["ptyId", "cols", "rows"]), output: obj({ ok: bool }, ["ok"]) },
	sendTuiPtyInput: { input: obj({ ptyId: str, data: str }, ["ptyId", "data"]), output: obj({ ok: bool }, ["ok"]) },
	closeTuiPty: { input: obj({ ptyId: str }, ["ptyId"]), output: obj({ closed: bool }, ["closed"]) },
	keepViews: { input: obj({ ids: { type: "array", items: str } }, ["ids"]), output: obj({ open: { type: "array", items: str } }, ["open"]) },
} as const;

export const ERRORS = {
	not_found: obj({ message: str }, ["message"]),
	refused: obj({ message: str }, ["message"]),
	process_error: obj({ message: str, exit: num, stderr: str }, ["message"]),
} as const;

export const EVENTS = {
	"run.updated": run,
	"request.opened": obj({ runId: str, request: PendingRequestSchema }, ["runId", "request"]),
	"request.closed": obj({ runId: str, requestId: str }, ["runId", "requestId"]),
	"run.ended": obj({ runId: str, state: str, exit: num, summary: str }, ["runId", "state", "exit", "summary"]),
	"pty.frame": obj({ ptyId: str, seq: num, rows, cursor: obj({ row: num, col: num, visible: bool }, ["row", "col", "visible"]) }, ["ptyId", "seq", "rows", "cursor"]),
	"pty.closed": obj({ ptyId: str, exitCode: num }, ["ptyId", "exitCode"]),
} as const;

export type MethodName = keyof typeof METHODS;
export type ErrorCode = keyof typeof ERRORS;
export type EventName = keyof typeof EVENTS;
