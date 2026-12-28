// The OpenCode Desktop part of looprail's embedded plugin: a panel that
// embeds looprail's own front end of a run, its web page from `looprail
// runs status --web`, which the server part serves on a loopback address,
// or its terminal UI, `looprail runs status <run>`, in a terminal surface.
// A header over it picks the run and the view, and pauses, resumes, kills
// and starts runs over the server part's RPC, "looprail"; the composer
// pill, the titlebar item and the notifications of src/desktop.ts keep the
// runs' state while the panel is closed. Closing the panel or picking
// another run closes the page's process or the terminal, and the run goes
// on. The panel keeps the page's process with keepViews every KEEP_MS, so
// the server closes it once this Desktop is gone.

import { Desktop, type DesktopCtx, el } from "../src/desktop.ts";
import type { RunDetail } from "../src/state.ts";
import { keep } from "../src/views.ts";

declare const ui: Record<string, unknown>;

// A terminal surface hands its handle to onReady; dispose ends its process.
type TerminalHandle = { dispose(): void };

// init makes the panel. keepMs is how often it keeps its page, KEEP_MS
// when the host calls it with none, as it does.
export function init(ctx: DesktopCtx, keepMs?: number): void {
	let mode: "Web" | "TUI" = "Web";
	// web is the page open for a run; terminal the terminal surface's.
	type Web = { runId: string; viewId?: string; url?: string; failed?: boolean };
	let web: Web | undefined;
	// command is the terminal UI's command line, as the server part runs
	// looprail: from $LOOPRAIL_COMMAND or PATH, under the project.
	let terminal: { runId: string; command?: string[]; cwd?: string; failed?: boolean; handle?: TerminalHandle } | undefined;

	const d = new Desktop(ctx, { id: "looprail-embedded", render: () => renderPanel(), onClose: () => detach(), selected: () => detach() });

	// stopKeeping stops keeping the page, which runs only while one is
	// open.
	let stopKeeping: (() => void) | undefined;

	// detach closes the page's process and the terminal: the run goes on.
	function detach(): void {
		if (web?.viewId) void d.call("closeWebView", { viewId: web.viewId });
		web = undefined;
		stopKeeping?.();
		stopKeeping = undefined;
		terminal?.handle?.dispose();
		terminal = undefined;
	}

	async function openWeb(runId: string): Promise<void> {
		const mine: Web = { runId };
		web = mine;
		const out = await d.call<{ url: string; viewId: string }>("openWebView", { runId });
		if (!out) {
			mine.failed = true;
			d.refresh();
			return;
		}
		if (web !== mine) {
			void d.call("closeWebView", { viewId: out.viewId });
			return;
		}
		mine.viewId = out.viewId;
		mine.url = out.url;
		// A page the server closed, as when this Desktop lost it for a
		// lease, offers to open it again.
		stopKeeping ??= keep(
			<T>(method: string, input: unknown) => d.call<T>(method, input),
			() => (web?.viewId && !web.failed ? [web.viewId] : []),
			() => {
				if (web) web.failed = true;
				d.refresh();
			},
			keepMs,
		);
		d.refresh();
	}

	async function openTerminal(t: NonNullable<typeof terminal>): Promise<void> {
		const out = await d.call<{ command: string[]; cwd: string }>("tuiCommand", { runId: t.runId });
		if (terminal !== t) return;
		if (out) {
			t.command = out.command;
			t.cwd = out.cwd;
		} else t.failed = true;
		d.refresh();
	}

	function renderView(run: RunDetail): unknown {
		if (mode === "TUI") {
			if (terminal?.runId !== run.id) {
				detach();
				terminal = { runId: run.id };
				void openTerminal(terminal);
			}
			const t = terminal;
			if (t.failed) return el("button", { label: `Open looprail runs status ${run.id} again`, onClick: () => { detach(); d.refresh(); } });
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
		if (web?.failed) return el("button", { label: `Open looprail runs status --web ${run.id} again`, onClick: () => { detach(); d.refresh(); } });
		if (!web?.url) return el("text", {}, `Opening looprail runs status --web ${run.id}…`);
		const surface = ui.browserSurface ? "browserSurface" : "embed";
		return el(surface, { key: web.viewId, url: web.url, src: web.url });
	}

	function renderPanel(): unknown {
		const run = d.current();
		const header = el(
			"row",
			{},
			d.picker(),
			el("segmented", { value: mode, options: ["Web", "TUI"], onChange: (v: string) => setMode(v === "TUI" ? "TUI" : "Web") }),
			...d.controls(),
		);
		if (!run) return el("column", {}, header, d.problem(), el("text", {}, "No looprail runs in this project. Start one."));
		return el("column", { fill: true }, header, d.problem(), renderView(run));
	}

	function setMode(next: "Web" | "TUI"): void {
		if (next === mode) return;
		detach();
		mode = next;
		d.refresh();
	}
}
