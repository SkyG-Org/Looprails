// The OpenCode TUI part of looprail's plugin. It holds no run of its own:
// it calls the server part's Plugin RPC, "looprail", and draws what its
// events say, so pausing, resuming, killing, starting and answering a run
// cost no LLM turn and work against a remote server too.
//
// It gives the session a panel, looprail.panel, that /looprail and ctrl+l
// toggle; a line in the prompt's and home's footers; the live runs in the
// sidebar; a banner over the composer while a run waits on a person; and,
// for a run a session started, a native session form for each request,
// cancelled once the panel or another front end answered it.

import { Plugin } from "@opencode/plugin/tui";
import { createSignal, For, Show } from "solid-js";
import { LooprailRpc } from "./rpc.ts";
import { duration, footerText, isLive, type PendingRequest, type RunDetail, type RunSummary, tokensOf, tokenText } from "./state.ts";

const PANEL = "looprail.panel";

const ICON: Record<string, string> = { passed: "✓", running: "●", failed: "✗", pending: "○", skipped: "–", limited: "◌", waiting: "◷" };

type Data = Record<string, unknown>;
// dataOf is an event's payload, whichever way the host hands it over.
const dataOf = (e: unknown): Data => {
	const o = (e ?? {}) as Data;
	return ((o.data as Data | undefined) ?? (o.properties as Data | undefined) ?? o) as Data;
};

// FormField is a field of a session form, as OpenCode's Form.Field says.
type FormField = {
	key: string;
	type: "string" | "number" | "integer" | "boolean";
	title?: string;
	description?: string;
	required?: boolean;
	default?: string | number | boolean;
	options?: { value: string; label: string }[];
};

// formFields is the session form a request asks with, or none for one a
// form cannot answer, such as a sign-in.
export function formFields(r: PendingRequest): FormField[] {
	switch (r.kind) {
		case "question":
			return [
				{
					key: "text",
					type: "string",
					title: r.ask,
					required: true,
					options: (r.choices ?? r.options?.map((o) => o.id))?.map((c) => {
						const o = r.options?.find((x) => x.id === c);
						return { value: c, label: o?.label ?? c };
					}),
				},
			];
		case "inputs":
		case "confirm":
			return (r.fields ?? []).map((f) => {
				const t = String(f.schema?.type ?? "string");
				const type = t === "integer" || t === "number" || t === "boolean" ? t : "string";
				const def = f.default;
				return {
					key: f.name,
					type,
					title: f.name,
					description: f.description,
					required: def === undefined,
					default: typeof def === "string" || typeof def === "number" || typeof def === "boolean" ? def : def === undefined ? undefined : JSON.stringify(def),
				} satisfies FormField;
			});
		case "checkpoint":
		case "proceed":
		case "migrate":
			return [{ key: "continue", type: "boolean", title: r.ask, required: true, default: true }];
		default:
			return [];
	}
}

// payloadOf is the answer a form, or the panel's prompts, gave, as the
// answerRequest payload of the request.
export function payloadOf(r: PendingRequest, answer: Data): Data {
	switch (r.kind) {
		case "question":
			return { text: String(answer.text ?? "") };
		case "inputs":
			return { inputs: answer };
		case "confirm":
			return { confirm: { start: true, inputs: answer } };
		default:
			return { continue: answer.continue !== false };
	}
}

type SelectOption = { title: string; value: string; description?: string; category?: string; footer?: string };
type Command = { id?: string; bind?: string; title: string; description?: string; group?: string; palette?: boolean; slash?: { name: string }; run: () => unknown };

// TuiContext is the part of OpenCode's TUI plugin context the plugin uses,
// as OpenCode 2.4 gives it.
type TuiContext = {
	location?: { directory?: string };
	client: {
		rpc(contract: unknown): Record<string, (input: unknown, opts?: unknown) => Promise<unknown>> & {
			events: { on(name: string, handler: (event: unknown) => void): () => void };
		};
		session: {
			form: {
				create(input: { sessionID: string; id: string; title: string; metadata?: Record<string, unknown>; fields: FormField[] }): Promise<unknown>;
				cancel(input: { sessionID: string; formID: string; message?: string }): Promise<unknown>;
			};
		};
	};
	data: { on(event: string, handler: (event: unknown) => void): unknown };
	attention: { notify(input: { title?: string; message: string; notification?: false | { when: "blurred" | "focused" | "always" } }): Promise<unknown> };
	keymap: { layer(fn: () => { mode?: string; commands: Command[] }): unknown };
	ui: {
		toast: { show(input: { title?: string; message: string; variant?: "info" | "success" | "warning" | "error" }): void };
		dialog: {
			confirm(input: { title: string; message: string; label?: string }): Promise<boolean | undefined>;
			prompt(input: { title: string; description?: string; placeholder?: string; value?: string }): Promise<string | undefined>;
			select(input: {
				title: string;
				options: SelectOption[];
				search?: boolean;
				actions?: { command: string; title: string; bind?: string; onTrigger(option: SelectOption): void }[];
			}): Promise<string | undefined>;
		};
		router: { current(): { type: string; sessionID?: string } | undefined };
		panel: { open(name: string, opts?: { presentation?: "panel" | "fullscreen" }): boolean; close(): void; current(): { name: string; sessionID?: string } | undefined };
		slot(claim: { append: string; render: (input: never) => unknown }): unknown;
	};
};

// formId is the id of the session form of a request: one per request, so
// two TUIs on one server make one form.
const formId = (runId: string, requestId: string) => `frm_looprail_${`${runId}_${requestId}`.replace(/[^A-Za-z0-9_]/g, "_")}`;

export default Plugin.define({
	id: "looprail",
	setup(ctx: TuiContext) {
		const at = typeof ctx.location?.directory === "string" ? { location: { directory: ctx.location.directory } } : undefined;
		const rpc = ctx.client.rpc(LooprailRpc);
		const call = async <T,>(method: string, input: unknown): Promise<T | undefined> => {
			try {
				return (await rpc[method](input, at)) as T;
			} catch (e) {
				const err = e as { message?: string };
				ctx.ui.toast.show({ title: "Looprail", message: err?.message ?? String(e), variant: "error" });
				return undefined;
			}
		};

		const [runs, setRuns] = createSignal<RunDetail[]>([]);
		const [selected, setSelected] = createSignal("");
		const [logs, setLogs] = createSignal<string[]>([]);
		const upsert = (run: RunDetail) => setRuns((all) => [...all.filter((r) => r.id !== run.id), run].sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? "")));
		const current = () => runs().find((r) => r.id === selected()) ?? runs().find(isLive) ?? runs()[0];
		const sessionNow = (): string | undefined => {
			const route = ctx.ui.router.current();
			return route?.type === "session" ? route.sessionID : undefined;
		};

		// forms is the open session form of each request, by form id.
		const forms = new Map<string, { sessionID: string; runId: string; request: PendingRequest }>();
		const openForm = (run: RunDetail, request: PendingRequest) => {
			const sessionID = run.sessionId;
			const fields = formFields(request);
			if (!sessionID || fields.length === 0) return;
			const id = formId(run.id, request.id);
			forms.set(id, { sessionID, runId: run.id, request });
			Promise.resolve(
				ctx.client.session.form.create({ sessionID, id, title: `Looprail ${run.id}: ${request.kind}${request.step ? ` (${request.step})` : ""}`, metadata: { looprail: run.id, request: request.id }, fields }),
			).catch(() => {});
		};
		const closeForm = (runId: string, requestId: string) => {
			const id = formId(runId, requestId);
			const f = forms.get(id);
			if (!f) return;
			forms.delete(id);
			Promise.resolve(ctx.client.session.form.cancel({ sessionID: f.sessionID, formID: id, message: "Answered in the Looprail panel or another front end." })).catch(() => {});
		};
		ctx.data.on("form.replied", (e: unknown) => {
			const d = dataOf(e);
			const f = forms.get(String(d.id ?? ""));
			if (!f) return;
			forms.delete(String(d.id));
			void call("answerRequest", { runId: f.runId, requestId: f.request.id, payload: payloadOf(f.request, (d.answer ?? {}) as Data) });
		});

		rpc.events.on("run.updated", (e: unknown) => upsert(dataOf(e).run as RunDetail));
		rpc.events.on("request.opened", (e: unknown) => {
			const { runId, request } = dataOf(e) as { runId: string; request: PendingRequest };
			const run = runs().find((r) => r.id === runId);
			if (run) openForm(run, request);
			void ctx.attention.notify({ title: `Looprail ${runId}`, message: `Waits on you: ${request.ask}`, notification: { when: "blurred" } });
			ctx.ui.toast.show({ title: `Looprail ${runId}`, message: `Waits on you (${request.id}): ${request.ask}`, variant: "warning" });
		});
		rpc.events.on("request.closed", (e: unknown) => {
			const { runId, requestId } = dataOf(e) as { runId: string; requestId: string };
			closeForm(runId, requestId);
		});
		rpc.events.on("run.ended", (e: unknown) => {
			const { runId, state, summary } = dataOf(e) as { runId: string; state: string; summary: string };
			void ctx.attention.notify({ title: `Looprail ${runId} ${state}`, message: summary, notification: { when: "blurred" } });
			ctx.ui.toast.show({ title: `Looprail ${runId} ${state}`, message: summary, variant: state === "passed" ? "success" : "error" });
		});

		void (async () => {
			const list = await call<{ runs: RunSummary[] }>("listRuns", {});
			for (const r of list?.runs ?? []) {
				const got = await call<{ run: RunDetail }>("getRun", { runId: r.id });
				if (got) upsert(got.run);
			}
		})();

		const act = async (method: string, input: Data) => {
			const out = await call<{ run: RunDetail }>(method, input);
			if (out) upsert(out.run);
		};
		const control = (c: "pause" | "resume" | "kill") => {
			const run = current();
			if (!run) return;
			if (c === "resume" && (!isLive(run) || !run.controls)) return act("resumeRun", { runId: run.id });
			return act("controlRun", { runId: run.id, control: c });
		};
		const kill = async () => {
			const run = current();
			if (!run) return;
			if (await ctx.ui.dialog.confirm({ title: `Kill ${run.id}?`, message: "The run stops at once; its checkpoint stays.", label: "Kill" })) await control("kill");
		};

		// answer asks the person for the run's first request, as its kind
		// takes it, and sends the answer.
		const answer = async () => {
			const run = current();
			const request = run?.pending[0];
			if (!run || !request) {
				ctx.ui.toast.show({ message: "Nothing waits on you.", variant: "info" });
				return;
			}
			const values: Data = {};
			for (const f of formFields(request)) {
				if (f.type === "boolean") {
					const yes = await ctx.ui.dialog.confirm({ title: run.id, message: f.title ?? f.key });
					if (yes === undefined) return;
					values[f.key] = yes;
				} else if (f.options?.length) {
					const v = await ctx.ui.dialog.select({ title: f.title ?? f.key, options: f.options.map((o) => ({ title: o.label, value: o.value })), search: true });
					if (v === undefined) return;
					values[f.key] = v;
				} else {
					const v = await ctx.ui.dialog.prompt({ title: f.title ?? f.key, description: f.description, value: f.default === undefined ? "" : String(f.default) });
					if (v === undefined) return;
					if (v === "" && !f.required) continue;
					values[f.key] = f.type === "number" || f.type === "integer" ? Number(v) : v;
				}
			}
			if (request.kind === "authorize") {
				ctx.ui.toast.show({ message: "Sign in from the run's web page or with looprail login.", variant: "info" });
				return;
			}
			await act("answerRequest", { runId: run.id, requestId: request.id, payload: payloadOf(request, values) });
		};

		// start picks a looprail, asks its inputs, and starts it for the
		// session open now.
		const start = async () => {
			const out = await call<{ looprails: { name: string; file: string; scope: string; description?: string; inputs?: { name: string; description?: string; default?: unknown }[] }[] }>("listLooprails", {});
			if (!out?.looprails.length) return;
			const file = await ctx.ui.dialog.select({
				title: "Start a looprail",
				search: true,
				options: out.looprails.map((l) => ({ title: l.name, value: l.file, description: l.description, category: l.scope })),
			});
			const l = out.looprails.find((x) => x.file === file);
			if (!l) return;
			const inputs: Data = {};
			for (const i of l.inputs ?? []) {
				const v = await ctx.ui.dialog.prompt({ title: `${l.name}: ${i.name}`, description: i.description, placeholder: i.default === undefined ? "" : JSON.stringify(i.default) });
				if (v === undefined) return;
				if (v === "") continue;
				try {
					inputs[i.name] = JSON.parse(v);
				} catch {
					inputs[i.name] = v;
				}
			}
			const started = await call<{ run: RunDetail }>("startRun", { file: l.file, inputs, sessionId: sessionNow() });
			if (started) {
				upsert(started.run);
				setSelected(started.run.id);
				ctx.ui.panel.open(PANEL, { presentation: "panel" });
			}
		};

		// pick lists the runs, with their controls as the picker's actions.
		const pick = async () => {
			const all = runs();
			if (all.length === 0) return start();
			const on = (fn: () => unknown) => (o: SelectOption) => {
				setSelected(o.value);
				void fn();
			};
			const id = await ctx.ui.dialog.select({
				title: "Looprail runs",
				search: true,
				options: all.map((r) => ({ title: r.id, value: r.id, description: `${r.looprail}${r.title ? ` · ${r.title}` : ""}`, category: isLive(r) ? "Live" : "Ended", footer: r.state })),
				actions: [
					{ command: "looprail.pause", title: "pause", bind: "p", onTrigger: on(() => control("pause")) },
					{ command: "looprail.resume", title: "resume", bind: "r", onTrigger: on(() => control("resume")) },
					{ command: "looprail.kill", title: "kill", bind: "k", onTrigger: on(kill) },
					{ command: "looprail.inspect", title: "inspect", bind: "i", onTrigger: on(() => ctx.ui.panel.open(PANEL, { presentation: "panel" })) },
				],
			});
			if (id !== undefined) {
				setSelected(String(id));
				ctx.ui.panel.open(PANEL, { presentation: "panel" });
			}
		};

		const toggle = () => {
			const open = ctx.ui.panel.current();
			if (open?.name === PANEL) {
				ctx.ui.panel.close();
				return;
			}
			if (!ctx.ui.panel.open(PANEL, { presentation: "panel" })) void pick();
		};

		const showLogs = async () => {
			const run = current();
			const step = run?.steps.find((s) => s.status === "running") ?? run?.steps.filter((s) => s.status !== "pending").at(-1);
			if (!run || !step) return setLogs([]);
			const out = await call<{ lines: string[] }>("getStepLogs", { runId: run.id, step: step.name, tail: 5 });
			setLogs(out?.lines.map((l) => `${step.name}: ${l}`) ?? []);
		};

		const Panel = (props: { toggleFullscreen?: () => void }) => {
			ctx.keymap.layer(() => ({
				commands: [
					{ bind: "p", title: "Pause the run", group: "Looprail", run: () => control("pause") },
					{ bind: "r", title: "Resume the run", group: "Looprail", run: () => control("resume") },
					{ bind: "k", title: "Kill the run", group: "Looprail", run: kill },
					{ bind: "a", title: "Answer what the run waits on", group: "Looprail", run: answer },
					{ bind: "s", title: "Start a looprail", group: "Looprail", run: start },
					{ bind: "l", title: "Show the step's log", group: "Looprail", run: showLogs },
					{ bind: "f", title: "Fullscreen", group: "Looprail", run: () => props.toggleFullscreen?.() },
					{
						bind: "tab",
						title: "Next run",
						group: "Looprail",
						run: () => {
							const all = runs();
							const i = all.findIndex((r) => r.id === current()?.id);
							const next = all[(i + 1) % Math.max(1, all.length)];
							if (next) setSelected(next.id);
							setLogs([]);
						},
					},
				],
			}));
			const rule = "─".repeat(72);
			const header = () => {
				const run = current();
				if (!run) return "Looprail · no runs in this project";
				const all = runs();
				const elapsed = run.startedAt ? duration(Date.now() - Date.parse(run.startedAt)) : "-";
				return `Looprail · ${run.id} (${run.state} · ${elapsed} · ${tokenText(tokensOf(run))} tok)     [${all.indexOf(run) + 1}/${all.length} Tab]`;
			};
			return (
				<box flexDirection="column" paddingLeft={1} paddingRight={1}>
					<text>{header()}</text>
					<text>{rule}</text>
					<Show when={current()} fallback={<text>[s] Start a looprail</text>}>
						{(run: () => RunDetail) => (
							<box flexDirection="column">
								<For each={run().steps}>
									{(s: RunDetail["steps"][number]) => (
										<text>
											{`${ICON[s.status] ?? "?"} ${s.name.padEnd(10)} ${s.kind.padEnd(7)} ${duration(s.durationMs ?? (s.status === "running" && s.startedAt ? Date.now() - Date.parse(s.startedAt) : undefined)).padEnd(7)} ${tokenText((s.tokensIn ?? 0) + (s.tokensOut ?? 0)).padEnd(9)} ${s.error ?? s.waiting ?? s.note ?? s.status}`}
										</text>
									)}
								</For>
								<text>{rule}</text>
								<For each={run().pending} fallback={<text>Nothing waits on you.</text>}>
									{(r: PendingRequest) => <text>{`[?] Waiting on you (${r.id}${r.step ? ` · ${r.step}` : ""}): ${r.ask}`}</text>}
								</For>
								<Show when={logs().length > 0}>
									<text>{rule}</text>
									<For each={logs()}>{(l: string) => <text>{`Log ${l}`}</text>}</For>
								</Show>
								<Show when={run().lastError}>
									<text>{`! ${run().lastError}`}</text>
								</Show>
							</box>
						)}
					</Show>
					<text>{rule}</text>
					<text>[p] Pause  [r] Resume  [k] Kill  [a] Answer  [s] Start  [l] Log  [f] Fullscreen</text>
				</box>
			);
		};

		const Commands = () => {
			ctx.keymap.layer(() => ({
				mode: "global",
				commands: [
					{ id: "looprail.panel", title: "Looprail runs", description: "Show the live looprail runs", group: "Looprail", palette: true, bind: "ctrl+l", slash: { name: "looprail" }, run: toggle },
					{ id: "looprail.runs", title: "Pick a looprail run", group: "Looprail", palette: true, run: pick },
					{ id: "looprail.start", title: "Start a looprail", group: "Looprail", palette: true, slash: { name: "looprail-start" }, run: start },
				],
			}));
			return null;
		};

		const footer = () => <text>{footerText(runs())}</text>;
		ctx.ui.slot({ append: "app", render: () => <Commands /> });
		ctx.ui.slot({
			append: "session.panel",
			render: (input: { name: string; toggleFullscreen?: () => void }) => (
				<Show when={input.name === PANEL}>
					<Panel toggleFullscreen={input.toggleFullscreen} />
				</Show>
			),
		});
		ctx.ui.slot({ append: "prompt.footer.status", render: footer });
		ctx.ui.slot({ append: "home.footer.status", render: footer });
		ctx.ui.slot({
			append: "sidebar.content",
			render: () => (
				<Show when={runs().some(isLive)}>
					<box flexDirection="column">
						<text>Looprail</text>
						<For each={runs().filter(isLive)}>
							{(r: RunDetail) => <text>{`${r.pending.length > 0 ? "?" : "●"} ${r.id} ${r.steps.filter((s) => s.status === "passed").length}/${r.steps.length}`}</text>}
						</For>
					</box>
				</Show>
			),
		});
		ctx.ui.slot({
			append: "session.composer.top",
			render: () => (
				<Show when={runs().find((r) => isLive(r) && r.pending.length > 0)}>
					{(r: () => RunDetail) => <text>{`Looprail ${r().id} waits on you: ${r().pending[0]?.ask ?? ""} (ctrl+l, then a)`}</text>}
				</Show>
			),
		});
	},
});
