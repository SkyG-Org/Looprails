"""Which tests catch the faults of the state transitions' slice and of the
request flows: each fault of
looprail/internal/front/render/testdata/faults.json, put in its
TypeScript source alone, against the Node tests it names, the new Go tests
and the old journeys beside them, and the history check's CPU from the
samples' Node trace. docs/contributing/web-baseline/state-transitions.md
gives the results, docs/contributing/web-baseline/request-flows.md those
of the requests' groups, and shell-transitions.md those of the shell's.

    web_faults.py run OUT [--faults FILE] [ID...]
        Runs the faults named, in the order named, or every fault in the
        order of faults.json, from the checkout root in `nix develop`.
        With --faults, it reads the faults from FILE, in faults.json's
        format, as for old tests whose assertions differ from faults.json's.
        It builds every page first and keeps its sources and generated
        files, then runs each test the faults name with no fault, the
        control. For each fault it changes the source, builds its page
        again, runs the tests, then puts the source and every generated
        file back byte for byte, even when a step fails or it is stopped,
        and checks that they are back. It writes OUT, JSON, and prints one
        line a fault and the Markdown tables.

        With LOOPRAIL_FAULT_KINDS, a comma-separated list of node, new
        and old, it runs only the tests of those kinds, as when the old
        tests run on the base's test files and the new ones on the
        change's: docs/contributing/web-baseline/simple-decisions.md.

    web_faults.py order OUT ID...
        Runs the faults in the order named, each alone, then in the
        reverse order, and writes OUT: the three runs and whether each
        test's outcome was the same in all of them. Exits 1 when one
        differs.

    web_faults.py table RESULT...
        Prints the Markdown tables of the run outputs named. A fault's
        tests of a later output replace its tests of the same kind and
        name of an earlier one, and add to the rest. A Go test that a
        group's faults name both as new and as old has a column of each,
        marked (new) and (old).

    web_faults.py history BASE BRANCH [BASE BRANCH...]
        Prints, as JSON then Markdown, the CPU of
        TestLiveStateViewTruncatedHistory in each sample of
        docs/contributing/web-baseline/data/state-transitions/ named: the
        user and system CPU of its Node runs from the sample's trace, and
        what each pair saved.

    web_faults.py parts OUT ROUNDS
        Times, ROUNDS times each on CPUs 2 and 3 with GOMAXPROCS=2, the
        tests of check web's run 1 the samples cannot split from it: the 18
        fault checks and the lint of the pages' TypeScript, each in render's
        test binary alone, and the binary with no test. Writes OUT.

    web_faults.py budget OUT PARTS SAMPLE...
        Writes OUT: what of each sample folder of web_baseline.py or
        ts_toolchain.py the budget needs, PARTS, and each sample's CPU
        split so its rows add up to its total, each process once: each
        step of the check, and within it the tsc calls, the traced Node
        runs, the parts measured apart and the rest. Prints the tables.

    web_faults.py budget-table OUT
        Computes the budget again from what OUT holds, fails when it is not
        the one OUT records, and prints the tables.

    web_faults.py split OUT
        Runs check web once as the pinned-2cpu warm sample does, with no
        stand-in and no trace, reading the CPU of each of its processes
        every 20 ms from outside the scope, and writes OUT: each process's
        name, parent and CPU, and the scope's total.

    web_faults.py split-table OUT...
        Prints the check's CPU by kind of process over the split runs
        named, Go's test binaries, its compiling, Chromium, Node, tsc,
        Biome and go generate's programs, with what no read saw, and the
        same by step.

A run's tree records the revision, the changes to it and the Git tree id
of looprail/ and nix/dev/ as the run found them, so the commit that holds
the same content can be named. Each test's whole output goes to
.tmp/web-faults/<OUT's name>.logs/, which Git ignores; OUT keeps the lines
that matched the assertion named, and each failing test's first lines.

A test's outcome is one of:

- caught: it failed on each assertion the fault names for it, and on no
  build, syntax, panic, timeout or stale script. Each failure is an
  AssertionError, or a plain Error with the message the fault names, as
  asserted says.
- survived: it passed with the fault, as it did without it.
- invalid: the run cannot say. It failed without the fault, the fault's
  text is not in its source once, it ran no test, or it failed on another
  assertion than those the fault names, or the fault names none for it.
- error: it failed on a build, a syntax error, an error other than an
  assertion, a panic, a timeout or a page's scripts older than their
  sources.
- not run: it skipped, or a step before it failed, such as building the
  page with the fault, or the run was stopped.

`looprail-dev check web` holds the Node tests to every fault with
TestTheNodeTestsRejectTheirFaults; this script also runs the Go tests,
which need the pages built again and Chromium, so no check runs it.
"""

from __future__ import annotations

import importlib.util
import json
import os
import re
import signal
import statistics
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve()

# ts_toolchain.py's helpers, which this script shares: scrub, generated and
# read_sample, and through it web_baseline.py's.
sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location("ts_toolchain", HERE.with_name("ts_toolchain.py"))
assert _spec is not None and _spec.loader is not None
toolchain = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(toolchain)
baseline = toolchain.baseline

MODULE = ROOT / "looprail"
FRONT = MODULE / "internal" / "front"
FAULTS = FRONT / "render" / "testdata" / "faults.json"
# SITE_FAULTS are the faults of the site's scripts, templates and the Go
# sources its tests and the CLI's hold, each file under the repository's
# root. Their Node tests run in sitetest's TestTheSiteTestsRejectTheirFaults,
# so a run here runs their Go tests alone.
SITE_FAULTS = MODULE / "sitegen" / "sitetest" / "testdata" / "faults.json"
TS = FRONT / "ts"

# PAGES are the packages go generate builds each page's scripts in, by the
# folder of ts/ its sources sit in, the longest first. A fault of another
# file, such as a check script of render/testdata/, is compiled by the test
# binary that runs it.
PAGES = {
    "ts/linemap/": "./internal/front/linemap/",
    "ts/mcpapp/": "./internal/front/mcpserver/",
    "ts/simple/": "./internal/front/web/simple/",
    "ts/": "./internal/front/render/",
}
# GENERATED are what go generate writes for the pages, as .gitignore lists
# them: the compiled scripts, their packs and the stamps. Each fault is put
# back from a copy of them taken before the first.
GENERATED = [
    (MODULE / "internal" / "front", "**/assets/gen/**/*"),
    (MODULE / "internal" / "front", "**/ts_gen.go"),
    (MODULE / "sitegen" / "build", "assets/gen/**/*"),
    (MODULE / "sitegen" / "build", "ts_gen.go"),
]
TIMEOUT_S = 600
# EVIDENCE is how many lines of each failing test the evidence keeps, whole.
EVIDENCE = 5
# LOGS, when set, is the folder each test's whole output is written to,
# as <fault or control>-<n>.txt: logs(OUT), under .tmp/.
LOGS: Path | None = None
OUTCOMES = ("caught", "survived", "invalid", "error", "not run")
MARK = {
    "caught": "✓",
    "survived": "✗",
    "invalid": "invalid",
    "error": "error",
    "not run": "not run",
}


# A failure is an assertion when the test threw node:assert's
# AssertionError, or a plain Error whose message is the assertion the fault
# names: the check scripts' helpers, as want and $, assert by throwing one.
# Any other error, a plain Error the fault does not name, or none, as a
# timeout, is no catch. render's faults_test.go reads Node's output by the
# same rule (caught).
def asserted(f: dict[str, str], named: Callable[[str], bool]) -> bool:
    return f["error"] == "AssertionError" or (f["error"] == "Error" and named(f["message"]))


# What a Go test prints when the failure is not of its assertions.
GO_ERRORS = [
    (
        "stale scripts",
        re.compile(r"the page's scripts are not built|changed since the last (build|pack)"),
    ),
    ("timeout", re.compile(r"panic: test timed out after")),
    ("panic", re.compile(r"^panic: |\[recovered\]", re.MULTILINE)),
    ("build", re.compile(r"\[build failed\]|\[setup failed\]|^# \S+$", re.MULTILINE)),
    ("syntax", re.compile(r"SyntaxError|error TS\d+")),
]


def page(file: str) -> str | None:
    return next((pkg for prefix, pkg in PAGES.items() if file.startswith(prefix)), None)


def source(f: dict[str, Any]) -> Path:
    """The file a fault changes: under internal/front/, or under the
    repository's root for a fault of SITE_FAULTS."""
    return (ROOT if f.get("site") else FRONT) / f["file"]


def page_of(f: dict[str, Any]) -> str | None:
    """The package go generate builds the fault's file in, None for a file
    no generate builds, such as a template or a Go source."""
    if not f.get("site"):
        return page(f["file"])
    if f["file"].startswith("site/ts/"):
        return "./sitegen/build/"
    rest = f["file"].removeprefix("looprail/internal/front/")
    return page(rest) if rest != f["file"] else None


# Reading what a test printed.


def node_failures(out: str) -> list[dict[str, str]]:
    """The failing tests node --test's spec reporter lists under "failing
    tests", in each of its runs out holds: each one's name, the error it
    threw, as AssertionError or TypeError, with its code, and the first
    line of its message. A test that threw no error, as one that timed
    out, has none."""
    fails: list[dict[str, str]] = []
    for section in out.split("✖ failing tests:")[1:]:
        lines = section.splitlines()
        for i, line in enumerate(lines):
            m = re.match(r"^\s*✖ (.*) \([\d.]+m?s\)$", line)
            # Each failure the section lists follows the place of its test.
            if not m or i == 0 or not lines[i - 1].strip().startswith("test at "):
                continue
            nxt = next((x.strip() for x in lines[i + 1 :] if x.strip()), "")
            e = re.match(r"^(\w*Error)(?: \[(\w+)\])?: ?(.*)$", nxt)
            if e:
                fails.append(
                    {
                        "test": m.group(1),
                        "error": e.group(1),
                        "code": e.group(2) or "",
                        "message": e.group(3),
                    }
                )
            else:
                fails.append({"test": m.group(1), "error": "", "code": "", "message": nxt})
    return fails


def threw(f: dict[str, str]) -> str:
    return f["error"] or f["message"] or "no error"


def judge_node(
    exit: int | None, out: str, want: list[dict[str, str]]
) -> tuple[str, str, dict[str, list[str]]]:
    """The outcome of a Node run of the tests a fault names: its exit, None
    when it timed out, what it printed, and the failures want of it, each a
    test and its assertion's message. It returns the outcome, why, and the
    evidence: each failure, as its test, error and message, and the
    failures that matched want."""
    fails = node_failures(out)
    evidence: dict[str, list[str]] = {
        "matched": [],
        "failures": [f"{f['test']}: {f['error'] or 'no error'}: {f['message']}" for f in fails],
    }
    if exit is None:
        return "error", "timed out", evidence
    if exit == 0:
        if re.search(r"^ℹ tests 0$", out, re.MULTILINE):
            return "invalid", "it ran no test", evidence
        return "survived", "it passed", evidence
    if not fails:
        return "error", "it failed with no failing test: " + first_line(out), evidence

    def named(message: str) -> bool:
        return any(message.startswith(w["message"]) for w in want)

    other = [f for f in fails if not asserted(f, named)]
    if other:
        return (
            "error",
            f"{other[0]['test']} failed on {threw(other[0])}, not an assertion",
            evidence,
        )
    if not want:
        return "invalid", "it failed, but the fault names no assertion for it", evidence
    for w in want:
        hit = [f for f in fails if f["test"] == w["test"] and f["message"].startswith(w["message"])]
        if not hit:
            return "invalid", f"it failed, but not on {w['test']!r}: {w['message']!r}", evidence
        evidence["matched"].append(f"{hit[0]['test']}: {hit[0]['error']}: {hit[0]['message']}")
    return "caught", "it failed on " + "; ".join(w["test"] for w in want), evidence


def go_events(out: str) -> list[dict[str, Any]]:
    events = []
    for line in out.splitlines():
        if line.startswith("{"):
            try:
                events.append(json.loads(line))
            except json.JSONDecodeError:
                pass
    return events


def go_tests(out: str) -> dict[str, dict[str, Any]]:
    """Each test of go test -json's events: its last action, pass, fail or
    skip, and what it printed."""
    tests: dict[str, dict[str, Any]] = {}
    for e in go_events(out):
        name = e.get("Test")
        if not name:
            continue
        t = tests.setdefault(name, {"action": "", "output": []})
        if e.get("Action") == "output":
            t["output"].append(e.get("Output", ""))
        elif e.get("Action") in ("pass", "fail", "skip"):
            t["action"] = e["Action"]
    return tests


def go_text(out: str) -> str:
    """What go test printed, its events' output joined, with what it
    printed outside them, such as a build's errors."""
    parts = []
    for line in out.splitlines(keepends=True):
        if line.startswith("{"):
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                parts.append(line)
                continue
            parts.append(e.get("Output", ""))
        else:
            parts.append(line)
    return "".join(parts)


def judge_go(
    exit: int | None, out: str, run: str, want: list[dict[str, str]]
) -> tuple[str, str, dict[str, list[str]]]:
    """The outcome of a go test -json run of the pattern run: its exit,
    None when it timed out, what it printed, and the failures want of it,
    each a test, or a test whose subtests it names, and a line one of
    them prints on the assertion. A Node suite the test runs fails as
    judge_node says: on an assertion, or on an error. The evidence is the
    first lines each failing test printed, whole, and the lines that
    matched want."""
    tests = go_tests(out)
    text = go_text(out)
    failed = sorted(n for n, t in tests.items() if t["action"] == "fail")
    leaves = [n for n in failed if not any(o.startswith(n + "/") for o in failed)]
    evidence: dict[str, list[str]] = {
        "matched": [],
        "failures": [
            f"{n}: {line}" for n in leaves for line in said(tests[n]["output"])[:EVIDENCE]
        ],
    }
    if exit is None:
        return "error", "timed out", evidence
    if exit != 0:
        for kind, pattern in GO_ERRORS:
            m = pattern.search(text)
            if m:
                return "error", f"{kind}: " + line_at(text, m.start()), evidence

        def named(message: str) -> bool:
            return any(w["line"] in message for w in want)

        other = [f for f in node_failures(text) if not asserted(f, named)]
        if other:
            return (
                "error",
                f"{other[0]['test']} failed on {threw(other[0])}, not an assertion",
                evidence,
            )
    ran = [n for n, t in tests.items() if t["action"] in ("pass", "fail")]
    skipped = [n for n, t in tests.items() if t["action"] == "skip"]
    if exit == 0:
        if not ran and skipped:
            return "not run", "it skipped: " + skip_reason(tests[skipped[0]]["output"]), evidence
        if not ran:
            return "invalid", "it ran no test", evidence
        return "survived", "it passed", evidence
    if not failed:
        return "error", "it failed with no failing test: " + first_line(text), evidence
    if not want:
        return "invalid", "it failed, but the fault names no assertion for it", evidence
    for w in want:
        under = [n for n in failed if n == w["test"] or n.startswith(w["test"] + "/")]
        hit = [(n, x.strip()) for n in under for x in tests[n]["output"] if w["line"] in x]
        if not hit:
            return "invalid", f"it failed, but not on {w['test']} printing {w['line']!r}", evidence
        evidence["matched"].append(f"{hit[0][0]}: {hit[0][1]}")
    return (
        "caught",
        "it failed on " + "; ".join(f"{w['test']}: {w['line']}" for w in want),
        evidence,
    )


def said(output: list[str]) -> list[str]:
    """The lines of a failing test that say why: its assertions, and the
    assertions of a Node suite it ran, first."""
    lines = [x.strip() for x in output if x.strip() and not x.strip().startswith(("=== ", "--- "))]
    first = [x for x in lines if re.search(r"\b\w*Error\b", x)]
    rest = [x for x in lines if x not in first and not re.search(r"_test\.go:\d+: node --test", x)]
    out: list[str] = []
    for x in first + rest:
        if x not in out:
            out.append(x)
    return out


def first_line(text: str) -> str:
    return next((x.strip()[:200] for x in text.splitlines() if x.strip()), "")


def line_at(text: str, at: int) -> str:
    start = text.rfind("\n", 0, at) + 1
    end = text.find("\n", at)
    return text[start : end if end >= 0 else len(text)].strip()[:200]


def skip_reason(output: list[str]) -> str:
    lines = [x.strip() for x in output if x.strip() and not x.strip().startswith(("=== ", "--- "))]
    return lines[0][:200] if lines else ""


# Running.


class Stopped(Exception):
    pass


def stop(signum: int, _frame: object) -> None:
    raise Stopped(signal.Signals(signum).name)


def execute(cmd: list[str], env: dict[str, str] | None = None) -> tuple[int | None, str, float]:
    start = time.monotonic()
    try:
        done = subprocess.run(
            cmd, cwd=MODULE, capture_output=True, text=True, check=False, timeout=TIMEOUT_S, env=env
        )
        code: int | None = done.returncode
        out = done.stdout + done.stderr
    except subprocess.TimeoutExpired as e:
        code = None
        out = (
            (e.stdout or b"").decode(errors="replace")
            if isinstance(e.stdout, bytes)
            else (e.stdout or "")
        )
    return code, out, round(time.monotonic() - start, 1)


def node_cmd(f: dict[str, Any]) -> list[str]:
    return [
        "node",
        "--test",
        "--test-reporter=spec",
        *(str(Path("internal/front/ts") / t) for t in f["tests"]),
    ]


def go_cmd(g: dict[str, Any]) -> list[str]:
    return [
        "go",
        "test",
        "-json",
        "-count=1",
        f"-timeout={TIMEOUT_S - 30}s",
        "-run",
        g["run"],
        g["package"],
    ]


def run_kinds() -> set[str]:
    """The kinds of test a run runs, as LOOPRAIL_FAULT_KINDS says: every
    kind when it is unset or empty."""
    asked = {k.strip() for k in os.environ.get("LOOPRAIL_FAULT_KINDS", "").split(",") if k.strip()}
    unknown = asked - {"node", "new", "old"}
    if unknown:
        raise SystemExit("LOOPRAIL_FAULT_KINDS: no kind " + ", ".join(sorted(unknown)))
    return asked or {"node", "new", "old"}


def checks(f: dict[str, Any]) -> list[dict[str, Any]]:
    """The tests a fault names, each with its kind, its command and the
    failures it must show, of the kinds the run runs (run_kinds)."""
    run = run_kinds()
    out = []
    if not f.get("site"):
        out.append(
            {
                "kind": "node",
                "test": " ".join(f["tests"]),
                "cmd": node_cmd(f),
                "fails": f.get("fails", []),
            }
        )
    for kind in ("new", "old"):
        for g in f[kind]:
            out.append(
                {
                    "kind": kind,
                    "test": g["run"],
                    "package": g["package"],
                    "cmd": go_cmd(g),
                    "fails": g.get("fails", []),
                }
            )
    return [c for c in out if c["kind"] in run]


def judge(c: dict[str, Any], exit: int | None, out: str) -> tuple[str, str, dict[str, list[str]]]:
    if c["kind"] == "node":
        return judge_node(exit, out, c["fails"])
    return judge_go(exit, out, c["test"], c["fails"])


def keep(name: str, c: dict[str, Any], out: str) -> None:
    if LOGS is not None:
        LOGS.mkdir(parents=True, exist_ok=True)
        (LOGS / f"{name}.txt").write_text(" ".join(c["cmd"]) + "\n\n" + out)


def key(c: dict[str, Any]) -> str:
    return " ".join(c["cmd"])


def generate(pkg: str) -> tuple[bool, str]:
    code, out, _ = execute(["go", "generate", pkg])
    return code == 0, out


def snapshot() -> dict[Path, bytes]:
    files: dict[Path, bytes] = {}
    for base, glob in GENERATED:
        for p in base.glob(glob):
            if p.is_file():
                files[p] = p.read_bytes()
    return files


def restore(snap: dict[Path, bytes]) -> list[str]:
    """Puts every generated file back as snap holds it, removes those it
    does not hold, and returns those it changed."""
    changed = []
    for p in snapshot():
        if p not in snap:
            p.unlink()
            changed.append(str(p.relative_to(ROOT)))
    for p, b in snap.items():
        if not p.is_file() or p.read_bytes() != b:
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(b)
            changed.append(str(p.relative_to(ROOT)))
    return changed


# SOURCES are the folders whose content a run's outcomes rest on: the
# pages, the tests, the faults and this script. tree records the Git tree id
# of each as the run found it, committed or not, so the commit that holds
# the same content can be found: `git rev-parse <commit>:looprail`.
SOURCES = ("looprail", "nix/dev")


def tree() -> dict[str, Any]:
    def git(*args: str, env: dict[str, str] | None = None) -> str:
        return subprocess.run(
            ["git", *args], cwd=ROOT, capture_output=True, text=True, check=False, env=env
        ).stdout

    status = [line[3:] for line in git("status", "--porcelain").splitlines()]
    with tempfile.TemporaryDirectory() as d:
        # A copy of the index, so the real one is left as it is.
        env = {**os.environ, "GIT_INDEX_FILE": str(Path(d) / "index")}
        git("read-tree", "HEAD", env=env)
        git("add", "-A", env=env)
        trees = {f: git("write-tree", f"--prefix={f}/", env=env).strip() for f in SOURCES}
    return {
        "revision": git("rev-parse", "HEAD").strip(),
        "dirty": bool(status),
        "changed": status,
        "trees": trees,
        "time": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "loadavg": Path("/proc/loadavg").read_text().strip()
        if Path("/proc/loadavg").exists()
        else "",
        "node": subprocess.run(
            ["node", "--version"], capture_output=True, text=True, check=False
        ).stdout.strip(),
    }


def logs(out: Path) -> Path:
    """Where a run writing out keeps each test's whole output: under .tmp/,
    which Git ignores, wherever out is."""
    return ROOT / ".tmp" / "web-faults" / f"{out.stem}.logs"


def build_all() -> None:
    for pkg in sorted(set(PAGES.values())):
        ok, out = generate(pkg)
        if not ok:
            raise SystemExit(f"go generate {pkg} with no fault:\n{out}")


def run_faults(
    faults: list[dict[str, Any]],
    execute_check: Callable[[dict[str, Any], dict[str, Any] | None], tuple[int | None, str, float]]
    | None = None,
    regenerate: Callable[[str], tuple[bool, str]] = generate,
) -> dict[str, Any]:
    """Runs the control, then each fault of faults alone, and returns what
    run writes. execute_check and regenerate stand in for running a test
    and go generate, as the tests of this script do."""
    run_check = execute_check or (lambda c, _f: execute(c["cmd"]))
    result: dict[str, Any] = {
        "tree": tree(),
        "order": [f["id"] for f in faults],
        "control": {},
        "faults": [],
    }
    snap = snapshot()
    sources = {f["file"]: source(f).read_bytes() for f in faults}
    control: dict[str, dict[str, Any]] = {}
    for f in faults:
        for c in checks(f):
            if key(c) in control:
                continue
            code, out, s = run_check(c, None)
            keep(f"control-{len(control)}", c, out)
            outcome, why, evidence = judge({**c, "fails": []}, code, out)
            control[key(c)] = {
                "kind": c["kind"],
                "test": c["test"],
                "passed": outcome == "survived",
                "why": why,
                "exit": code,
                "s": s,
                "evidence": evidence,
            }
    result["control"] = control
    stopped = ""
    for f in faults:
        if stopped:
            result["faults"].append(skipped(f, "the run was stopped: " + stopped))
            continue
        try:
            result["faults"].append(one(f, control, snap, sources, run_check, regenerate))
        except Stopped as e:
            stopped = str(e)
            result["faults"].append(skipped(f, "the run was stopped: " + stopped))
    result["tree"]["end"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    return result


def skipped(f: dict[str, Any], why: str) -> dict[str, Any]:
    return {
        **head(f),
        "applied": False,
        "tests": [row(c, "not run", why, None, 0.0, None) for c in checks(f)],
    }


def head(f: dict[str, Any]) -> dict[str, Any]:
    return {"id": f["id"], "group": f["group"], "says": f["says"], "file": f["file"]}


def row(
    c: dict[str, Any],
    outcome: str,
    why: str,
    exit: int | None,
    s: float,
    evidence: dict[str, list[str]] | None,
) -> dict[str, Any]:
    r = {
        "kind": c["kind"],
        "test": c["test"],
        "outcome": outcome,
        "why": why,
        "exit": exit,
        "s": s,
        "evidence": evidence or {"matched": [], "failures": []},
    }
    if "package" in c:
        r["package"] = c["package"]
    return r


def one(
    f: dict[str, Any],
    control: dict[str, dict[str, Any]],
    snap: dict[Path, bytes],
    sources: dict[str, bytes],
    run_check: Callable[[dict[str, Any], dict[str, Any] | None], tuple[int | None, str, float]],
    regenerate: Callable[[str], tuple[bool, str]],
) -> dict[str, Any]:
    path = source(f)
    src = sources[f["file"]]
    text = src.decode()
    r: dict[str, Any] = {**head(f), "applied": False, "tests": []}
    if text.count(f["find"]) != 1:
        why = f"{f['find']!r} is not in {f['file']} once"
        r["tests"] = [row(c, "invalid", why, None, 0.0, None) for c in checks(f)]
        return r
    pkg = page_of(f)
    try:
        path.write_text(text.replace(f["find"], f["replace"]))
        r["applied"] = True
        if pkg:
            ok, out = regenerate(pkg)
            if not ok:
                why = f"go generate {pkg} failed with the fault: " + first_line(out)
                r["generate"] = "error"
                r["tests"] = [row(c, "not run", why, None, 0.0, None) for c in checks(f)]
                return r
        for c in checks(f):
            ctl = control[key(c)]
            if not ctl["passed"]:
                r["tests"].append(
                    row(c, "invalid", "it fails with no fault: " + ctl["why"], None, 0.0, None)
                )
                continue
            code, out, s = run_check(c, f)
            keep(f"{f['id']}-{len(r['tests'])}", c, out)
            outcome, why, evidence = judge(c, code, out)
            r["tests"].append(row(c, outcome, why, code, s, evidence))
    finally:
        path.write_bytes(src)
        r["restored"] = restore(snap)
        if path.read_bytes() != src or snapshot() != snap:
            raise SystemExit(
                f"{f['id']}: the source or the generated files are not back as they were"
            )
    return r


def all_faults() -> list[dict[str, Any]]:
    """The faults of FAULTS, then those of SITE_FAULTS, marked site."""
    faults: list[dict[str, Any]] = json.loads(FAULTS.read_text())
    if SITE_FAULTS.exists():
        faults += [{**f, "site": True} for f in json.loads(SITE_FAULTS.read_text())]
    return faults


def load(ids: list[str], path: Path | None = None) -> list[dict[str, Any]]:
    """The faults named, or every fault, of all_faults, or of path when given."""
    faults: list[dict[str, Any]] = json.loads(path.read_text()) if path else all_faults()
    by = {f["id"]: f for f in faults}
    unknown = [i for i in ids if i not in by]
    if unknown:
        raise SystemExit("no fault " + ", ".join(unknown))
    return [by[i] for i in ids] if ids else faults


def run(out: Path, ids: list[str], path: Path | None = None) -> int:
    global LOGS
    LOGS = logs(out)
    faults = load(ids, path)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    build_all()
    result = run_faults(faults)
    write(out, result)
    for r in result["faults"]:
        print(
            json.dumps(
                {"id": r["id"], **{t["test"]: t["outcome"] for t in r["tests"]}}, ensure_ascii=False
            )
        )
    print(tables([result]))
    return 0


def write(out: Path, data: dict[str, Any]) -> None:
    """Writes data to out as JSON, with the checkout, the temp folder and the
    home folder in its paths as <root>, <tmp> and ~, so it can be published."""
    text = json.dumps(data, indent=1, ensure_ascii=False)
    out.write_text(
        toolchain.scrub(
            text, str(ROOT), os.environ.get("TMPDIR") or tempfile.gettempdir(), str(Path.home())
        )
        + "\n"
    )


def outcomes(result: dict[str, Any]) -> dict[str, str]:
    return {
        f"{r['id']} {t['kind']} {t['test']}": t["outcome"]
        for r in result["faults"]
        for t in r["tests"]
    }


def same(runs: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Whether each test's outcome is the same in every run of runs, and
    those that differ."""
    keys = sorted({k for r in runs.values() for k in outcomes(r)})
    differ = {}
    for k in keys:
        seen = {name: outcomes(r).get(k, "absent") for name, r in runs.items()}
        if len(set(seen.values())) > 1:
            differ[k] = seen
    return {"same": not differ, "differ": differ}


def order(out: Path, ids: list[str]) -> int:
    global LOGS
    LOGS = logs(out)
    faults = load(ids)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    build_all()
    runs: dict[str, Any] = {"forward": run_faults(faults)}
    alone = [run_faults([f]) for f in faults]
    runs["alone"] = {
        **alone[0],
        "order": ids,
        "control": {k: c for a in alone for k, c in a["control"].items()},
        "faults": [r for a in alone for r in a["faults"]],
    }
    runs["reverse"] = run_faults(list(reversed(faults)))
    verdict = same(runs)
    write(out, {"ids": ids, **verdict, "runs": runs})
    print(json.dumps(verdict, ensure_ascii=False))
    return 0 if verdict["same"] else 1


# The tables.


def tables(results: list[dict[str, Any]]) -> str:
    """One table a group: each fault a row, each test a column, each cell
    the outcome, ✓ caught and ✗ survived; a blank cell, a test the fault
    does not name. The control and the tree come after."""
    by: dict[str, dict[str, Any]] = {}
    for res in results:
        for r in res["faults"]:
            if r["id"] not in by:
                by[r["id"]] = {**r, "tests": list(r["tests"])}
                continue
            tests = by[r["id"]]["tests"]
            for t in r["tests"]:
                at = [
                    i
                    for i, o in enumerate(tests)
                    if (o["kind"], o["test"]) == (t["kind"], t["test"])
                ]
                if at:
                    tests[at[0]] = t
                else:
                    tests.append(t)
    order_ids = [f["id"] for f in all_faults() if f["id"] in by]
    out = []
    known = (
        "map",
        "controls",
        "history",
        "simple",
        "theme",
        "release",
        "search",
        "content",
        "navigation",
        "cli",
        "requests",
        "failure",
        "signal",
        "migrate",
        "drafts",
        "keys",
        "trail",
        "flat",
        "link",
        "notes",
    )
    seen = dict.fromkeys(by[i]["group"] for i in order_ids)
    groups = list(known) + [g for g in seen if g not in known]
    for group in groups:
        rows = [by[i] for i in order_ids if by[i]["group"] == group]
        if not rows:
            continue
        # A Go test named as new by one fault and old by another, or both,
        # has a column of each kind.
        seen: dict[str, set[str]] = {}
        for r in rows:
            for t in r["tests"]:
                if t["kind"] != "node":
                    seen.setdefault(t["test"], set()).add(t["kind"])
        both = {n for n, k in seen.items() if len(k) > 1}

        def column(t: dict[str, Any]) -> str:
            name = test_column(t)
            return f"{name} ({t['kind']})" if t["test"] in both else name

        cols: list[str] = []
        for r in rows:
            for t in r["tests"]:
                name = column(t)
                if name not in cols:
                    cols.append(name)
        out.append(f"#### {group}\n")
        out.append("| Fault | " + " | ".join(cols) + " |")
        out.append("| --- |" + " --- |" * len(cols))
        for r in rows:
            cells = {column(t): MARK[t["outcome"]] for t in r["tests"]}
            out.append(f"| {r['says']} | " + " | ".join(cells.get(c, "") for c in cols) + " |")
        out.append("")
    out.append("| Control, no fault | Passed | s |")
    out.append("| --- | --- | --- |")
    for res in results:
        for c in res["control"].values():
            out.append(
                f"| {c['test']} | {'yes' if c['passed'] else 'no: ' + c['why']} | {c['s']} |"
            )
    out.append("")
    for res in results:
        t = res["tree"]
        changes = "with changes" if t["dirty"] else "clean"
        out.append(f"- `{t['revision'][:8]}`, {changes}, {t['time']}, load {t['loadavg']}")
    return "\n".join(out)


def test_column(t: dict[str, Any]) -> str:
    if t["kind"] == "node":
        return t["test"].split("/")[-1].removesuffix(".ts")
    return t["test"].strip("^$").replace("$/^", "/")


# The history check's CPU from the trace.

HISTORY = "TestLiveStateViewTruncatedHistory"


def history_of(sample: dict[str, Any]) -> dict[str, Any]:
    runs = [
        e for e in sample.get("trace", []) if e.get("kind") == "node" and e.get("test") == HISTORY
    ]
    call = next((g for g in sample["go_calls"] if "-run ^TestLive[A-O]" in g["args"]), None)
    return {
        "id": sample["id"],
        "tree": sample.get("tree", {}),
        "node_runs": len(runs),
        "cpu_ms": round(sum(e["user_ms"] + e["sys_ms"] for e in runs), 1),
        "wall_ms": round(sum(e["wall_ms"] for e in runs), 1),
        # The go call web_baseline names TestLive[A-O]: it does not run
        # the history check, which sorts after O.
        "live_a_to_o_cpu_ms": round(call["cpu_ms"], 1) if call else None,
        "check_cpu_ms": round(sample["measure"]["cpu_usage_ms"], 1),
        "check_wall_ms": round(sample["measure"]["wall_ms"], 1),
        "loadavg": sample.get("tree", {}).get("loadavg"),
    }


def history(paths: list[Path]) -> dict[str, Any]:
    if not paths or len(paths) % 2:
        raise SystemExit("history needs pairs of samples: BASE BRANCH")
    pairs = []
    for base_path, branch_path in zip(paths[::2], paths[1::2]):
        base = history_of(json.loads(base_path.read_text()))
        branch = history_of(json.loads(branch_path.read_text()))
        pairs.append(
            {
                "base": base,
                "branch": branch,
                "saved_cpu_s": round((base["cpu_ms"] - branch["cpu_ms"]) / 1e3, 2),
                "ratio": round(branch["cpu_ms"] / base["cpu_ms"], 3) if base["cpu_ms"] else None,
            }
        )
    return {"test": HISTORY, "pairs": pairs}


def history_table(h: dict[str, Any]) -> str:
    out = [
        "| Sample | Revision | Changes | Node runs | History CPU s | History wall s"
        " | `^TestLive[A-O]` CPU s | Check CPU s | Load |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for p in h["pairs"]:
        for side in ("base", "branch"):
            s = p[side]
            t = s["tree"]
            cells = [
                f"{side} `{s['id'][:13]}`",
                f"`{t.get('revision', '')[:8]}`",
                "yes" if t.get("dirty") else "no",
                str(s["node_runs"]),
                f"{s['cpu_ms'] / 1e3:.2f}",
                f"{s['wall_ms'] / 1e3:.2f}",
                f"{s['live_a_to_o_cpu_ms'] / 1e3:.2f}",
                f"{s['check_cpu_ms'] / 1e3:.2f}",
                s["loadavg"] or "not recorded",
            ]
            out.append("| " + " | ".join(cells) + " |")
        out.append(f"| saved | | | | {p['saved_cpu_s']:.2f} | | | | |")
    return "\n".join(out)


# The check's budget on two CPUs.

# PARTS are the tests of run 1, render's -skip ^TestLive[A-O], whose CPU
# the samples cannot split from their run: they start no traced Node run.
# parts runs each in render's test binary alone, and the binary with no
# test, whose cost each includes.
PARTS = {
    "binary alone": "^$",
    "fault checks": "^TestTheNodeTestsRejectTheirFaults$",
    "lint": "^TestPageScriptsLint(CatchesEachRule)?$",
}
CPUS = "2,3"


def parts(out: Path, rounds: int) -> int:
    """Times PARTS in render's test binary, rounds times each, on CPUS with
    GOMAXPROCS=2 and CI=true, as the pinned-2cpu profile runs the check."""
    work = Path(os.environ.get("TMPDIR") or tempfile.gettempdir()) / "web-faults-parts"
    work.mkdir(parents=True, exist_ok=True)
    binary = work / "render.test"
    code, text, _ = execute(["go", "test", "-c", "-o", str(binary), "./internal/front/render"])
    if code != 0:
        raise SystemExit("go test -c ./internal/front/render:\n" + text)
    env = {**os.environ, "GOMAXPROCS": "2", "CI": "true"}
    result: dict[str, Any] = {"tree": tree(), "cpus": CPUS, "rounds": rounds, "parts": {}}
    for _ in range(rounds):
        for name, pattern in PARTS.items():
            cmd = ["taskset", "-c", CPUS, str(binary), "-test.count=1", "-test.run", pattern]
            began = time.perf_counter()
            child = subprocess.Popen(
                cmd,
                cwd=FRONT / "render",
                env=env,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            _, status, usage = os.wait4(child.pid, 0)
            p = result["parts"].setdefault(name, {"cpu_s": [], "wall_s": [], "exit": []})
            p["cpu_s"].append(round(usage.ru_utime + usage.ru_stime, 3))
            p["wall_s"].append(round(time.perf_counter() - began, 3))
            p["exit"].append(os.waitstatus_to_exitcode(status))
    write(out, result)
    print(json.dumps(result["parts"]))
    return 0


def sample_of(d: Path) -> dict[str, Any]:
    """What budget keeps of a sample folder of web_baseline.py or
    ts_toolchain.py: its tree and load, its total, each go call, each Node
    run of the trace and each tsc call, with their starts from the
    sample's."""
    r, env, calls = toolchain.read_sample(d)
    m = r["measure"]
    return {
        "id": r["id"],
        "profile": r["profile"],
        "cache": r["cache"],
        "tree": {k: env.get(k) for k in ("revision", "dirty", "time", "loadavg")},
        "exit": r["exit"],
        "retried": r["retried"],
        "wall_ms": round(m["wall_ms"], 1),
        "cpu_ms": round(m["cpu_usage_ms"], 1),
        "memory_peak_kib": m["memory_peak_kib"],
        "browser": {k: r["browser"][k] for k in ("launches", "tabs", "navigations", "node_runs")},
        "steps": [
            {
                k: round(g[k], 3) if isinstance(g[k], float) else g[k]
                for k in ("args", "start_s", "end_s", "wall_ms", "cpu_ms")
            }
            for g in r["go_calls"]
        ],
        "node": [
            {
                "test": e["test"],
                "binary": e["binary"],
                "start_s": e["start"],
                "cpu_ms": round(e["user_ms"] + e["sys_ms"], 1),
            }
            for e in r["trace"]
            if e["kind"] == "node"
        ],
        "tsc": [
            {
                "args": c["args"][:3],
                "start_s": round(c["start"] - m["start"], 3),
                "cpu_ms": c["cpu_ms"],
            }
            for c in calls
        ],
    }


def step_name(args: str) -> str:
    return re.sub(r"^test -count=1 -timeout=\S+ ", "", args)


def budget_of(samples: list[dict[str, Any]], measured: dict[str, Any]) -> dict[str, Any]:
    """Each sample's CPU split so the parts add up to its total: each step,
    the go calls the check makes one after another, and within each the
    tsc calls and the traced Node runs that started in it, and what is left,
    the Go test binaries, Chromium, the site's build and every process the
    trace does not see. Run 1's fault checks and lint, measured apart in
    parts, are taken from what is left of it, net of the binary alone."""

    def median(name: str) -> float:
        return statistics.median(measured["parts"][name]["cpu_s"])

    apart = {n: round(median(n) - median("binary alone"), 2) for n in ("fault checks", "lint")}
    out = []
    for smp in samples:
        # Each tsc call and Node run belongs to the step it started in. A
        # page build that started in no go generate call means the clocks
        # or the steps are not what the budget assumes, so it stops.
        def step_of(x: dict[str, Any]) -> int | None:
            for i, g in enumerate(smp["steps"]):
                if g["start_s"] <= x["start_s"] <= g["end_s"]:
                    return i
            return None

        tsc_in: dict[int | None, float] = {}
        for x in smp["tsc"]:
            k = step_of(x)
            if toolchain.generated(x) and (
                k is None or not smp["steps"][k]["args"].startswith("generate")
            ):
                raise SystemExit(
                    f"{smp['id']}: the page build {x['args']} started outside go generate"
                )
            tsc_in[k] = tsc_in.get(k, 0.0) + x["cpu_ms"] / 1e3
        node_in: dict[int | None, float] = {}
        for x in smp["node"]:
            k = step_of(x)
            node_in[k] = node_in.get(k, 0.0) + x["cpu_ms"] / 1e3
        steps = []
        for i, g in enumerate(smp["steps"]):
            tsc, node = tsc_in.get(i, 0.0), node_in.get(i, 0.0)
            cpu = g["cpu_ms"] / 1e3
            parts_in = apart if "-skip ^TestLive[A-O]" in g["args"] else {}
            steps.append(
                {
                    "step": step_name(g["args"]),
                    "wall_s": round(g["wall_ms"] / 1e3, 2),
                    "cpu_s": round(cpu, 2),
                    "tsc_cpu_s": round(tsc, 2),
                    "node_cpu_s": round(node, 2),
                    **{f"{k}_cpu_s": v for k, v in parts_in.items()},
                    "rest_cpu_s": round(cpu - tsc - node - sum(parts_in.values()), 2),
                }
            )
        unplaced = round(tsc_in.get(None, 0.0) + node_in.get(None, 0.0), 2)
        total = smp["cpu_ms"] / 1e3
        out.append(
            {
                "id": smp["id"],
                "wall_s": round(smp["wall_ms"] / 1e3, 2),
                "cpu_s": round(total, 2),
                "steps": steps,
                "wrapping_cpu_s": round(total - sum(float(x["cpu_s"]) for x in steps), 2),
                "steps_wall_s": round(sum(float(x["wall_s"]) for x in steps), 2),
                # tsc and Node CPU that started in no step, so in the wrapping.
                "unplaced_cpu_s": unplaced,
            }
        )
    return {"apart": apart, "samples": out}


def budget(dest: Path, measured_path: Path, dirs: list[Path]) -> int:
    samples = [sample_of(d) for d in dirs]
    measured = json.loads(measured_path.read_text())
    write(dest, {"parts": measured, "samples": samples, "budget": budget_of(samples, measured)})
    print(budget_table(json.loads(dest.read_text())))
    return 0


def budget_table(data: dict[str, Any]) -> str:
    """The budget of the sample of median CPU, whose rows add up to its
    total, with each row's range over every sample. It computes the budget
    again from the samples data holds, and fails when that differs from
    the one data records."""
    b = budget_of(data["samples"], data["parts"])
    if b != data["budget"]:
        raise SystemExit("the budget computed from the samples is not the one recorded")
    ss = sorted(b["samples"], key=lambda x: x["cpu_s"])
    mid = ss[len(ss) // 2]

    def span(values: list[float]) -> str:
        return f"{min(values):.2f} to {max(values):.2f}"

    def line(*cells: str) -> str:
        return "| " + " | ".join(cells) + " |"

    rows = [
        f"Sample `{mid['id']}`, the median of {len(ss)} by CPU; the ranges are over all {len(ss)}.",
        "",
        line(
            "Step, in order",
            "Wall s",
            "CPU s",
            "tsc CPU s",
            "Traced Node CPU s",
            "Measured apart CPU s",
            "The rest CPU s",
            "CPU s, range",
        ),
        line(*["---"] * 8),
    ]
    for i, st in enumerate(mid["steps"]):
        apart = (
            "; ".join(
                f"{k.removesuffix('_cpu_s')} {v:.2f}"
                for k, v in st.items()
                if k.endswith("_cpu_s") and k.removesuffix("_cpu_s") in b["apart"]
            )
            or "–"
        )
        rows.append(
            line(
                f"`{st['step']}`",
                f"{st['wall_s']:.2f}",
                f"{st['cpu_s']:.2f}",
                f"{st['tsc_cpu_s']:.2f}",
                f"{st['node_cpu_s']:.2f}",
                apart,
                f"{st['rest_cpu_s']:.2f}",
                span([x["steps"][i]["cpu_s"] for x in ss]),
            )
        )
    wrap = span([x["wrapping_cpu_s"] for x in ss])
    rows.append(
        line(
            "The shell and the check's wrapping",
            f"{mid['wall_s'] - mid['steps_wall_s']:.2f}",
            f"{mid['wrapping_cpu_s']:.2f}",
            *[""] * 4,
            wrap,
        )
    )
    total = span([x["cpu_s"] for x in ss])
    rows.append(
        line(
            "**The whole check**",
            f"**{mid['wall_s']:.2f}**",
            f"**{mid['cpu_s']:.2f}**",
            *[""] * 4,
            total,
        )
    )
    rows += ["", "| The same CPU by kind | CPU s | CPU s, range |", "| --- | --- | --- |"]
    for name, value in kinds(mid).items():
        rows.append(f"| {name} | {value:.2f} | {span([kinds(x)[name] for x in ss])} |")
    return "\n".join(rows)


def kinds(b: dict[str, Any]) -> dict[str, float]:
    """A sample's budget by the kind of work, each process once: the rows add
    up to its total."""
    gen = b["steps"][0]
    tests = b["steps"][1:]
    out = {
        "tsc: go generate's page builds": gen["tsc_cpu_s"],
        "tsc: the tests' strict checks and suite builds": sum(x["tsc_cpu_s"] for x in tests),
        "go generate's go, the stamp and the packs": gen["rest_cpu_s"],
        "Node: the traced component and journey runs": sum(x["node_cpu_s"] for x in b["steps"]),
        "Node: the 18 fault checks, measured apart": sum(
            x.get("fault checks_cpu_s", 0.0) for x in tests
        ),
        "Biome's lint and its rules, measured apart": sum(x.get("lint_cpu_s", 0.0) for x in tests),
        "The rest of the test steps: Go test binaries, Chromium, the site's build": sum(
            x["rest_cpu_s"] for x in tests
        ),
        "The shell and the check's wrapping": b["wrapping_cpu_s"],
    }
    return {k: round(v, 2) for k, v in out.items()}


# The check's CPU by the kind of process.

# KINDS name a process of the check by its executable, the first match.
# A go generate step's other programs are the ones go run builds there:
# the stamp and pack write the offline single-file pages and the packed
# docs, the rest generate code.
KINDS = [
    ("Chromium", re.compile(r"chrom")),
    ("Node", re.compile(r"^node$")),
    ("tsc", re.compile(r"^tsc")),
    ("Biome", re.compile(r"^biome$")),
    ("Go test binaries", re.compile(r"\.test$")),
    ("Go compiling and linking", re.compile(r"^(compile|link|asm|cgo|vet|buildid)$")),
    ("the go command", re.compile(r"^go$")),
    ("offline packing: stamp and pack", re.compile(r"^(stamp|pack)$")),
]
POLL_S = 0.02


def kind_of(name: str, step: str) -> str:
    for kind, pattern in KINDS:
        if pattern.search(name):
            return kind
    if step.startswith("generate"):
        return "go generate's code generators"
    return "the shell and the check's wrapping"


def proc_stat(pid: int) -> tuple[int, float] | None:
    """A process's parent and its own CPU, user and system, in seconds: all
    its threads, live and ended, and none of its children's."""
    raw = baseline.read(f"/proc/{pid}/stat")
    if not raw:
        return None
    fields = raw[raw.rfind(")") + 2 :].split()
    tick = os.sysconf("SC_CLK_TCK")
    return int(fields[1]), (int(fields[11]) + int(fields[12])) / tick


def exe_of(pid: int) -> str:
    try:
        return os.readlink(f"/proc/{pid}/exe")
    except OSError:
        return ""


def identity(pid: int) -> dict[str, Any]:
    """A process's name, the file it runs, as Chromium's children name
    themselves /proc/self/exe and rewrite their command line, and the first
    words of its command line."""
    name = os.path.basename(exe_of(pid))
    argv = baseline.read(f"/proc/{pid}/cmdline").replace("\0", " ").split()
    first = os.path.basename(argv[0]) if argv else ""
    # A script runs as its interpreter: the script's name says which.
    if name.startswith(("python", "nu", "bash", "sh")) or not name:
        name = first or name
    return {"name": name, "argv": [a[:300] for a in argv[:12]]}


class Poller:
    """Reads the CPU of each process in a scope every POLL_S from outside
    it. A process's CPU is the last read of it, so it misses what a process
    spends after its last read, and the processes that end between two."""

    def __init__(self, unit: str) -> None:
        self.unit = unit
        self.procs: dict[int, dict[str, Any]] = {}
        self.polls = 0

    def poll(self) -> None:
        found = list(Path("/sys/fs/cgroup").glob(f"user.slice/*/*/app.slice/{self.unit}.scope"))
        if not found:
            return
        self.polls += 1
        for pid in (int(p) for p in baseline.read(found[0] / "cgroup.procs").split()):
            st = proc_stat(pid)
            if st is None:
                continue
            p = self.procs.get(pid)
            if p is None:
                fresh: dict[str, Any] = {"pid": pid, "ppid": st[0], "exe": ""}
                p = self.procs[pid] = fresh
            # A child read between its fork and its exec still runs its
            # parent, and a wrapper execs what it wraps: the name is read
            # again each time the file it runs changes, and the last counts.
            # An ended process not yet reaped has its last CPU but no file:
            # it keeps the name it had.
            exe = exe_of(pid)
            if exe and (exe != p.get("exe") or p.get("name") in ("bash", "sh", "env")):
                p["exe"] = exe
                p.update(identity(pid))
            p.setdefault("name", "")
            p.setdefault("argv", [])
            p["cpu_s"] = st[1]


def split(out: Path) -> int:
    """Runs check web once as the pinned-2cpu warm sample does, with no
    stand-in and no trace, polling each process's CPU, and writes out."""
    spec = baseline.PROFILES["pinned-2cpu"]
    sid = time.strftime("%Y%m%dT%H%M%S") + "-pinned-2cpu-warm-split"
    dest = ROOT / ".tmp" / "web-faults" / sid
    dest.mkdir(parents=True)
    unit = "web-faults-" + sid
    env = dict(os.environ, **spec["env"], LOOPRAIL_DEV_SRC=str(ROOT / "nix/dev/looprail-dev"))
    cmd = ["systemd-run", "--user", "--scope", "--quiet", f"--unit={unit}"]
    for prop in spec["props"]:
        cmd += ["-p", prop]
    cmd += ["--", "taskset", "-c", spec["cpus"], sys.executable, "-I", "-S"]
    cmd += [
        str(HERE.with_name("web_baseline.py")),
        "inner",
        str(dest),
        "--",
        "looprail-dev",
        "check",
        "web",
    ]
    poller = Poller(unit)
    started = tree()
    child = subprocess.Popen(cmd, cwd=ROOT, env=env)
    while child.poll() is None:
        poller.poll()
        time.sleep(POLL_S)
    measure = json.loads(baseline.read(dest / "measure.json") or "{}")
    stderr = baseline.read(dest / "stderr.log")
    write(
        out,
        {
            "id": sid,
            "tree": started,
            "exit": child.returncode,
            "retried": "running it once more" in stderr,
            "wall_s": round(measure.get("wall_ms", 0) / 1e3, 2),
            "cpu_s": round(measure.get("cpu_usage_ms", 0) / 1e3, 2),
            "polls": poller.polls,
            "poll_s": POLL_S,
            # split_of reads a go process's arguments for its step; the
            # others' are left out.
            "processes": [
                {
                    k: round(v, 2) if k == "cpu_s" else v
                    for k, v in p.items()
                    if k != "exe" and (k != "argv" or p["name"] == "go")
                }
                for p in poller.procs.values()
            ],
        },
    )
    print(split_table([json.loads(out.read_text())]))
    return 0 if child.returncode == 0 else 1


def split_of(run: dict[str, Any]) -> dict[str, Any]:
    """A split run's CPU by step and kind: each process's own CPU, under
    the go generate or go test call it descends from, and what no read
    saw, the scope's total less their sum."""
    procs = {p["pid"]: p for p in run["processes"]}

    def step(p: dict[str, Any]) -> str:
        seen = set()
        while p and p["pid"] not in seen:
            seen.add(p["pid"])
            if p["name"] == "go" and len(p["argv"]) > 1 and p["argv"][1] in ("test", "generate"):
                return step_name(" ".join(p["argv"][1:])).strip()
            p = procs.get(p["ppid"], {})
        return ""

    cells: dict[str, dict[str, float]] = {}
    for p in run["processes"]:
        st = step(p)
        k = kind_of(p["name"], st)
        row = cells.setdefault(st or "outside the steps", {})
        row[k] = row.get(k, 0.0) + p["cpu_s"]
    seen = sum(v for row in cells.values() for v in row.values())
    return {
        "steps": {st: {k: round(v, 2) for k, v in row.items()} for st, row in cells.items()},
        "seen_cpu_s": round(seen, 2),
        "unseen_cpu_s": round(run["cpu_s"] - seen, 2),
        "cpu_s": run["cpu_s"],
    }


def split_table(runs: list[dict[str, Any]]) -> str:
    """The check's CPU by kind over runs, each run's processes once, and the
    share no read saw. A kind's CPU is the most making it free could save;
    the last column is what the check would still take."""
    splits = [split_of(r) for r in runs]
    kinds: dict[str, list[float]] = {}
    for sp in splits:
        totals: dict[str, float] = {}
        for row in sp["steps"].values():
            for k, v in row.items():
                totals[k] = totals.get(k, 0.0) + v
        for k in {k for s in splits for row in s["steps"].values() for k in row}:
            kinds.setdefault(k, []).append(totals.get(k, 0.0))

    def span(values: list[float]) -> str:
        return f"{min(values):.2f} to {max(values):.2f}" if len(values) > 1 else f"{values[0]:.2f}"

    cpu = [sp["cpu_s"] for sp in splits]
    rows = [
        "| Kind | CPU s | Share of the check | The check without it, CPU s |",
        "| --- | --- | --- | --- |",
    ]
    for k, vs in sorted(kinds.items(), key=lambda kv: -statistics.median(kv[1])):
        m = statistics.median(vs)
        rest = [c - v for c, v in zip(cpu, vs)]
        rows.append(f"| {k} | {span(vs)} | {m / statistics.median(cpu):.1%} | {span(rest)} |")
    unseen = [sp["unseen_cpu_s"] for sp in splits]
    share = statistics.median(unseen) / statistics.median(cpu)
    rows.append(f"| Not seen by any read | {span(unseen)} | {share:.1%} | |")
    rows.append(f"| **The whole check** | **{span(cpu)}** | 100% | |")
    # What is left with both of the largest kinds free.
    both = [c - kinds["Node"][i] - kinds["Chromium"][i] for i, c in enumerate(cpu)]
    rows.append(f"| Node and Chromium together | | | {span(both)} |")
    rows += [
        "",
        "| Step | " + " | ".join(KIND_COLUMNS) + " |",
        "| --- |" + " --- |" * len(KIND_COLUMNS),
    ]
    steps = list(splits[0]["steps"])
    for st in steps:
        cells = []
        for k in KIND_COLUMNS:
            vs = [sp["steps"].get(st, {}).get(k, 0.0) for sp in splits]
            cells.append(span(vs) if any(vs) else "")
        if any(cells):
            rows.append(f"| `{st}` | " + " | ".join(cells) + " |")
    return "\n".join(rows)


KIND_COLUMNS = [
    "Go test binaries",
    "Go compiling and linking",
    "the go command",
    "Chromium",
    "Node",
    "tsc",
    "Biome",
    "offline packing: stamp and pack",
    "go generate's code generators",
]


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    cmd, rest = argv[0], argv[1:]
    if cmd == "run" and len(rest) > 2 and rest[1] == "--faults":
        return run(Path(rest[0]).resolve(), rest[3:], Path(rest[2]).resolve())
    if cmd == "run" and rest:
        return run(Path(rest[0]).resolve(), rest[1:])
    if cmd == "order" and len(rest) > 2:
        return order(Path(rest[0]).resolve(), rest[1:])
    if cmd == "table" and rest:
        print(tables([json.loads(Path(p).read_text()) for p in rest]))
        return 0
    if cmd == "parts" and len(rest) == 2:
        return parts(Path(rest[0]).resolve(), int(rest[1]))
    if cmd == "budget" and len(rest) > 2:
        return budget(Path(rest[0]).resolve(), Path(rest[1]), [Path(p) for p in rest[2:]])
    if cmd == "budget-table" and rest:
        print(budget_table(json.loads(Path(rest[0]).read_text())))
        return 0
    if cmd == "split" and len(rest) == 1:
        return split(Path(rest[0]).resolve())
    if cmd == "split-table" and rest:
        print(split_table([json.loads(Path(p).read_text()) for p in rest]))
        return 0
    if cmd == "history":
        h = history([Path(p) for p in rest])
        print(json.dumps(h, indent=1))
        print(history_table(h))
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    os.environ.setdefault("NO_COLOR", "1")
    sys.exit(main(sys.argv[1:]))
