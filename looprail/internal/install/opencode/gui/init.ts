// The OpenCode Desktop part of looprail's plugin: a panel of the live runs,
// its steps, requests, logs and operator, beside what src/desktop.ts gives
// both Desktop parts: the pill, the titlebar item, the start dialog, the
// controls and the notifications. It holds no run state of its own beyond
// what the server part's RPC, "looprail", sends. plugin.toml declares only
// the server-rpc capability, so this works against a remote server.

import { Desktop, type DesktopCtx } from "../src/desktop.ts";
import { typedValues as typed } from "../src/forms.ts";
import { duration, type PendingRequest, type RunDetail, tokenText as tokens } from "../src/state.ts";

declare const ui: Record<string, (props: Record<string, unknown>, ...children: unknown[]) => unknown>;

// The RPC's shapes, and the helpers that format them, are the server
// part's own, so the panel reads what the contract sends.
type Request = PendingRequest;
type Run = RunDetail;

const STATUS_ICON: Record<string, string> = { passed: "✓", running: "●", failed: "✗", pending: "○", skipped: "–", limited: "◌" };

export function init(ctx: DesktopCtx): void {
	let tab = "Steps";
	let logs: string[] = [];
	const answers = new Map<string, Record<string, string>>();

	const d = new Desktop(ctx, {
		id: "looprail-panel",
		render: () => renderPanel(),
		selected: () => {
			logs = [];
		},
		opened: () => {
			tab = "Requests";
		},
		closed: (requestId) => answers.delete(requestId),
	});

	function renderPanel(): unknown {
		const run = d.current();
		const toolbar = ui.row(
			{},
			d.picker(),
			run ? ui.badge({ tone: run.pending.length > 0 ? "warning" : run.state === "failed" ? "danger" : "neutral" }, run.state) : null,
			...d.controls(),
		);
		if (!run) return ui.column({}, toolbar, d.problem(), ui.text({}, "No looprail runs in this project. Start one."));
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
			d.problem(),
			ui.text({ weight: "bold" }, `${run.looprail}${run.title ? ` · ${run.title}` : ""}`),
			ui.progressBar({ value: run.steps.length ? passed / run.steps.length : 0, label: `${passed}/${run.steps.length}` }),
			ui.tabs({ tabs: Object.keys(tabs).map((t) => (t === "Requests" && run.pending.length ? `${t} (${run.pending.length})` : t)), value: tab, onChange: (t: string) => { tab = t.replace(/ \(\d+\)$/, ""); d.refresh(); } }),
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
						const schema = (r.schema ?? {}) as { properties?: Record<string, { title?: string; description?: string; default?: unknown }> };
						const props = Object.entries(schema.properties ?? {});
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
				const out = await d.call<{ answer: string }>("askOperator", { runId: run.id, question: q.question ?? "" });
				if (out) { q.answer = out.answer; d.refresh(); }
			} }),
			q.answer ? ui.code({}, q.answer) : null,
		);
	}

	async function answer(runId: string, requestId: string, payload: Record<string, unknown>): Promise<void> {
		const out = await d.call<{ run: Run }>("answerRequest", { runId, requestId, payload });
		if (out) { answers.delete(requestId); d.upsert(out.run); }
	}

	async function showLogs(step: string | undefined): Promise<void> {
		const run = d.current();
		if (!run || !step) return;
		const out = await d.call<{ lines: string[] }>("getStepLogs", { runId: run.id, step, tail: 200 });
		logs = out?.lines ?? [];
		tab = "Logs";
		d.refresh();
	}
}
