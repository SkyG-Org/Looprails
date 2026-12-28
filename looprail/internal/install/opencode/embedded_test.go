package opencode

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

// fakeStatus stands in for looprail runs status: with --web it says where
// it serves, and without it it draws a screen, says which keys and which
// size it got, and answers nothing else. SIGINT ends either with 130, as
// leaving does, and leaves a file that says it came.
const fakeStatus = `import * as fs from "node:fs";
const args = process.argv.slice(2);
const project = args[args.indexOf("--project") + 1];
const run = args[args.length - 1];
const web = args.includes("--web");
process.on("SIGINT", () => {
	fs.writeFileSync(project + (web ? "/web-sigint" : "/tui-sigint"), run);
	process.exit(130);
});
if (web) {
	fs.writeFileSync(project + "/web-browser", process.env.BROWSER ?? "");
	process.stderr.write("looprail: following the run at http://127.0.0.1:4321/tok/" + run + "\n");
	setInterval(() => {}, 1000);
} else {
	const out = (s) => process.stdout.write(s);
	out("\x1b[?1049h\x1b[2J\x1b[H\x1b[1;34mlooprail · " + run + "\x1b[0m\x1b[6n");
	process.stdin.setEncoding("utf8");
	process.stdin.on("data", (d) => {
		if (/^\x1b\[\d+;\d+R$/.test(d)) out("\x1b[4;1H\x1b[Kcpr " + JSON.stringify(d));
		else out("\x1b[2;1H\x1b[Kkey " + JSON.stringify(d));
	});
	process.on("message", (m) => out("\x1b[3;1H\x1b[Ksize " + m.cols + "x" + m.rows));
}
`

// TestEmbeddedServesThePageAndTheTerminal drives src/embedded.ts under
// node against the stand-in: the web view gives the page's address, opens
// no browser and detaches with SIGINT; a host's own terminal gets the
// command the plugin runs; the terminal view streams frames,
// takes keys, answers the cursor query, resizes and detaches with SIGINT,
// and a closed view is gone.
func TestEmbeddedServesThePageAndTheTerminal(t *testing.T) {
	dir := t.TempDir()
	fake := filepath.Join(dir, "looprail.mjs")
	if err := os.WriteFile(fake, []byte(fakeStatus), 0o644); err != nil {
		t.Fatal(err)
	}
	got := drive(t, `import * as fs from "node:fs";
import { spawn } from "node:child_process";
import { Embedded, type PtySpawn } from `+module(t, "src/embedded.ts")+`;
const [bin, fake, dir] = process.argv.slice(2);
// The PTY is pipes: a resize goes over IPC.
const pty: PtySpawn = async (argv, o) => {
	const child = spawn(argv[0], argv.slice(1), { cwd: o.cwd, env: o.env, stdio: ["pipe", "pipe", "pipe", "ipc"] });
	child.stdout.setEncoding("utf8");
	child.stdout.on("data", o.data);
	child.on("exit", (code, sig) => o.exit(code ?? (sig ? 128 : 1)));
	return { write: (d) => child.stdin.write(d), resize: (cols, rows) => child.send({ cols, rows }), signal: (s) => child.kill(s), close: () => child.stdin.end() };
};
const frames: { ptyId: string; seq: number; rows: { spans: { text: string }[] }[] }[] = [];
const closed: string[] = [];
const e = new Embedded({ command: [bin, fake], project: dir, wait: 3000, frameMs: 10, pty, listener: { frame: (f) => frames.push(f), closed: (id, code) => closed.push(id + " " + code) } });
const text = (rows: { spans: { text: string }[] }[]) => rows.map((r) => r.spans.map((s) => s.text).join(""));
const until = async (what: string) => {
	for (let i = 0; i < 300; i++) {
		const last = frames.at(-1);
		if (last && text(last.rows).some((l) => l.includes(what))) return text(last.rows);
		await new Promise((r) => setTimeout(r, 10));
	}
	throw new Error("no frame shows " + what + ": " + JSON.stringify(frames.at(-1)));
};
const out: Record<string, unknown> = {};
const v = await e.openWebView("wf-1");
out.url = v.url;
out.closeWeb = await e.closeWebView(v.viewId);
out.closeWebAgain = await e.closeWebView(v.viewId);
out.webSigint = fs.readFileSync(dir + "/web-sigint", "utf8");
out.browser = fs.readFileSync(dir + "/web-browser", "utf8");
try {
	await e.openWebView("../etc");
} catch (err) {
	out.badId = (err as { code: string }).code;
}
out.tuiCommand = e.tuiCommand("wf-1");
const p = await e.openTuiPty("wf-1", 30, 6);
out.first = text(p.rows)[0];
out.cpr = (await until("cpr"))[3];
e.sendTuiPtyInput(p.ptyId, "j");
out.key = (await until("key"))[1];
e.resizeTuiPty(p.ptyId, 40, 8);
const resized = await until("size");
out.size = [resized.length, resized[2]];
out.seqs = frames.every((f, i) => i === 0 || f.seq > frames[i - 1].seq);
out.closeTui = await e.closeTuiPty(p.ptyId);
out.tuiSigint = fs.readFileSync(dir + "/tui-sigint", "utf8");
out.closed = closed;
try {
	e.sendTuiPtyInput(p.ptyId, "x");
} catch (err) {
	out.gone = (err as { code: string }).code;
}
console.log(JSON.stringify(out));
process.exit(0);
`, node(t), fake, dir)
	want := map[string]any{
		"url":           "http://127.0.0.1:4321/tok/wf-1",
		"closeWeb":      map[string]any{"closed": true},
		"closeWebAgain": map[string]any{"closed": false},
		"webSigint":     "wf-1",
		"browser":       "true",
		"badId":         "not_found",
		"first":         "looprail · wf-1",
		"tuiCommand":    map[string]any{"command": []any{node(t), fake, "runs", "status", "--project", dir, "--", "wf-1"}, "cwd": dir},
		"cpr":           `cpr "\u001b[1;16R"`,
		"key":           `key "j"`,
		"size":          []any{8.0, "size 40x8"},
		"seqs":          true,
		"closeTui":      map[string]any{"closed": true},
		"tuiSigint":     "wf-1",
		"closed":        []any{"pty-2 130"},
		"gone":          "not_found",
	}
	for k, w := range want {
		if !reflect.DeepEqual(got[k], w) {
			t.Errorf("%s = %#v, want %#v", k, got[k], w)
		}
	}
}

// TestEmbeddedClosesTheViewsNoClientKeeps drives src/embedded.ts under
// node against the stand-in, at most two views at once and a lease of
// 300 ms: a terminal view's reply names the seq of the last frame sent
// before it; of two web views opened at once with one place left, one
// opens and one is refused; a terminal view no call keeps is closed once
// its lease passed while a kept web view stays; its place opens again;
// and the web view, once no call keeps it, is closed too, with SIGINT.
func TestEmbeddedClosesTheViewsNoClientKeeps(t *testing.T) {
	dir := t.TempDir()
	fake := filepath.Join(dir, "looprail.mjs")
	if err := os.WriteFile(fake, []byte(fakeStatus), 0o644); err != nil {
		t.Fatal(err)
	}
	got := drive(t, `import * as fs from "node:fs";
import { spawn } from "node:child_process";
import { Embedded, type PtySpawn } from `+module(t, "src/embedded.ts")+`;
const [bin, fake, dir] = process.argv.slice(2);
const pty: PtySpawn = async (argv, o) => {
	const child = spawn(argv[0], argv.slice(1), { cwd: o.cwd, env: o.env, stdio: ["pipe", "pipe", "pipe", "ipc"] });
	child.stdout.setEncoding("utf8");
	child.stdout.on("data", o.data);
	child.on("exit", (code, sig) => o.exit(code ?? (sig ? 128 : 1)));
	return { write: (d) => child.stdin.write(d), resize: (cols, rows) => child.send({ cols, rows }), signal: (s) => child.kill(s), close: () => child.stdin.end() };
};
const frames: { ptyId: string; seq: number }[] = [];
const closed: string[] = [];
const e = new Embedded({ command: [bin, fake], project: dir, wait: 3000, frameMs: 10, lease: 300, maxViews: 2, pty, listener: { frame: (f) => frames.push(f), closed: (id, code) => closed.push(id + " " + code) } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const out: Record<string, unknown> = {};
const one = await e.openTuiPty("wf-1", 30, 6);
out.replySeq = typeof one.seq === "number" && frames.filter((f) => f.ptyId === one.ptyId).every((f) => f.seq <= one.seq);
const both = await Promise.allSettled([e.openWebView("wf-2"), e.openWebView("wf-3")]);
out.atOnce = both.map((r) => (r.status === "fulfilled" ? "open" : (r.reason as { code: string }).code));
const web = both.find((r) => r.status === "fulfilled")?.value.viewId ?? "";
for (let i = 0; i < 20 && !closed.some((c) => c.startsWith(one.ptyId + " ")); i++) {
	e.keepViews([web]);
	await sleep(50);
}
out.unkeptClosed = closed.includes(one.ptyId + " 130");
out.keptOpen = e.keepViews([one.ptyId, web]).open;
const again = await e.openTuiPty("wf-4", 30, 6);
out.again = e.keepViews([web, again.ptyId]).open.length;
for (let i = 0; i < 20 && !fs.existsSync(dir + "/web-sigint"); i++) {
	e.keepViews([again.ptyId]);
	await sleep(50);
}
out.webReaped = fs.existsSync(dir + "/web-sigint") && e.keepViews([web, again.ptyId]).open.length === 1;
e.close();
console.log(JSON.stringify({ ...out, keptOpen: (out.keptOpen as string[]).map((id) => (id === web ? "web" : id)) }));
process.exit(0);
`, node(t), fake, dir)
	want := map[string]any{"replySeq": true, "atOnce": []any{"open", "refused"}, "unkeptClosed": true, "keptOpen": []any{"web"}, "again": 2.0, "webReaped": true}
	for k, w := range want {
		if !reflect.DeepEqual(got[k], w) {
			t.Errorf("%s = %#v, want %#v", k, got[k], w)
		}
	}
}

// TestPanelsFollowTheirViews drives src/views.ts under node against a
// stand-in RPC: a frame newer than the reply's screen that comes before
// the reply shows, an older one does not, and a later frame does; an exit
// before the reply ends the view; a close during an open drops the new
// view and closes it; and keep keeps the held views, says which one the
// server no longer holds, and stops.
func TestPanelsFollowTheirViews(t *testing.T) {
	got := drive(t, `import { keep, PtyFollower } from `+module(t, "src/views.ts")+`;
const row = (text: string) => [{ spans: [{ text }] }];
const shown: string[] = [];
const ends: number[] = [];
const calls: string[] = [];
// before runs while openTuiPty waits, as the events that come before its
// reply; hold keeps the reply until the test lets it go.
let before = () => {};
let hold: Promise<void> = Promise.resolve();
let keptOpen: string[] = [];
const call = async <T>(method: string, input: unknown): Promise<T | undefined> => {
	calls.push(method + " " + JSON.stringify(input));
	if (method === "openTuiPty") {
		before();
		await hold;
		const n = calls.filter((c) => c.startsWith("openTuiPty")).length;
		return { ptyId: "pty-" + n, seq: 1, rows: row("reply " + n) } as T;
	}
	if (method === "keepViews") return { open: keptOpen } as T;
	return { closed: true } as T;
};
const f = new PtyFollower(call, { rows: (r) => shown.push(r[0].spans[0].text), ended: (code) => ends.push(code) });
const out: Record<string, unknown> = {};
before = () => {
	f.frame({ ptyId: "pty-1", seq: 2, rows: row("early newer"), cursor: { row: 0, col: 0, visible: true } });
	f.frame({ ptyId: "pty-9", seq: 5, rows: row("another view"), cursor: { row: 0, col: 0, visible: true } });
};
out.first = await f.open("wf-1", 80, 24);
f.frame({ ptyId: "pty-1", seq: 2, rows: row("old"), cursor: { row: 0, col: 0, visible: true } });
f.frame({ ptyId: "pty-1", seq: 3, rows: row("later"), cursor: { row: 0, col: 0, visible: true } });
out.shownNewer = [...shown];
shown.length = 0;
before = () => f.frame({ ptyId: "pty-2", seq: 1, rows: row("early same"), cursor: { row: 0, col: 0, visible: true } });
await f.open("wf-2", 80, 24);
out.shownSame = [...shown];
out.closedFirst = calls.includes('closeTuiPty {"ptyId":"pty-1"}');
before = () => f.closed("pty-3", 130);
await f.open("wf-3", 80, 24);
out.ends = [...ends];
out.endedHolds = f.ptyId;
before = () => {};
let release = () => {};
hold = new Promise((r) => (release = r));
const pending = f.open("wf-4", 80, 24);
f.close();
release();
out.dropped = await pending;
out.droppedClosed = calls.includes('closeTuiPty {"ptyId":"pty-4"}') && f.ptyId === "";
const gone: string[] = [];
let held = ["web-1", "web-2"];
keptOpen = ["web-2"];
const stop = keep(call, () => held, (id) => gone.push(id), 10);
await new Promise((r) => setTimeout(r, 60));
held = [];
const idle = calls.length;
await new Promise((r) => setTimeout(r, 40));
out.idle = calls.length === idle;
held = ["web-2"];
stop();
const stopped = calls.length;
await new Promise((r) => setTimeout(r, 40));
out.stopped = calls.length === stopped;
out.kept = calls.some((c) => c === 'keepViews {"ids":["web-1","web-2"]}');
out.gone = [...new Set(gone)];
console.log(JSON.stringify(out));
`)
	want := map[string]any{
		"first":         "open",
		"shownNewer":    []any{"early newer", "later"},
		"shownSame":     []any{"reply 2"},
		"closedFirst":   true,
		"ends":          []any{130.0},
		"endedHolds":    "",
		"dropped":       "dropped",
		"droppedClosed": true,
		"idle":          true,
		"stopped":       true,
		"kept":          true,
		"gone":          []any{"web-1"},
	}
	for k, w := range want {
		if !reflect.DeepEqual(got[k], w) {
			t.Errorf("%s = %#v, want %#v", k, got[k], w)
		}
	}
}

// TestTerminalPanelRecoversItsTerminal drives src/views.ts's PtyPanel
// under node against a stand-in RPC: with no run it says the project has
// none; three failed keeps show no toast and
// keep the terminal, and the next keep renews it; a person's failed call
// shows one; a keep that no longer names the terminal clears the screen,
// says it is disconnected and sends it no more keys; Enter opens a new
// terminal of the run, which takes the keys; and a late keep of an earlier
// terminal, or a late failed open of an earlier run, leaves the terminal
// selected since alone, and renew hands gone no view held no more.
func TestTerminalPanelRecoversItsTerminal(t *testing.T) {
	got := drive(t, `import { calls, PtyPanel, renew } from `+module(t, "src/views.ts")+`;
const log: string[] = [];
const toasts: string[] = [];
// plans holds, for a method, how its next calls answer, before the
// stand-in's own answer.
const plans: Record<string, (() => Promise<unknown>)[]> = {};
let opened = 0;
const invoke = async (method: string, input: unknown): Promise<unknown> => {
	log.push(method + " " + JSON.stringify(input));
	const plan = plans[method]?.shift();
	if (plan) return plan();
	if (method === "openTuiPty") return { ptyId: "pty-" + ++opened, seq: 1, rows: [{ spans: [{ text: "screen " + opened }] }] };
	if (method === "keepViews") return { open: (input as { ids: string[] }).ids };
	if (method === "getRun") throw new Error("no such run");
	return { ok: true };
};
// The panel takes the calls whole, as src/tui-embedded.tsx hands it the
// PanelApi that src/tui.tsx makes of them.
const rpc = calls(invoke, (m) => toasts.push(m));
const { quiet } = rpc;
let rows = 0;
let note = "";
const panel = new PtyPanel(rpc, { rows: (r) => (rows = r.length), note: (n) => (note = n) });
const fail = () => Promise.reject(new Error("server down"));
const sent = async (data: string) => {
	await new Promise((r) => setTimeout(r, 0));
	return log.filter((l) => l.startsWith("sendTuiPtyInput") && l.includes(JSON.stringify(data))).map((l) => JSON.parse(l.slice(l.indexOf(" ") + 1)).ptyId);
};
const out: Record<string, unknown> = {};
await panel.show(undefined);
out.none = note;
await panel.show("wf-1");
out.first = [panel.ptyId, rows, note];
plans.keepViews = [fail, fail, fail];
for (let i = 0; i < 3; i++) await panel.renew();
out.failedKeeps = [toasts.length, panel.ptyId, note];
await panel.renew();
out.renewed = [log.at(-1), panel.ptyId];
await rpc.call("getRun", { runId: "wf-1" });
await rpc.quiet("getRun", { runId: "wf-1" });
out.personToasts = [...toasts];
panel.key({ name: "a" });
out.sentBefore = await sent("a");
plans.keepViews = [async () => ({ open: [] })];
await panel.renew();
out.lost = [panel.ptyId, rows, note];
out.tookKey = panel.key({ name: "b" });
out.sentLost = await sent("b");
const reopen = log.length;
out.tookEnter = panel.key({ name: "return" });
await new Promise((r) => setTimeout(r, 0));
out.reopened = [log.slice(reopen).find((l) => l.startsWith("openTuiPty")), panel.ptyId, note];
panel.key({ name: "c" });
out.sentAgain = await sent("c");
let release = () => {};
const gate = new Promise<void>((r) => (release = r));
plans.keepViews = [() => gate.then(() => ({ open: [] }))];
const late = panel.renew();
await panel.show("wf-2");
release();
await late;
out.lateKeep = [panel.ptyId, note];
// renew itself drops a late answer for a view held no more, whatever gone
// does with it.
let releaseKeep = () => {};
const keepGate = new Promise<void>((r) => (releaseKeep = r));
plans.keepViews = [() => keepGate.then(() => ({ open: [] }))];
let held = ["view-1"];
const gone: string[] = [];
const lateRenew = renew(quiet, () => held, (id) => gone.push(id));
held = ["view-2"];
releaseKeep();
await lateRenew;
out.lateGone = gone;
let releaseOpen = () => {};
const openGate = new Promise<void>((r) => (releaseOpen = r));
plans.openTuiPty = [() => openGate.then(fail)];
const lateOpen = panel.show("wf-3");
await panel.show("wf-4");
releaseOpen();
await lateOpen;
out.lateOpen = [panel.runId, panel.ptyId, note];
console.log(JSON.stringify(out));
`)
	want := map[string]any{
		"none":         "No looprail runs in this project. /looprail-start starts one.",
		"first":        []any{"pty-1", 1.0, ""},
		"failedKeeps":  []any{0.0, "pty-1", ""},
		"renewed":      []any{`keepViews {"ids":["pty-1"]}`, "pty-1"},
		"personToasts": []any{"no such run"},
		"sentBefore":   []any{"pty-1"},
		"lost":         []any{"", 0.0, "Terminal disconnected. [Enter] Open it again"},
		"tookKey":      false,
		"sentLost":     []any{},
		"tookEnter":    true,
		"reopened":     []any{`openTuiPty {"runId":"wf-1","cols":80,"rows":24}`, "pty-2", ""},
		"sentAgain":    []any{"pty-2"},
		"lateKeep":     []any{"pty-3", ""},
		"lateGone":     []any{},
		"lateOpen":     []any{"wf-4", "pty-4", ""},
	}
	for k, w := range want {
		if !reflect.DeepEqual(got[k], w) {
			t.Errorf("%s = %#v, want %#v", k, got[k], w)
		}
	}
}
