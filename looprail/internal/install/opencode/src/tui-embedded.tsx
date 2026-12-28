// The OpenCode TUI part of looprail's embedded plugin. It is src/tui.tsx,
// with its footers, sidebar, composer banner, /looprail commands, forms
// and alerts, but its panel, looprail.panel, shows looprail's own terminal
// UI of the run: `looprail runs status <run>`, which the server part runs
// in a PTY and streams as pty.frame events. The panel's keys go to it,
// but for ctrl+tab, the next run, ctrl+f, fullscreen, and ctrl+q, which
// closes the panel; a resize of the panel resizes the PTY. Closing the
// panel or picking another run closes the PTY, and the run goes on. The
// panel keeps its PTY with keepViews every KEEP_MS, so the server closes
// it once this TUI is gone; once the server no longer holds it, the panel
// says so and opens a new one on Enter.

import { Plugin } from "@opencode/plugin/tui";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import type { PtyFrame, PtyRow, Span } from "./rpc.ts";
import { dataOf, type HostKey, type PanelApi, setupLooprail, type TuiContext } from "./tui.tsx";
import { PtyPanel } from "./views.ts";

export default Plugin.define({
	id: "looprail",
	setup: (ctx: TuiContext) => setupLooprail(ctx, EmbeddedPanel),
});

// attributes is a span's style as OpenTUI's TextAttributes bits.
const attributes = (s: Span) => (s.bold ? 1 : 0) | (s.dim ? 2 : 0) | (s.underline ? 8 : 0);

type Area = { width?: number; height?: number };

function EmbeddedPanel(props: { api: PanelApi; toggleFullscreen?: () => void }) {
	const { api } = props;
	const [screen, setScreen] = createSignal<PtyRow[]>([]);
	const [note, setNote] = createSignal("");
	// area is the box the screen draws in, once the host made it: the key
	// layer is made then, so it holds only while that box has the focus.
	const [area, setArea] = createSignal<Area | undefined>(undefined);
	const panel = new PtyPanel(api.call, api.quiet, { rows: setScreen, note: setNote });

	const offFrame = api.rpc.events.on("pty.frame", (e: unknown) => panel.frame(dataOf(e) as unknown as PtyFrame));
	const offClosed = api.rpc.events.on("pty.closed", (e: unknown) => {
		const d = dataOf(e) as { ptyId: string; exitCode: number };
		panel.closed(d.ptyId, d.exitCode);
	});

	createEffect(() => void panel.show(api.current()?.id));
	// A terminal the server no longer holds, as when its pty.closed was
	// lost, offers to open a new one; a failed keep says nothing of it.
	const stopKeeping = panel.keep();
	onCleanup(() => {
		stopKeeping();
		panel.close();
		offFrame();
		offClosed();
	});

	// The border takes a column on each side and a row above and below.
	const measure = () => panel.resize(Math.floor((area()?.width ?? 0) - 2), Math.floor((area()?.height ?? 0) - 2));
	const forward = (key: HostKey): boolean => panel.key(key);

	createEffect(() => {
		const target = area();
		if (!target) return;
		api.ctx.keymap.layer(() => ({
			target,
			commands: [
				{ bind: "ctrl+tab", title: "Next run", group: "Looprail", run: api.next },
				{ bind: "ctrl+f", title: "Fullscreen", group: "Looprail", run: () => props.toggleFullscreen?.() },
				{ bind: "ctrl+q", title: "Close the panel", group: "Looprail", run: () => api.ctx.ui.panel.close() },
			],
			unhandled: forward,
		}));
	});

	const header = () => {
		const run = api.current();
		if (!run) return "Looprail (Embedded TUI)";
		const all = api.runs();
		return `Looprail (Embedded TUI) · ${run.id} [${all.indexOf(run) + 1}/${all.length} Ctrl+Tab] [Ctrl+F Fullscreen] [Ctrl+Q Close]`;
	};

	return (
		<box flexDirection="column" flexGrow={1}>
			<text>{header()}</text>
			<box
				ref={(r: Area) => setArea(r)}
				border
				flexGrow={1}
				flexDirection="column"
				onSizeChange={measure}
			>
				<For each={screen()}>
					{(row: PtyRow) => (
						<text>
							<For each={row.spans}>
								{(s: Span) => (
									<span fg={s.fg} bg={s.bg} attributes={attributes(s)}>
										{s.text}
									</span>
								)}
							</For>
						</text>
					)}
				</For>
				<Show when={note()}>
					<text>{note()}</text>
				</Show>
			</box>
		</box>
	);
}
