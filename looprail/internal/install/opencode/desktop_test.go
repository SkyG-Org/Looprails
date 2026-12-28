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
