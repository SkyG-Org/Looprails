// The OpenCode TUI part of looprail's embedded plugin. It is src/tui.tsx,
// with its footers, sidebar, composer banner, /looprail commands, forms
// and alerts, but its panel, looprail.panel, shows looprail's own terminal
// UI of the run: `looprail runs status <run>`, which the server part runs
// in a PTY and streams as pty.frame events. The panel's keys go to it,
// but for ctrl+tab, the next run, ctrl+f, fullscreen, and ctrl+q, which
// closes the panel; a resize of the panel resizes the PTY. Closing the
// panel or picking another run closes the PTY, and the run goes on.

import { Plugin } from "@opencode/plugin/tui";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import type { PtyFrame, PtyRow, Span } from "./rpc.ts";
import { keyBytes } from "./terminal.ts";
import { dataOf, type HostKey, type PanelApi, setupLooprail, type TuiContext } from "./tui.tsx";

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
	let ptyId = "";
	let runId = "";
	let seq = 0;
	let opening = 0;
	let disposed = false;
	let size = { cols: 0, rows: 0 };
	// area is the box the screen draws in, once the host made it: the key
	// layer is made then, so it holds only while that box has the focus.
	const [area, setArea] = createSignal<Area | undefined>(undefined);
	// sent keeps the keys in order: each waits for the one before it.
	let sent: Promise<unknown> = Promise.resolve();

	const offFrame = api.rpc.events.on("pty.frame", (e: unknown) => {
		const f = dataOf(e) as unknown as PtyFrame;
		if (f.ptyId !== ptyId || f.seq <= seq) return;
		seq = f.seq;
		setScreen(f.rows);
	});
	const offClosed = api.rpc.events.on("pty.closed", (e: unknown) => {
		const d = dataOf(e) as { ptyId: string; exitCode: number };
		if (d.ptyId !== ptyId) return;
		ptyId = "";
		setNote(`looprail runs status ${runId} ended (exit ${d.exitCode}). [Enter] Open it again`);
	});

	const close = () => {
		opening++;
		if (ptyId) void api.call("closeTuiPty", { ptyId });
		ptyId = "";
	};
	const open = async (id: string) => {
		close();
		runId = id;
		seq = 0;
		setScreen([]);
		setNote(`Opening looprail runs status ${id}…`);
		const mine = ++opening;
		const cols = size.cols || 80;
		const rows = size.rows || 24;
		const out = await api.call<{ ptyId: string; rows: PtyRow[] }>("openTuiPty", { runId: id, cols, rows });
		if (!out) return setNote(`Could not open looprail runs status ${id}. [Enter] Try again`);
		if (mine !== opening || disposed) {
			void api.call("closeTuiPty", { ptyId: out.ptyId });
			return;
		}
		ptyId = out.ptyId;
		setNote("");
		if (seq === 0) setScreen(out.rows);
		if (size.cols && (size.cols !== cols || size.rows !== rows)) void api.call("resizeTuiPty", { ptyId, ...size });
	};

	createEffect(() => {
		const id = api.current()?.id;
		if (id === runId) return;
		if (id) void open(id);
		else {
			close();
			runId = "";
			setScreen([]);
			setNote("No looprail runs in this project. /looprail-start starts one.");
		}
	});
	onCleanup(() => {
		disposed = true;
		close();
		offFrame();
		offClosed();
	});

	// The border takes a column on each side and a row above and below.
	const measure = () => {
		const cols = Math.floor((area()?.width ?? 0) - 2);
		const rows = Math.floor((area()?.height ?? 0) - 2);
		if (cols < 1 || rows < 1 || (cols === size.cols && rows === size.rows)) return;
		size = { cols, rows };
		if (ptyId) void api.call("resizeTuiPty", { ptyId, cols, rows });
	};

	const forward = (key: HostKey): boolean => {
		if (!ptyId) {
			if ((key.name === "return" || key.name === "enter") && runId) {
				void open(runId);
				return true;
			}
			return false;
		}
		const data = keyBytes(key);
		if (!data) return false;
		const to = ptyId;
		sent = sent.then(() => api.call("sendTuiPtyInput", { ptyId: to, data }));
		return true;
	};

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
