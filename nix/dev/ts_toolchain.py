"""The TypeScript toolchain trial of #1991: what each compiler candidate
costs the whole web workload, with the same strict checks, and whether its
output still passes the tests. docs/contributing/web-baseline/toolchain.md
gives the procedure and the results. It adds no build dependency: the
candidates come from the flake's nixpkgs into .tmp/, and the esbuild Go API
builds in a module of its own there.

    ts_toolchain.py tools
        Builds the candidates into .tmp/ts-toolchain/tools and prints their
        versions as JSON.

    ts_toolchain.py bench PROFILE OUT [ROUNDS] [--rounds-only]
        Copies the TypeScript trees into OUT/tree and, in a systemd user
        scope of PROFILE (web_baseline.py's), times each part of the
        toolchain's work ROUNDS times: each tool's start, each page's build
        by every candidate with its strict check, a fresh, a repeated, a
        changed-shared-module and a type-error build, the tests' type
        check, lint, the unit tests on each candidate's output, the asset
        packing, the ES-module slice and the faults each test must reject.
        Writes OUT/bench-PROFILE-<time>.json. --rounds-only leaves out the
        slice and the faults.

    ts_toolchain.py sample PROFILE CACHE CANDIDATE OUT [--whole]
        Runs web_baseline.py's sample of `looprail-dev check web` with a
        stand-in for tsc first on PATH: every call is recorded, and with a
        CANDIDATE other than tsc each call that emits JavaScript has tsc
        check and declare only and the candidate write the scripts. A
        transpiler's sample stops when the check runs a failed check once
        more, so it holds the first attempt alone, unless --whole.

    ts_toolchain.py summary OUT
        Prints the distributions of every OUT/bench-*.json, each profile's
        rounds together, and of OUT/samples.

    ts_toolchain.py publish OUT DEST
        Writes that summary to DEST, its paths without the checkout's, the
        temp folder's or the home folder's.

    ts_toolchain.py generation DATA
        Prints, as JSON then Markdown, what go generate's tsc cost in each
        sample of DATA, a published summary such as
        docs/contributing/web-baseline/data/toolchain.json: the five page
        builds alone, not the tests' tsc calls beside them, such as
        sitegen's -p testdata/browser, and each sample's wall, CPU, load
        and whether it passed clean, with each sampled tree's median.

    ts_toolchain.py tsc ARGS...
        The stand-in.
"""

from __future__ import annotations

import glob
import importlib.util
import json
import os
import re
import shutil
import signal
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve()
TOOLS = ROOT / ".tmp" / "ts-toolchain" / "tools"
FRONT = Path("looprail/internal/front")
TS = FRONT / "ts"

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location("web_baseline", HERE.with_name("web_baseline.py"))
assert _spec is not None and _spec.loader is not None
baseline = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(baseline)
_spec = importlib.util.spec_from_file_location("ts_slice", HERE.with_name("ts_slice.py"))
assert _spec is not None and _spec.loader is not None
esm = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(esm)

# The page projects go generate builds, in its order, and the check suites
# internal/browsertest compiles in the test binaries.
PAGES = [
    TS / "linemap",
    TS / "mcpapp",
    TS / "expert",
    TS / "simple",
    Path("site/ts"),
]
SUITES = [
    FRONT / "render/testdata/checks",
    FRONT / "linemap/testdata/checks",
    FRONT / "web/simple/testdata",
    Path("looprail/internal/cli/testdata"),
    Path("looprail/sitegen/sitetest/testdata/browser"),
]
# What the bench copies: every tree a tsconfig of PAGES or SUITES reads,
# with the outDirs the suites read declarations from.
COPIED = [
    TS,
    Path("site/ts"),
    *SUITES,
    Path("looprail/sitegen/sitetest/testdata/node"),
    FRONT / "render/assets/gen",
    # What the unit tests read beside the scripts.
    FRONT / "render/assets/vendor",
    FRONT / "confirm/testdata",
    FRONT / "web/simple/assets/gen",
    FRONT / "linemap/assets/gen",
    FRONT / "mcpserver/assets/gen",
    Path("looprail/sitegen/build/assets/gen"),
]
CANDIDATES = ["tsc", "esbuild", "esbuild-go", "swc", "oxc"]
# What sample takes: the candidates, and tsc -b in go generate.
SAMPLED = [*CANDIDATES, "tsc-b"]

NIX = {"bun": "bun", "esbuild": "esbuild", "swc": "swc", "rolldown": "rolldown"}
ESBUILD_VERSION = "v0.27.2"

ESGO = """package main

// esgo transpiles the files named, one by one, with esbuild's Go API, as
// the stamp would in its own process. It prints the time the API took.
//
//	esgo OUTDIR ROOTDIR TSCONFIG TARGET FILE...

import (
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/evanw/esbuild/pkg/api"
)

func main() {
	a := os.Args[1:]
	began := time.Now()
	targets := map[string]api.Target{"es2020": api.ES2020, "es2022": api.ES2022}
	target := targets[strings.ToLower(a[3])]
	r := api.Build(api.BuildOptions{
		EntryPoints: a[4:],
		Outdir:      a[0],
		Outbase:     a[1],
		Tsconfig:    a[2],
		Target:      target,
		Write:       true,
		LogLevel:    api.LogLevelWarning,
	})
	fmt.Printf("{\\"api_ms\\": %.3f}\\n", float64(time.Since(began).Microseconds())/1e3)
	if len(r.Errors) > 0 {
		os.Exit(1)
	}
}
"""

OXC = """// oxc transpiles the files named with Oxc's transformer, as rolldown
// carries it, and writes each beside its path under ROOTDIR in OUTDIR.
//   node oxc.mjs OUTDIR ROOTDIR TARGET FILE...
import fs from 'node:fs';
import path from 'node:path';
import { transformSync } from 'ROLLDOWN/dist/experimental-index.mjs';

const [out, root, target, ...files] = process.argv.slice(2);
let failed = false;
for (const f of files) {
  const options = { lang: 'ts', sourceType: 'script', target };
  const r = transformSync(f, fs.readFileSync(f, 'utf8'), options);
  if (r.errors.length) {
    failed = true;
    console.error(f, JSON.stringify(r.errors));
    continue;
  }
  const rel = path.relative(root, f).replace(/\\.ts$/, '.js');
  const dest = path.join(out, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  // The adapter: a script is strict as tsc's strict gives it, and each
  // namespace at its top a var, as a let there is not on window and a
  // second script cannot declare it again.
  const code = r.code.replace(/^let (\\w+);$/gm, 'var $1;');
  fs.writeFileSync(dest, '"use strict";\\n' + code);
}
process.exit(failed ? 1 : 0);
"""

SWCRC = {
    "jsc": {"parser": {"syntax": "typescript"}, "target": "es2020"},
    "isModule": False,
    "minify": False,
}


def tool(name: str) -> str:
    return str(TOOLS / name)


def tools() -> int:
    TOOLS.mkdir(parents=True, exist_ok=True)
    for link, attr in NIX.items():
        subprocess.run(
            [
                "nix",
                "build",
                "--inputs-from",
                str(ROOT),
                f"nixpkgs#{attr}",
                "-o",
                str(TOOLS / link),
            ],
            check=True,
        )
    esgo = TOOLS / "esgo-src"
    esgo.mkdir(exist_ok=True)
    (esgo / "main.go").write_text(ESGO)
    (esgo / "go.mod").write_text("module esgo\n\ngo 1.27\n")
    env = dict(os.environ, GOWORK="off", GOFLAGS="-mod=mod")
    subprocess.run(
        ["go", "get", f"github.com/evanw/esbuild@{ESBUILD_VERSION}"],
        cwd=esgo,
        env=env,
        check=True,
    )
    subprocess.run(["go", "mod", "tidy"], cwd=esgo, env=env, check=True)
    subprocess.run(["go", "build", "-o", str(TOOLS / "esgo"), "."], cwd=esgo, env=env, check=True)
    (TOOLS / "oxc.mjs").write_text(
        OXC.replace("ROLLDOWN", str(TOOLS / "rolldown/lib/node_modules/rolldown"))
    )
    (TOOLS / "swcrc.json").write_text(json.dumps(SWCRC))
    print(json.dumps(versions(), indent=1))
    return 0


def versions() -> dict[str, str]:
    def out(*cmd: str) -> str:
        return baseline.run(*cmd)

    pkg = json.loads((TOOLS / "rolldown/lib/node_modules/rolldown/package.json").read_text())
    return {
        "tsc": out("tsc", "--version"),
        "node": out("node", "--version"),
        "bun": out(tool("bun/bin/bun"), "--version"),
        "esbuild": out(tool("esbuild/bin/esbuild"), "--version"),
        "esbuild_go": ESBUILD_VERSION,
        "swc": out(tool("swc/bin/swc"), "--version"),
        "rolldown_oxc": pkg["version"],
        "biome": out("biome", "--version"),
        "go": out("go", "version"),
    }


# A project, as tsc reads its tsconfig.json.


def config(project: Path) -> dict[str, Any]:
    path = project if project.suffix == ".json" else project / "tsconfig.json"
    return json.loads(path.read_text())


def sources(project: Path) -> list[Path]:
    """The implementation files the project compiles: its include less its
    exclude, with no .d.ts. A pattern's .. is read by its text, as tsc
    reads it, not through a symlink."""
    cfg = config(project)

    def matched(patterns: list[str]) -> set[str]:
        found: set[str] = set()
        for p in patterns:
            found |= {
                os.path.normpath(f)
                for f in glob.glob(os.path.normpath(project / p), recursive=True)
            }
        return found

    files = matched(cfg.get("include", ["**/*.ts"])) - matched(cfg.get("exclude", []))
    return sorted(Path(f) for f in files if f.endswith(".ts") and not f.endswith(".d.ts"))


def emits(project: Path, args: list[str]) -> tuple[bool, bool]:
    """Whether tsc with args writes JavaScript of project, and declarations."""
    co = config(project).get("compilerOptions", {})
    no_emit = bool(co.get("noEmit", False))
    if "--noEmit" in args:
        i = args.index("--noEmit")
        no_emit = not (i + 1 < len(args) and args[i + 1] == "false")
    if no_emit or "--emitDeclarationOnly" in args:
        return False, False
    return True, bool(co.get("declaration", False)) or "--declaration" in args


def flag(args: list[str], name: str) -> str | None:
    return args[args.index(name) + 1] if name in args else None


def transpile(candidate: str, project: Path, out: Path, root: Path) -> list[list[str]]:
    """The commands that write project's scripts to out, as tsc would."""
    files = [os.path.abspath(f) for f in sources(project)]
    target = config(project).get("compilerOptions", {}).get("target", "es2020")
    tsconfig = str(project / "tsconfig.json")
    if candidate == "esbuild":
        return [
            [
                tool("esbuild/bin/esbuild"),
                *files,
                f"--outdir={out}",
                f"--outbase={root}",
                f"--tsconfig={tsconfig}",
                f"--target={target}",
                "--log-level=warning",
            ]
        ]
    if candidate == "esbuild-go":
        return [[tool("esgo"), str(out), str(root), tsconfig, target, *files]]
    if candidate == "swc":
        rel = [os.path.relpath(f, root) for f in files]
        return [
            [
                "@cwd=" + str(root),
                tool("swc/bin/swc"),
                "compile",
                "--config-file",
                tool("swcrc.json"),
                "--out-dir",
                str(out),
                *rel,
            ]
        ]
    if candidate == "oxc":
        return [["node", tool("oxc.mjs"), str(out), str(root), target, *files]]
    raise ValueError(candidate)


def swc_adapter(project: Path, out: Path, root: Path) -> None:
    """SWC's CLI writes a script with no "use strict", which tsc's strict
    gives; the adapter adds it."""
    for f in sources(project):
        js = out / Path(os.path.relpath(os.path.abspath(f), root)).with_suffix(".js")
        js.write_text('"use strict";\n' + js.read_text())


def timed(cmd: list[str], cwd: Path, env: dict[str, str] | None = None) -> dict[str, Any]:
    """Runs cmd and gives its wall time, its process tree's CPU and the
    largest resident memory of a process in it."""
    if cmd and cmd[0].startswith("@cwd="):
        cwd, cmd = Path(cmd[0][5:]), cmd[1:]
    with tempfile.TemporaryFile() as f:
        began = time.perf_counter()
        child = subprocess.Popen(cmd, cwd=cwd, env=env, stdout=f, stderr=subprocess.STDOUT)
        _, status, usage = os.wait4(child.pid, 0)
        wall = (time.perf_counter() - began) * 1e3
        f.seek(0)
        text = f.read().decode(errors="replace")
    code = os.waitstatus_to_exitcode(status)
    r = {
        "wall_ms": round(wall, 2),
        "cpu_ms": round((usage.ru_utime + usage.ru_stime) * 1e3, 2),
        "rss_kib": usage.ru_maxrss,
        "exit": code,
    }
    if code != 0:
        r["out"] = text[-3000:]
    # node --test's and bun test's counts.
    counts = dict(re.findall(r"^[ℹ#]? ?(tests|pass|fail) (\d+)$", text, re.M))
    counts.update((k, v) for v, k in re.findall(r"^ *(\d+) (pass|fail)$", text, re.M))
    if counts:
        r["tests"] = {k: int(v) for k, v in counts.items()}
        r["failed"] = sorted(set(re.findall(r"^✖ (.+?) \([0-9.]+m?s\)$", text, re.M)))[:40]
    m = re.search(r'\{"api_ms": ([0-9.]+)\}', text)
    if m:
        r["api_ms"] = float(m.group(1))
    return r


def summed(steps: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "wall_ms": round(sum(s["wall_ms"] for s in steps), 2),
        "cpu_ms": round(sum(s["cpu_ms"] for s in steps), 2),
        "rss_kib": max((s["rss_kib"] for s in steps), default=0),
        "exit": next((s["exit"] for s in steps if s["exit"] != 0), 0),
        "processes": sum(s.get("processes", 1) for s in steps),
        **({"out": o} if (o := next((s["out"] for s in steps if "out" in s), None)) else {}),
    }


def build(
    candidate: str, project: Path, out: Path | None, root: Path | None, extra: list[str]
) -> dict[str, Any]:
    """One project built by candidate as tsc -p would, strict check
    included: tsc alone, or tsc checking and declaring and the candidate
    writing the scripts, when tsc passed (noEmitOnError)."""
    cwd = Path.cwd()
    js, decl = emits(project, extra)
    if candidate != "tsc" and "--noEmit" in extra:
        i = extra.index("--noEmit")
        extra = extra[:i] + extra[i + 2 :]
    base = ["tsc", "-p", str(project), *extra]
    if out is not None:
        base += ["--outDir", str(out)]
    if root is not None:
        base += ["--rootDir", str(root)]
    if candidate == "tsc":
        return summed([timed(base, cwd)])
    check = timed([*base, "--emitDeclarationOnly" if decl else "--noEmit"], cwd)
    if check["exit"] != 0 or not js:
        return summed([check])
    co = config(project).get("compilerOptions", {})
    # Absolute, as SWC runs from rootdir, and by their text, as tsc keeps
    # a path through a symlink.
    dest = Path(os.path.abspath(out or (project / co["outDir"])))
    rootdir = Path(os.path.abspath(root or (project / co.get("rootDir", "."))))
    steps = [check] + [timed(c, cwd) for c in transpile(candidate, project, dest, rootdir)]
    if candidate == "swc" and steps[-1]["exit"] == 0:
        began = time.perf_counter(), time.process_time()
        swc_adapter(project, dest, rootdir)
        steps.append(
            {
                "wall_ms": (time.perf_counter() - began[0]) * 1e3,
                "cpu_ms": (time.process_time() - began[1]) * 1e3,
                "rss_kib": 0,
                "exit": 0,
                "processes": 0,
            }
        )
    r = summed(steps)
    r["check"] = {k: check[k] for k in ("wall_ms", "cpu_ms", "rss_kib")}
    r["emit"] = summed(steps[1:])
    if "api_ms" in steps[1]:
        r["emit"]["api_ms"] = steps[1]["api_ms"]
    return r


# The stand-in for tsc in a sample of the check.


def tsc_shim(args: list[str]) -> int:
    real, out = os.environ["TS_TOOLCHAIN_TSC"], Path(os.environ["TS_TOOLCHAIN_OUT"])
    candidate = os.environ.get("TS_TOOLCHAIN_CANDIDATE", "tsc")
    project = flag(args, "-p")
    began = time.time()
    record: dict[str, Any] = {
        "args": args,
        "cwd": os.getcwd(),
        "start": began,
        "candidate": candidate,
    }
    os.environ["PATH"] = os.path.dirname(real) + os.pathsep + os.environ["PATH"]
    if candidate == "tsc-b" and project is not None and len(args) == 2 and from_generate():
        r = consolidated_once(real, Path(project).resolve(), out)
        record["consolidated"] = True
    elif project is None or candidate in ("tsc", "tsc-b"):
        r = timed([real, *args], Path.cwd())
    else:
        p = Path(project)
        js, _ = emits(p, args)
        if not js:
            r = timed([real, *args], Path.cwd())
        else:
            outdir, rootdir, rest = split_args(args)
            r = build(
                candidate,
                p,
                Path(outdir) if outdir else None,
                Path(rootdir) if rootdir else None,
                rest,
            )
        record["emits_js"] = js
    if r["exit"] != 0:
        sys.stdout.write(r.get("out", ""))
    record.update(r, end=time.time())
    with open(out / "tsc.jsonl", "a") as f:
        f.write(json.dumps(record) + "\n")
    return int(r["exit"])


def split_args(args: list[str]) -> tuple[str | None, str | None, list[str]]:
    """A tsc call's --outDir and --rootDir, and its other arguments but -p
    and its project, which build passes on to tsc's check."""
    rest = [a for i, a in enumerate(args) if a != "-p" and (i == 0 or args[i - 1] != "-p")]
    outdir, rootdir = flag(rest, "--outDir"), flag(rest, "--rootDir")
    for name in ("--outDir", "--rootDir"):
        if name in rest:
            i = rest.index(name)
            del rest[i : i + 2]
    return outdir, rootdir, rest


def from_generate() -> bool:
    """Whether go generate ran this tsc, not a test."""
    argv = baseline.read(f"/proc/{os.getppid()}/cmdline").split("\0")
    return "generate" in argv


def consolidated_once(real: str, project: Path, out: Path) -> dict[str, Any]:
    """go generate's first tsc -p of a page builds the five in one tsc -b,
    fresh, and its others do nothing: one process where go generate starts
    five. The build info -b leaves in each outDir is removed, as the stamp
    would pack it."""
    marker = out / f"tsc-b-{os.getppid()}"
    if marker.exists():
        return {"wall_ms": 0.0, "cpu_ms": 0.0, "rss_kib": 0, "exit": 0, "skipped": True}
    marker.touch()
    root = next(p for p in project.parents if (p / TS).is_dir())
    projects = [root / p for p in PAGES]
    gens = [p / config(p)["compilerOptions"]["outDir"] for p in projects]
    for g in gens:
        for info in g.rglob("*.tsbuildinfo"):
            info.unlink()
    r = timed([real, "-b", *(str(p) for p in projects)], Path.cwd())
    for g in gens:
        for info in g.rglob("*.tsbuildinfo"):
            info.unlink()
    return r


RETRY = "failed; running it once more"


def first_attempt(args: list[str]) -> int:
    """Stands in for looprail-dev: runs the real one and, when the check
    says it runs a failed check once more, ends it and every process it
    started, so the sample holds the first attempt alone."""
    shims = os.environ["TS_TOOLCHAIN_BIN"]
    path = os.pathsep.join(p for p in os.environ["PATH"].split(os.pathsep) if p != shims)
    real = shutil.which("looprail-dev", path=path) or "looprail-dev"
    child = subprocess.Popen(
        [real, *args], stderr=subprocess.PIPE, start_new_session=True, env=os.environ
    )
    assert child.stderr is not None
    cut = False
    for raw in child.stderr:
        sys.stderr.buffer.write(raw)
        sys.stderr.flush()
        if RETRY.encode() in raw:
            cut = True
            os.killpg(child.pid, signal.SIGTERM)
            break
    try:
        code = child.wait(timeout=20)
    except subprocess.TimeoutExpired:
        os.killpg(child.pid, signal.SIGKILL)
        code = child.wait()
    out = Path(os.environ["TS_TOOLCHAIN_OUT"]) / "first-attempt.json"
    out.write_text(json.dumps({"cut": cut, "at": time.time(), "exit": code}))
    return 1 if cut else code


def sample(profile: str, cache: str, candidate: str, out: Path, whole: bool = False) -> int:
    """A sample of the check with candidate. A transpiler's is cut at its
    first attempt, unless whole: each fails, and the retry would double it."""
    dest = out / "samples" / candidate
    dest.mkdir(parents=True, exist_ok=True)
    shim = out / "bin" / "tsc"
    shim.parent.mkdir(parents=True, exist_ok=True)
    shim.write_text(f'#!/bin/sh\nexec "{sys.executable}" -I -S "{HERE}" tsc "$@"\n')
    shim.chmod(0o755)
    wrapper = shim.parent / "looprail-dev"
    wrapper.unlink(missing_ok=True)
    if candidate not in ("tsc", "tsc-b") and not whole:
        wrapper.write_text(
            f'#!/bin/sh\nexec "{sys.executable}" -I -S "{HERE}" first-attempt "$@"\n'
        )
        wrapper.chmod(0o755)
    calls = dest / "tsc.jsonl"
    calls.unlink(missing_ok=True)
    (dest / "first-attempt.json").unlink(missing_ok=True)
    os.environ.update(
        TS_TOOLCHAIN_TSC=shutil.which("tsc") or "tsc",
        TS_TOOLCHAIN_OUT=str(dest),
        TS_TOOLCHAIN_CANDIDATE=candidate,
        TS_TOOLCHAIN_BIN=str(shim.parent),
        PATH=f"{shim.parent}{os.pathsep}{os.environ['PATH']}",
    )
    before = set(dest.iterdir())
    rc = baseline.sample(profile, cache, dest, False, False)
    made = sorted(p for p in set(dest.iterdir()) - before if p.is_dir())
    if made and calls.exists():
        shutil.move(calls, made[-1] / "tsc.jsonl")
    if made and (dest / "first-attempt.json").exists():
        shutil.move(dest / "first-attempt.json", made[-1] / "first-attempt.json")
    if made:
        # A process of the check that outlived the cut, such as a browser.
        unit = "web-baseline-" + made[-1].name.replace(":", "")
        subprocess.run(["systemctl", "--user", "stop", f"{unit}.scope"], check=False)
    wrapper.unlink(missing_ok=True)
    # The checkout's pages are left as tsc writes them.
    subprocess.run(
        ["go", "generate", "./..."],
        cwd=ROOT / "looprail",
        check=False,
        env=dict(os.environ, PATH=os.environ["PATH"].split(os.pathsep, 1)[1]),
    )
    return rc


# The bench, inside a scope.


def copy_tree(dest: Path) -> None:
    if dest.exists():
        shutil.rmtree(dest)
    for rel in COPIED:
        src = ROOT / rel
        if src.exists():
            shutil.copytree(
                src,
                dest / rel,
                ignore=shutil.ignore_patterns("*.tsbuildinfo", "*.pack"),
            )


def bench(profile: str, out: Path, rounds: int, rounds_only: bool) -> int:
    out.mkdir(parents=True, exist_ok=True)
    copy_tree(out / "tree")
    spec = baseline.PROFILES[profile]
    cmd = ["systemd-run", "--user", "--scope", "--quiet"]
    for prop in spec["props"]:
        cmd += ["-p", prop]
    cmd += ["--", *(["taskset", "-c", spec["cpus"]] if spec["cpus"] else [])]
    cmd += [
        sys.executable,
        "-I",
        "-S",
        str(HERE),
        "inner-bench",
        profile,
        str(out),
        str(rounds),
        *(["--rounds-only"] if rounds_only else []),
    ]
    env = dict(os.environ, **spec["env"])
    return subprocess.run(cmd, cwd=ROOT, env=env, check=False).returncode


def edit(path: Path, old: str, new: str) -> str:
    text = path.read_text()
    if old not in text:
        raise ValueError(f"{path}: {old!r} not found")
    path.write_text(text.replace(old, new, 1))
    return text


SHARED = TS / "common/escape.ts"
SHARED_CHANGE = (
    "return String(s == null ? '' : s)",
    "return String(s === null || s === undefined ? '' : s)",
)
TYPE_ERROR = (
    "return String(s == null ? '' : s)",
    "return looprail.escape.nope(String(s == null ? '' : s))",
)
RUNTIME_FAULT = ("'&': '&amp;', ", "'&': '&', ")


def node_tests(tree: Path, only: list[str] | None = None) -> list[str]:
    tests = sorted(str(p) for p in (tree / TS).rglob("*.test.ts"))
    if only:
        tests = [t for t in tests if any(t.endswith(o) for o in only)]
    return tests


def unit(tree: Path, only: list[str] | None = None) -> dict[str, Any]:
    procs = max(1, int(os.environ.get("GOMAXPROCS", os.cpu_count() or 1)))
    cmd = [
        "node",
        "--max-old-space-size=384",
        "--test",
        f"--test-concurrency={procs}",
        *node_tests(tree, only),
    ]
    return timed(cmd, tree)


def unit_shared(tree: Path, runner: str) -> dict[str, Any]:
    """The same tests in one process: node with no isolation, or bun."""
    if runner == "bun":
        return timed([tool("bun/bin/bun"), "test", *node_tests(tree)], tree)
    return timed(
        [
            "node",
            "--max-old-space-size=384",
            "--test",
            "--test-isolation=none",
            *node_tests(tree),
        ],
        tree,
    )


def pages_build(candidate: str, tree: Path) -> dict[str, Any]:
    """Every page project built by candidate, as go generate does, one after
    another."""
    steps = {}
    for p in PAGES:
        steps[str(p)] = build(candidate, tree / p, None, None, [])
    r = summed(list(steps.values()))
    r["projects"] = steps
    return r


def consolidated(tree: Path, fresh: bool) -> dict[str, Any]:
    """The five page projects in one tsgo process, tsc -b, its build info
    removed first when fresh."""
    if fresh:
        for p in PAGES:
            for info in (tree / p / config(tree / p)["compilerOptions"]["outDir"]).rglob(
                "*.tsbuildinfo"
            ):
                info.unlink()
    return timed(["tsc", "-b", *(str(tree / p) for p in PAGES)], tree)


def suites_build(candidate: str, tree: Path, tmp: Path) -> dict[str, Any]:
    """Each check suite compiled as internal/browsertest compiles it, into
    a temporary folder."""
    steps = {}
    for s in SUITES:
        dest = Path(tempfile.mkdtemp(dir=tmp))
        root = tree / s / config(tree / s)["compilerOptions"].get("rootDir", ".")
        steps[str(s)] = build(candidate, tree / s, dest, root, ["--noEmit", "false"])
        shutil.rmtree(dest)
    r = summed(list(steps.values()))
    r["projects"] = steps
    return r


def stamp(tree: Path) -> dict[str, Any]:
    """The asset packing of the Expert page, as go generate runs it: go
    run of the stamp, then the stamp's binary alone."""
    pkg = ROOT / FRONT / "render"
    env = dict(os.environ, GOPACKAGE="render")
    args = ["../ts/expert", "assets/css", "assets/vendor", "assets/sprite.svg"]
    run = timed(["go", "run", "../ts/stamp", *args], pkg, env)
    binary = tree.parent / "stamp-bin"
    if not binary.exists():
        subprocess.run(
            ["go", "build", "-o", str(binary), "./internal/front/ts/stamp"],
            cwd=ROOT / "looprail",
            check=True,
        )
    alone = timed([str(binary), *args], pkg, env)
    return {"go_run": run, "binary": alone}


def round_of(tree: Path, tmp: Path) -> dict[str, Any]:
    r: dict[str, Any] = {}
    r["startup"] = {
        "tsc": timed(["tsc", "--version"], tree),
        "node": timed(["node", "-e", "0"], tree),
        "node_strip_types": timed(
            [
                "node",
                "--input-type=module-typescript",
                "-e",
                "const x: number = 0; void x",
            ],
            tree,
        ),
        "bun": timed([tool("bun/bin/bun"), "-e", "0"], tree),
        "esbuild": timed([tool("esbuild/bin/esbuild"), "--version"], tree),
        "esbuild-go": timed(
            [tool("esgo"), str(tmp), str(tmp), str(tree / TS / "expert/tsconfig.json"), "es2020"],
            tree,
        ),
        "swc": timed([tool("swc/bin/swc"), "--version"], tree),
        "oxc": timed(["node", tool("oxc.mjs"), str(tmp), str(tmp), "es2020"], tree),
        "biome": timed(["biome", "--version"], tree),
    }
    # tsc's own parts of a page build, so the share a transpiler can take.
    expert = tree / TS / "expert"
    r["tsc_parts_expert"] = {
        "full": timed(["tsc", "-p", str(expert), "--outDir", str(tmp / "full")], tree),
        "declarations": timed(
            [
                "tsc",
                "-p",
                str(expert),
                "--emitDeclarationOnly",
                "--outDir",
                str(tmp / "decl"),
            ],
            tree,
        ),
        "check": timed(["tsc", "-p", str(expert), "--noEmit"], tree),
        "single_threaded": timed(
            ["tsc", "-p", str(expert), "--outDir", str(tmp / "st"), "--singleThreaded"],
            tree,
        ),
        "isolated_declarations": timed(
            ["tsc", "-p", str(expert), "--noEmit", "--isolatedDeclarations"], tree
        ),
    }
    shutil.rmtree(tmp / "full", ignore_errors=True)
    for c in CANDIDATES:
        r.setdefault("pages", {})[c] = pages_build(c, tree)
        r.setdefault("suites", {})[c] = suites_build(c, tree, tmp)
        # The unit tests on what the candidate wrote.
        r.setdefault("unit", {})[c] = unit(tree)
    # Leave the copy as tsc writes it.
    pages_build("tsc", tree)
    r["unit_one_process"] = {
        "node": unit_shared(tree, "node"),
        "bun": unit_shared(tree, "bun"),
    }
    r["consolidated"] = {
        "fresh": consolidated(tree, True),
        "again": consolidated(tree, False),
    }
    shared = tree / SHARED
    saved = edit(shared, *SHARED_CHANGE)
    try:
        r["changed_shared"] = {c: pages_build(c, tree) for c in CANDIDATES}
        r["changed_shared"]["tsc -b"] = consolidated(tree, False)
    finally:
        shared.write_text(saved)
    saved = edit(shared, *TYPE_ERROR)
    try:
        r["type_error"] = {c: pages_build(c, tree) for c in CANDIDATES}
        r["type_error"]["tsc -b"] = consolidated(tree, False)
    finally:
        shared.write_text(saved)
    pages_build("tsc", tree)
    types = os.environ.get("LOOPRAIL_NODE_TYPES", "")
    r["test_types"] = timed(
        [
            "tsc",
            "-p",
            str(tree / TS / "tsconfig.test.json"),
            "--noEmit",
            "--typeRoots",
            types,
        ],
        tree,
    )
    r["lint"] = timed(
        [
            "biome",
            "lint",
            "--colors=off",
            "--max-diagnostics=none",
            "--error-on-warnings",
            ".",
        ],
        ROOT / FRONT,
    )
    r["stamp"] = stamp(tree)
    return r


def faults(tree: Path) -> dict[str, Any]:
    """Each candidate's output under the faults its tests must reject: a
    wrong escape, which escape.test.ts and json.test.ts must fail on, and a
    call the root does not have, which the strict check must refuse."""
    shared = tree / SHARED
    out: dict[str, Any] = {}
    for c in CANDIDATES:
        saved = edit(shared, *RUNTIME_FAULT)
        try:
            built = pages_build(c, tree)
            tests = unit(tree, ["common/escape.test.ts", "common/json.test.ts"])
            out[c] = {
                "runtime_fault": {
                    "built": built["exit"],
                    "tests_exit": tests["exit"],
                    "tests_out": tests.get("out", "")[-600:],
                }
            }
        finally:
            shared.write_text(saved)
        saved = edit(shared, *TYPE_ERROR)
        try:
            built = pages_build(c, tree)
            out[c]["type_fault"] = {
                "built": built["exit"],
                "out": built.get("out", "")[-400:],
            }
        finally:
            shared.write_text(saved)
    pages_build("tsc", tree)
    clean = unit(tree, ["common/escape.test.ts", "common/json.test.ts"])
    out["control"] = {"tests_exit": clean["exit"]}
    return out


def inner_bench(profile: str, out: Path, rounds: int, rounds_only: bool) -> int:
    tree = out / "tree"
    tmp = out / "tmp"
    tmp.mkdir(exist_ok=True)
    os.chdir(tree)
    result: dict[str, Any] = {
        "profile": profile,
        "environment": baseline.environment(),
        "versions": versions(),
        "affinity": baseline.cpu_list(os.sched_getaffinity(0)),
        "rounds": [],
    }
    pages_build("tsc", tree)
    for i in range(rounds):
        began = time.time()
        result["rounds"].append(round_of(tree, tmp))
        print(f"round {i + 1} of {rounds}: {time.time() - began:.1f} s", file=sys.stderr)
    if not rounds_only:
        result["slice"] = esm.run(tree, tmp, rounds, timed, tool)
        result["faults"] = faults(tree)
    (out / f"bench-{profile}-{time.strftime('%Y%m%dT%H%M%S')}.json").write_text(
        json.dumps(result, indent=1)
    )
    return 0


# The summary.


def dist(values: list[float]) -> dict[str, float]:
    if not values:
        return {}
    v = sorted(values)
    return {
        "min": round(v[0], 1),
        "median": round(statistics.median(v), 1),
        "max": round(v[-1], 1),
        "n": len(v),
    }


def walk(rounds: list[dict[str, Any]], path: list[str]) -> dict[str, Any]:
    leaves: dict[str, list[float]] = {}

    def visit(node: object, at: str) -> None:
        if isinstance(node, dict):
            if "wall_ms" in node and "cpu_ms" in node:
                for k in ("wall_ms", "cpu_ms", "rss_kib", "api_ms"):
                    if k in node:
                        leaves.setdefault(f"{at}.{k}", []).append(node[k])
            for k, v in node.items():
                if k not in ("out",):
                    visit(v, f"{at}.{k}" if at else k)

    for r in rounds:
        node: Any = r
        for p in path:
            node = node.get(p, {})
        visit(node, "")
    return {k: dist(v) for k, v in sorted(leaves.items())}


def tree_of(bench: dict[str, Any]) -> dict[str, Any]:
    env = bench["environment"]
    return {k: env.get(k) for k in (*baseline.TREE, "loadavg")}


def parts(rounds: list[dict[str, Any]]) -> dict[str, Any]:
    """Each candidate's build of the pages and of the suites split, a
    round's projects summed: tsc's check and declarations, the candidate's
    own emit, and, for the esbuild Go API, the time within its process."""
    out: dict[str, Any] = {}
    for kind in ("pages", "suites"):
        for c in CANDIDATES[1:]:
            sums: dict[str, list[float]] = {}
            for r in rounds:
                projects = r[kind][c]["projects"].values()
                for name, key, field in (
                    ("check_cpu_ms", "check", "cpu_ms"),
                    ("emit_cpu_ms", "emit", "cpu_ms"),
                    ("emit_wall_ms", "emit", "wall_ms"),
                    ("api_ms", "emit", "api_ms"),
                ):
                    values = [p[key][field] for p in projects if field in p.get(key, {})]
                    if values:
                        sums.setdefault(name, []).append(sum(values))
            out.setdefault(kind, {})[c] = {k: dist(v) for k, v in sums.items()}
    return out


def read_sample(folder: Path) -> tuple[dict[str, Any], dict[str, Any], list[dict[str, Any]]]:
    """A sample folder's sample.json, environment.json and the stand-in's
    tsc calls, none when it ran with no stand-in. web_faults.py's budget
    reads samples through it too."""
    r = json.loads((folder / "sample.json").read_text())
    env = json.loads((folder / "environment.json").read_text())
    calls_file = folder / "tsc.jsonl"
    calls = (
        [json.loads(line) for line in calls_file.read_text().splitlines() if line]
        if calls_file.exists()
        else []
    )
    return r, env, calls


def summarize(out: Path) -> dict[str, Any]:
    s: dict[str, Any] = {}
    benches: dict[str, list[dict[str, Any]]] = {}
    for f in sorted(out.glob("bench-*.json")):
        b = json.loads(f.read_text())
        benches.setdefault(b["profile"], []).append(b)
    for profile, bs in benches.items():
        s[profile] = {
            "versions": bs[0]["versions"],
            "loadavg": [b["environment"]["loadavg"] for b in bs],
            "rounds": walk([r for b in bs for r in b["rounds"]], []),
            "slice": walk([r for b in bs for r in b.get("slice", {}).get("rounds", [])], []),
            # The newest bench's checks of the bundles: those of a bench
            # before them ran in jsdom, which enforces no policy.
            "slice_artifacts": next(
                (
                    {"tree": tree_of(b), **b["slice"]["artifacts"]}
                    for b in reversed(bs)
                    if "page" in next(iter(b.get("slice", {}).get("artifacts", {}).values()), {})
                ),
                None,
            ),
            "slice_faults": [
                {"tree": tree_of(b), **b["slice"]["faults"]} for b in bs if b.get("slice")
            ],
            "faults": [{"tree": tree_of(b), **b["faults"]} for b in bs if b.get("faults")],
            "parts": parts([r for b in bs for r in b["rounds"]]),
            "trees": [{**tree_of(b), "rounds": len(b["rounds"])} for b in bs],
            "tests": {
                k: [r[k][c].get("tests") for b in bs for r in b["rounds"] for c in r[k]]
                for k in ("unit", "unit_one_process")
            },
        }
    samples: dict[str, Any] = {}
    for sample_file in sorted(out.glob("samples/*/*/sample.json")):
        r, env, calls = read_sample(sample_file.parent)
        cand = sample_file.parent.parent.name
        key = f"{r['profile']}/{r['cache']}/{cand}@{env['revision'][:8]}"
        m = r["measure"]
        row = samples.setdefault(
            key,
            {
                "clean": 0,
                "n": 0,
                "wall_s": [],
                "cpu_s": [],
                "peak_mib": [],
                "processes": [],
                "tsc_calls": [],
                "tsc_wall_s": [],
                "tsc_cpu_s": [],
                "tsc_rss_mib": [],
            },
        )
        row["n"] += 1
        row["clean"] += int(r["exit"] == 0 and not r["retried"])
        row["wall_s"].append(m["wall_ms"] / 1e3)
        row["cpu_s"].append(m["cpu_usage_ms"] / 1e3)
        row["peak_mib"].append(m["memory_peak_kib"] / 1024)
        row["processes"].append(sum(r["processes"]["distinct"].values()))
        row["tsc_calls"].append(len(calls))
        row["tsc_wall_s"].append(sum(c["wall_ms"] for c in calls) / 1e3)
        row["tsc_cpu_s"].append(sum(c["cpu_ms"] for c in calls) / 1e3)
        row["tsc_rss_mib"].append(max((c["rss_kib"] for c in calls), default=0) / 1024)
        log = (sample_file.parent / "stdout.log").read_text(errors="replace")
        cut_file = sample_file.parent / "first-attempt.json"
        cut = json.loads(cut_file.read_text()).get("cut", False) if cut_file.exists() else False
        row.setdefault("each", []).append(
            {
                "id": r["id"],
                "tree": {k: env.get(k) for k in (*baseline.TREE, "loadavg")},
                "exit": r["exit"],
                "retried": r["retried"],
                # Stopped at the retry: what it measured is the first attempt.
                "first_attempt_only": cut,
                "wall_s": round(m["wall_ms"] / 1e3, 2),
                "cpu_s": round(m["cpu_usage_ms"] / 1e3, 2),
                "memory_peak_mib": round(m["memory_peak_kib"] / 1024),
                "sampled_rss_peak_mib": round(r["processes"]["sampled_rss_peak_kib"] / 1024),
                "distinct": r["processes"]["distinct"],
                "browser": {
                    k: r.get("browser", {}).get(k) for k in ("launches", "navigations", "node_runs")
                },
                "runs": [
                    {
                        # analyse keeps a call's arguments joined.
                        "args": g["args"],
                        "wall_s": round(g["wall_ms"] / 1e3, 2),
                        "cpu_s": round(g["cpu_ms"] / 1e3, 2),
                        "exit": g["exit"],
                    }
                    for g in r.get("go_calls", [])
                ],
                "failed_tests": sorted(set(re.findall(r"^--- FAIL: (\S+)", log, re.MULTILINE))),
                "tsc": [
                    {
                        "args": c["args"][:8],
                        "wall_ms": c["wall_ms"],
                        "cpu_ms": c["cpu_ms"],
                        "rss_kib": c["rss_kib"],
                        "exit": c["exit"],
                        **({"skipped": True} if c.get("skipped") else {}),
                    }
                    for c in calls
                ],
            }
        )
    for row in samples.values():
        for k in (
            "wall_s",
            "cpu_s",
            "peak_mib",
            "processes",
            "tsc_calls",
            "tsc_wall_s",
            "tsc_cpu_s",
            "tsc_rss_mib",
        ):
            row[k] = dist(row[k])
    s["samples"] = samples
    return s


def publish(out: Path, dest: Path) -> int:
    """Writes the summary to dest with the checkout, the temp folder and the
    home folder in its paths as <root>, <tmp> and ~."""
    text = json.dumps(summarize(out), indent=1)
    tmp = os.environ.get("TMPDIR") or tempfile.gettempdir()
    dest.write_text(scrub(text, str(ROOT), tmp, str(Path.home())) + "\n")
    return 0


def scrub(text: str, root: str, tmp: str, home: str) -> str:
    """text with the checkout, the temp folder, by its path and through its
    symlinks, and the home folder as <root>, <tmp> and ~, the longest
    first, so a folder inside another keeps its own name. A path of no
    folder, such as /, is never replaced: it is in every path. web_faults.py
    publishes through it too."""
    pairs = [(root, "<root>"), (os.path.realpath(tmp), "<tmp>"), (tmp, "<tmp>"), (home, "~")]
    for real, shown in sorted(pairs, key=lambda p: -len(p[0])):
        real = real.rstrip("/")
        if real:
            text = text.replace(real, shown)
    # The run's temp folders of other steps, and the store's hashes.
    text = re.sub(r"/run/user/\d+/[\w.-]+/\d+", "<tmp>", text)
    return re.sub(r"/nix/store/[a-z0-9]{32}-", "/nix/store/…-", text)


def generated(call: dict[str, Any]) -> bool:
    """Whether a tsc call of a sample is go generate's build of a page: the
    stand-in records `-p` and the page's folder, relative to the package
    go generate runs it in, and nothing else. A test's call names its
    project another way, absolute or under its testdata/, and adds flags.
    web_faults.py's budget counts go generate's page builds by it too."""
    args = call["args"]
    if len(args) != 2 or args[0] != "-p" or args[1].startswith(("<", "/")):
        return False
    project = Path(args[1])
    return any(project.parts[-2:] == p.parts[-2:] for p in PAGES)


def generation(data: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, row in data["samples"].items():
        each: list[dict[str, Any]] = []
        for e in row["each"]:
            gen = [c for c in e["tsc"] if generated(c)]
            ran = [c for c in gen if not c.get("skipped") and c["cpu_ms"] > 0]
            each.append(
                {
                    "id": e["id"],
                    "revision": e["tree"]["revision"][:8],
                    "dirty": e["tree"]["dirty"],
                    "loadavg": e["tree"].get("loadavg"),
                    "clean": e["exit"] == 0 and not e["retried"] and not e["first_attempt_only"],
                    "wall_s": e["wall_s"],
                    "cpu_s": e["cpu_s"],
                    "generate_tsc_cpu_s": round(sum(c["cpu_ms"] for c in gen) / 1e3, 2),
                    "generate_tsc_processes": len(ran),
                    "generate_tsc_rss_mib": round(
                        max((c["rss_kib"] for c in gen), default=0) / 1024
                    ),
                    "other_tsc_cpu_s": round(
                        sum(c["cpu_ms"] for c in e["tsc"] if not generated(c)) / 1e3, 2
                    ),
                    "go_generate_cpu_s": next(
                        (r["cpu_s"] for r in e["runs"] if r["args"].startswith("generate")), None
                    ),
                }
            )
        clean = [x for x in each if x["clean"]]
        out[key] = {
            "n": len(each),
            "clean": len(clean),
            **{
                k: dist([x[k] for x in clean]) if clean else None
                for k in (
                    "wall_s",
                    "cpu_s",
                    "generate_tsc_cpu_s",
                    "generate_tsc_rss_mib",
                    "other_tsc_cpu_s",
                )
            },
            "each": each,
        }
    return out


def generation_table(g: dict[str, Any]) -> str:
    rows = [
        "| Sample | Clean | Load, 1 min | Wall s | CPU s | go generate's tsc CPU s"
        " | Its processes | Its largest RSS MiB | The tests' tsc CPU s |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for key, row in g.items():
        if not key.split("/")[-1].startswith(("tsc@", "tsc-b@")):
            continue
        for x in row["each"]:
            cells = [
                f"{key} `{x['id'][:15]}`",
                "yes" if x["clean"] else "no",
                (x["loadavg"] or "not recorded").split()[0],
                *(
                    str(x[k])
                    for k in (
                        "wall_s",
                        "cpu_s",
                        "generate_tsc_cpu_s",
                        "generate_tsc_processes",
                        "generate_tsc_rss_mib",
                        "other_tsc_cpu_s",
                    )
                ),
            ]
            rows.append("| " + " | ".join(cells) + " |")
    return "\n".join(rows)


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    cmd, rest = argv[0], argv[1:]
    if cmd == "tsc":
        return tsc_shim(rest)
    if cmd == "first-attempt":
        return first_attempt(rest)
    if cmd == "tools":
        return tools()
    if cmd == "bench":
        rounds = int(rest[2]) if len(rest) > 2 and rest[2].isdigit() else 3
        return bench(rest[0], Path(rest[1]).resolve(), rounds, "--rounds-only" in rest)
    if cmd == "inner-bench":
        return inner_bench(rest[0], Path(rest[1]), int(rest[2]), "--rounds-only" in rest)
    if cmd == "sample":
        return sample(rest[0], rest[1], rest[2], Path(rest[3]).resolve(), "--whole" in rest)
    if cmd == "publish":
        return publish(Path(rest[0]), Path(rest[1]))
    if cmd == "summary":
        print(json.dumps(summarize(Path(rest[0])), indent=1))
        return 0
    if cmd == "generation":
        g = generation(json.loads(Path(rest[0]).read_text()))
        print(json.dumps(g, indent=1))
        print(generation_table(g))
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
