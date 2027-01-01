"""What web_faults.py decides that the state transitions' fault tables rest
on: which outcome a test's output is, caught, survived, invalid, error or
not run; that each fault runs alone, its source and every generated file
put back even when a step fails, so the order of the faults changes no
outcome; and the history check's CPU from a sample's trace. check_test.nu
runs it: python3 -P web_faults_test.py.
"""

import importlib.util
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest import mock

# Loading the script writes no __pycache__ into the checkout.
sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location(
    "web_faults", Path(__file__).with_name("web_faults.py")
)
assert _spec is not None and _spec.loader is not None
faults = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(faults)


def spec(*blocks: str) -> str:
    """What node --test's spec reporter prints with the failures blocks."""
    head = "✔ another (0.1ms)\nℹ tests 3\n"
    if not blocks:
        return head
    return head + "\n✖ failing tests:\n\n" + "\n".join(blocks)


def block(name: str, thrown: str) -> str:
    return f"test at a.test.ts:1:1\n✖ {name} (1.5ms)\n  {thrown}\n      at x (a.test.ts:9:9)\n"


def events(test: str, action: str, *lines: str, pkg: str = "p") -> str:
    """go test -json's events of one test that prints lines and ends with
    action."""
    out = [{"Action": "run", "Package": pkg, "Test": test}]
    out += [
        {"Action": "output", "Package": pkg, "Test": test, "Output": line + "\n"} for line in lines
    ]
    out.append({"Action": action, "Package": pkg, "Test": test})
    return "\n".join(json.dumps(e) for e in out) + "\n"


NODE_WANT = [{"test": "End stops", "message": "outputs ArrowRight"}]
GO_WANT = [{"test": "TestWalk", "line": 'the focus after End is "inputs"'}]


class NodeOutcomeTest(unittest.TestCase):
    def outcome(
        self, exit: int | None, out: str, want: list[dict[str, str]] = NODE_WANT
    ) -> tuple[str, str]:
        o, why, _ = faults.judge_node(exit, out, want)
        return o, why

    def test_the_assertion_named_is_a_catch(self) -> None:
        out = spec(block("End stops", "AssertionError [ERR_ASSERTION]: outputs ArrowRight"))
        self.assertEqual(self.outcome(1, out)[0], "caught")

    def test_a_check_scripts_error_is_an_assertion_when_the_fault_names_it(self) -> None:
        out = spec(block("End stops", 'Error: outputs ArrowRight is "inputs"'))
        self.assertEqual(self.outcome(1, out)[0], "caught")
        out = spec(
            block("End stops", "AssertionError [ERR_ASSERTION]: outputs ArrowRight"),
            block("Home stops", "Error: Cannot find module './nav.js'"),
        )
        self.assertEqual(
            self.outcome(1, out), ("error", "Home stops failed on Error, not an assertion")
        )

    def test_the_evidence_is_whole_and_holds_what_matched(self) -> None:
        message = "outputs ArrowRight " + "x" * 500
        out = spec(block("End stops", "AssertionError [ERR_ASSERTION]: " + message))
        _, _, evidence = faults.judge_node(1, out, NODE_WANT)
        self.assertEqual(evidence["matched"], ["End stops: AssertionError: " + message])
        self.assertEqual(evidence["failures"], evidence["matched"])

    def test_a_pass_survives(self) -> None:
        self.assertEqual(self.outcome(0, spec()), ("survived", "it passed"))

    def test_no_test_run_is_invalid(self) -> None:
        self.assertEqual(self.outcome(0, "ℹ tests 0\nℹ pass 0\n"), ("invalid", "it ran no test"))

    def test_another_assertion_is_invalid(self) -> None:
        for out in (
            spec(block("Home stops", "AssertionError [ERR_ASSERTION]: outputs ArrowRight")),
            spec(block("End stops", "AssertionError [ERR_ASSERTION]: inputs ArrowLeft")),
        ):
            self.assertEqual(self.outcome(1, out)[0], "invalid", out)

    def test_a_failure_with_no_assertion_named_is_invalid(self) -> None:
        out = spec(block("End stops", "AssertionError [ERR_ASSERTION]: outputs ArrowRight"))
        self.assertEqual(self.outcome(1, out, [])[0], "invalid")

    def test_syntax_type_load_and_timeout_failures_are_errors(self) -> None:
        for thrown in (
            "SyntaxError: Unexpected token ')'",
            "TypeError [Error]: Cannot read properties of null (reading 'x')",
            "ReferenceError: loopback is not defined",
            "'test failed'",
            "'test timed out after 50ms'",
        ):
            out = spec(
                block("End stops", "AssertionError [ERR_ASSERTION]: outputs ArrowRight"),
                block("x", thrown),
            )
            self.assertEqual(self.outcome(1, out)[0], "error", thrown)
        self.assertEqual(self.outcome(None, ""), ("error", "timed out"))
        self.assertEqual(self.outcome(9, "node: bad option\n")[0], "error")

    def test_a_test_listed_as_it_runs_is_no_failure(self) -> None:
        # A failure is read from the list, after the place of its test.
        out = "✖ End stops (1ms)\n✖ failing tests:\n\n" + block(
            "Home stops", "AssertionError [ERR_ASSERTION]: x"
        )
        self.assertEqual([f["test"] for f in faults.node_failures(out)], ["Home stops"])


class GoOutcomeTest(unittest.TestCase):
    def outcome(
        self, exit: int | None, out: str, want: list[dict[str, str]] = GO_WANT
    ) -> tuple[str, str]:
        o, why, _ = faults.judge_go(exit, out, "^TestWalk$", want)
        return o, why

    def test_the_line_named_under_the_test_is_a_catch(self) -> None:
        out = (
            events("TestWalk", "run")
            + events(
                "TestWalk/lines.toml@390",
                "fail",
                'map_test.go:177: page: the focus after End is "inputs", want "outputs"',
            )
            + events("TestWalk", "fail")
        )
        self.assertEqual(self.outcome(1, out)[0], "caught")

    def test_a_pass_survives_and_a_skip_is_not_run(self) -> None:
        self.assertEqual(self.outcome(0, events("TestWalk", "pass"))[0], "survived")
        self.assertEqual(
            self.outcome(0, events("TestWalk", "skip", "map_test.go:12: no Chromium")),
            ("not run", "it skipped: map_test.go:12: no Chromium"),
        )
        self.assertEqual(self.outcome(0, "testing: warning: no tests to run\n")[0], "invalid")

    def test_a_generic_fail_is_invalid(self) -> None:
        out = events("TestWalk", "fail", "map_test.go:180: the scroll is 3, want 0")
        self.assertEqual(self.outcome(1, out)[0], "invalid")

    def test_build_panic_timeout_and_stale_scripts_are_errors(self) -> None:
        stale = events(
            "TestWalk",
            "fail",
            "panic: linemap: the page's scripts are not built: the sources of"
            " internal/front/ts/linemap changed since the last build [recovered]",
            'the focus after End is "inputs"',
        )
        self.assertEqual(self.outcome(2, stale)[1].split(":")[0], "stale scripts")
        panic = events(
            "TestWalk", "fail", "panic: runtime error: index out of range [3] with length 3"
        )
        self.assertEqual(self.outcome(2, panic)[1].split(":")[0], "panic")
        timeout = events("TestWalk", "fail", "panic: test timed out after 9m30s")
        self.assertEqual(self.outcome(2, timeout)[1].split(":")[0], "timeout")
        build = "# github.com/x/linemap\n./page.go:3:1: syntax error\nFAIL\tx [build failed]\n"
        self.assertEqual(self.outcome(1, build)[1].split(":")[0], "build")
        self.assertEqual(self.outcome(None, "")[0], "error")

    def test_a_node_suite_failing_on_a_checks_assertion_is_a_catch(self) -> None:
        out = events(
            "TestWalk",
            "fail",
            "map_test.go:322: node --test walk.component.ts: exit status 1",
            "    ✖ failing tests:",
            "    test at walk.component.ts:173:5",
            "    ✖ lines.toml at 390 (4.1ms)",
            '      Error: the focus after End is "inputs", want "outputs"',
        )
        self.assertEqual(self.outcome(1, out)[0], "caught")
        o, _, evidence = faults.judge_go(1, out, "^TestWalk$", GO_WANT)
        self.assertEqual(
            evidence["matched"],
            ['TestWalk: Error: the focus after End is "inputs", want "outputs"'],
        )
        unnamed = out.replace("the focus after End is", "the scroll after End is")
        self.assertEqual(self.outcome(1, unnamed)[0], "error")

    def test_a_node_suite_failing_on_an_error_is_an_error(self) -> None:
        out = events(
            "TestWalk",
            "fail",
            "map_test.go:322: node --test walk.component.ts: exit status 1",
            "    ✖ failing tests:",
            "    test at walk.component.ts:173:5",
            "    ✖ lines.toml at 390 (4.1ms)",
            "      TypeError [Error]: Cannot read properties of null (reading 'x')",
            '    the focus after End is "inputs"',
        )
        self.assertEqual(self.outcome(1, out)[0], "error")


class IsolationTest(unittest.TestCase):
    """run_faults on a checkout of its own, with go generate and the tests
    stood in for: a fault's build writes its page's generated files, which
    each test reads."""

    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        module = self.root / "looprail"
        front = module / "internal" / "front"
        for name in ("a", "b"):
            (front / "ts" / name).mkdir(parents=True)
            (front / "ts" / name / "x.ts").write_text(f"{name}: keep\n")
            gen = front / name / "assets" / "gen"
            gen.mkdir(parents=True)
            (gen / "x.js").write_text(f"{name}: keep\n")
            (front / name / "ts_gen.go").write_text(f"built {name}: keep\n")
        self.front = front
        pages = {"ts/a/": "a", "ts/b/": "b"}
        patches = [
            mock.patch.object(faults, "ROOT", self.root),
            mock.patch.object(faults, "MODULE", module),
            mock.patch.object(faults, "FRONT", front),
            mock.patch.object(faults, "PAGES", pages),
            mock.patch.object(
                faults, "GENERATED", [(front, "**/assets/gen/**/*"), (front, "**/ts_gen.go")]
            ),
            mock.patch.object(faults, "tree", lambda: {"revision": "r", "dirty": False}),
            mock.patch.object(faults, "LOGS", None),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.faults = [
            self.fault("fa", "a"),
            self.fault("fb", "b"),
            self.fault("fc", "a", fails_build=True),
        ]

    def fault(self, id: str, page: str, fails_build: bool = False) -> dict[str, Any]:
        return {
            "id": id,
            "group": "map",
            "says": id,
            "file": f"ts/{page}/x.ts",
            "find": "keep",
            "replace": "BROKEN" if fails_build else id,
            "tests": [f"{page}.test.ts"],
            "fails": [{"test": "t", "message": "faulted"}],
            "new": [],
            "old": [{"package": "./" + p, "run": f"^Test{p.upper()}$"} for p in ("a", "b")],
        }

    def regenerate(self, pkg: str) -> tuple[bool, str]:
        """go generate of the page pkg: it compiles the source into the
        generated script and stamps it, and fails on BROKEN, having
        written half of it."""
        src = (self.front / "ts" / pkg / "x.ts").read_text()
        (self.front / pkg / "assets" / "gen" / "x.js").write_text(src)
        (self.front / pkg / "assets" / "gen" / "extra.js").write_text("left over\n")
        if "BROKEN" in src:
            return False, "error TS1005: ';' expected"
        (self.front / pkg / "ts_gen.go").write_text(f"built {pkg}: " + src.split(": ")[1])
        return True, ""

    def check(self, c: dict[str, Any], _f: object) -> tuple[int | None, str, float]:
        """A test of a page: stale when its stamp is not its source's,
        caught when its script holds a fault, passing otherwise."""
        page = c["test"][0] if c["kind"] == "node" else c["test"].strip("^$")[-1].lower()
        src = (self.front / "ts" / page / "x.ts").read_text()
        stamp = (self.front / page / "ts_gen.go").read_text()
        script = (self.front / page / "assets" / "gen" / "x.js").read_text()
        if stamp.split(": ")[1] != src.split(": ")[1]:
            return (
                2,
                events("TestX", "fail", "panic: render: the page's scripts are not built"),
                0.1,
            )
        if script.split(": ")[1].strip() != "keep":
            if c["kind"] == "node":
                return 1, spec(block("t", "AssertionError [ERR_ASSERTION]: faulted")), 0.1
            return 1, events("TestX", "fail", "faulted"), 0.1
        if c["kind"] == "node":
            return 0, spec(), 0.1
        return 0, events("TestX", "pass"), 0.1

    def state(self) -> dict[str, str]:
        return {
            str(p.relative_to(self.root)): p.read_text()
            for p in sorted(self.root.rglob("*"))
            if p.is_file()
        }

    def test_each_fault_is_put_back_with_its_generated_files(self) -> None:
        before = self.state()
        r = faults.run_faults(self.faults, self.check, self.regenerate)
        self.assertEqual(self.state(), before)
        out = {f["id"]: [t["outcome"] for t in f["tests"]] for f in r["faults"]}
        # The node test and the old test of its own page catch it; the
        # other page's old test passes, as its scripts are not stale.
        self.assertEqual(out["fa"], ["caught", "invalid", "survived"])
        self.assertEqual(out["fb"], ["caught", "survived", "invalid"])
        self.assertEqual(out["fc"], ["not run", "not run", "not run"])
        self.assertIn("looprail/internal/front/a/assets/gen/extra.js", r["faults"][2]["restored"])

    def test_the_order_changes_no_outcome(self) -> None:
        runs = {
            "forward": faults.run_faults(self.faults, self.check, self.regenerate),
            "reverse": faults.run_faults(list(reversed(self.faults)), self.check, self.regenerate),
        }
        alone = [faults.run_faults([f], self.check, self.regenerate) for f in self.faults]
        runs["alone"] = {**alone[0], "faults": [r for a in alone for r in a["faults"]]}
        self.assertEqual(faults.same(runs), {"same": True, "differ": {}})

    def test_a_stopped_run_puts_back_the_fault_and_runs_no_other(self) -> None:
        before = self.state()
        calls = []

        def stopped(c: dict[str, Any], f: object) -> tuple[int | None, str, float]:
            if f is not None and c["kind"] == "old":
                raise faults.Stopped("SIGTERM")
            calls.append(c["test"])
            return self.check(c, f)

        r = faults.run_faults(self.faults, stopped, self.regenerate)
        self.assertEqual(self.state(), before)
        self.assertEqual(
            [t["outcome"] for f in r["faults"][1:] for t in f["tests"]], ["not run"] * 6
        )

    def test_a_test_that_fails_with_no_fault_is_invalid(self) -> None:
        def broken(c: dict[str, Any], f: object) -> tuple[int | None, str, float]:
            if c["kind"] == "node" and c["test"] == "a.test.ts":
                return 1, spec(block("t", "AssertionError [ERR_ASSERTION]: faulted")), 0.1
            return self.check(c, f)

        r = faults.run_faults(self.faults[:1], broken, self.regenerate)
        self.assertFalse(r["control"][faults.key(faults.checks(self.faults[0])[0])]["passed"])
        self.assertEqual(r["faults"][0]["tests"][0]["outcome"], "invalid")

    def test_a_fault_whose_text_is_gone_is_invalid(self) -> None:
        f = {**self.faults[0], "find": "gone"}
        r = faults.run_faults([f], self.check, self.regenerate)
        self.assertEqual({t["outcome"] for t in r["faults"][0]["tests"]}, {"invalid"})
        self.assertFalse(r["faults"][0]["applied"])


RUN_1 = "test -count=1 -timeout=10m -skip ^TestLive[A-O] ./internal/front/render"


class BudgetTest(unittest.TestCase):
    """budget_of splits a sample's CPU so each process counts once and the
    rows add up to its total."""

    def sample(self) -> dict[str, Any]:
        return {
            "id": "s",
            "cpu_ms": 100_000.0,
            "wall_ms": 60_000.0,
            "steps": [
                {
                    "args": "generate ./...",
                    "start_s": 0.0,
                    "end_s": 4.0,
                    "wall_ms": 4000.0,
                    "cpu_ms": 6000.0,
                },
                {
                    "args": "test -count=1 -timeout=9m -run ^TestLive[A-O] ./internal/front/render",
                    "start_s": 4.1,
                    "end_s": 30.0,
                    "wall_ms": 26500.0,
                    "cpu_ms": 50_000.0,
                },
                {
                    "args": RUN_1,
                    "start_s": 30.0,
                    "end_s": 59.0,
                    "wall_ms": 29000.0,
                    "cpu_ms": 40_000.0,
                },
            ],
            "tsc": [
                {"args": ["-p", "../ts/expert"], "start_s": 0.5, "cpu_ms": 1000.0},
                {
                    "args": ["-p", "<root>/x/testdata/checks", "--noEmit"],
                    "start_s": 4.2,
                    "cpu_ms": 500.0,
                },
                {"args": ["-p", "testdata/browser"], "start_s": 31.0, "cpu_ms": 250.0},
            ],
            "node": [
                {
                    "test": "TestLiveCore",
                    "binary": "render.test",
                    "start_s": 4.3,
                    "cpu_ms": 20_000.0,
                },
                {
                    "test": "TestLiveStateViewTruncatedHistory",
                    "binary": "render.test",
                    "start_s": 40.0,
                    "cpu_ms": 6000.0,
                },
            ],
        }

    def test_the_rows_add_up_and_the_parts_come_from_run_1(self) -> None:
        measured = {
            "parts": {
                "binary alone": {"cpu_s": [0.1, 0.1, 0.1]},
                "fault checks": {"cpu_s": [3.6, 3.7, 3.8]},
                "lint": {"cpu_s": [2.6, 2.7, 9.0]},
            }
        }
        b = faults.budget_of([self.sample()], measured)
        self.assertEqual(b["apart"], {"fault checks": 3.6, "lint": 2.6})
        s = b["samples"][0]
        gen, run0, run1 = s["steps"]
        self.assertEqual((gen["tsc_cpu_s"], gen["rest_cpu_s"]), (1.0, 5.0))
        self.assertEqual(
            (run0["tsc_cpu_s"], run0["node_cpu_s"], run0["rest_cpu_s"]), (0.5, 20.0, 29.5)
        )
        self.assertEqual(
            (run1["fault checks_cpu_s"], run1["lint_cpu_s"], run1["rest_cpu_s"]), (3.6, 2.6, 27.55)
        )
        self.assertEqual(s["wrapping_cpu_s"], 4.0)
        self.assertAlmostEqual(sum(faults.kinds(s).values()), 100.0, places=1)
        data = {"parts": measured, "samples": [self.sample()], "budget": b}
        self.assertIn("**100.00**", faults.budget_table(data))
        data["budget"] = {**b, "apart": {"fault checks": 1.0, "lint": 1.0}}
        with self.assertRaises(SystemExit):
            faults.budget_table(data)

    def test_a_page_build_outside_go_generate_stops_the_budget(self) -> None:
        sample = self.sample()
        sample["tsc"][0]["start_s"] = 5.0
        measured = {
            "parts": {n: {"cpu_s": [0.0]} for n in ("binary alone", "fault checks", "lint")}
        }
        with self.assertRaises(SystemExit):
            faults.budget_of([sample], measured)

    def test_a_page_build_is_go_generates_alone(self) -> None:
        self.assertTrue(faults.toolchain.generated({"args": ["-p", "../../../site/ts"]}))
        for args in (
            ["-p", "testdata/browser"],
            ["-p", "../ts/expert", "--declaration"],
            ["-p", "<root>/site/ts"],
        ):
            self.assertFalse(faults.toolchain.generated({"args": args}), args)


class SplitTest(unittest.TestCase):
    """split_of counts each process's own CPU once, by its kind and the go
    call it descends from, and what no read saw apart."""

    def run_of(self) -> dict[str, Any]:
        def proc(
            pid: int, ppid: int, name: str, cpu: float, argv: list[str] | None = None
        ) -> dict[str, Any]:
            return {"pid": pid, "ppid": ppid, "name": name, "cpu_s": cpu, "argv": argv or []}

        go_test = [
            "go",
            "test",
            "-count=1",
            "-timeout=10m",
            "-run",
            "^TestLive[A-O]",
            "./internal/front/render",
        ]
        return {
            "cpu_s": 100.0,
            "processes": [
                proc(1, 0, "nu", 0.5),
                proc(2, 1, "go", 0.3, ["go", "generate", "./..."]),
                proc(3, 2, "go", 0.1, ["go", "run", "../ts/stamp"]),
                proc(4, 3, "stamp", 0.2),
                proc(5, 2, "tmplgen", 0.4),
                proc(6, 2, "tsc", 3.0),
                proc(10, 1, "go", 1.0, go_test),
                proc(11, 10, "compile", 2.0),
                proc(12, 10, "render.test", 5.0),
                proc(13, 12, "chromium", 20.0),
                # A renderer whose browser ended first: its parent is gone.
                proc(14, 13, "chromium", 10.0),
                proc(15, 12, "node", 40.0),
                proc(16, 12, "biome", 2.0),
            ],
        }

    def test_each_process_once_by_kind_and_step(self) -> None:
        sp = faults.split_of(self.run_of())
        gen = sp["steps"]["generate ./..."]
        self.assertEqual(
            gen,
            {
                "the go command": 0.4,
                "offline packing: stamp and pack": 0.2,
                "go generate's code generators": 0.4,
                "tsc": 3.0,
            },
        )
        live = sp["steps"]["-run ^TestLive[A-O] ./internal/front/render"]
        self.assertEqual(live["Chromium"], 30.0)
        self.assertEqual(live["Go test binaries"], 5.0)
        self.assertEqual(
            (live["Node"], live["Biome"], live["Go compiling and linking"]), (40.0, 2.0, 2.0)
        )
        self.assertEqual(
            sp["steps"]["outside the steps"], {"the shell and the check's wrapping": 0.5}
        )
        self.assertEqual((sp["seen_cpu_s"], sp["unseen_cpu_s"]), (84.5, 15.5))
        table = faults.split_table([self.run_of()])
        self.assertIn("| Node and Chromium together | | | 30.00 |", table)

    def test_a_process_with_no_parent_seen_is_outside_the_steps(self) -> None:
        run = self.run_of()
        run["processes"].append({"pid": 20, "ppid": 99, "name": "node", "cpu_s": 1.0, "argv": []})
        self.assertEqual(faults.split_of(run)["steps"]["outside the steps"]["Node"], 1.0)


class TreeTest(unittest.TestCase):
    def test_the_logs_stay_out_of_the_published_folder(self) -> None:
        out = faults.ROOT / "docs" / "contributing" / "web-baseline" / "data" / "faults.json"
        self.assertEqual(faults.logs(out), faults.ROOT / ".tmp" / "web-faults" / "faults.logs")


class HistoryTest(unittest.TestCase):
    def sample(self, id: str, runs: list[tuple[float, float]], live: float) -> dict[str, Any]:
        trace = [
            {
                "kind": "node",
                "test": faults.HISTORY,
                "user_ms": u,
                "sys_ms": s,
                "wall_ms": u + s + 1,
            }
            for u, s in runs
        ]
        trace.append(
            {"kind": "node", "test": "TestLiveState", "user_ms": 999.0, "sys_ms": 1.0, "wall_ms": 1}
        )
        return {
            "id": id,
            "tree": {"revision": "abcdef0123", "dirty": False},
            "trace": trace,
            "go_calls": [
                {
                    "args": "test -count=1 -run ^TestLive[A-O] ./internal/front/render",
                    "cpu_ms": live,
                }
            ],
            "measure": {"cpu_usage_ms": 5e5, "wall_ms": 3e5},
        }

    def test_the_history_check_is_its_node_runs_user_and_system_cpu(self) -> None:
        d = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, d)
        (d / "base.json").write_text(json.dumps(self.sample("base", [(5900.0, 445.2)], 109971.0)))
        (d / "branch.json").write_text(
            json.dumps(self.sample("branch", [(2916.1, 184.9)], 86426.0))
        )
        h = faults.history([d / "base.json", d / "branch.json"])
        p = h["pairs"][0]
        self.assertEqual((p["base"]["cpu_ms"], p["branch"]["cpu_ms"]), (6345.2, 3101.0))
        self.assertEqual(p["saved_cpu_s"], 3.24)
        # The go call named TestLive[A-O] is kept apart: it runs no history.
        self.assertEqual(p["base"]["live_a_to_o_cpu_ms"], 109971.0)
        with self.assertRaises(SystemExit):
            faults.history([d / "base.json"])


class KindsTest(unittest.TestCase):
    FAULT = {
        "id": "f",
        "group": "simple",
        "tests": ["simple/model.test.ts"],
        "fails": [],
        "new": [{"package": "./p/", "run": "^TestA$"}],
        "old": [{"package": "./p/", "run": "^TestA$"}, {"package": "./p/", "run": "^TestB$"}],
    }

    def kinds_of(self, env: str | None) -> list[tuple[str, str]]:
        with mock.patch.dict("os.environ", {} if env is None else {"LOOPRAIL_FAULT_KINDS": env}):
            return [(c["kind"], c["test"]) for c in faults.checks(self.FAULT)]

    def test_a_run_runs_the_kinds_asked_for(self) -> None:
        every = [
            ("node", "simple/model.test.ts"),
            ("new", "^TestA$"),
            ("old", "^TestA$"),
            ("old", "^TestB$"),
        ]
        self.assertEqual(self.kinds_of(None), every)
        self.assertEqual(self.kinds_of(""), every)
        self.assertEqual(self.kinds_of("old"), [("old", "^TestA$"), ("old", "^TestB$")])
        self.assertEqual(self.kinds_of("node, new"), every[:2])
        with self.assertRaises(SystemExit):
            self.kinds_of("older")

    def test_a_site_fault_runs_its_go_tests_alone_on_its_file_under_the_root(self) -> None:
        site = {
            **self.FAULT,
            "site": True,
            "file": "site/ts/release.ts",
            "tests": ["release.test.ts"],
        }
        self.assertEqual([c["kind"] for c in faults.checks(site)], ["new", "old", "old"])
        self.assertEqual(faults.source(site), faults.ROOT / "site" / "ts" / "release.ts")
        self.assertEqual(faults.page_of(site), "./sitegen/build/")
        head = {**site, "file": "looprail/internal/front/ts/expert/theme/theme-head.ts"}
        self.assertEqual(faults.page_of(head), "./internal/front/render/")
        for file in ("site/templates/layout.html", "looprail/internal/front/model/requests.go"):
            self.assertIsNone(faults.page_of({**site, "file": file}), file)
        self.assertEqual(
            faults.source({**self.FAULT, "file": "ts/simple/model.ts"}),
            faults.FRONT / "ts" / "simple" / "model.ts",
        )

    def test_the_tables_merge_the_runs_and_mark_a_test_of_both_kinds(self) -> None:
        def result(*tests: tuple[str, str, str]) -> dict[str, Any]:
            return {
                "tree": {"revision": "0" * 40, "dirty": True, "time": "t", "loadavg": "1"},
                "control": {},
                "faults": [
                    {
                        "id": "f",
                        "group": "simple",
                        "says": "A fault",
                        "tests": [{"kind": k, "test": n, "outcome": o} for k, n, o in tests],
                    }
                ],
            }

        with tempfile.TemporaryDirectory() as d:
            file = Path(d) / "faults.json"
            file.write_text(json.dumps([{"id": "f"}]))
            with mock.patch.object(faults, "FAULTS", file):
                out = faults.tables(
                    [
                        result(
                            ("node", "simple/model.test.ts", "caught"),
                            ("new", "^TestA$", "survived"),
                        ),
                        result(
                            ("old", "^TestA$", "caught"),
                            ("old", "^TestB$", "survived"),
                            ("new", "^TestA$", "caught"),
                        ),
                    ]
                )
        self.assertIn("| Fault | model.test | TestA (new) | TestA (old) | TestB |", out)
        self.assertIn("| A fault | ✓ | ✓ | ✓ | ✗ |", out)


if __name__ == "__main__":
    unittest.main()
