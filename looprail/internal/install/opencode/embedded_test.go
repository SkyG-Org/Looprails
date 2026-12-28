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
// 300 ms: a third view closes the one kept longest ago, a view no call
// keeps is closed once its lease passed while a kept one stays, and a
// terminal view's reply names the seq of the last frame sent before it.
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
const web = await e.openWebView("wf-1");
await sleep(5);
const one = await e.openTuiPty("wf-2", 30, 6);
out.replySeq = typeof one.seq === "number" && frames.filter((f) => f.ptyId === one.ptyId).every((f) => f.seq <= one.seq);
await sleep(5);
e.keepViews([one.ptyId]);
const two = await e.openTuiPty("wf-3", 30, 6);
out.webEvicted = fs.existsSync(dir + "/web-sigint");
out.afterThird = e.keepViews([web.viewId, one.ptyId, two.ptyId]).open.length;
for (let i = 0; i < 20 && !closed.some((c) => c.startsWith(one.ptyId + " ")); i++) {
	e.keepViews([two.ptyId]);
	await sleep(50);
}
out.unkeptClosed = closed.some((c) => c === one.ptyId + " 130");
out.keptOpen = e.keepViews([one.ptyId, two.ptyId]).open.length === 1 && e.keepViews([two.ptyId]).open[0] === two.ptyId;
e.close();
console.log(JSON.stringify(out));
process.exit(0);
`, node(t), fake, dir)
	want := map[string]any{"replySeq": true, "webEvicted": true, "afterThird": 2.0, "unkeptClosed": true, "keptOpen": true}
	for k, w := range want {
		if !reflect.DeepEqual(got[k], w) {
			t.Errorf("%s = %#v, want %#v", k, got[k], w)
		}
	}
}
