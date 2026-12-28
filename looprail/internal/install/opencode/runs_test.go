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

// fakeLooprail stands in for looprail. runs status --std replays every
// session of a run, as events.jsonl holds them, session 1's and then a
// resume's, and answers each reply on stdin as the live run would,
// refusing a kill, or ends once it printed a run that is not live. It
// notes each run it is asked for in the file probes.
//
// runs --json lists one live run, wf-1, and three whose process died, as
// unfinished: wf-4 and wf-5 until the file resumed in the project says
// another process resumed them, wf-4, which waits on a sign-in too, asking
// its question again under a new id and wf-5 under the same one, and wf-6
// until the file finished
// says it was resumed and passed. wf-7 to wf-10 end with no list showing
// them, wf-9 failing and the others passing, until the file again says
// wf-7 and wf-8 were resumed since and failed and wf-9 was resumed and is
// live: the list shows the later start their records hold. wf-10 is never
// resumed. run --std starts wf-2, which passes.
const fakeLooprail = `import * as fs from "node:fs";
import * as path from "node:path";
import * as readline from "node:readline";
// The plugin ends its flags with --, which looprail takes and drops.
const args = process.argv.slice(2).filter((a) => a !== "--");
const out = (e) => process.stdout.write(JSON.stringify(e) + "\n");
const has = (name) => fs.existsSync(path.join(process.cwd(), name));
// wf-7, wf-8 and wf-9 have a second session once again says so, which
// writes their record afresh.
const resumedAgain = (id) => has("again") && ["wf-7", "wf-8", "wf-9"].includes(id);
const startOf = (id) => (resumedAgain(id) ? "2026-12-27T21:00:00Z" : "2026-12-27T15:00:00Z");
if (args[0] === "runs" && args[1] === "--json") {
	const later = has("later") ? [{ run: "wf-3", loop: "wf", state: "unfinished", steps: "0/1", started: "2026-12-27T20:00:00Z" }] : [];
	const finished = has("finished");
	const dead = [
		{ run: "wf-4", loop: "wf", state: "unfinished", steps: "0/1", started: "2026-12-27T18:00:00Z" },
		{ run: "wf-5", loop: "wf", state: "unfinished", steps: "0/1", started: "2026-12-27T17:00:00Z" },
		{ run: "wf-6", loop: "wf", state: finished ? "passed" : "unfinished", steps: finished ? "1/1" : "0/1", started: "2026-12-27T16:00:00Z" },
	];
	const states = { "wf-7": "failed", "wf-8": "failed", "wf-9": "running", "wf-10": "passed" };
	const ran = has("again") ? Object.entries(states).map(([run, state]) => ({ run, loop: "wf", state, steps: "0/1", started: startOf(run) })) : [];
	out([...later, { run: "wf-1", loop: "wf", state: "running", steps: "0/1", started: "2026-12-27T19:00:00Z" }, ...dead, ...ran, { run: "old-1", loop: "old", state: "passed", steps: "1/1", started: "2026-12-26T19:00:00Z" }]);
	process.exit(0);
}
if (args[0] === "runs" && args[1] === "status" && args[2] === "--std") {
	const id = args[args.length - 1];
	fs.appendFileSync(path.join(process.cwd(), "probes"), id + "\n");
	// Each session begins as looprail's does: starting, then running.
	const begin = (dir) => {
		out({ event: "run", state: "starting" });
		out({ event: "design", looprail: "wf", path: "/p/wf.toml", steps: [{ step: "ask", kind: "human" }] });
		out({ event: "run", state: "running", dir, controls: true });
	};
	const ask = (q) => {
		out({ event: "step", step: "ask", status: "running", loops: 1, started_at: "2026-12-27T19:00:00Z" });
		out({ event: "question", id: q, step: "ask", ask: "Go on?", choices: ["yes", "no"] });
	};
	const end = (exit) => {
		const status = exit === 0 ? "passed" : "failed";
		out({ event: "step", step: "ask", status, loops: 1 });
		out({ event: "done", exit, end: status });
	};
	// follow answers the live session's replies until stdin ends.
	const follow = (dir) => {
		const rl = readline.createInterface({ input: process.stdin });
		rl.on("line", (line) => {
			const r = JSON.parse(line);
			if (r.control === "pause") out({ event: "run", state: "running", pause: "paused", controls: true, dir });
			if (r.control === "kill") out({ event: "error", error: "refused", message: "not now", reply: r.id });
			if (r.answer) out({ event: "closed", id: r.answer, reply: r.id });
			console.error("reply " + line);
		});
		rl.on("close", () => process.exit(130));
	};
	if (["wf-7", "wf-8", "wf-9", "wf-10"].includes(id)) {
		// Their records hold when their latest session started.
		const dir = "runs/" + id;
		fs.mkdirSync(path.join(process.cwd(), dir), { recursive: true });
		fs.writeFileSync(path.join(process.cwd(), dir, "state.json"), JSON.stringify({ loop: "wf", started: startOf(id) }));
		begin(dir);
		end(id === "wf-9" ? 1 : 0);
		if (!resumedAgain(id)) process.exit(id === "wf-9" ? 1 : 0);
		begin(dir);
		if (id === "wf-9") {
			ask("q1");
			follow(dir);
		} else {
			end(1);
			process.exit(1);
		}
	} else {
		const dir = "/p/runs/" + id;
		begin(dir);
		ask("q1");
		// wf-4's session 1 waits on a sign-in too.
		if (id === "wf-4") out({ event: "authorize", id: "a1", step: "ask", servers: [{ name: "gh", state: "needs-sign-in", link: "https://example.test/sign-in" }] });
		if (["wf-4", "wf-5", "wf-6"].includes(id)) {
			// Session 1 died waiting on q1, and is resumed only once the
			// project's file says so.
			if (!has(id === "wf-6" ? "finished" : "resumed")) process.exit(1);
			begin(dir);
			if (id === "wf-6") {
				end(0);
				process.exit(0);
			}
			ask(id === "wf-4" ? "q2" : "q1");
		}
		follow(dir);
	}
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
// again once another process resumes it, its dead session's question gone.
// One followed to its end that is resumed elsewhere is live again while
// its new session goes, and is heard to end again once, when that session
// ends; one that is not resumed is not checked again.
func TestRunsFollowsAndAnswers(t *testing.T) {
	runs, err := filepath.Abs(filepath.Join("src", "runs.ts"))
	if err != nil {
		t.Fatal(err)
	}
	state, err := filepath.Abs(filepath.Join("src", "state.ts"))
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
import { isLive } from ` + strconvQuote("file://"+state) + `;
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
// wf-7 to wf-10 end with no list showing them, then wf-7 to wf-9 are
// resumed elsewhere: a list finds wf-7 ran again and failed, a pause wf-8,
// and a list that wf-9 is live in its second session. wf-10 is not
// resumed, and no list looks at it again.
const again = ["wf-7", "wf-8", "wf-9", "wf-10"];
out.passed = [];
for (const id of again) (out.passed as string[]).push((await runs.getRun(id)).run.state);
fs.writeFileSync(process.argv[4] + "/again", "");
try {
	await runs.controlRun("wf-8", "pause");
	out.againPause = "taken";
} catch (e) {
	out.againPause = e instanceof RpcError ? e.code : String(e);
}
runs.discover(50);
await new Promise((r) => setTimeout(r, 600));
out.keys = [...runs.followed.keys()].sort();
out.resumed = runs.followed.get("wf-4")?.run.state;
out.resumedPending = runs.followed.get("wf-4")?.run.pending.map((p) => p.id);
out.resumedPause = (await runs.controlRun("wf-4", "pause")).run.state;
out.resumedSame = runs.followed.get("wf-5")?.run.state;
out.finished = runs.followed.get("wf-6")?.run.state;
out.again = again.map((id) => runs.followed.get(id)?.run.state);
const nine = runs.followed.get("wf-9")!.run;
out.liveAgain = [isLive(nine), nine.exit === undefined, nine.pending.map((p) => p.id).join(",")];
out.liveAgainPause = (await runs.controlRun("wf-9", "pause")).run.state;
out.liveAgainAnswered = (await runs.answerRequest("wf-9", "q1", { text: "yes" })).run.pending.length;
out.probes = Object.fromEntries(
	["wf-7", "wf-8", "wf-9", "wf-10"].map((id) => [id, fs.readFileSync(process.argv[4] + "/probes", "utf8").split("\n").filter((l) => l === id).length]),
);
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
		// The first attach heard the dead run's question and sign-in. The
		// dead run's probes say nothing new, and the probe that found it
		// resumed tells only what changed: q1 and a1 are gone and q2 asked,
		// never q1 again.
		"wf-4": []any{"opened wf-4 q1", "opened wf-4 a1", "closed wf-4 q1", "closed wf-4 a1", "opened wf-4 q2"},
		// wf-5 waits on q1 still once resumed: the panels hear of it once.
		"resumedSame": "running",
		"wf-5":        []any{"opened wf-5 q1"},
		// wf-6 passed after its process died: its question closes, and the
		// panels hear it ended once.
		"finished": "passed",
		"wf-6":     []any{"opened wf-6 q1", "closed wf-6 q1", "ended wf-6 passed 0"},
		// wf-4's session 2 begins by closing session 1's dead q1 and a1,
		// and waits only on its own q2.
		"resumedPending": []any{"q2"},
		// wf-7 to wf-10 ended before any list showed them. wf-7 and wf-8
		// were resumed elsewhere and failed again before a list or the
		// pause looked: their probes replay both sessions' ends, and the
		// panels hear only the second. wf-9, resumed and live, is not heard
		// to end again: it takes a pause and an answer. wf-10, never
		// resumed, is listed again and again with the start it ended with,
		// and no list checks it again.
		"passed":            []any{"passed", "passed", "failed", "passed"},
		"againPause":        "refused",
		"again":             []any{"failed", "failed", "running", "passed"},
		"liveAgain":         []any{true, true, "q1"},
		"liveAgainPause":    "paused",
		"liveAgainAnswered": 0.0,
		"probes":            map[string]any{"wf-7": 2.0, "wf-8": 2.0, "wf-9": 2.0, "wf-10": 1.0},
		"wf-7":              []any{"ended wf-7 passed 0", "ended wf-7 failed 1"},
		"wf-8":              []any{"ended wf-8 passed 0", "ended wf-8 failed 1"},
		"wf-9":              []any{"ended wf-9 failed 1", "opened wf-9 q1", "closed wf-9 q1"},
		"wf-10":             []any{"ended wf-10 passed 0"},
		"path":              "not_found",
		"heard":             []any{"opened wf-1 q1", "closed wf-1 q1", "ended wf-2 passed 0", "opened wf-3 q1"},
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
