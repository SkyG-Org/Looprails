// The OpenCode server part of looprail's plugin. It follows the project's
// looprail runs through looprail --std (src/runs.ts), serves them to the
// TUI and Desktop parts over the Plugin RPC contract of src/rpc.ts, and
// keeps the sessions that started a run told how it goes without the agent
// polling: a live summary in the session's instructions, and a synthetic
// message only when the run ends or waits on a person. When the host gives
// it ctx.session.form, it asks each request of a session's run as a native
// session form, and cancels the form once the panel or another front end
// answered it; a host without it leaves the form to the TUI part. It also
// registers looprail mcp, so the agent's tools stay when no config file
// names it. For the embedded panels it serves a run's looprail runs status
// --web page and runs status terminal UI too (src/embedded.ts): a panel
// that closes detaches them, and the run goes on.

import { Plugin } from "@opencode/plugin";
import { Embedded } from "./embedded.ts";
import { type FormField, formFields, formId, formTitle, payloadOf } from "./forms.ts";
import { LooprailRpc } from "./rpc.ts";
import { RpcError, Runs } from "./runs.ts";
import type { PendingRequest, RunDetail } from "./state.ts";
import { isLive, summaryOf } from "./state.ts";

// INSTRUCTIONS_KEY is the session instructions entry that holds the runs.
const INSTRUCTIONS_KEY = "looprail-runs";

// RUN_ID finds the run a looprail MCP tool started or resumed in its result.
const RUN_ID = /"run_id"\s*:\s*"([^"]+)"/;

// A looprail MCP tool whose result names the run it started or resumed.
const STARTS = /(^|_)(start_looprail|resume_looprail|looprail_[A-Za-z0-9_-]+)$/;

type Options = { command?: string[] | string };

type Disposable = { dispose?(): unknown } | (() => unknown) | undefined;

// ServerContext is the part of OpenCode's server plugin context the plugin
// uses, as OpenCode 2.4 gives it.
type ServerContext = {
	location?: { directory?: string };
	options?: unknown;
	rpc: {
		register(
			contract: unknown,
			handlers: Record<string, unknown>,
		): Promise<{ dispose(): unknown; events: { emit(name: string, data: unknown): Promise<unknown> } }>;
	};
	mcp: { transform(fn: (draft: { get(name: string): unknown; set(name: string, config: unknown): void }) => void): Promise<Disposable> };
	session: {
		instructions: {
			entry: {
				put(input: { sessionID: string; key: string; value: unknown }): Promise<unknown>;
				remove(input: { sessionID: string; key: string }): Promise<unknown>;
			};
		};
		synthetic(input: { sessionID: string; text: string; description?: string; delivery?: "steer" | "queue"; resume?: boolean }): Promise<unknown>;
		// form is the session forms API, which OpenCode 2.4 gives only its
		// clients: absent there, the TUI part makes the forms.
		form?: {
			create(input: { sessionID: string; id: string; title: string; metadata?: Record<string, unknown>; fields: FormField[] }): Promise<unknown>;
			cancel(input: { sessionID: string; formID: string; message?: string }): Promise<unknown>;
		};
	};
	event?: { subscribe(input: { types: string[] }): AsyncIterable<unknown> };
	tool: { hook(name: "execute.after", fn: (event: Record<string, unknown>) => void): Promise<Disposable> };
};

const dispose = (d: Disposable) => (typeof d === "function" ? d() : d?.dispose?.());

function commandOf(options: Options | undefined): string[] {
	const env = process.env.LOOPRAIL_COMMAND;
	const c = options?.command ?? (env ? env.split(" ").filter(Boolean) : undefined);
	if (Array.isArray(c) && c.length > 0) return c;
	if (typeof c === "string" && c) return [c];
	return ["looprail"];
}

export default Plugin.define({
	id: "looprail",
	async setup(ctx: ServerContext) {
		const project: string = ctx.location?.directory ?? process.cwd();
		const command = commandOf(ctx.options as Options | undefined);
		const disposers: (() => unknown)[] = [];

		// sessions is which session started or asked for each run, by run id.
		const sessions = new Map<string, string>();
		const sessionOf = (run: RunDetail) => run.sessionId ?? sessions.get(run.id);

		let emit: (name: string, data: unknown) => Promise<unknown> = async () => undefined;
		const send = (name: string, data: unknown) => {
			emit(name, plain(data)).catch(() => {});
		};

		// told puts the summary of a session's runs in its instructions, so the
		// agent reads how they stand at its next step and never polls.
		const told = new Map<string, string>();
		const tell = (sessionID: string) => {
			const mine = [...runs.followed.values()].map((f) => f.run).filter((r) => sessionOf(r) === sessionID);
			const live = mine.filter(isLive);
			const value =
				mine.length === 0
					? ""
					: [
							"Looprail runs of this session, kept current by the looprail plugin: do not poll get_looprail_status for them. A person answers, pauses, resumes and kills them in the Looprail panel.",
							...mine.slice(-10).map((r) => `- ${summaryOf(r)}`),
							live.length === 0 ? "No run of this session is live." : "",
						]
							.filter(Boolean)
							.join("\n");
			if (told.get(sessionID) === value) return;
			told.set(sessionID, value);
			const put = value
				? ctx.session.instructions.entry.put({ sessionID, key: INSTRUCTIONS_KEY, value })
				: ctx.session.instructions.entry.remove({ sessionID, key: INSTRUCTIONS_KEY });
			Promise.resolve(put).catch(() => {});
		};
		const synthetic = (sessionID: string, text: string, resume: boolean) => {
			Promise.resolve(ctx.session.synthetic({ sessionID, text, description: "looprail", delivery: "queue", resume })).catch(() => {});
		};

		// forms is the session form this process made for each request, by
		// the form's id; a run the plugin started may change its id, so the
		// entry holds the run itself.
		const forms = new Map<string, { sessionID: string; run: RunDetail; request: PendingRequest }>();
		const sessionForms = ctx.session.form;
		const openForm = (run: RunDetail, request: PendingRequest) => {
			const sessionID = sessionOf(run);
			const id = formId(run.id, request.id);
			if (!sessionForms || !sessionID || forms.has(id)) return;
			forms.set(id, { sessionID, run, request });
			// A form a TUI made first under this id is its own: this one goes.
			Promise.resolve(
				sessionForms.create({ sessionID, id, title: formTitle(run.id, request), metadata: { looprail: run.id, request: request.id }, fields: formFields(request) }),
			).catch(() => forms.delete(id));
		};
		const closeForm = (runId: string, requestId: string) => {
			for (const [id, f] of forms) {
				if (f.run.id !== runId || f.request.id !== requestId) continue;
				forms.delete(id);
				Promise.resolve(sessionForms?.cancel({ sessionID: f.sessionID, formID: id, message: "Answered in the Looprail panel or another front end." })).catch(() => {});
			}
		};
		let disposed = false;
		const runs = new Runs({
			command,
			project,
			listener: {
				updated(run: RunDetail) {
					// A run's session goes with it, so a TUI makes its forms too.
					run.sessionId ??= sessions.get(run.id);
					send("run.updated", { run });
					const s = sessionOf(run);
					if (s) tell(s);
				},
				opened(runId: string, request: PendingRequest) {
					send("request.opened", { runId, request });
					const run = runs.followed.get(runId)?.run;
					const s = run && sessionOf(run);
					// The agent hears of it, and no turn starts: the panel and the
					// session's form ask the person.
					if (s) synthetic(s, `Looprail run ${runId} waits on a person (${request.kind} ${request.id}): ${request.ask}`, false);
					if (run) openForm(run, request);
				},
				closed(runId: string, requestId: string) {
					send("request.closed", { runId, requestId });
					closeForm(runId, requestId);
				},
				ended(runId: string, state: string, exit: number, summary: string) {
					send("run.ended", { runId, state, exit, summary });
					const run = runs.followed.get(runId)?.run;
					const s = run && sessionOf(run);
					if (s) synthetic(s, `Looprail run ${runId} ended: ${summary}`, true);
				},
			},
		});

		const embedded = new Embedded({
			command,
			project,
			listener: {
				frame: (frame) => send("pty.frame", frame),
				closed: (ptyId, exitCode) => send("pty.closed", { ptyId, exitCode }),
			},
		});

		// A form this process made is answered as the run takes the answer.
		if (sessionForms && ctx.event) {
			const replies = ctx.event.subscribe({ types: ["form.replied", "form.cancelled"] });
			(async () => {
				for await (const e of replies) {
					if (disposed) break;
					const o = (e ?? {}) as Record<string, unknown>;
					const d = ((o.data as Record<string, unknown> | undefined) ?? o) as Record<string, unknown>;
					const f = forms.get(String(d.id ?? ""));
					if (!f) continue;
					forms.delete(String(d.id));
					if (o.type === "form.cancelled") continue;
					runs.answerRequest(f.run.id, f.request.id, payloadOf(f.request, (d.answer ?? {}) as Record<string, unknown>)).catch(() => {});
				}
			})().catch(() => {});
		}

		const handle =
			<I, O>(fn: (input: I) => Promise<O>) =>
			async (input: I, tools: { error: (type: string, message: string, data?: unknown) => unknown }) => {
				try {
					return plain(await fn(input));
				} catch (e) {
					if (e instanceof RpcError) throw tools.error(e.code, e.message, e.data);
					throw tools.error("process_error", e instanceof Error ? e.message : String(e), { message: String(e) });
				}
			};

		const registered = await ctx.rpc.register(LooprailRpc, {
			listLooprails: handle(() => runs.listLooprails()),
			listRuns: handle(() => runs.listRuns()),
			getRun: handle((i: { runId: string }) => runs.getRun(i.runId)),
			startRun: handle(async (i: { file: string; inputs?: Record<string, unknown>; sessionId?: string }) => {
				const out = await runs.startRun(i.file, i.inputs, i.sessionId);
				if (i.sessionId) {
					sessions.set(out.run.id, i.sessionId);
					tell(i.sessionId);
				}
				return out;
			}),
			controlRun: handle((i: { runId: string; control: "pause" | "resume" | "kill" }) => runs.controlRun(i.runId, i.control)),
			resumeRun: handle((i: { runId: string; force?: boolean }) => runs.resumeRun(i.runId, i.force)),
			answerRequest: handle((i: { runId: string; requestId: string; payload: Record<string, unknown> }) => runs.answerRequest(i.runId, i.requestId, i.payload)),
			signalStep: handle((i: { runId: string; step: string; fail?: boolean; message?: string }) => runs.signalStep(i.runId, i.step, i.fail, i.message)),
			askOperator: handle((i: { runId: string; question: string }) => runs.askOperator(i.runId, i.question)),
			getStepLogs: handle((i: { runId: string; step: string; tail?: number }) => runs.getStepLogs(i.runId, i.step, i.tail)),
			openWebView: handle((i: { runId: string }) => embedded.openWebView(i.runId)),
			closeWebView: handle((i: { viewId: string }) => embedded.closeWebView(i.viewId)),
			tuiCommand: handle(async (i: { runId: string }) => embedded.tuiCommand(i.runId)),
			openTuiPty: handle((i: { runId: string; cols: number; rows: number }) => embedded.openTuiPty(i.runId, i.cols, i.rows)),
			resizeTuiPty: handle(async (i: { ptyId: string; cols: number; rows: number }) => embedded.resizeTuiPty(i.ptyId, i.cols, i.rows)),
			sendTuiPtyInput: handle(async (i: { ptyId: string; data: string }) => embedded.sendTuiPtyInput(i.ptyId, i.data)),
			closeTuiPty: handle((i: { ptyId: string }) => embedded.closeTuiPty(i.ptyId)),
			keepViews: handle(async (i: { ids: string[] }) => embedded.keepViews(i.ids)),
		});
		emit = (name, data) => registered.events.emit(name, data);
		disposers.push(() => registered.dispose());

		// The agent's tools: looprail mcp, unless a config already names it.
		const mcp = await ctx.mcp.transform((draft) => {
			if (!draft.get("looprail")) draft.set("looprail", { type: "local", command: [...command, "mcp"] });
		});
		disposers.push(() => dispose(mcp));

		// A run the agent starts with a looprail tool is the session's: it
		// gets the summary and the end message as a run started here does.
		try {
			const hook = await ctx.tool.hook("execute.after", (event) => {
				const tool = String(event.tool ?? event.toolID ?? event.name ?? "");
				const sessionID = String(event.sessionID ?? "");
				if (!sessionID || !STARTS.test(tool)) return;
				const m = RUN_ID.exec(JSON.stringify(event.output ?? event.result ?? ""));
				if (!m?.[1]) return;
				sessions.set(m[1], sessionID);
				runs.getRun(m[1]).then(
					({ run }) => {
						run.sessionId ??= sessionID;
						send("run.updated", { run });
						// A request it opened before the session was known gets its form.
						for (const request of run.pending) openForm(run, request);
						tell(sessionID);
					},
					() => {},
				);
			});
			disposers.push(() => dispose(hook));
		} catch {
			// A host without tool hooks still serves the runs.
		}

		// Follow the project's live runs from the start, and every run that
		// starts after, so a run the CLI or a detached run started shows.
		runs.discover();

		return async () => {
			disposed = true;
			for (const d of disposers.reverse()) {
				try {
					await d();
				} catch {}
			}
			runs.close();
			embedded.close();
		};
	},
});

// plain drops the keys whose value is undefined, as JSON does, so the
// host's schema check sees what a client receives.
function plain<T>(value: T): T {
	return JSON.parse(JSON.stringify(value ?? null)) as T;
}
