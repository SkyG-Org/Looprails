package opencode

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// fakeLooprail stands in for looprail: runs --json lists one live run,
// wf-1, and three whose process died: wf-4 and wf-5 until the file resumed
// in the project says another process resumed them, wf-4 asking its
// question again under a new id and wf-5 under the same one, and wf-6
// until the file finished says it passed since. wf-7 to wf-10 pass, with
// no list showing them live, until the file again says each was resumed
// since and failed, which the list shows only by a later start: the time
// the file again holds for wf-9 and wf-10, whose records cannot be read,
// and a start their records hold for wf-7 and wf-8. runs status --std prints a run's events and answers each reply on
// stdin as the run would, refusing a kill, or ends at once for a run that
// is not live; run --std starts wf-2, which passes.
const fakeLooprail = `import * as fs from "node:fs";
import * as path from "node:path";
import * as readline from "node:readline";
// The plugin ends its flags with --, which looprail takes and drops.
const args = process.argv.slice(2).filter((a) => a !== "--");
const out = (e) => process.stdout.write(JSON.stringify(e) + "\n");
if (args[0] === "runs" && args[1] === "--json") {
	const later = fs.existsSync(path.join(args[3], "later")) ? [{ run: "wf-3", loop: "wf", state: "unfinished", steps: "0/1", started: "2026-12-27T20:00:00Z" }] : [];
	const finished = fs.existsSync(path.join(args[3], "finished"));
	const again = fs.existsSync(path.join(args[3], "again"));
	const dead = [
		{ run: "wf-4", loop: "wf", state: "unfinished", steps: "0/1", started: "2026-12-27T18:00:00Z" },
		{ run: "wf-5", loop: "wf", state: "unfinished", steps: "0/1", started: "2026-12-27T17:00:00Z" },
		{ run: "wf-6", loop: "wf", state: finished ? "passed" : "unfinished", steps: finished ? "1/1" : "0/1", started: "2026-12-27T16:00:00Z" },
	];
	const resumedAt = again ? fs.readFileSync(path.join(args[3], "again"), "utf8") : "";
	const ran = again ? ["wf-7", "wf-8", "wf-9", "wf-10"].map((run) => ({ run, loop: "wf", state: "failed", steps: "0/1", started: run === "wf-9" || run === "wf-10" ? resumedAt : "2026-12-27T21:00:00Z" })) : [];
	out([...later, { run: "wf-1", loop: "wf", state: "running", steps: "0/1", started: "2026-12-27T19:00:00Z" }, ...dead, ...ran, { run: "old-1", loop: "old", state: "passed", steps: "1/1", started: "2026-12-26T19:00:00Z" }]);
	process.exit(0);
}
if (args[0] === "runs" && args[1] === "status" && args[2] === "--std") {
	out({ event: "run", state: "starting" });
	out({ event: "design", looprail: "wf", path: "/p/wf.toml", steps: [{ step: "ask", kind: "human" }] });
	const id = args[args.length - 1];
	if (["wf-7", "wf-8", "wf-9", "wf-10"].includes(id)) {
		// wf-7's and wf-8's records hold when they started: a resume starts
		// them again. wf-9's and wf-10's cannot be read.
		const again = fs.existsSync(path.join(process.cwd(), "again"));
		const dir = path.join(process.cwd(), "runs", id);
		if (id === "wf-7" || id === "wf-8") {
			fs.mkdirSync(dir, { recursive: true });
			fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify({ loop: "wf", started: again ? "2026-12-27T21:00:00Z" : "2026-12-27T15:00:00Z" }));
		}
		out({ event: "run", state: "running", dir: id === "wf-7" || id === "wf-8" ? "runs/" + id : "/p/runs/" + id, controls: true });
		out({ event: "step", step: "ask", status: again ? "failed" : "passed", loops: 1 });
		out({ event: "done", exit: again ? 1 : 0, end: again ? "failed" : "passed" });
		process.exit(again ? 1 : 0);
	}
	out({ event: "run", state: "running", dir: "/p/runs/" + id, controls: true });
	out({ event: "step", step: "ask", status: "running", loops: 1, started_at: "2026-12-27T19:00:00Z" });
	// wf-4 asks again under a new id once it is resumed, wf-5 under the
	// same one.
	const resumed = fs.existsSync(path.join(process.cwd(), "resumed"));
	out({ event: "question", id: id === "wf-4" && resumed ? "q2" : "q1", step: "ask", ask: "Go on?", choices: ["yes", "no"] });
	if ((id === "wf-4" || id === "wf-5") && !resumed) process.exit(1);
	if (id === "wf-6") {
		if (fs.existsSync(path.join(process.cwd(), "finished"))) {
			out({ event: "step", step: "ask", status: "passed", loops: 1 });
			out({ event: "done", exit: 0, end: "passed" });
			process.exit(0);
		}
		process.exit(1);
	}
	const rl = readline.createInterface({ input: process.stdin });
	rl.on("line", (line) => {
		const r = JSON.parse(line);
		if (r.control === "pause") out({ event: "run", state: "running", pause: "paused", controls: true, dir: "/p/runs/" + id });
		if (r.control === "kill") out({ event: "error", error: "refused", message: "not now", reply: r.id });
		if (r.answer) out({ event: "closed", id: r.answer, reply: r.id });
		console.error("reply " + line);
	});
	rl.on("close", () => process.exit(130));
} else if (args[0] === "run" && args[1] === "--std") {
	out({ event: "run", state: "starting" });
	out({ event: "design", looprail: "two", path: args[2], steps: [{ step: "build", kind: "shell" }] });
	out({ event: "run", state: "running", dir: "/p/runs/wf-2", controls: true, inputs: { static: JSON.parse(args[3] ?? "{}") } });
	setTimeout(() => {
		out({ event: "step", step: "build", status: "passed", loops: 1 });
		out({ event: "run", state: "done" });
		out({ event: "done", exit: 0, end: "passed" });
		process.exit(0);
	}, 50);
} else {
	console.error("unknown " + args.join(" "));
	process.exit(2);
}
`

// TestRunsFollowsAndAnswers drives src/runs.ts under node against the
// stand-in looprail: it attaches to the live run listRuns finds, pauses it,
// answers its question, passes on a refusal, and starts a run that is keyed
// by its folder once it has one. A run whose process died is followed
// again once another process resumes it, and one followed to its end that
// is resumed elsewhere and ends again before a list or a control looks at
// it is heard to end again.
func TestRunsFollowsAndAnswers(t *testing.T) {
	runs, err := filepath.Abs(filepath.Join("src", "runs.ts"))
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	fake := filepath.Join(dir, "looprail.mjs")
	if err := os.WriteFile(fake, []byte(fakeLooprail), 0o644); err != nil {
		t.Fatal(err)
	}
	bin := node(t)
	driver := filepath.Join(dir, "driver.ts")
	src := `import { Runs, RpcError } from ` + strconvQuote("file://"+runs) + `;
const heard: string[] = [];
const runs = new Runs({
	command: [process.argv[2], process.argv[3]],
	project: process.argv[4],
	wait: 2000,
	recheck: 50,
	listener: {
		updated() {},
		opened(runId, r) { heard.push("opened " + runId + " " + r.id); },
		closed(runId, id) { heard.push("closed " + runId + " " + id); },
		ended(runId, state, exit) { heard.push("ended " + runId + " " + state + " " + exit); },
	},
});
const out: Record<string, unknown> = {};
const listed = await runs.listRuns();
out.listed = listed.runs.map((r) => r.id + " " + r.state);
const got = await runs.getRun("wf-1");
out.pending = got.run.pending.map((p) => p.id + " " + p.ask);
out.paused = (await runs.controlRun("wf-1", "pause")).run.state;
try {
	await runs.controlRun("wf-1", "kill");
	out.kill = "taken";
} catch (e) {
	out.kill = e instanceof RpcError ? e.code + ": " + e.message : String(e);
}
try {
	await runs.answerRequest("wf-1", "q9", { text: "yes" });
} catch (e) {
	out.unknown = e instanceof RpcError ? e.code : String(e);
}
out.answered = (await runs.answerRequest("wf-1", "q1", { text: "yes" })).run.pending.length;
const started = await runs.startRun("/p/two.toml", { n: 2 }, "ses_1");
out.started = started.run.id + " " + started.run.sessionId;
await new Promise((r) => setTimeout(r, 300));
out.ended = runs.followed.get("wf-2")?.run.state;
try {
	await runs.getRun("../../etc");
} catch (e) {
	out.path = e instanceof RpcError ? e.code : String(e);
}
out.dead = (await runs.getRun("wf-4")).run.state;
try {
	await runs.controlRun("wf-4", "pause");
	out.deadPause = "taken";
} catch (e) {
	out.deadPause = e instanceof RpcError ? e.code : String(e);
}
// A run that starts after the plugin loads is followed once it is listed,
// and so is one resumed elsewhere after its process died, or after it
// ended.
const fs = await import("node:fs");
fs.writeFileSync(process.argv[4] + "/later", "");
fs.writeFileSync(process.argv[4] + "/resumed", "");
fs.writeFileSync(process.argv[4] + "/finished", "");
// wf-7 to wf-10 end with no list showing them live, then are resumed
// elsewhere, after they ended, and end again: a list finds wf-7 and wf-9
// ran again, a pause wf-8, and a pause and then a list wf-10.
const again = ["wf-7", "wf-8", "wf-9", "wf-10"];
out.passed = [];
for (const id of again) (out.passed as string[]).push((await runs.getRun(id)).run.state);
fs.writeFileSync(process.argv[4] + "/again", new Date(Date.now() + 1).toISOString());
out.againPause = [];
for (const id of ["wf-8", "wf-10"]) {
	try {
		await runs.controlRun(id, "pause");
		(out.againPause as string[]).push("taken");
	} catch (e) {
		(out.againPause as string[]).push(e instanceof RpcError ? e.code : String(e));
	}
}
runs.discover(50);
await new Promise((r) => setTimeout(r, 600));
out.keys = [...runs.followed.keys()].sort();
out.resumed = runs.followed.get("wf-4")?.run.state;
out.resumedPause = (await runs.controlRun("wf-4", "pause")).run.state;
out.resumedSame = runs.followed.get("wf-5")?.run.state;
out.finished = runs.followed.get("wf-6")?.run.state;
out.again = again.map((id) => runs.followed.get(id)?.run.state);
for (const id of ["wf-4", "wf-5", "wf-6", ...again]) out[id] = heard.filter((h) => h.includes(" " + id + " "));
out.heard = heard.filter((h) => !/ wf-([4-9]|10) /.test(h));
runs.close();
console.log(JSON.stringify(out));
process.exit(0);
`
	if err := os.WriteFile(driver, []byte(src), 0o644); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(bin, "--no-warnings", driver, bin, fake, dir)
	b, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("node: %v\n%s", err, b)
	}
	var got map[string]any
	if err := json.Unmarshal(b, &got); err != nil {
		t.Fatalf("%v: %s", err, b)
	}
	want := map[string]any{
		"listed":       []any{"wf-1 running", "wf-4 unfinished", "wf-5 unfinished", "wf-6 unfinished", "old-1 passed"},
		"pending":      []any{"q1 Go on?"},
		"paused":       "paused",
		"kill":         "refused: refused: not now",
		"unknown":      "not_found",
		"answered":     0.0,
		"started":      "wf-2 ses_1",
		"ended":        "passed",
		"keys":         []any{"wf-1", "wf-10", "wf-2", "wf-3", "wf-4", "wf-5", "wf-6", "wf-7", "wf-8", "wf-9"},
		"dead":         "interrupted",
		"deadPause":    "refused",
		"resumed":      "running",
		"resumedPause": "paused",
		// The first attach heard the dead run's question. The dead run's
		// probes say nothing new, and the probe that found it resumed tells
		// only what changed: q1 is gone and q2 asked, never q1 again.
		"wf-4": []any{"opened wf-4 q1", "closed wf-4 q1", "opened wf-4 q2"},
		// wf-5 waits on q1 still once resumed: the panels hear of it once.
		"resumedSame": "running",
		"wf-5":        []any{"opened wf-5 q1"},
		// wf-6 passed after its process died: its question closes, and the
		// panels hear it ended once.
		"finished": "passed",
		"wf-6":     []any{"opened wf-6 q1", "closed wf-6 q1", "ended wf-6 passed 0"},
		// wf-7 to wf-10 passed before any list showed them live, then were
		// resumed elsewhere and failed before a list or the pause looked:
		// the panels hear each end once.
		"passed":     []any{"passed", "passed", "passed", "passed"},
		"againPause": []any{"refused", "refused"},
		"again":      []any{"failed", "failed", "failed", "failed"},
		"wf-7":       []any{"ended wf-7 passed 0", "ended wf-7 failed 1"},
		"wf-8":       []any{"ended wf-8 passed 0", "ended wf-8 failed 1"},
		"wf-9":       []any{"ended wf-9 passed 0", "ended wf-9 failed 1"},
		"wf-10":      []any{"ended wf-10 passed 0", "ended wf-10 failed 1"},
		"path":       "not_found",
		"heard":      []any{"opened wf-1 q1", "closed wf-1 q1", "ended wf-2 passed 0", "opened wf-3 q1"},
	}
	for k, w := range want {
		if !reflect.DeepEqual(got[k], w) {
			t.Errorf("%s = %v, want %v", k, got[k], w)
		}
	}
	if t.Failed() {
		t.Logf("output: %s", strings.TrimSpace(string(b)))
	}
}
