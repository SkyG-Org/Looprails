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
// wf-1, and wf-4, whose process died until the file resumed in the project
// says another process resumed it; runs status --std prints a run's events
// and answers each reply on stdin as the run would, refusing a kill, or
// ends at once for a dead run; run --std starts wf-2, which passes.
const fakeLooprail = `import * as fs from "node:fs";
import * as path from "node:path";
import * as readline from "node:readline";
// The plugin ends its flags with --, which looprail takes and drops.
const args = process.argv.slice(2).filter((a) => a !== "--");
const out = (e) => process.stdout.write(JSON.stringify(e) + "\n");
if (args[0] === "runs" && args[1] === "--json") {
	const later = fs.existsSync(path.join(args[3], "later")) ? [{ run: "wf-3", loop: "wf", state: "unfinished", steps: "0/1", started: "2026-12-27T20:00:00Z" }] : [];
	out([...later, { run: "wf-1", loop: "wf", state: "running", steps: "0/1", started: "2026-12-27T19:00:00Z" }, { run: "wf-4", loop: "wf", state: "unfinished", steps: "0/1", started: "2026-12-27T18:00:00Z" }, { run: "old-1", loop: "old", state: "passed", steps: "1/1", started: "2026-12-26T19:00:00Z" }]);
	process.exit(0);
}
if (args[0] === "runs" && args[1] === "status" && args[2] === "--std") {
	out({ event: "run", state: "starting" });
	out({ event: "design", looprail: "wf", path: "/p/wf.toml", steps: [{ step: "ask", kind: "human" }] });
	const id = args[args.length - 1];
	out({ event: "run", state: "running", dir: "/p/runs/" + id, controls: true });
	out({ event: "step", step: "ask", status: "running", loops: 1, started_at: "2026-12-27T19:00:00Z" });
	// wf-4 asks again under a new id once it is resumed.
	const resumed = fs.existsSync(path.join(process.cwd(), "resumed"));
	out({ event: "question", id: id === "wf-4" && resumed ? "q2" : "q1", step: "ask", ask: "Go on?", choices: ["yes", "no"] });
	if (id === "wf-4" && !resumed) process.exit(1);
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
// again once another process resumes it.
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
// and so is one resumed elsewhere after its process died.
const fs = await import("node:fs");
fs.writeFileSync(process.argv[4] + "/later", "");
fs.writeFileSync(process.argv[4] + "/resumed", "");
runs.discover(50);
await new Promise((r) => setTimeout(r, 600));
out.keys = [...runs.followed.keys()].sort();
out.resumed = runs.followed.get("wf-4")?.run.state;
out.resumedPause = (await runs.controlRun("wf-4", "pause")).run.state;
out.wf4 = heard.filter((h) => h.includes(" wf-4 "));
out.heard = heard.filter((h) => !h.includes(" wf-4 "));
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
		"listed":       []any{"wf-1 running", "wf-4 unfinished", "old-1 passed"},
		"pending":      []any{"q1 Go on?"},
		"paused":       "paused",
		"kill":         "refused: refused: not now",
		"unknown":      "not_found",
		"answered":     0.0,
		"started":      "wf-2 ses_1",
		"ended":        "passed",
		"keys":         []any{"wf-1", "wf-2", "wf-3", "wf-4"},
		"dead":         "interrupted",
		"deadPause":    "refused",
		"resumed":      "running",
		"resumedPause": "paused",
		// The first attach heard the dead run's question. The dead run's
		// probes say nothing new, and the probe that found it resumed tells
		// only what changed: q1 is gone and q2 asked, never q1 again.
		"wf4":   []any{"opened wf-4 q1", "closed wf-4 q1", "opened wf-4 q2"},
		"path":  "not_found",
		"heard": []any{"opened wf-1 q1", "closed wf-1 q1", "ended wf-2 passed 0", "opened wf-3 q1"},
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
