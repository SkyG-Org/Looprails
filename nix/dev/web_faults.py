"""Which tests catch the faults of the state transitions' slice: each fault
of looprail/internal/front/render/testdata/faults.json, put in its
TypeScript source alone, against the Node tests it names, the new Go tests
and the old journeys beside them, and the history check's CPU from the
samples' Node trace. docs/contributing/web-baseline/state-transitions.md
gives the results.

    web_faults.py run OUT [ID...]
        Runs the faults named, in the order named, or every fault in the
        order of faults.json, from the checkout root in `nix develop`.
        It builds every page first and keeps its sources and generated
        files, then runs each test the faults name with no fault, the
        control. For each fault it changes the source, builds its page
        again, runs the tests, then puts the source and every generated
        file back byte for byte, even when a step fails or it is stopped,
        and checks that they are back. It writes OUT, JSON, and prints one
        line a fault and the Markdown tables.

    web_faults.py order OUT ID...
        Runs the faults in the order named, each alone, then in the
        reverse order, and writes OUT: the three runs and whether each
        test's outcome was the same in all of them. Exits 1 when one
        differs.

    web_faults.py table RESULT...
        Prints the Markdown tables of the run outputs named, the later
        ones' faults over the earlier ones'.

    web_faults.py history BASE BRANCH [BASE BRANCH...]
        Prints, as JSON then Markdown, the CPU of
        TestLiveStateViewTruncatedHistory in each sample of
        docs/contributing/web-baseline/data/state-transitions/ named: the
        user and system CPU of its Node runs from the sample's trace, and
        what each pair saved.

A test's outcome is one of:

- caught: it failed on each assertion the fault names for it, and on no
  build, syntax, panic, timeout or stale script.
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

import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
MODULE = ROOT / "looprail"
FRONT = MODULE / "internal" / "front"
FAULTS = FRONT / "render" / "testdata" / "faults.json"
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
# LOGS, when set, is the folder each test's whole output is written to,
# as <fault or control>-<n>.txt.
LOGS: Path | None = None
OUTCOMES = ("caught", "survived", "invalid", "error", "not run")
MARK = {
    "caught": "✓",
    "survived": "✗",
    "invalid": "invalid",
    "error": "error",
    "not run": "not run",
}

# ASSERTS are the errors a test fails on when it asserts: node:assert's,
# and the Error the check scripts' helpers throw, as want and $ do. Any
# other, such as a TypeError or a ReferenceError, or none, as a timeout,
# is an error of the test, not a catch.
ASSERTS = ("AssertionError", "Error")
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
) -> tuple[str, str, list[str]]:
    """The outcome of a Node run of the tests a fault names: its exit, None
    when it timed out, what it printed, and the failures want of it, each a
    test and its assertion's message. It returns the outcome, why, and the
    evidence: each failure, as its test, error and message."""
    fails = node_failures(out)
    evidence = [f"{f['test']}: {f['error'] or 'no error'} {f['message']}".strip() for f in fails]
    if exit is None:
        return "error", "timed out", evidence
    if exit == 0:
        if re.search(r"^ℹ tests 0$", out, re.MULTILINE):
            return "invalid", "it ran no test", evidence
        return "survived", "it passed", evidence
    if not fails:
        return "error", "it failed with no failing test: " + first_line(out), evidence
    other = [f for f in fails if f["error"] not in ASSERTS]
    if other:
        f = other[0]
        return (
            "error",
            f"{f['test']} failed on {f['error'] or f['message'] or 'no error'}, not an assertion",
            evidence,
        )
    if not want:
        return "invalid", "it failed, but the fault names no assertion for it", evidence
    for w in want:
        if not any(f["test"] == w["test"] and f["message"].startswith(w["message"]) for f in fails):
            return "invalid", f"it failed, but not on {w['test']!r}: {w['message']!r}", evidence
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
) -> tuple[str, str, list[str]]:
    """The outcome of a go test -json run of the pattern run: its exit,
    None when it timed out, what it printed, and the failures want of it,
    each a test, or a test whose subtests it names, and a line one of
    them prints on the assertion. A Node suite the test runs fails as
    judge_node says: on an assertion, or on an error."""
    tests = go_tests(out)
    text = go_text(out)
    failed = sorted(n for n, t in tests.items() if t["action"] == "fail")
    leaves = [n for n in failed if not any(o.startswith(n + "/") for o in failed)]
    evidence = [f"{n}: " + " | ".join(said(tests[n]["output"])[:3])[:400] for n in leaves]
    if exit is None:
        return "error", "timed out", evidence
    if exit != 0:
        for kind, pattern in GO_ERRORS:
            m = pattern.search(text)
            if m:
                return "error", f"{kind}: " + line_at(text, m.start()), evidence
        other = [f for f in node_failures(text) if f["error"] not in ASSERTS]
        if other:
            f = other[0]
            return (
                "error",
                f"{f['test']} failed on {threw(f)}, not an assertion",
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
        if not any(w["line"] in x for n in under for x in tests[n]["output"]):
            return "invalid", f"it failed, but not on {w['test']} printing {w['line']!r}", evidence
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


def checks(f: dict[str, Any]) -> list[dict[str, Any]]:
    """The tests a fault names, each with its kind, its command and the
    failures it must show."""
    out = [
        {
            "kind": "node",
            "test": " ".join(f["tests"]),
            "cmd": node_cmd(f),
            "fails": f.get("fails", []),
        }
    ]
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
    return out


def judge(c: dict[str, Any], exit: int | None, out: str) -> tuple[str, str, list[str]]:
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


def tree() -> dict[str, Any]:
    def git(*args: str) -> str:
        return subprocess.run(
            ["git", *args], cwd=ROOT, capture_output=True, text=True, check=False
        ).stdout

    status = [
        line[3:] for line in git("status", "--porcelain", "--untracked-files=no").splitlines()
    ]
    return {
        "revision": git("rev-parse", "HEAD").strip(),
        "dirty": bool(status),
        "changed": status,
        "time": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "loadavg": Path("/proc/loadavg").read_text().strip()
        if Path("/proc/loadavg").exists()
        else "",
        "node": subprocess.run(
            ["node", "--version"], capture_output=True, text=True, check=False
        ).stdout.strip(),
    }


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
    sources = {f["file"]: (FRONT / f["file"]).read_bytes() for f in faults}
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
        "tests": [row(c, "not run", why, None, 0.0, []) for c in checks(f)],
    }


def head(f: dict[str, Any]) -> dict[str, Any]:
    return {"id": f["id"], "group": f["group"], "says": f["says"], "file": f["file"]}


def row(
    c: dict[str, Any], outcome: str, why: str, exit: int | None, s: float, evidence: list[str]
) -> dict[str, Any]:
    r = {
        "kind": c["kind"],
        "test": c["test"],
        "outcome": outcome,
        "why": why,
        "exit": exit,
        "s": s,
        "evidence": evidence,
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
    path = FRONT / f["file"]
    src = sources[f["file"]]
    text = src.decode()
    r: dict[str, Any] = {**head(f), "applied": False, "tests": []}
    if text.count(f["find"]) != 1:
        why = f"{f['find']!r} is not in {f['file']} once"
        r["tests"] = [row(c, "invalid", why, None, 0.0, []) for c in checks(f)]
        return r
    pkg = page(f["file"])
    try:
        path.write_text(text.replace(f["find"], f["replace"]))
        r["applied"] = True
        if pkg:
            ok, out = regenerate(pkg)
            if not ok:
                why = f"go generate {pkg} failed with the fault: " + first_line(out)
                r["generate"] = "error"
                r["tests"] = [row(c, "not run", why, None, 0.0, []) for c in checks(f)]
                return r
        for c in checks(f):
            ctl = control[key(c)]
            if not ctl["passed"]:
                r["tests"].append(
                    row(c, "invalid", "it fails with no fault: " + ctl["why"], None, 0.0, [])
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


def load(ids: list[str]) -> list[dict[str, Any]]:
    faults: list[dict[str, Any]] = json.loads(FAULTS.read_text())
    by = {f["id"]: f for f in faults}
    unknown = [i for i in ids if i not in by]
    if unknown:
        raise SystemExit("no fault " + ", ".join(unknown))
    return [by[i] for i in ids] if ids else faults


def run(out: Path, ids: list[str]) -> int:
    global LOGS
    LOGS = out.with_suffix(".logs")
    faults = load(ids)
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
        scrub(text, str(ROOT), os.environ.get("TMPDIR") or tempfile.gettempdir(), str(Path.home()))
        + "\n"
    )


def scrub(text: str, root: str, tmp: str, home: str) -> str:
    """text with root, tmp, by its path and through its symlinks, and home
    as <root>, <tmp> and ~, the longest first, and the temp folders of
    other steps and the store's hashes hidden. A folder of no name, such
    as /, is never replaced."""
    pairs = [(root, "<root>"), (os.path.realpath(tmp), "<tmp>"), (tmp, "<tmp>"), (home, "~")]
    for real, shown in sorted(pairs, key=lambda p: -len(p[0])):
        real = real.rstrip("/")
        if real:
            text = text.replace(real, shown)
    text = re.sub(r"/run/user/\d+/[\w.-]+/\d+", "<tmp>", text)
    return re.sub(r"/nix/store/[a-z0-9]{32}-", "/nix/store/…-", text)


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
    LOGS = out.with_suffix(".logs")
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
            by[r["id"]] = r
    order_ids = [f["id"] for f in json.loads(FAULTS.read_text()) if f["id"] in by]
    out = []
    for group in ("map", "controls", "history"):
        rows = [by[i] for i in order_ids if by[i]["group"] == group]
        if not rows:
            continue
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


def column(t: dict[str, Any]) -> str:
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


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    cmd, rest = argv[0], argv[1:]
    if cmd == "run" and rest:
        return run(Path(rest[0]).resolve(), rest[1:])
    if cmd == "order" and len(rest) > 2:
        return order(Path(rest[0]).resolve(), rest[1:])
    if cmd == "table" and rest:
        print(tables([json.loads(Path(p).read_text()) for p in rest]))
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
