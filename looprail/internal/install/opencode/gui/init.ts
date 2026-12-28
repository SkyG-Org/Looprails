// The OpenCode Desktop part of looprail's plugin: a panel of the live runs,
// a composer pill and a titlebar item that count them, and a dialog that
// starts a looprail. It holds no run state of its own beyond what the
// server part's RPC, "looprail", sends: every button is an RPC call, and
// every change comes back as an rpc.looprail.* event. plugin.toml declares
// only the server-rpc capability, so this works against a remote server.

// The host's globals, as contract 1.22 of the Desktop plugin API gives them.
declare const Server: {
	RpcAsync(id: string, method: string, input: unknown): Promise<unknown>;
	OnEvent(name: string, listener: (payload: unknown) => void): () => void;
};
declare const App: { SetBadge(text: string): void };
declare const Notifications: { Show(options: { title: string; body: string; onClick?: () => void }): void };
declare const ui: Record<string, (props: Record<string, unknown>, ...children: unknown[]) => unknown>;

type Ctx = {
	AddPanel(panel: { id: string; title: string; icon?: string; render: () => unknown }): { open(): void; refresh(): void };
	AddComposerPill(pill: { id: string; render: () => unknown; onClick: () => void }): { refresh(): void };
	AddTitlebarItem(item: { id: string; render: () => unknown; onClick: () => void }): { refresh(): void };
	AddDialog(dialog: { id: string; title: string; render: (close: () => void) => unknown }): { open(): void; refresh(): void };
};

type Step = { name: string; kind: string; status: string; model?: string; tokensIn?: number; tokensOut?: number; durationMs?: number; note?: string; error?: string };
type Request = {
	id: string;
	kind: string;
	step?: string;
	ask: string;
	questionKind?: string;
	choices?: string[];
	options?: { id: string; label?: string }[];
	schema?: { properties?: Record<string, { title?: string; description?: string; default?: unknown }> };
	links?: string[];
	actions?: string[];
	fields?: { name: string; description?: string; default?: unknown }[];
};
type Run = { id: string; previousId?: string; looprail: string; title?: string; state: string; controls: boolean; steps: Step[]; pending: Request[]; exit?: number; summary?: string };
type Looprail = { name: string; file: string; scope: string; description?: string; inputs?: { name: string; description?: string; default?: unknown }[] };

const RPC = "looprail";
const STATUS_ICON: Record<string, string> = { passed: "✓", running: "●", failed: "✗", pending: "○", skipped: "–", limited: "◌" };

export function init(ctx: Ctx): void {
	const runs = new Map<string, Run>();
	let selected = "";
	let tab = "Steps";
	let logs: string[] = [];
	let looprails: Looprail[] = [];
	let starting: Looprail | undefined;
	const answers = new Map<string, Record<string, string>>();
	let error = "";

	const call = async <T>(method: string, input: unknown): Promise<T | undefined> => {
		try {
			error = "";
			return (await Server.RpcAsync(RPC, method, input)) as T;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			refresh();
			return undefined;
		}
	};
	const live = () => [...runs.values()].filter((r) => r.exit === undefined);
	const waiting = () => live().filter((r) => r.pending.length > 0);
	const current = () => runs.get(selected) ?? live()[0] ?? [...runs.values()][0];

	const panel = ctx.AddPanel({ id: "looprail-panel", title: "Looprail", icon: "workflow", render: () => renderPanel() });
	const pill = ctx.AddComposerPill({ id: "looprail-pill", render: () => ui.text({}, statusText()), onClick: () => panel.open() });
	const titlebar = ctx.AddTitlebarItem({ id: "looprail-titlebar", render: () => ui.badge({ tone: waiting().length > 0 ? "warning" : "neutral" }, statusText()), onClick: () => panel.open() });
	const dialog = ctx.AddDialog({ id: "looprail-start", title: "Start a looprail", render: (close) => renderStart(close) });

	function refresh(): void {
		panel.refresh();
		pill.refresh();
		titlebar.refresh();
		dialog.refresh();
		const n = waiting().length;
		App.SetBadge(n > 0 ? String(n) : "");
	}

	function statusText(): string {
		const n = live().length;
		if (n === 0) return "lr: idle";
		const w = waiting().length;
		return `lr: ${n} running${w > 0 ? ` · ${w} needs input` : ""}`;
	}

	function renderPanel(): unknown {
		const run = current();
		const toolbar = ui.row(
			{},
			ui.select({ value: run?.id ?? "", options: [...runs.values()].map((r) => ({ value: r.id, label: `${r.id} (${r.state})` })), onChange: (v: string) => select(v) }),
			run ? ui.badge({ tone: run.pending.length > 0 ? "warning" : run.state === "failed" ? "danger" : "neutral" }, run.state) : null,
			ui.button({ label: "Pause", disabled: !run?.controls || run.state === "paused", onClick: () => control("pause") }),
			ui.button({ label: "Resume", disabled: !run || (run.controls && run.state !== "paused" && run.exit === undefined), onClick: () => resume() }),
			ui.button({ label: "Kill", tone: "danger", disabled: !run?.controls, onClick: () => control("kill") }),
			ui.button({ label: "Start", onClick: () => openStart() }),
		);
		if (!run) return ui.column({}, toolbar, error ? ui.text({ tone: "danger" }, error) : null, ui.text({}, "No looprail runs in this project. Start one."));
		const passed = run.steps.filter((s) => s.status === "passed").length;
		const tabs: Record<string, () => unknown> = {
			Steps: () =>
				ui.table({
					columns: ["", "Step", "Kind", "Time", "Tokens", "Note"],
					rows: run.steps.map((s) => [STATUS_ICON[s.status] ?? "?", s.name, s.kind, duration(s.durationMs), tokens((s.tokensIn ?? 0) + (s.tokensOut ?? 0)), s.error ?? s.note ?? s.status]),
					onRowClick: (i: number) => showLogs(run.steps[i]?.name),
				}),
			Requests: () => ui.column({}, ...(run.pending.length === 0 ? [ui.text({}, "Nothing waits on you.")] : run.pending.map((r) => renderRequest(run, r)))),
			Logs: () => ui.code({}, logs.join("\n") || "Pick a step to see its log."),
			Operator: () => renderOperator(run),
		};
		return ui.column(
			{},
			toolbar,
			error ? ui.text({ tone: "danger" }, error) : null,
			ui.text({ weight: "bold" }, `${run.looprail}${run.title ? ` · ${run.title}` : ""}`),
			ui.progressBar({ value: run.steps.length ? passed / run.steps.length : 0, label: `${passed}/${run.steps.length}` }),
			ui.tabs({ tabs: Object.keys(tabs).map((t) => (t === "Requests" && run.pending.length ? `${t} (${run.pending.length})` : t)), value: tab, onChange: (t: string) => { tab = t.replace(/ \(\d+\)$/, ""); refresh(); } }),
			tabs[tab]?.() ?? null,
		);
	}

	// renderRequest is the answer form of a request, each kind with the
	// reply it takes: a choice by its action, a typed question by its
	// values, a checkpoint by continue, a migrate by update, a sign-in by
	// its action or the address the browser ended on.
	function renderRequest(run: Run, r: Request): unknown {
		const values = answers.get(r.id) ?? {};
		answers.set(r.id, values);
		const submit = (payload: Record<string, unknown>) => answer(run.id, r.id, payload);
		const field = (name: string, label = name, description?: string, def?: unknown) =>
			ui.field({ label, description, placeholder: def === undefined ? "" : String(def), value: values[name] ?? "", onChange: (v: string) => { values[name] = v; } });
		const button = (label: string, payload: Record<string, unknown>, tone?: string) => ui.button({ label, tone, onClick: () => submit(payload) });
		let body: unknown[];
		switch (r.kind) {
			case "checkpoint":
			case "proceed":
				body = [button("Continue", { continue: true }, "primary"), button("Start over", { continue: false })];
				break;
			case "migrate":
				body = [button("Update the files", { update: true }, "primary"), button("Cancel the run", { update: false })];
				break;
			case "authorize":
				body = [
					...(r.links ?? []).map((l) => ui.link({ href: l }, l)),
					...(r.actions ?? ["retry", "cancel"]).filter((a) => a !== "paste").map((a) => button(a, { action: a })),
					field("url", "Address the browser ended on"),
					ui.button({ label: "Paste", onClick: () => submit({ action: "paste", url: values.url ?? "" }) }),
				];
				break;
			case "question":
				switch (r.questionKind) {
					case "confirm":
						body = [button("Yes", { values: true }, "primary"), button("No", { values: false })];
						break;
					case "choice":
						body = (r.options ?? []).map((o) => button(o.label ?? o.id, { values: o.id }));
						break;
					case "form": {
						const props = Object.entries(r.schema?.properties ?? {});
						body = [...props.map(([k, p]) => field(k, p.title ?? k, p.description, p.default)), ui.button({ label: "Answer", tone: "primary", onClick: () => submit({ values: typed(values) }) })];
						break;
					}
					case "multi_choice":
					case "text":
						// The server reads the line as the kind wants: ids by comma.
						body = [field("text", r.questionKind === "multi_choice" ? `Ids of ${(r.options ?? []).map((o) => o.id).join(", ")}` : "Answer"), ui.button({ label: "Answer", tone: "primary", onClick: () => submit({ text: values.text ?? "" }) })];
						break;
					default:
						body = r.choices?.length
							? [...r.choices.map((c) => button(c, values.text ? { action: c, text: values.text } : { action: c })), field("text", "Note")]
							: [field("text", "Answer"), ui.button({ label: "Answer", tone: "primary", onClick: () => submit({ text: values.text ?? "" }) })];
				}
				break;
			default:
				body = [
					...(r.fields ?? []).map((f) => field(f.name, f.name, f.description, f.default)),
					ui.button({ label: r.kind === "confirm" ? "Start" : "Answer", tone: "primary", onClick: () => submit({ inputs: typed(values) }) }),
				];
		}
		return ui.card({ title: `${r.kind}${r.step ? ` · ${r.step}` : ""} (${r.id})` }, ui.text({}, r.ask), ...body);
	}

	function renderOperator(run: Run): unknown {
		const q = answers.get(`operator:${run.id}`) ?? {};
		answers.set(`operator:${run.id}`, q);
		return ui.column(
			{},
			ui.field({ label: "Ask the operator", value: q.question ?? "", onChange: (v: string) => { q.question = v; } }),
			ui.button({ label: "Ask", onClick: async () => {
				const out = await call<{ answer: string }>("askOperator", { runId: run.id, question: q.question ?? "" });
				if (out) { q.answer = out.answer; refresh(); }
			} }),
			q.answer ? ui.code({}, q.answer) : null,
		);
	}

	function renderStart(close: () => void): unknown {
		const values = answers.get("start") ?? {};
		answers.set("start", values);
		return ui.column(
			{},
			ui.select({ value: starting?.file ?? "", options: looprails.map((l) => ({ value: l.file, label: `${l.name} (${l.scope})` })), onChange: (file: string) => { starting = looprails.find((l) => l.file === file); refresh(); } }),
			starting?.description ? ui.text({}, starting.description) : null,
			...(starting?.inputs ?? []).map((i) => ui.field({ label: i.name, description: i.description, placeholder: i.default === undefined ? "" : JSON.stringify(i.default), value: values[i.name] ?? "", onChange: (v: string) => { values[i.name] = v; } })),
			ui.button({ label: "Start", tone: "primary", disabled: !starting, onClick: async () => {
				if (!starting) return;
				const out = await call<{ run: Run }>("startRun", { file: starting.file, inputs: typed(values) });
				if (out) { upsert(out.run); selected = out.run.id; answers.delete("start"); close(); panel.open(); }
			} }),
		);
	}

	function select(id: string): void {
		selected = id;
		logs = [];
		refresh();
	}

	async function control(action: "pause" | "resume" | "kill"): Promise<void> {
		const run = current();
		if (!run) return;
		const out = await call<{ run: Run }>("controlRun", { runId: run.id, control: action });
		if (out) upsert(out.run);
	}

	// A paused live run resumes through its controls; a stopped one from
	// its checkpoint.
	async function resume(): Promise<void> {
		const run = current();
		if (!run) return;
		if (run.exit === undefined && run.controls) return control("resume");
		const out = await call<{ run: Run }>("resumeRun", { runId: run.id });
		if (out) upsert(out.run);
	}

	async function answer(runId: string, requestId: string, payload: Record<string, unknown>): Promise<void> {
		const out = await call<{ run: Run }>("answerRequest", { runId, requestId, payload });
		if (out) { answers.delete(requestId); upsert(out.run); }
	}

	async function showLogs(step: string | undefined): Promise<void> {
		const run = current();
		if (!run || !step) return;
		const out = await call<{ lines: string[] }>("getStepLogs", { runId: run.id, step, tail: 200 });
		logs = out?.lines ?? [];
		tab = "Logs";
		refresh();
	}

	async function openStart(): Promise<void> {
		const out = await call<{ looprails: Looprail[] }>("listLooprails", {});
		looprails = out?.looprails ?? [];
		starting = looprails[0];
		dialog.open();
	}

	function upsert(run: Run): void {
		// A run the plugin started goes by its folder's name once it has one.
		if (run.previousId) {
			runs.delete(run.previousId);
			if (selected === run.previousId) selected = run.id;
		}
		runs.set(run.id, run);
		refresh();
	}

	Server.OnEvent("rpc.looprail.run.updated", (p) => upsert((p as { run: Run }).run));
	Server.OnEvent("rpc.looprail.request.opened", (p) => {
		const { runId, request } = p as { runId: string; request: Request };
		Notifications.Show({ title: `Looprail ${runId} waits on you`, body: request.ask, onClick: () => { select(runId); tab = "Requests"; panel.open(); } });
		refresh();
	});
	Server.OnEvent("rpc.looprail.request.closed", (p) => {
		answers.delete((p as { requestId: string }).requestId);
		refresh();
	});
	Server.OnEvent("rpc.looprail.run.ended", (p) => {
		const { runId, state, summary } = p as { runId: string; state: string; summary: string };
		Notifications.Show({ title: `Looprail ${runId} ${state}`, body: summary, onClick: () => { select(runId); panel.open(); } });
		refresh();
	});

	void (async () => {
		const list = await call<{ runs: { id: string }[] }>("listRuns", {});
		for (const r of list?.runs ?? []) {
			const out = await call<{ run: Run }>("getRun", { runId: r.id });
			if (out) runs.set(out.run.id, out.run);
		}
		refresh();
	})();
}

// typed reads each field as JSON when it parses, as a number or a list,
// and as the text it is otherwise; empty fields are left out, so their
// defaults hold.
function typed(values: Record<string, string>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(values)) {
		if (v === "") continue;
		try {
			out[k] = JSON.parse(v);
		} catch {
			out[k] = v;
		}
	}
	return out;
}

function duration(ms: number | undefined): string {
	if (ms === undefined || ms < 0) return "-";
	const s = Math.round(ms / 1000);
	return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
}

function tokens(n: number): string {
	return n <= 0 ? "-" : n < 1000 ? String(n) : `${(n / 1000).toFixed(1)}k`;
}
