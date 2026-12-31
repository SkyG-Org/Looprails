"""The ES-module slice of the toolchain trial (#1991), which ts_toolchain.py
bench runs. It rewrites common/escape.ts, values.ts, dom.ts and json.ts,
namespaces of the one root, into ES modules, and their unit tests to import
them. Node runs the tests on the sources with its type stripping and Bun
with its own, with no build. A bundler joins the modules into one classic
script that defines the one global, looprail, for a self-contained page.

It measures that against the namespace scripts and tsc, and checks each
bundle in headless Chromium, inline in a page under the line map page's
Content-Security-Policy: the same bytes twice, one global, the shared
module carried once, and nothing the policy refuses. Controls show the
policy is enforced: the same bundle with a fetch or an import added is
refused. A copy of the slice whose modules log as they run, with json
first in its entry, shows each module runs after those it imports. It also
has every test reject the same faults.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

MODULES = ["escape", "values", "dom", "json"]
TESTS = ["escape", "values", "json"]
COMMON = Path("looprail/internal/front/ts/common")

# json.ts reads the root's kit through looprail.Hooks, the parts of the
# root a page may carry. In a module the root is the bundle's global.
HOOKS = (
    "const page: looprail.Hooks = looprail;",
    "type Kit = { kit?: { copy?(text: string): Promise<boolean> } };\n"
    "    const page: Kit ="
    " (globalThis as unknown as { looprail?: Kit }).looprail ?? {};",
)

OPTIONS: dict[str, object] = {
    "strict": True,
    "target": "es2022",
    "lib": ["es2022", "dom", "dom.iterable"],
    "types": ["node"],
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "allowImportingTsExtensions": True,
    "verbatimModuleSyntax": True,
    "erasableSyntaxOnly": True,
    "noEmit": True,
    "noUnusedLocals": True,
    "noUnusedParameters": True,
    "noImplicitReturns": True,
    "noFallthroughCasesInSwitch": True,
}

ENTRY = "".join(f"export * as {m} from './{m}.ts';\n" for m in MODULES)
# Bun's iife has no --global-name: the entry sets the one root itself.
GLOBAL_ENTRY = (
    "".join(f"import * as {m} from './{m}.ts';\n" for m in MODULES)
    + "(globalThis as unknown as { looprail: object }).looprail = { "
    + ", ".join(MODULES)
    + " };\n"
)

# The order copy's entry names json first, so a bundler that ran its
# modules in the entry's order, not their imports', would run json first.
ORDER = ["json", "escape", "values", "dom"]
ORDER_ENTRY = "".join(f"export * as {m} from './{m}.ts';\n" for m in ORDER)
ORDER_GLOBAL_ENTRY = (
    "".join(f"import * as {m} from './{m}.ts';\n" for m in ORDER)
    + "(globalThis as unknown as { looprail: object }).looprail = { "
    + ", ".join(ORDER)
    + " };\n"
)
# What a module of the order copy runs first: it adds its name to the log.
TRACE = (
    "(globalThis as unknown as {{ lrOrder: string[] }}).lrOrder = [\n"
    "  ...((globalThis as unknown as {{ lrOrder?: string[] }}).lrOrder ?? []),\n"
    "  '{name}',\n"
    "];\n"
)

# The line map page's policy, linemap/assets/page.html.tmpl's.
POLICY = (
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; "
    "img-src data:; base-uri 'none'; form-action 'none'"
)
# The page each bundle runs in. The first script keeps the window's names
# and hears each refusal of the policy, on the document, not the window;
# the last reports, once a fetch or an import added had time to be refused.
PAGE = """<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="{policy}"></head>
<body><script>(function () {{
  var d = document.documentElement;
  d.dataset.before = JSON.stringify(Object.getOwnPropertyNames(window));
  d.lrRefused = [];
  document.addEventListener('securitypolicyviolation', function (e) {{
    d.lrRefused.push(e.effectiveDirective + ' ' + e.blockedURI);
  }});
}})();</script>
<script>{bundle}</script>
<script>(function () {{
  var d = document.documentElement;
  var before = new Set(JSON.parse(d.dataset.before));
  var lr = window.looprail;
  var out = {{
    globals: Object.getOwnPropertyNames(window).filter(function (k) {{ return !before.has(k); }}),
    modules: lr ? Object.keys(lr).sort() : [],
    escapes: lr ? lr.escape.esc('<&>') : null,
    json_escapes: lr ? lr.json.html('<b>') : null,
    order: window.lrOrder || null,
  }};
  setTimeout(function () {{
    out.refused = d.lrRefused;
    document.body.setAttribute('data-out', JSON.stringify(out));
  }}, 300);
}})();</script></body></html>
"""
CONTROLS = {
    "fetch": "\nfetch('https://example.invalid/x').catch(function () {});",
    "import": "\nimport('https://example.invalid/m.js').catch(function () {});",
}


def module(name: str, text: str, trace: bool = False) -> str:
    """name.ts, a namespace looprail.name, as an ES module; with trace, one
    that logs its name as it runs."""
    lines = text.splitlines()
    start = next(
        i for i, line in enumerate(lines) if line.startswith(f"namespace looprail.{name} {{")
    )
    end = max(i for i, line in enumerate(lines) if line == "}")
    head = lines[:start]
    body = [line[2:] if line.startswith("  ") else line for line in lines[start + 1 : end]]
    src = "\n".join(head + body) + "\n"
    src = src.replace(*HOOKS)
    src = src.replace(f"looprail.{name}.", "")
    used = sorted(set(re.findall(r"looprail\.(\w+)\.", src)) & set(MODULES))
    for m in used:
        src = src.replace(f"looprail.{m}.", f"ns_{m}.")
    imports = "".join(f"import * as ns_{m} from './{m}.ts';\n" for m in used)
    return imports + (TRACE.format(name=name) if trace else "") + src


def test(text: str) -> str:
    """A unit test that loads the namespace scripts, as one that imports
    the modules."""
    text = text.replace("import { load } from '../load.ts';\n", "")
    text = re.sub(r"load\([^)]*\)\.(\w+)", r"ns_\1", text)
    used = sorted(
        set(re.findall(r"\bns_(\w+)", text)) | set(re.findall(r"looprail\.(\w+)\.", text))
    )
    text = re.sub(r"looprail\.(\w+)\.", r"ns_\1.", text)
    imports = "".join(f"import * as ns_{m} from './{m}.ts';\n" for m in used)
    # The imports go after the test's own, at the top.
    at = text.index("import ")
    return text[:at] + imports + text[at:]


def write(src: Path, dest: Path, trace: bool = False) -> None:
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    for m in MODULES:
        (dest / f"{m}.ts").write_text(module(m, (src / f"{m}.ts").read_text(), trace))
    for t in TESTS:
        (dest / f"{t}.test.ts").write_text(test((src / f"{t}.test.ts").read_text()))
    for cases in src.glob("*.cases.json"):
        shutil.copy(cases, dest / cases.name)
    options = {**OPTIONS, "typeRoots": [os.environ.get("LOOPRAIL_NODE_TYPES", "")]}
    tsconfig = {"compilerOptions": options, "include": ["*.ts"]}
    (dest / "tsconfig.json").write_text(json.dumps(tsconfig, indent=1))
    (dest / "package.json").write_text('{"type": "module"}\n')
    (dest / "entry.ts").write_text(ORDER_ENTRY if trace else ENTRY)
    (dest / "global.ts").write_text(ORDER_GLOBAL_ENTRY if trace else GLOBAL_ENTRY)


Timed = Callable[..., dict[str, Any]]


def bundles(
    dest: Path, out: Path, tool: Callable[[str], str], suffix: str = ""
) -> dict[str, list[str]]:
    """The commands that join the slice in dest into one classic script,
    out/<bundler><suffix>.js."""
    return {
        "esbuild": [
            tool("esbuild/bin/esbuild"),
            str(dest / "entry.ts"),
            "--bundle",
            "--format=iife",
            "--global-name=looprail",
            "--target=es2020",
            "--charset=utf8",
            f"--outfile={out / f'esbuild{suffix}.js'}",
            "--log-level=warning",
        ],
        "bun": [
            tool("bun/bin/bun"),
            "build",
            str(dest / "global.ts"),
            "--format=iife",
            "--target=browser",
            f"--outfile={out / f'bun{suffix}.js'}",
        ],
    }


def tests_with(dest: Path, runner: str, tool: Callable[[str], str], timed: Timed) -> dict[str, Any]:
    files = [str(dest / f"{t}.test.ts") for t in TESTS]
    if runner == "node":
        return timed(["node", "--test", "--test-concurrency=1", *files], dest)
    return timed([tool("bun/bin/bun"), "test", *files], dest)


def run(
    tree: Path, tmp: Path, rounds: int, timed: Timed, tool: Callable[[str], str]
) -> dict[str, Any]:
    src = tree / COMMON
    dest = tmp / "slice"
    write(src, dest)
    out = tmp / "slice-out"
    out.mkdir(exist_ok=True)
    expert = tree / "looprail/internal/front/ts/expert"
    old = [str(src / f"{t}.test.ts") for t in TESTS]
    result: dict[str, Any] = {"modules": MODULES, "tests": TESTS, "rounds": []}
    for _ in range(rounds):
        r: dict[str, Any] = {}
        r["check"] = timed(["tsc", "-p", str(dest)], dest)
        r["node"] = tests_with(dest, "node", tool, timed)
        r["bun"] = tests_with(dest, "bun", tool, timed)
        # The same tests as they run today: the page built, then loaded.
        r["old_build"] = timed(["tsc", "-p", str(expert)], tree)
        r["old_node"] = timed(["node", "--test", "--test-concurrency=1", *old], tree)
        for name, cmd in bundles(dest, out, tool).items():
            r[f"bundle_{name}"] = timed(cmd, dest)
        result["rounds"].append(r)
    ordered = tmp / "slice-order"
    write(src, ordered, trace=True)
    artifacts: dict[str, Any] = {}
    for name, cmd in bundles(dest, out, tool).items():
        first = (out / f"{name}.js").read_bytes() if (out / f"{name}.js").exists() else b""
        again = timed(cmd, dest)
        second = (out / f"{name}.js").read_bytes() if (out / f"{name}.js").exists() else b""
        js = second.decode()
        artifacts[name] = {
            "built": again["exit"],
            "bytes": len(second),
            "sha256": hashlib.sha256(second).hexdigest(),
            "reproducible": first == second and bool(first),
            # The text: escape's table of entities, once if escape is.
            "escape_tables": js.count("&amp;"),
            "page": browse(js, tmp),
            "controls": {k: browse(js + c, tmp).get("refused") for k, c in CONTROLS.items()},
        }
    for name, cmd in bundles(ordered, out, tool, "-order").items():
        built = timed(cmd, ordered)
        log = browse((out / f"{name}-order.js").read_text(), tmp).get("order") or []
        artifacts[name]["order"] = {
            "built": built["exit"],
            "entry": ORDER,
            "ran": log,
            # json imports the other three, so it runs after each of them.
            "after_imports": sorted(log) == sorted(MODULES)
            and all(log.index(m) < log.index("json") for m in ("escape", "values", "dom")),
        }
    result["artifacts"] = artifacts
    result["faults"] = faults(src, dest, tree, timed, tool)
    write(src, dest)
    return result


def browse(js: str, tmp: Path) -> dict[str, Any]:
    """What the page of PAGE reports with js as its bundle, from headless
    Chromium, which enforces the policy."""
    chromium = shutil.which("chromium") or "chromium"
    with tempfile.TemporaryDirectory(dir=tmp) as d:
        page = Path(d) / "page.html"
        page.write_text(PAGE.format(policy=POLICY, bundle=js.replace("</script", "<\\/script")))
        done = subprocess.run(
            [
                chromium,
                "--headless",
                "--no-sandbox",
                "--disable-gpu",
                f"--user-data-dir={Path(d) / 'profile'}",
                "--virtual-time-budget=2000",
                "--dump-dom",
                page.as_uri(),
            ],
            capture_output=True,
            text=True,
            check=False,
        )
    m = re.search(r'data-out="([^"]*)"', done.stdout)
    if not m:
        return {"error": (done.stderr or done.stdout)[-800:]}
    text = m.group(1).replace("&quot;", '"').replace("&lt;", "<").replace("&gt;", ">")
    return json.loads(text.replace("&amp;", "&"))


def faults(
    src: Path, dest: Path, tree: Path, timed: Timed, tool: Callable[[str], str]
) -> dict[str, Any]:
    """The old tests and the new reject the same faults: & left as it is in
    escape, the shared module, and a call escape does not have."""
    escape = src / "escape.ts"
    saved = escape.read_text()
    expert = tree / "looprail/internal/front/ts/expert"
    old = [str(src / f"{t}.test.ts") for t in ("escape", "json")]
    out: dict[str, Any] = {}
    try:
        escape.write_text(saved.replace("'&': '&amp;', ", "'&': '&', ", 1))
        write(src, dest)
        out["runtime"] = {
            "old_build": timed(["tsc", "-p", str(expert)], tree)["exit"],
            "old_tests": timed(["node", "--test", *old], tree)["exit"],
            "node": tests_with(dest, "node", tool, timed)["exit"],
            "bun": tests_with(dest, "bun", tool, timed)["exit"],
            "slice_check": timed(["tsc", "-p", str(dest)], dest)["exit"],
        }
        escape.write_text(
            saved.replace(
                "return String(s == null ? '' : s)",
                "return looprail.escape.nope(String(s == null ? '' : s))",
                1,
            )
        )
        write(src, dest)
        out["type"] = {
            "old_build": timed(["tsc", "-p", str(expert)], tree)["exit"],
            "slice_check": timed(["tsc", "-p", str(dest)], dest)["exit"],
            # Neither runner checks types: each strips them and runs.
            "node": tests_with(dest, "node", tool, timed)["exit"],
            "bun": tests_with(dest, "bun", tool, timed)["exit"],
        }
    finally:
        escape.write_text(saved)
    timed(["tsc", "-p", str(expert)], tree)
    write(src, dest)
    out["control"] = {
        "old_tests": timed(["node", "--test", *old], tree)["exit"],
        "node": tests_with(dest, "node", tool, timed)["exit"],
        "bun": tests_with(dest, "bun", tool, timed)["exit"],
        "slice_check": timed(["tsc", "-p", str(dest)], dest)["exit"],
    }
    return out
