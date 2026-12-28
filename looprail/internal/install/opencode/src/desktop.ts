// desktop is what the native and the embedded OpenCode Desktop parts
// share: the runs as the server part's RPC, "looprail", sends them, the
// composer pill and the titlebar item that count them, the dialog that
// starts a looprail, the run picker and the controls, and the
// notifications of a request and of a run's end. Each part gives its own
// panel; every button is an RPC call, and every change comes back as an
// rpc.looprail.* event.

import { typedValues as typed } from "./forms.ts";
import type { Looprail } from "./runs.ts";
import type { PendingRequest, RunDetail } from "./state.ts";

// The host's globals, as contract 1.22 of the Desktop plugin API gives them.
declare const Server: {
	RpcAsync(id: string, method: string, input: unknown): Promise<unknown>;
	OnEvent(name: string, listener: (payload: unknown) => void): () => void;
};
declare const App: { SetBadge(text: string): void };
declare const Notifications: { Show(options: { title: string; body: string; onClick?: () => void }): void };
declare const ui: Record<string, ((props: Record<string, unknown>, ...children: unknown[]) => unknown) | undefined>;

export type DesktopCtx = {
	AddPanel(panel: { id: string; title: string; icon?: string; render: () => unknown; onClose?: () => void }): { open(): void; refresh(): void };
	AddComposerPill(pill: { id: string; render: () => unknown; onClick: () => void }): { refresh(): void };
	AddTitlebarItem(item: { id: string; render: () => unknown; onClick: () => void }): { refresh(): void };
	AddDialog(dialog: { id: string; title: string; render: (close: () => void) => unknown }): { open(): void; refresh(): void };
};

export type PanelOptions = {
	id: string;
	render: () => unknown;
	onClose?: () => void;
	// selected hears the selection move to another run.
	selected?: () => void;
	// opened hears a person open the panel from a request's notification.
	opened?: (runId: string) => void;
	// closed hears a request close.
	closed?: (requestId: string) => void;
};

const RPC = "looprail";

// el is the host's element name, or null where the host has none.
export const el = (name: string, props: Record<string, unknown>, ...children: unknown[]) => ui[name]?.(props, ...children) ?? null;

export class Desktop {
	readonly runs = new Map<string, RunDetail>();
	error = "";
	private chosen = "";
	private looprails: Looprail[] = [];
	private starting: Looprail | undefined;
	private readonly values: Record<string, string> = {};
	private readonly panel: { open(): void; refresh(): void };
	private readonly pill: { refresh(): void };
	private readonly titlebar: { refresh(): void };
	private readonly dialog: { open(): void; refresh(): void };
	private readonly opts: PanelOptions;

	constructor(ctx: DesktopCtx, opts: PanelOptions) {
		this.opts = opts;
		this.panel = ctx.AddPanel({ id: opts.id, title: "Looprail", icon: "workflow", render: opts.render, onClose: opts.onClose });
		this.pill = ctx.AddComposerPill({ id: "looprail-pill", render: () => el("text", {}, this.statusText()), onClick: () => this.panel.open() });
		this.titlebar = ctx.AddTitlebarItem({
			id: "looprail-titlebar",
			render: () => el("badge", { tone: this.waiting().length > 0 ? "warning" : "neutral" }, this.statusText()),
			onClick: () => this.panel.open(),
		});
		this.dialog = ctx.AddDialog({ id: "looprail-start", title: "Start a looprail", render: (close) => this.renderStart(close) });

		Server.OnEvent("rpc.looprail.run.updated", (p) => this.upsert((p as { run: RunDetail }).run));
		Server.OnEvent("rpc.looprail.request.opened", (p) => {
			const { runId, request } = p as { runId: string; request: PendingRequest };
			Notifications.Show({
				title: `Looprail ${runId} waits on you`,
				body: request.ask,
				onClick: () => {
					this.select(runId);
					opts.opened?.(runId);
					this.panel.open();
				},
			});
			this.refresh();
		});
		Server.OnEvent("rpc.looprail.request.closed", (p) => {
			opts.closed?.((p as { requestId: string }).requestId);
			this.refresh();
		});
		Server.OnEvent("rpc.looprail.run.ended", (p) => {
			const { runId, state, summary } = p as { runId: string; state: string; summary: string };
			Notifications.Show({
				title: `Looprail ${runId} ${state}`,
				body: summary,
				onClick: () => {
					this.select(runId);
					this.panel.open();
				},
			});
			this.refresh();
		});

		void (async () => {
			const list = await this.call<{ runs: { id: string }[] }>("listRuns", {});
			for (const r of list?.runs ?? []) {
				const out = await this.call<{ run: RunDetail }>("getRun", { runId: r.id });
				if (out) this.runs.set(out.run.id, out.run);
			}
			this.refresh();
		})();
	}

	async call<T>(method: string, input: unknown): Promise<T | undefined> {
		try {
			this.error = "";
			return (await Server.RpcAsync(RPC, method, input)) as T;
		} catch (e) {
			this.error = e instanceof Error ? e.message : String(e);
			this.refresh();
			return undefined;
		}
	}

	live(): RunDetail[] {
		return [...this.runs.values()].filter((r) => r.exit === undefined);
	}

	waiting(): RunDetail[] {
		return this.live().filter((r) => r.pending.length > 0);
	}

	current(): RunDetail | undefined {
		return this.runs.get(this.chosen) ?? this.live()[0] ?? [...this.runs.values()][0];
	}

	refresh(): void {
		this.panel.refresh();
		this.pill.refresh();
		this.titlebar.refresh();
		this.dialog.refresh();
		const n = this.waiting().length;
		App.SetBadge(n > 0 ? String(n) : "");
	}

	select(id: string): void {
		const moved = id !== this.current()?.id;
		this.chosen = id;
		if (moved) this.opts.selected?.();
		this.refresh();
	}

	upsert(run: RunDetail): void {
		// A run the plugin started goes by its folder's name once it has one.
		if (run.previousId) {
			this.runs.delete(run.previousId);
			if (this.chosen === run.previousId) this.chosen = run.id;
		}
		this.runs.set(run.id, run);
		this.refresh();
	}

	async control(action: "pause" | "resume" | "kill"): Promise<void> {
		const run = this.current();
		if (!run) return;
		const out = await this.call<{ run: RunDetail }>("controlRun", { runId: run.id, control: action });
		if (out) this.upsert(out.run);
	}

	// A paused live run resumes through its controls; a stopped one from
	// its checkpoint.
	async resume(): Promise<void> {
		const run = this.current();
		if (!run) return;
		if (run.exit === undefined && run.controls) return this.control("resume");
		const out = await this.call<{ run: RunDetail }>("resumeRun", { runId: run.id });
		if (out) this.upsert(out.run);
	}

	// picker picks the run the panel shows.
	picker(): unknown {
		return el("select", {
			value: this.current()?.id ?? "",
			options: [...this.runs.values()].map((r) => ({ value: r.id, label: `${r.id} (${r.state})` })),
			onChange: (v: string) => this.select(v),
		});
	}

	// controls is the Pause, Resume, Kill and Start buttons of the current
	// run.
	controls(): unknown[] {
		const run = this.current();
		return [
			el("button", { label: "Pause", disabled: !run?.controls || run.state === "paused", onClick: () => this.control("pause") }),
			el("button", { label: "Resume", disabled: !run || (run.controls && run.state !== "paused" && run.exit === undefined), onClick: () => this.resume() }),
			el("button", { label: "Kill", tone: "danger", disabled: !run?.controls, onClick: () => this.control("kill") }),
			el("button", { label: "Start", onClick: () => this.openStart() }),
		];
	}

	problem(): unknown {
		return this.error ? el("text", { tone: "danger" }, this.error) : null;
	}

	private statusText(): string {
		const n = this.live().length;
		if (n === 0) return "lr: idle";
		const w = this.waiting().length;
		return `lr: ${n} running${w > 0 ? ` · ${w} needs input` : ""}`;
	}

	private async openStart(): Promise<void> {
		const out = await this.call<{ looprails: Looprail[] }>("listLooprails", {});
		this.looprails = out?.looprails ?? [];
		this.starting = this.looprails[0];
		this.dialog.open();
	}

	private renderStart(close: () => void): unknown {
		const { values, starting } = this;
		return el(
			"column",
			{},
			el("select", {
				value: starting?.file ?? "",
				options: this.looprails.map((l) => ({ value: l.file, label: `${l.name} (${l.scope})` })),
				onChange: (file: string) => {
					this.starting = this.looprails.find((l) => l.file === file);
					this.refresh();
				},
			}),
			starting?.description ? el("text", {}, starting.description) : null,
			...(starting?.inputs ?? []).map((i) =>
				el("field", {
					label: i.name,
					description: i.description,
					placeholder: i.default === undefined ? "" : JSON.stringify(i.default),
					value: values[i.name] ?? "",
					onChange: (v: string) => {
						values[i.name] = v;
					},
				}),
			),
			el("button", {
				label: "Start",
				tone: "primary",
				disabled: !starting,
				onClick: async () => {
					if (!starting) return;
					const out = await this.call<{ run: RunDetail }>("startRun", { file: starting.file, inputs: typed(values) });
					if (!out) return;
					this.upsert(out.run);
					for (const k of Object.keys(values)) delete values[k];
					close();
					this.select(out.run.id);
					this.panel.open();
				},
			}),
		);
	}
}
