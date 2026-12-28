// The OpenCode Desktop part of looprail's embedded plugin: a panel that
// embeds looprail's own front end of a run, its web page from `looprail
// runs status --web`, which the server part serves on a loopback address,
// or its terminal UI, `looprail runs status <run>`, in a terminal surface.
// A header over it picks the run and the view, and pauses, resumes, kills
// and starts runs over the server part's RPC, "looprail"; a composer pill,
// a titlebar item and notifications keep the runs' state while the panel is
// closed. Closing the panel or picking another run closes the page's
// process or the terminal, and the run goes on.

import { typedValues as typed } from "../src/forms.ts";
import type { Looprail } from "../src/runs.ts";
import type { PendingRequest, RunDetail } from "../src/state.ts";

// The host's globals, as contract 1.22 of the Desktop plugin API gives them.
declare const Server: {
	RpcAsync(id: string, method: string, input: unknown): Promise<unknown>;
	OnEvent(name: string, listener: (payload: unknown) => void): () => void;
};
declare const App: { SetBadge(text: string): void };
declare const Notifications: { Show(options: { title: string; body: string; onClick?: () => void }): void };
declare const ui: Record<string, ((props: Record<string, unknown>, ...children: unknown[]) => unknown) | undefined>;

type Ctx = {
	AddPanel(panel: { id: string; title: string; icon?: string; render: () => unknown; onClose?: () => void }): { open(): void; refresh(): void };
	AddComposerPill(pill: { id: string; render: () => unknown; onClick: () => void }): { refresh(): void };
	AddTitlebarItem(item: { id: string; render: () => unknown; onClick: () => void }): { refresh(): void };
	AddDialog(dialog: { id: string; title: string; render: (close: () => void) => unknown }): { open(): void; refresh(): void };
};

// A terminal surface hands its handle to onReady; dispose ends its process.
type TerminalHandle = { dispose(): void };

const RPC = "looprail";

const el = (name: string, props: Record<string, unknown>, ...children: unknown[]) => ui[name]?.(props, ...children) ?? null;

export function init(ctx: Ctx): void {
	const runs = new Map<string, RunDetail>();
	let selected = "";
	let mode: "Web" | "TUI" = "Web";
	// web is the page open for a run; terminal the terminal surface's.
	type Web = { runId: string; viewId?: string; url?: string; failed?: boolean };
	let web: Web | undefined;
	// command is the terminal UI's command line, as the server part runs
	// looprail: from $LOOPRAIL_COMMAND or PATH, under the project.
	let terminal: { runId: string; command?: string[]; cwd?: string; failed?: boolean; handle?: TerminalHandle } | undefined;
	let looprails: Looprail[] = [];
	let starting: Looprail | undefined;
	const values: Record<string, string> = {};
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

	const panel = ctx.AddPanel({ id: "looprail-embedded", title: "Looprail", icon: "workflow", render: () => renderPanel(), onClose: () => detach() });
	const pill = ctx.AddComposerPill({ id: "looprail-pill", render: () => el("text", {}, statusText()), onClick: () => panel.open() });
	const titlebar = ctx.AddTitlebarItem({ id: "looprail-titlebar", render: () => el("badge", { tone: waiting().length > 0 ? "warning" : "neutral" }, statusText()), onClick: () => panel.open() });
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

	// detach closes the page's process and the terminal: the run goes on.
	function detach(): void {
		if (web?.viewId) void call("closeWebView", { viewId: web.viewId });
		web = undefined;
		terminal?.handle?.dispose();
		terminal = undefined;
	}

	async function openWeb(runId: string): Promise<void> {
		const mine: Web = { runId };
		web = mine;
		const out = await call<{ url: string; viewId: string }>("openWebView", { runId });
		if (!out) {
			mine.failed = true;
			refresh();
			return;
		}
		if (web !== mine) {
			void call("closeWebView", { viewId: out.viewId });
			return;
		}
		mine.viewId = out.viewId;
		mine.url = out.url;
		refresh();
	}

	async function openTerminal(t: NonNullable<typeof terminal>): Promise<void> {
		const out = await call<{ command: string[]; cwd: string }>("tuiCommand", { runId: t.runId });
		if (terminal !== t) return;
		if (out) {
			t.command = out.command;
			t.cwd = out.cwd;
		} else t.failed = true;
		refresh();
	}

	function renderView(run: RunDetail): unknown {
		if (mode === "TUI") {
			if (terminal?.runId !== run.id) {
				detach();
				terminal = { runId: run.id };
				void openTerminal(terminal);
			}
			const t = terminal;
			if (t.failed) return el("button", { label: `Open looprail runs status ${run.id} again`, onClick: () => { detach(); refresh(); } });
			if (!t.command) return el("text", {}, `Opening looprail runs status ${run.id}…`);
			return el("terminalSurface", {
				key: `looprail-${run.id}`,
				command: t.command,
				cwd: t.cwd,
				onReady: (h: TerminalHandle) => {
					if (terminal === t) t.handle = h;
					else h.dispose();
				},
			});
		}
		if (web?.runId !== run.id) {
			detach();
			void openWeb(run.id);
		}
		if (web?.failed) return el("button", { label: `Open looprail runs status --web ${run.id} again`, onClick: () => { detach(); refresh(); } });
		if (!web?.url) return el("text", {}, `Opening looprail runs status --web ${run.id}…`);
		const surface = ui.browserSurface ? "browserSurface" : "embed";
		return el(surface, { key: web.viewId, url: web.url, src: web.url });
	}

	function renderPanel(): unknown {
		const run = current();
		const header = el(
			"row",
			{},
			el("select", { value: run?.id ?? "", options: [...runs.values()].map((r) => ({ value: r.id, label: `Run: ${r.id} (${r.state})` })), onChange: (v: string) => select(v) }),
			el("segmented", { value: mode, options: ["Web", "TUI"], onChange: (v: string) => setMode(v === "TUI" ? "TUI" : "Web") }),
			el("button", { label: "Pause", disabled: !run?.controls || run.state === "paused", onClick: () => control("pause") }),
			el("button", { label: "Resume", disabled: !run || (run.controls && run.state !== "paused" && run.exit === undefined), onClick: () => resume() }),
			el("button", { label: "Kill", tone: "danger", disabled: !run?.controls, onClick: () => control("kill") }),
			el("button", { label: "Start", onClick: () => openStart() }),
		);
		const problem = error ? el("text", { tone: "danger" }, error) : null;
		if (!run) return el("column", {}, header, problem, el("text", {}, "No looprail runs in this project. Start one."));
		return el("column", { fill: true }, header, problem, renderView(run));
	}

	function renderStart(close: () => void): unknown {
		return el(
			"column",
			{},
			el("select", {
				value: starting?.file ?? "",
				options: looprails.map((l) => ({ value: l.file, label: `${l.name} (${l.scope})` })),
				onChange: (file: string) => {
					starting = looprails.find((l) => l.file === file);
					refresh();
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
					const out = await call<{ run: RunDetail }>("startRun", { file: starting.file, inputs: typed(values) });
					if (!out) return;
					upsert(out.run);
					for (const k of Object.keys(values)) delete values[k];
					close();
					select(out.run.id);
					panel.open();
				},
			}),
		);
	}

	function select(id: string): void {
		if (id === current()?.id) return;
		detach();
		selected = id;
		refresh();
	}

	function setMode(next: "Web" | "TUI"): void {
		if (next === mode) return;
		detach();
		mode = next;
		refresh();
	}

	async function control(action: "pause" | "resume" | "kill"): Promise<void> {
		const run = current();
		if (!run) return;
		const out = await call<{ run: RunDetail }>("controlRun", { runId: run.id, control: action });
		if (out) upsert(out.run);
	}

	// A paused live run resumes through its controls; a stopped one from
	// its checkpoint.
	async function resume(): Promise<void> {
		const run = current();
		if (!run) return;
		if (run.exit === undefined && run.controls) return control("resume");
		const out = await call<{ run: RunDetail }>("resumeRun", { runId: run.id });
		if (out) upsert(out.run);
	}

	async function openStart(): Promise<void> {
		const out = await call<{ looprails: Looprail[] }>("listLooprails", {});
		looprails = out?.looprails ?? [];
		starting = looprails[0];
		dialog.open();
	}

	function upsert(run: RunDetail): void {
		// A run the plugin started goes by its folder's name once it has one.
		if (run.previousId) {
			runs.delete(run.previousId);
			if (selected === run.previousId) selected = run.id;
		}
		runs.set(run.id, run);
		refresh();
	}

	Server.OnEvent("rpc.looprail.run.updated", (p) => upsert((p as { run: RunDetail }).run));
	Server.OnEvent("rpc.looprail.request.opened", (p) => {
		const { runId, request } = p as { runId: string; request: PendingRequest };
		Notifications.Show({
			title: `Looprail ${runId} waits on you`,
			body: request.ask,
			onClick: () => {
				select(runId);
				panel.open();
			},
		});
		refresh();
	});
	Server.OnEvent("rpc.looprail.request.closed", () => refresh());
	Server.OnEvent("rpc.looprail.run.ended", (p) => {
		const { runId, state, summary } = p as { runId: string; state: string; summary: string };
		Notifications.Show({
			title: `Looprail ${runId} ${state}`,
			body: summary,
			onClick: () => {
				select(runId);
				panel.open();
			},
		});
		refresh();
	});

	void (async () => {
		const list = await call<{ runs: { id: string }[] }>("listRuns", {});
		for (const r of list?.runs ?? []) {
			const out = await call<{ run: RunDetail }>("getRun", { runId: r.id });
			if (out) runs.set(out.run.id, out.run);
		}
		refresh();
	})();
}
