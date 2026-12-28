package opencode

import (
	"reflect"
	"testing"
)

// TestDesktopFollowsTheRuns drives src/desktop.ts, which both Desktop parts
// share, under node against stand-ins for the host's globals: it lists the
// runs at start, counts them in the pill, takes a run's update, pauses the
// current run over the RPC, and a request's notification opens the panel on
// its run.
func TestDesktopFollowsTheRuns(t *testing.T) {
	got := drive(t, `const calls: string[] = [];
const handlers = new Map<string, (p: unknown) => void>();
const shown: { title: string; onClick?: () => void }[] = [];
const run = (id: string, state: string, pending = 0) => ({ id, looprail: "wf", state, controls: true, steps: [], pending: Array.from({ length: pending }, (_, i) => ({ id: "q" + i, kind: "question", ask: "Go on?" })) });
const g = globalThis as Record<string, unknown>;
g.Server = {
	async RpcAsync(_id: string, method: string, input: { runId?: string; control?: string }) {
		calls.push(method + (input.runId ? " " + input.runId : "") + (input.control ? " " + input.control : ""));
		if (method === "listRuns") return { runs: [{ id: "wf-1" }, { id: "wf-2" }] };
		if (method === "getRun") return { run: input.runId === "wf-1" ? run("wf-1", "running") : { ...run("wf-2", "passed"), exit: 0 } };
		if (method === "controlRun") return { run: { ...run("wf-1", "paused"), exit: undefined } };
		return {};
	},
	OnEvent(name: string, fn: (p: unknown) => void) {
		handlers.set(name, fn);
		return () => {};
	},
};
let badge = "";
g.App = { SetBadge: (t: string) => { badge = t; } };
g.Notifications = { Show: (o: { title: string; onClick?: () => void }) => shown.push(o) };
g.ui = new Proxy({}, { get: (_t, name) => (props: Record<string, unknown>, ...children: unknown[]) => ({ name, props, children }) });
const { Desktop } = await import(`+module(t, "src/desktop.ts")+`);
let pill: () => { children: string[] } = () => ({ children: [] });
let opened = 0;
const heard: string[] = [];
const ctx = {
	AddPanel: () => ({ open: () => { opened++; }, refresh() {} }),
	AddComposerPill: (p: { render: () => { children: string[] } }) => { pill = p.render; return { refresh() {} }; },
	AddTitlebarItem: () => ({ refresh() {} }),
	AddDialog: () => ({ open() {}, refresh() {} }),
};
const d = new Desktop(ctx, { id: "p", render: () => null, selected: () => heard.push("selected"), opened: (id: string) => heard.push("opened " + id) });
await new Promise((r) => setTimeout(r, 20));
const out: Record<string, unknown> = {};
out.listed = [...d.runs.keys()];
out.current = d.current()?.id;
handlers.get("rpc.looprail.run.updated")?.({ run: run("wf-3", "running", 1) });
out.pill = pill().children[0];
out.badge = badge;
const pause = (d.controls() as { props: { label: string; onClick: () => Promise<void> } }[]).find((b) => b.props.label === "Pause");
await pause?.props.onClick();
out.paused = d.runs.get("wf-1")?.state;
handlers.get("rpc.looprail.request.opened")?.({ runId: "wf-3", request: { id: "q0", kind: "question", ask: "Go on?" } });
shown.at(-1)?.onClick?.();
out.after = [d.current()?.id, opened, shown.at(-1)?.title];
out.heard = heard;
out.calls = calls;
console.log(JSON.stringify(out));
`)
	want := map[string]any{
		"listed":  []any{"wf-1", "wf-2"},
		"current": "wf-1",
		"pill":    "lr: 2 running · 1 needs input",
		"badge":   "1",
		"paused":  "paused",
		"after":   []any{"wf-3", 1.0, "Looprail wf-3 waits on you"},
		"heard":   []any{"selected", "opened wf-3"},
		"calls":   []any{"listRuns", "getRun wf-1", "getRun wf-2", "controlRun wf-1 pause"},
	}
	for k, w := range want {
		if !reflect.DeepEqual(got[k], w) {
			t.Errorf("%s = %#v, want %#v", k, got[k], w)
		}
	}
}

// TestEmbeddedDesktopKeepsItsPage drives gui-embedded/init.ts under node
// against stand-ins for the host's globals, keeping its page every 10 ms:
// the panel opens the current run's page and keeps it; once the server no
// longer holds it, the panel offers to open it again, which closes the old
// view and opens a new one; and closing the panel closes that view and
// stops keeping it.
func TestEmbeddedDesktopKeepsItsPage(t *testing.T) {
	got := drive(t, `const calls: string[] = [];
// keeping is the panel's live timers of 10 ms, its keep timers.
const keeping = new Set<unknown>();
const setI = globalThis.setInterval;
const clearI = globalThis.clearInterval;
globalThis.setInterval = ((fn: () => void, ms?: number) => {
	const t = setI(fn, ms);
	if (ms === 10) keeping.add(t);
	return t;
}) as typeof setInterval;
globalThis.clearInterval = ((t?: ReturnType<typeof setInterval>) => {
	keeping.delete(t);
	clearI(t);
}) as typeof clearInterval;
let views = 0;
let held: string[] = [];
const g = globalThis as Record<string, unknown>;
g.Server = {
	async RpcAsync(_id: string, method: string, input: { runId?: string; viewId?: string; ids?: string[] }) {
		calls.push(method + " " + (input.runId ?? input.viewId ?? (input.ids ?? []).join(",")));
		if (method === "listRuns") return { runs: [{ id: "wf-1" }] };
		if (method === "getRun") return { run: { id: "wf-1", looprail: "wf", state: "running", controls: true, steps: [], pending: [] } };
		if (method === "openWebView") {
			const viewId = "web-" + ++views;
			held = [viewId];
			return { url: "http://127.0.0.1:4321/" + viewId, viewId };
		}
		if (method === "keepViews") return { open: (input.ids ?? []).filter((id) => held.includes(id)) };
		if (method === "closeWebView") return { closed: held.includes(input.viewId ?? "") };
		return {};
	},
	OnEvent: () => () => {},
};
g.App = { SetBadge() {} };
g.Notifications = { Show() {} };
type El = { name: string; props: Record<string, unknown>; children: unknown[] };
g.ui = new Proxy({}, { get: (_t, name) => (props: Record<string, unknown>, ...children: unknown[]) => ({ name, props, children }) });
const { init } = await import(`+module(t, "gui-embedded/init.ts")+`);
let panel: { render: () => El; onClose?: () => void } = { render: () => ({ name: "", props: {}, children: [] }) };
const ctx = {
	AddPanel: (p: typeof panel) => { panel = p; return { open() {}, refresh() {} }; },
	AddComposerPill: () => ({ refresh() {} }),
	AddTitlebarItem: () => ({ refresh() {} }),
	AddDialog: () => ({ open() {}, refresh() {} }),
};
init(ctx, 10);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
await sleep(20);
// view is the panel's view of the run, under its header.
const view = () => panel.render().children.at(-1) as El;
view();
await sleep(20);
const out: Record<string, unknown> = {};
out.page = view().props.url;
await sleep(40);
out.kept = calls.filter((c) => c === "keepViews web-1").length > 1;
out.keeping = keeping.size;
held = [];
await sleep(40);
const again = view();
out.offer = again.props.label;
(again.props.onClick as () => void)();
view();
await sleep(20);
out.reopened = view().props.url;
panel.onClose?.();
const closedAt = calls.length;
await sleep(40);
out.stopped = calls.length === closedAt && keeping.size === 0;
out.closes = calls.filter((c) => c.startsWith("closeWebView"));
console.log(JSON.stringify(out));
// A timer left running would hold node open.
process.exit(0);
`)
	want := map[string]any{
		"page":     "http://127.0.0.1:4321/web-1",
		"kept":     true,
		"keeping":  1.0,
		"offer":    "Open looprail runs status --web wf-1 again",
		"reopened": "http://127.0.0.1:4321/web-2",
		"stopped":  true,
		"closes":   []any{"closeWebView web-1", "closeWebView web-2"},
	}
	for k, w := range want {
		if !reflect.DeepEqual(got[k], w) {
			t.Errorf("%s = %#v, want %#v", k, got[k], w)
		}
	}
}
