"""The web check's baseline: times `looprail-dev check web` from entry to exit
and says where its time and CPU go. docs/contributing/web-baseline/README.md
gives the procedure and what the numbers mean.

    web_baseline.py env
        Prints the machine, the tools and the revision as JSON.

    web_baseline.py sample PROFILE CACHE OUT [--plain | --probe]
        Runs `looprail-dev check web` once, as a first attempt, in a systemd
        user scope of its own, and writes OUT/<id>/sample.json with its wall
        time, the scope's CPU and peak memory, the processes it ran and, with
        no --plain, every go invocation, the go test events and the browser
        and Node trace (LOOPRAIL_WEB_TRACE). --probe also runs the trace's
        storage probe (LOOPRAIL_WEB_PROBE). PROFILE is local (no limit),
        pinned-2cpu (CPUs 2 and 3, 8 GiB, GOMAXPROCS=2, CI=true). CACHE is
        warm (the user's GOCACHE) or cold (an empty GOCACHE).

    web_baseline.py floor PROFILE OUT [ROUNDS]
        Runs TestBrowserFloor of internal/front/render/browsertest under
        PROFILE and writes its rounds to OUT.

    web_baseline.py probe-cost PROFILE OUT
        Runs TestProbeCost of internal/front/render/browsertest under
        PROFILE, which writes what the storage probe costs a call to OUT,
        with the tree it ran. It fails when the test writes nothing.

    web_baseline.py one-tab PROFILE OUT
        Runs TestEachRowIsDrawnInOneTab of internal/front/linemap under
        PROFILE, and writes to OUT whether it and each row passed with all
        its loads in one tab.

    web_baseline.py publish RAW DEST
        Copies each RAW/<id>/sample.json to DEST/<id>.json, compacted,
        with the tree its environment.json recorded. It writes nothing
        when a sample lacks it.

    web_baseline.py summary DIR
        Reads the samples in DIR, as sample or publish left them, and prints
        the distributions as JSON.

    web_baseline.py inner OUT -- CMD...
    web_baseline.py go ARGS...
        What sample runs inside the scope, and its stand-in for go.
"""

from __future__ import annotations

import json
import os
import re
import resource
import shutil
import statistics
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve()

PROFILES: dict[str, dict[str, Any]] = {
    "local": {"props": [], "cpus": None, "env": {}},
    "pinned-2cpu": {
        "props": ["MemoryMax=8G", "MemorySwapMax=0"],
        "cpus": "2,3",
        "env": {"GOMAXPROCS": "2", "CI": "true"},
    },
}

# The keys of environment() that say which tree a run measured.
TREE = ("revision", "dirty", "time")

KINDS = [
    ("chromium", re.compile(r"chrom")),
    ("node", re.compile(r"^node$")),
    ("test binary", re.compile(r"\.test$")),
    ("compile", re.compile(r"^(compile|link|asm|cgo|vet)$")),
    ("go", re.compile(r"^go$")),
    ("tsc", re.compile(r"^tsc")),
    ("nu", re.compile(r"^nu$")),
]


def run(*cmd: str, cwd: Path = ROOT) -> str:
    done = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, check=False)
    return (done.stdout or done.stderr).strip()


def read(path: str | Path) -> str:
    try:
        return Path(path).read_text().strip()
    except OSError:
        return ""


def cpu_list(cpus: set[int]) -> str:
    ranges: list[str] = []
    for c in sorted(cpus):
        if ranges and int(ranges[-1].split("-")[-1]) == c - 1:
            ranges[-1] = ranges[-1].split("-")[0] + f"-{c}"
        else:
            ranges.append(str(c))
    return ",".join(ranges)


def own_cgroup() -> Path:
    line = read("/proc/self/cgroup").splitlines()[0]
    return Path("/sys/fs/cgroup" + line.split(":", 2)[2])


def environment() -> dict[str, Any]:
    cg = own_cgroup()
    return {
        "revision": run("git", "rev-parse", "HEAD"),
        "base": run("git", "merge-base", "HEAD", "origin/main"),
        "dirty": run("git", "status", "--porcelain", "--untracked-files=no") != "",
        "time": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "host_cpus": os.cpu_count(),
        "affinity": cpu_list(os.sched_getaffinity(0)),
        "cpu_model": next(
            (
                line.split(":", 1)[1].strip()
                for line in read("/proc/cpuinfo").splitlines()
                if line.startswith("model name")
            ),
            "",
        ),
        "mem_total_kib": int(read("/proc/meminfo").split()[1]),
        "loadavg": read("/proc/loadavg"),
        "cgroup": str(cg),
        "cpu_max": read(cg / "cpu.max"),
        "memory_max": read(cg / "memory.max"),
        "kernel": os.uname().release,
        "go": run("go", "version"),
        "node": run("node", "--version"),
        "chromium": run("chromium", "--version"),
        "tsc": run("tsc", "--version"),
        "biome": run("biome", "--version"),
        "nu": run("nu", "--version"),
        "gomaxprocs": os.environ.get("GOMAXPROCS", ""),
        "ci": os.environ.get("CI", ""),
        "gocache": run("go", "env", "GOCACHE"),
        "page_modules": os.environ.get("LOOPRAIL_PAGE_MODULES", ""),
    }


def cgroup_stats(cg: Path) -> dict[str, Any]:
    stat = dict(line.split() for line in read(cg / "cpu.stat").splitlines() if line)
    return {
        "cpu_usage_ms": int(stat.get("usage_usec", 0)) / 1e3,
        "cpu_user_ms": int(stat.get("user_usec", 0)) / 1e3,
        "cpu_system_ms": int(stat.get("system_usec", 0)) / 1e3,
        "nr_throttled": int(stat.get("nr_throttled", 0)),
        "throttled_ms": int(stat.get("throttled_usec", 0)) / 1e3,
        "memory_peak_kib": int(read(cg / "memory.peak") or 0) // 1024,
        "cpu_max": read(cg / "cpu.max"),
        "memory_max": read(cg / "memory.max"),
    }


def inner(out: Path, cmd: list[str]) -> int:
    """Runs CMD as a child, then records what the scope it ran in used."""
    out.mkdir(parents=True, exist_ok=True)
    begun = time.time()
    with open(out / "stdout.log", "wb") as so, open(out / "stderr.log", "wb") as se:
        child = subprocess.Popen(cmd, stdout=so, stderr=se)
        _, status, usage = os.wait4(child.pid, 0)
    ended = time.time()
    cg = own_cgroup()
    measure = {
        "start": begun,
        "end": ended,
        "wall_ms": (ended - begun) * 1e3,
        "exit": os.waitstatus_to_exitcode(status),
        "children_user_ms": usage.ru_utime * 1e3,
        "children_sys_ms": usage.ru_stime * 1e3,
        "largest_child_rss_kib": usage.ru_maxrss,
        "affinity": cpu_list(os.sched_getaffinity(0)),
        "cgroup": str(cg),
        **cgroup_stats(cg),
    }
    (out / "measure.json").write_text(json.dumps(measure, indent=1))
    return measure["exit"]


def go_shim(args: list[str]) -> int:
    """Stands in for go: runs the real one, records the call, and gives go
    test -json so the events land in a file while the caller reads text."""
    real, out = os.environ["WEB_BASELINE_GO"], Path(os.environ["WEB_BASELINE_OUT"])
    begun = time.time()
    events = None
    cmd = [real, *args]
    if args[:1] == ["test"] and "-json" not in args:
        events = out / f"gotest-{time.time_ns()}-{os.getpid()}.jsonl"
        cmd = [real, "test", "-json", *args[1:]]
    child = subprocess.Popen(cmd, stdout=subprocess.PIPE if events else None)
    if events and child.stdout:
        failing: dict[str, list[str]] = {}
        with open(events, "wb") as f:
            for raw in child.stdout:
                f.write(raw)
                try:
                    e = json.loads(raw)
                except ValueError:
                    sys.stdout.buffer.write(raw)
                    continue
                text, test, action = e.get("Output", ""), e.get("Test", ""), e.get("Action")
                if test:
                    if action == "output":
                        failing.setdefault(test, []).append(text)
                    if action == "fail" and "/" not in test:
                        sys.stdout.write("".join(failing.get(test, [])))
                    if action in ("pass", "skip"):
                        failing.pop(test, None)
                elif action in ("output", "build-output"):
                    sys.stdout.write(text)
                sys.stdout.flush()
    _, status, usage = os.wait4(child.pid, 0)
    ended = time.time()
    # The stand-in's own CPU, from the exec of its shell wrapper through
    # starting Python, copying the events and parsing them: what the trace
    # adds to the scope, which the real go's tree does not count.
    own = resource.getrusage(resource.RUSAGE_SELF)
    record = {
        "args": args,
        "start": begun,
        "end": ended,
        "wall_ms": (ended - begun) * 1e3,
        "user_ms": usage.ru_utime * 1e3,
        "sys_ms": usage.ru_stime * 1e3,
        "standin_user_ms": own.ru_utime * 1e3,
        "standin_sys_ms": own.ru_stime * 1e3,
        "events_bytes": events.stat().st_size if events else 0,
        "largest_child_rss_kib": usage.ru_maxrss,
        "exit": os.waitstatus_to_exitcode(status),
        "events": events.name if events else None,
    }
    with open(out / "go.jsonl", "a") as f:
        f.write(json.dumps(record) + "\n")
    return record["exit"]


class Sampler(threading.Thread):
    """Reads the scope's processes every quarter second from outside it."""

    def __init__(self, unit: str) -> None:
        super().__init__(daemon=True)
        self.unit, self.stop = unit, threading.Event()
        kinds = ["chromium browser", *(k for k, _ in KINDS)]
        self.seen: dict[str, set[int]] = {k: set() for k in kinds}
        self.peak: dict[str, int] = {k: 0 for k in kinds}
        self.rss_peak_kib, self.procs_peak, self.samples = 0, 0, 0
        self.timeline: list[list[Any]] = []

    def cgroup(self) -> Path | None:
        found = list(Path("/sys/fs/cgroup").glob(f"user.slice/*/*/app.slice/{self.unit}.scope"))
        return found[0] if found else None

    def run(self) -> None:
        page = os.sysconf("SC_PAGE_SIZE") // 1024
        while not self.stop.wait(0.25):
            cg = self.cgroup()
            if cg is None:
                continue
            pids = [int(p) for p in read(cg / "cgroup.procs").split()]
            now: dict[str, int] = {k: 0 for k in self.peak}
            rss = 0
            for pid in pids:
                argv = read(f"/proc/{pid}/cmdline").split("\0")
                name = os.path.basename(argv[0]) or read(f"/proc/{pid}/comm")
                statm = read(f"/proc/{pid}/statm").split()
                rss += int(statm[1]) * page if len(statm) > 1 else 0
                if "chrom" in name and not any(a.startswith("--type=") for a in argv):
                    now["chromium browser"] += 1
                    self.seen["chromium browser"].add(pid)
                for kind, pattern in KINDS:
                    if pattern.search(name):
                        now[kind] += 1
                        self.seen[kind].add(pid)
                        break
            for k, n in now.items():
                self.peak[k] = max(self.peak[k], n)
            self.rss_peak_kib = max(self.rss_peak_kib, rss)
            self.procs_peak = max(self.procs_peak, len(pids))
            self.samples += 1
            self.timeline.append(
                [round(time.time(), 2), len(pids), rss, now["chromium"], now["node"]]
            )


def sample(profile: str, cache: str, out: Path, plain: bool, probe: bool) -> int:
    spec = PROFILES[profile]
    sid = time.strftime("%Y%m%dT%H%M%S") + f"-{profile}-{cache}"
    sid += "-plain" if plain else "-probe" if probe else ""
    dest = out / sid
    dest.mkdir(parents=True)
    env = dict(os.environ, **spec["env"], LOOPRAIL_DEV_SRC=str(ROOT / "nix/dev/looprail-dev"))
    if cache == "cold":
        env["GOCACHE"] = str(dest / "gocache")
    if not plain:
        real = shutil.which("go") or "go"
        shim = dest / "bin" / "go"
        shim.parent.mkdir()
        shim.write_text(f'#!/bin/sh\nexec "{sys.executable}" -I -S "{HERE}" go "$@"\n')
        shim.chmod(0o755)
        env.update(
            PATH=f"{shim.parent}:{env['PATH']}",
            WEB_BASELINE_GO=real,
            WEB_BASELINE_OUT=str(dest),
            LOOPRAIL_WEB_TRACE=str(dest / "trace"),
        )
        if probe:
            env["LOOPRAIL_WEB_PROBE"] = "1"
    (dest / "environment.json").write_text(json.dumps(environment(), indent=1))
    unit = "web-baseline-" + sid.replace(":", "")
    cmd = ["systemd-run", "--user", "--scope", "--quiet", f"--unit={unit}"]
    for prop in spec["props"]:
        cmd += ["-p", prop]
    cmd += ["--", *(["taskset", "-c", spec["cpus"]] if spec["cpus"] else [])]
    cmd += [sys.executable, "-I", "-S", str(HERE), "inner", str(dest), "--"]
    cmd += ["looprail-dev", "check", "web"]
    sampler = Sampler(unit)
    sampler.start()
    flaky = ROOT / ".tmp" / "checks" / "web.flaky"
    failure = ROOT / ".tmp" / "checks" / "web.failure"
    started = time.time()
    rc = subprocess.run(cmd, cwd=ROOT, env=env, check=False).returncode
    sampler.stop.set()
    sampler.join()
    artifacts = {}
    for f in (flaky, failure):
        if f.exists() and f.stat().st_mtime >= started:
            shutil.copy(f, dest / f.name)
            artifacts[f.name] = read(f)[-4000:]
    if cache == "cold":
        shutil.rmtree(dest / "gocache", ignore_errors=True)
    measure = json.loads(read(dest / "measure.json") or "{}")
    stderr = read(dest / "stderr.log")
    result = {
        "id": sid,
        "profile": profile,
        "cache": cache,
        "plain": plain,
        "probe": probe,
        "exit": rc,
        "retried": "running it once more" in stderr,
        "artifacts": artifacts,
        "measure": measure,
        "processes": {
            "distinct": {k: len(v) for k, v in sampler.seen.items()},
            "peak_concurrent": sampler.peak,
            "peak_count": sampler.procs_peak,
            "sampled_rss_peak_kib": sampler.rss_peak_kib,
            "samples": sampler.samples,
        },
    }
    if not plain:
        result.update(analyse(dest, measure.get("start", 0)))
    (dest / "timeline.json").write_text(json.dumps(sampler.timeline))
    (dest / "sample.json").write_text(json.dumps(result, indent=1))
    print(json.dumps(brief(result)))
    return rc


def analyse(dest: Path, t0: float) -> dict[str, Any]:
    """Turns the go calls, their test events and the browser trace into
    spans, counted from the command's start."""
    calls = [json.loads(line) for line in read(dest / "go.jsonl").splitlines() if line]
    runs = []
    for c in calls:
        span: dict[str, Any] = {
            "args": " ".join(c["args"]),
            "start_s": c["start"] - t0,
            "end_s": c["end"] - t0,
            "wall_ms": c["wall_ms"],
            "cpu_ms": c["user_ms"] + c["sys_ms"],
            "largest_child_rss_kib": c["largest_child_rss_kib"],
            "events_bytes": c.get("events_bytes", 0),
            "exit": c["exit"],
        }
        if "standin_user_ms" in c:
            span["standin_cpu_ms"] = c["standin_user_ms"] + c["standin_sys_ms"]
        if c["events"]:
            span.update(test_events(dest / c["events"], c["start"]))
            span["convert_cpu_ms"] = convert_cpu_ms(dest / c["events"])
        runs.append(span)
    trace: list[dict[str, Any]] = []
    for f in sorted((dest / "trace").glob("*.jsonl")):
        trace += [json.loads(line) for line in f.read_text().splitlines() if line]
    for span in trace:
        span["start"] = round(span["start"] - t0, 3)
    return {"go_calls": runs, "browser": trace_counts(trace, t0), "trace": trace}


def convert_cpu_ms(events: Path) -> float:
    """The CPU go test -json's converter takes on a call's output, which
    the plain check does not run: test2json, the converter go test runs
    within the call, timed alone on the text the events carry, package by
    package. The text lacks the framing marks the test binary writes for
    it, so this is the parse of the same output, not the call's own."""
    tool = run("go", "tool", "-n", "test2json")
    texts: dict[str, list[str]] = {}
    for line in events.read_text().splitlines():
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if e.get("Action") == "output":
            texts.setdefault(e.get("Package", ""), []).append(e.get("Output", ""))
    before = resource.getrusage(resource.RUSAGE_CHILDREN)
    for pkg, parts in texts.items():
        subprocess.run(
            [tool, "-t", "-p", pkg],
            input="".join(parts).encode(),
            stdout=subprocess.DEVNULL,
            check=False,
        )
    after = resource.getrusage(resource.RUSAGE_CHILDREN)
    return (after.ru_utime - before.ru_utime + after.ru_stime - before.ru_stime) * 1e3


def test_events(path: Path, start: float) -> dict[str, Any]:
    from datetime import datetime

    def at(e: dict[str, Any]) -> float:
        return round(datetime.fromisoformat(e["Time"]).timestamp() - start, 3)

    first: dict[str, float] = {}
    tests: dict[str, dict[str, Any]] = {}
    packages: dict[str, dict[str, Any]] = {}
    for line in path.read_text().splitlines():
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if "Time" not in e:
            continue
        pkg, test, action = e.get("Package", ""), e.get("Test", ""), e.get("Action")
        if not test:
            if action == "start":
                first[pkg] = at(e)
            if action in ("pass", "fail", "skip"):
                packages[pkg] = {
                    "binary_start_s": first.get(pkg),
                    "end_s": at(e),
                    "elapsed_s": e.get("Elapsed"),
                    "status": action,
                }
            continue
        if action == "run":
            tests.setdefault(f"{pkg} {test}", {"start_s": at(e)})
        if action in ("pass", "fail", "skip") and f"{pkg} {test}" in tests:
            tests[f"{pkg} {test}"].update(end_s=at(e), elapsed_s=e.get("Elapsed"), status=action)
    top = {k: v for k, v in tests.items() if "/" not in k.split(" ", 1)[1]}
    return {
        "packages": packages,
        "compile_s": min(first.values()) if first else None,
        "tests": top,
        "subtests": len(tests) - len(top),
    }


def trace_counts(trace: list[dict[str, Any]], t0: float) -> dict[str, Any]:
    by: dict[str, list[dict[str, Any]]] = {}
    for s in trace:
        by.setdefault(s["kind"], []).append(s)

    def total(kind: str, key: str = "wall_ms") -> float:
        return round(sum(s.get(key, 0) for s in by.get(kind, [])), 1)

    loads = by.get("load", [])
    node = by.get("node", [])
    binaries: dict[str, int] = {}
    for s in by.get("launch", []):
        binaries[s["binary"]] = binaries.get(s["binary"], 0) + 1
    return {
        "launches": len(by.get("launch", [])),
        "launch_ms": total("launch"),
        "launches_by_binary": binaries,
        "contexts": len(by.get("context", [])),
        "context_ms": total("context"),
        "tabs": len(by.get("tab", [])),
        "tab_ms": total("tab"),
        "navigations": len(loads),
        "load_ms": total("load"),
        "protocol_calls": sum(s.get("calls", 0) for s in loads),
        "failed_loads": sum(1 for s in loads if s.get("failed")),
        "teardowns": len(by.get("teardown", [])),
        "teardown_ms": total("teardown"),
        "node_runs": len(node),
        "node_wall_ms": total("node"),
        "node_cpu_ms": round(sum(s.get("user_ms", 0) + s.get("sys_ms", 0) for s in node), 1),
        "node_rss_peak_kib": max((s.get("rss_kib", 0) for s in node), default=0),
        "trace_cost_ms": total("trace cost"),
        "probe_ms": total("trace cost", "probe_ms"),
        "probed_loads": sum(1 for s in loads if s.get("probed")),
        "probed_first_loads": sum(1 for s in loads if s.get("probed") and not s.get("again")),
        "probed_sets": sum(s.get("sets", 0) for s in loads),
        "probed_gets": sum(s.get("gets", 0) for s in loads),
        "loads_by_test": count_by(loads, "test"),
        "node_by_test": count_by(node, "test"),
    }


def count_by(spans: list[dict[str, Any]], key: str) -> dict[str, list[float]]:
    out: dict[str, list[float]] = {}
    for s in spans:
        name = s.get(key, "").split("/")[0]
        n, wall, cpu = out.get(name, [0, 0.0, 0.0])
        out[name] = [
            n + 1,
            round(wall + s["wall_ms"], 1),
            round(cpu + s.get("user_ms", 0) + s.get("sys_ms", 0), 1),
        ]
    return out


def brief(r: dict[str, Any]) -> dict[str, Any]:
    m = r["measure"]
    return {
        "id": r["id"],
        "exit": r["exit"],
        "retried": r["retried"],
        "wall_s": round(m.get("wall_ms", 0) / 1e3, 2),
        "cpu_s": round(m.get("cpu_usage_ms", 0) / 1e3, 2),
        "memory_peak_mib": m.get("memory_peak_kib", 0) // 1024,
        "rss_peak_mib": r["processes"]["sampled_rss_peak_kib"] // 1024,
        "throttled_s": round(m.get("throttled_ms", 0) / 1e3, 2),
        "browser": {k: v for k, v in r.get("browser", {}).items() if not k.endswith("_test")},
    }


def scoped(profile: str, env: dict[str, str], *cmd: str) -> subprocess.CompletedProcess[str]:
    """Runs cmd from looprail/ in a scope of PROFILE, with env added."""
    spec = PROFILES[profile]
    full = ["systemd-run", "--user", "--scope", "--quiet"]
    for prop in spec["props"]:
        full += ["-p", prop]
    full += ["--", *(["taskset", "-c", spec["cpus"]] if spec["cpus"] else []), *cmd]
    return subprocess.run(
        full,
        cwd=ROOT / "looprail",
        env=dict(os.environ, **spec["env"], **env),
        check=False,
        stdout=subprocess.PIPE,
        text=True,
    )


def floor(profile: str, out: Path, rounds: str) -> int:
    env = {"LOOPRAIL_BROWSER_FLOOR": str(out.resolve()), "LOOPRAIL_BROWSER_FLOOR_ROUNDS": rounds}
    run = scoped(
        profile,
        env,
        *(
            "go",
            "test",
            "-count=1",
            "-run",
            "^TestBrowserFloor$",
            "./internal/front/render/browsertest",
        ),
    )
    print(run.stdout, end="")
    return run.returncode


def tree() -> dict[str, Any]:
    """The revision a run measures and whether its tree held changes."""
    env = environment()
    return {k: env[k] for k in TREE}


def probe_cost(profile: str, out: Path) -> int:
    """Runs TestProbeCost and adds to what it wrote the tree it ran."""
    env = {"LOOPRAIL_PROBE_COST": str(out.resolve())}
    ran = tree()
    # A file the test does not write anew must not keep an older tree.
    out.unlink(missing_ok=True)
    run = scoped(
        profile,
        env,
        *(
            "go",
            "test",
            "-count=1",
            "-run",
            "^TestProbeCost$",
            "./internal/front/render/browsertest",
        ),
    )
    print(run.stdout, end="")
    if run.returncode != 0:
        return run.returncode
    if not out.exists():
        # It skipped, such as with no browser, so it measured nothing.
        print(f"TestProbeCost wrote no {out}", file=sys.stderr)
        return 1
    data = {k: v for k, v in json.loads(out.read_text()).items() if k != "tree"}
    out.write_text(json.dumps({"tree": ran, **data}, indent=1) + "\n")
    return 0


def one_tab(profile: str, out: Path) -> int:
    """Runs TestEachRowIsDrawnInOneTab and keeps the status of it and of
    each sub-test, the rows by their ids."""
    test = "TestEachRowIsDrawnInOneTab"
    ran = tree()
    run = scoped(
        profile,
        {"LOOPRAIL_WEB_ONE_TAB": "1"},
        *("go", "test", "-json", "-count=1", "-run", f"^{test}$", "./internal/front/linemap"),
    )
    status: dict[str, str] = {}
    for line in run.stdout.splitlines():
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if e.get("Test", "").startswith(test) and e.get("Action") in ("pass", "fail", "skip"):
            status[e["Test"]] = e["Action"]
    result = {
        **ran,
        "profile": profile,
        "test": status.get(test, "not run"),
        "rows": {
            k.rsplit("/", 1)[1]: v
            for k, v in sorted(status.items())
            if k.count("/") == 1 and not k.endswith("/pages")
        },
        "pages": {k.split("/", 2)[2]: v for k, v in sorted(status.items()) if "/pages/" in k},
    }
    out.write_text(json.dumps(result, indent=1) + "\n")
    print(json.dumps({"test": result["test"], "rows": len(result["rows"])}))
    return run.returncode


def publish(raw: Path, dest: Path) -> int:
    """Copies each RAW/<id>/sample.json to DEST/<id>.json, compacted, with
    the tree the sample ran, as sample recorded it at its start. It writes
    nothing when a sample has no such tree, so no copy lacks it."""
    out: dict[str, dict[str, Any]] = {}
    for f in sorted(raw.glob("*/sample.json")):
        env = json.loads(read(f.parent / "environment.json") or "{}")
        lacks = [k for k in TREE if env.get(k) is None]
        if lacks:
            print(f"{f.parent}: environment.json lacks {', '.join(lacks)}", file=sys.stderr)
            return 1
        out[f.parent.name] = {**json.loads(f.read_text()), "tree": {k: env[k] for k in TREE}}
    dest.mkdir(parents=True, exist_ok=True)
    for sid, data in out.items():
        (dest / f"{sid}.json").write_text(json.dumps(data, separators=(",", ":")))
    return 0


def dist(values: list[float]) -> dict[str, float]:
    if not values:
        return {}
    v = sorted(values)
    return {
        "n": len(v),
        "min": round(v[0], 2),
        "median": round(statistics.median(v), 2),
        "mean": round(statistics.fmean(v), 2),
        "max": round(v[-1], 2),
        "stdev": round(statistics.stdev(v), 2) if len(v) > 1 else 0.0,
    }


def summary(root: Path) -> dict[str, Any]:
    groups: dict[str, list[dict[str, Any]]] = {}
    for f in sorted([*root.glob("*/sample.json"), *root.glob("*.json")]):
        r = json.loads(f.read_text())
        if "profile" not in r:
            continue
        key = f"{r['profile']} {r['cache']}" + (" plain" if r.get("plain") else "")
        key += " probe" if r.get("probe") else ""
        groups.setdefault(key, []).append(r)
    out: dict[str, Any] = {}
    for key, rs in groups.items():
        clean = [r for r in rs if r["exit"] == 0 and not r["retried"]]
        m = [r["measure"] for r in clean]
        out[key] = {
            "attempts": len(rs),
            "clean_first_attempts": len(clean),
            "retried": [r["id"] for r in rs if r["retried"]],
            "failed": [r["id"] for r in rs if r["exit"] != 0],
            "wall_s": dist([x["wall_ms"] / 1e3 for x in m]),
            "cpu_s": dist([x["cpu_usage_ms"] / 1e3 for x in m]),
            "memory_peak_mib": dist([x["memory_peak_kib"] / 1024 for x in m]),
            "rss_peak_mib": dist([r["processes"]["sampled_rss_peak_kib"] / 1024 for r in clean]),
            "throttled_s": dist([x["throttled_ms"] / 1e3 for x in m]),
            "runs": runs_table(clean),
        }
        # What the go stand-in itself used, in samples that record it.
        own = [
            r["go_calls"]
            for r in clean
            if r.get("go_calls") and all("standin_cpu_ms" in c for c in r["go_calls"])
        ]
        if own:
            out[key]["standin_cpu_s"] = dist(
                [sum(c["standin_cpu_ms"] for c in calls) / 1e3 for calls in own]
            )
            out[key]["events_mib"] = dist(
                [sum(c["events_bytes"] for c in calls) / 2**20 for calls in own]
            )
        # What the converter and the trace's own writes and probe took, in
        # samples that record them.
        conv = [r for r in clean if any("convert_cpu_ms" in c for c in r.get("go_calls", []))]
        if conv:
            out[key]["convert_cpu_s"] = dist(
                [sum(c.get("convert_cpu_ms", 0) for c in r["go_calls"]) / 1e3 for r in conv]
            )
            out[key]["trace_cost_s"] = dist([r["browser"]["trace_cost_ms"] / 1e3 for r in conv])
            if any(r.get("probe") for r in conv):
                out[key]["probe"] = {
                    k: dist([r["browser"][k] for r in conv])
                    for k in (
                        "probe_ms",
                        "probed_loads",
                        "probed_first_loads",
                        "probed_sets",
                        "probed_gets",
                    )
                }
    return out


def runs_table(rs: list[dict[str, Any]]) -> dict[str, Any]:
    """Each go call's wall, CPU and compile time, as distributions over the
    samples, keyed by its arguments."""
    table: dict[str, dict[str, list[float]]] = {}
    for r in rs:
        for c in r.get("go_calls", []):
            row = table.setdefault(
                c["args"], {"wall_s": [], "cpu_s": [], "compile_s": [], "start_s": [], "end_s": []}
            )
            row["wall_s"].append(c["wall_ms"] / 1e3)
            row["cpu_s"].append(c["cpu_ms"] / 1e3)
            row["start_s"].append(c["start_s"])
            row["end_s"].append(c["end_s"])
            if c.get("compile_s") is not None:
                row["compile_s"].append(c["compile_s"])
    return {k: {f: dist(v) for f, v in row.items()} for k, row in table.items()}


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    cmd, rest = argv[0], argv[1:]
    if cmd == "go":
        return go_shim(rest)
    if cmd == "inner":
        return inner(Path(rest[0]), rest[rest.index("--") + 1 :])
    if cmd == "env":
        print(json.dumps(environment(), indent=1))
        return 0
    if cmd == "sample":
        return sample(
            rest[0], rest[1], Path(rest[2]).resolve(), "--plain" in rest, "--probe" in rest
        )
    if cmd == "probe-cost":
        return probe_cost(rest[0], Path(rest[1]))
    if cmd == "one-tab":
        return one_tab(rest[0], Path(rest[1]))
    if cmd == "floor":
        return floor(rest[0], Path(rest[1]), rest[2] if len(rest) > 2 else "5")
    if cmd == "publish":
        return publish(Path(rest[0]), Path(rest[1]))
    if cmd == "summary":
        print(json.dumps(summary(Path(rest[0])), indent=1))
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
