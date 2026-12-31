"""Which tests reject the faults of the state transitions' slice: each
fault of looprail/internal/front/render/testdata/faults.json, put in its
TypeScript source in turn, against the Node tests it names, the new Go tests
and the old journeys beside them. docs/contributing/web-baseline/
state-transitions.md gives the results.

    web_faults.py [ID...]
        Runs every fault, or those named, from the checkout root in
        `nix develop`. For each it changes the source, runs go generate
        for the page it is in, runs the tests and puts the source back,
        then prints one JSON line: the fault and, for each test, whether
        it rejected the fault and its first failing line. At the end it
        prints the results as a Markdown table, and runs go generate once
        more. Run it on a checkout with no other change under way: it
        writes the sources it changes, and puts each back even when a
        test fails or it is stopped.

`looprail-dev check web` holds the Node tests to every fault with
TestTheNodeTestsRejectTheirFaults; this script also runs the Go tests,
which need the pages built again and Chromium, so no check runs it.
"""

from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
MODULE = ROOT / "looprail"
FRONT = MODULE / "internal" / "front"
FAULTS = FRONT / "render" / "testdata" / "faults.json"

# PAGES are the packages go generate builds each page's scripts in, by the
# folder of ts/ its sources sit in.
PAGES = {"ts/linemap/": "./internal/front/linemap/", "ts/": "./internal/front/render/"}


def page(file: str) -> str | None:
    return next((pkg for prefix, pkg in PAGES.items() if file.startswith(prefix)), None)


def first_failure(text: str) -> str:
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("✖") or s.startswith("--- FAIL") or "AssertionError [ERR_ASSERTION]: " in s:
            return s[:200]
    return ""


def test(name: str, cmd: list[str]) -> dict[str, Any]:
    start = time.monotonic()
    done = subprocess.run(cmd, cwd=MODULE, capture_output=True, text=True, check=False)
    out = done.stdout + done.stderr
    return {
        "test": name,
        "rejected": done.returncode != 0,
        "assertion": "ERR_ASSERTION" in out or "--- FAIL" in out,
        "s": round(time.monotonic() - start, 1),
        "first": first_failure(out),
    }


def generate(pkg: str) -> None:
    cmd = ["go", "generate", pkg]
    done = subprocess.run(cmd, cwd=MODULE, capture_output=True, text=True, check=False)
    if done.returncode:
        raise SystemExit(f"go generate {pkg}:\n{done.stdout}{done.stderr}")


def run(f: dict[str, Any]) -> dict[str, Any]:
    path = FRONT / f["file"]
    src = path.read_text()
    if src.count(f["find"]) != 1:
        raise SystemExit(f"{f['id']}: {f['find']!r} is not in {f['file']} once")
    pkg = page(f["file"])
    try:
        path.write_text(src.replace(f["find"], f["replace"]))
        if pkg:
            generate(pkg)
        node = ["node", "--test", *(str(Path("internal/front/ts") / t) for t in f["tests"])]
        tests = [test(" ".join(f["tests"]), node)]
        for kind in ("new", "old"):
            for g in f[kind]:
                cmd = ["go", "test", "-count=1", "-run", g["run"], g["package"]]
                tests.append({"kind": kind, **test(g["run"], cmd)})
    finally:
        path.write_text(src)
    return {
        "id": f["id"],
        "group": f["group"],
        "says": f["says"],
        "node": tests[0],
        "go": tests[1:],
    }


def table(results: list[dict[str, Any]]) -> str:
    rows = ["| Fault | Node tests | New Go tests | Old tests |", "| --- | --- | --- | --- |"]

    def cell(ts: list[dict[str, Any]]) -> str:
        return ", ".join(f"{t['test']} {'✓' if t['rejected'] else '✗'}" for t in ts) or "none"

    for r in results:
        new = [t for t in r["go"] if t["kind"] == "new"]
        old = [t for t in r["go"] if t["kind"] == "old"]
        rows.append(f"| {r['says']} | {cell([r['node']])} | {cell(new)} | {cell(old)} |")
    return "\n".join(rows)


def main(argv: list[str]) -> int:
    faults: list[dict[str, Any]] = json.loads(FAULTS.read_text())
    unknown = set(argv) - {f["id"] for f in faults}
    if unknown:
        print("no fault " + ", ".join(sorted(unknown)), file=sys.stderr)
        return 2
    results: list[dict[str, Any]] = []
    try:
        for f in faults:
            if argv and f["id"] not in argv:
                continue
            r = run(f)
            results.append(r)
            print(json.dumps(r, ensure_ascii=False), flush=True)
    finally:
        for pkg in sorted(set(PAGES.values())):
            generate(pkg)
    print(table(results))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
