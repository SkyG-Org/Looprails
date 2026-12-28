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
//
// setupLooprail is all of it, and takes the panel to draw in place of its
// own: src/tui-embedded.tsx gives one that shows looprail runs status.

import { Plugin } from "@opencode/plugin/tui";
import { createSignal, For, Show } from "solid-js";
import { type FormField, formFields, formId, formTitle, payloadOf } from "./forms.ts";
import { LooprailRpc } from "./rpc.ts";
import { duration, footerText, isLive, type PendingRequest, type RunDetail, type RunSummary, tokensOf, tokenText } from "./state.ts";
import { type Call, calls } from "./views.ts";

export const PANEL = "looprail.panel";

const ICON: Record<string, string> = { passed: "✓", running: "●", failed: "✗", pending: "○", skipped: "–", limited: "◌", waiting: "◷" };

type Data = Record<string, unknown>;
// dataOf is an event's payload, whichever way the host hands it over.
export const dataOf = (e: unknown): Data => {
	const o = (e ?? {}) as Data;
	return ((o.data as Data | undefined) ?? (o.properties as Data | undefined) ?? o) as Data;
};

type SelectOption = { title: string; value: string; description?: string; category?: string; footer?: string };
type Command = { id?: string; bind?: string; title: string; description?: string; group?: string; palette?: boolean; slash?: { name: string }; run: () => unknown };
// HostKey is a key press as the host's keymap reports it.
export type HostKey = { name?: string; ctrl?: boolean; meta?: boolean; shift?: boolean; option?: boolean; sequence?: string; raw?: string };

// TuiContext is the part of OpenCode's TUI plugin context the plugin uses,
// as OpenCode 2.4 gives it. A layer with a target holds while that
// renderable has the focus, and hands unhandled each key none of its
// commands bound; it says whether it took the key.
export type TuiContext = {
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
	keymap: { layer(fn: () => { mode?: string; target?: unknown; commands: Command[]; unhandled?: (key: HostKey) => boolean }): unknown };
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

// PanelApi is what setupLooprail gives the panel that takes its own place.
export type PanelApi = {
	ctx: TuiContext;
	rpc: ReturnType<TuiContext["client"]["rpc"]>;
	// call is for what the person does, and shows a failure; quiet is for
	// what the panel does on its own, and shows none.
	call: Call;
	quiet: Call;
	runs(): RunDetail[];
	current(): RunDetail | undefined;
	// next selects the run after the current one.
	next(): void;
};

export type PanelView = (props: { api: PanelApi; toggleFullscreen?: () => void }) => unknown;

export default Plugin.define({
	id: "looprail",
	setup: (ctx: TuiContext) => setupLooprail(ctx),
});

export function setupLooprail(ctx: TuiContext, View?: PanelView): void {
	const at = typeof ctx.location?.directory === "string" ? { location: { directory: ctx.location.directory } } : undefined;
	const rpc = ctx.client.rpc(LooprailRpc);
	// call shows each failure in a toast; quiet, for what a panel does on
	// its own, shows none.
	const { call, quiet } = calls(
		(method, input) => rpc[method](input, at),
		(message) => ctx.ui.toast.show({ title: "Looprail", message, variant: "error" }),
	);

	const [runs, setRuns] = createSignal<RunDetail[]>([]);
	const [selected, setSelected] = createSignal("");
	const [logs, setLogs] = createSignal<string[]>([]);
	// A run the plugin started goes by its folder's name once it has one:
	// the entry under its earlier id goes.
	const upsert = (run: RunDetail) => {
		if (run.previousId && selected() === run.previousId) setSelected(run.id);
		if (run.previousId) for (const f of forms.values()) if (f.runId === run.previousId) f.runId = run.id;
		setRuns((all) => [...all.filter((r) => r.id !== run.id && r.id !== run.previousId), run].sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? "")));
		// Each request of a session's run gets its form, also one that
		// waited before this TUI connected or before the run's session
		// was known.
		for (const request of run.pending) openForm(run, request);
	};
	const current = () => runs().find((r) => r.id === selected()) ?? runs().find(isLive) ?? runs()[0];
	const sessionNow = (): string | undefined => {
		const route = ctx.ui.router.current();
		return route?.type === "session" ? route.sessionID : undefined;
	};

	// forms is the session form this TUI made for each request, by the
	// form's id. The id is the request's, so the server part, on a host
	// that gives it forms, or another TUI that made the form first keeps
	// it: this one's create fails and it lets go.
	const forms = new Map<string, { sessionID: string; runId: string; request: PendingRequest }>();
	// tried is every form id this TUI asked for, made or refused, so a
	// form another made is not asked for again on each update.
	const tried = new Set<string>();
	const openForm = (run: RunDetail, request: PendingRequest) => {
		const sessionID = run.sessionId;
		const id = formId(run.id, request.id);
		if (!sessionID || tried.has(id)) return;
		tried.add(id);
		forms.set(id, { sessionID, runId: run.id, request });
		Promise.resolve(
			ctx.client.session.form.create({ sessionID, id, title: formTitle(run.id, request), metadata: { looprail: run.id, request: request.id }, fields: formFields(request) }),
		).catch(() => forms.delete(id));
	};
	const closeForm = (runId: string, requestId: string) => {
		for (const [id, f] of forms) {
			if (f.runId !== runId || f.request.id !== requestId) continue;
			forms.delete(id);
			Promise.resolve(ctx.client.session.form.cancel({ sessionID: f.sessionID, formID: id, message: "Answered in the Looprail panel or another front end." })).catch(() => {});
		}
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
			} else if (f.options?.length && f.type !== "multiselect") {
				const v = await ctx.ui.dialog.select({ title: f.title ?? f.key, options: f.options.map((o) => ({ title: o.label, value: o.value, description: o.description })), search: true });
				if (v === undefined) return;
				values[f.key] = v;
			} else {
				const listed = f.type === "multiselect" ? `, from ${f.options?.map((o) => o.value).join(", ")}, separated by commas` : "";
				const v = await ctx.ui.dialog.prompt({ title: f.title ?? f.key, description: `${f.description ?? ""}${listed}`, value: f.default === undefined ? "" : String(f.default) });
				if (v === undefined) return;
				if (v === "" && !f.required) continue;
				values[f.key] = valueOf(f, v);
			}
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

	const next = () => {
		const all = runs();
		const i = all.findIndex((r) => r.id === current()?.id);
		const n = all[(i + 1) % Math.max(1, all.length)];
		if (n) setSelected(n.id);
		setLogs([]);
	};
	const api: PanelApi = { ctx, rpc, call, quiet, runs, current, next };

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
				{ bind: "tab", title: "Next run", group: "Looprail", run: next },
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
				{View ? <View api={api} toggleFullscreen={input.toggleFullscreen} /> : <Panel toggleFullscreen={input.toggleFullscreen} />}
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
}

// valueOf is what a prompt's line is as the field's type: a number, or a
// list of ids for a multiselect.
function valueOf(f: FormField, line: string): unknown {
	if (f.type === "number" || f.type === "integer") return Number(line);
	if (f.type === "multiselect") {
		return line
			.split(",")
			.map((x) => x.trim())
			.filter(Boolean);
	}
	return line;
}
