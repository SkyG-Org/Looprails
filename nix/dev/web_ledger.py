"""The web check's assertion ledger: one row per Go test the web check runs,
per component suite, per page-module unit test, per browser check script,
per visual row id of the line map and per replay group, each with the
command that runs it, its engine, what a failure prints and the run of
checks.web that pays for it. docs/contributing/web-baseline/ledger.md says
what the columns mean.

    web_ledger.py SAMPLES OUT [PROBES [ONE_TAB]]
        SAMPLES holds published samples of web_baseline.py; the pinned-2cpu
        warm ones give the tests each run ran and their median times. PROBES
        holds samples whose trace ran the storage probe, which say what each
        test's loads read and left in storage. ONE_TAB is what
        web_baseline.py one-tab wrote. Writes the ledger to OUT as
        tab-separated values.
"""

from __future__ import annotations

import csv
import glob
import json
import re
import statistics
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
GO = ROOT / "looprail"
FRONT = GO / "internal/front"
MODULE = "github.com/SkyG-Org/Looprail/looprail/"

COLUMNS = [
    "id",
    "layer",
    "file",
    "runnable",
    "web_run",
    "engine",
    "fixtures",
    "widths",
    "themes",
    "checks",
    "owner",
    "owner_basis",
    "essential",
    "isolation",
    "isolation_now",
    "fault_symptom",
    "control",
    "overlap",
    "median_s_2cpu",
]

# What a Chromium case does that a case before it in the same tab or
# context can change, the strictest first. report.md#what-a-page-leaves-the-next
# measured each: storage leaks between the tabs of a context, history
# within a tab, and focus, :modal, scrolling and the colour scheme not at
# all. The context and the history come from the code of its Go test and
# of the scripts it loads, comments left out, and the history also from the
# code of the module's other packages its Go test reaches; the storage from
# what the trace's probe saw its loads read and leave.
ISOLATION = [
    ("own context", r"\bNewProfile\("),
    (
        "own tab",
        r"\bhistory\.(?:back|forward|go)\(|\bhistory\.length\b|\bNavigate(?:Back|Forward)\(",
    ),
]
STORAGE_CODE = r"\b(?:localStorage|sessionStorage|indexedDB)\b|\bdocument\.cookie\b"
UNPROBED = "not probed"
LEAVES = "leaves storage"
READS = "reads storage"
SHARES = "shares a page"
SHARES_WHY = (
    "no key another case leaves on its origin reaches its loads, and they leave none another reads"
)
NO_PAGE = "no Chromium page"
ORDER_OF_ISOLATION = [c for c, _ in ISOLATION] + [UNPROBED, LEAVES, READS, SHARES, NO_PAGE]

# The run of TestEachRowIsDrawnInOneTab that web_baseline.py one-tab
# recorded, which main loads: whether rows.ts, and each row, passed with
# every load in one tab, the history of the loads before kept.
ONE_TAB: dict[str, Any] = {}
ONE_TAB_SCRIPT = "rows.ts"


def shared_history(name: str) -> str:
    """Why a history finding in the source name asks for no tab of its own,
    or "": the recorded run passed it with the history of the loads before."""
    if not ONE_TAB or name.split()[0] != ONE_TAB_SCRIPT:
        return ""
    row = name.split()[1] if " " in name else ""
    passed = ONE_TAB.get("rows", {}).get(row) if row else ONE_TAB.get("test")
    if passed != "pass":
        return ""
    return (
        "which passed with every load of TestEachRowIsDrawn in one tab, its history kept "
        f"(data/one-tab.json, at {ONE_TAB.get('revision', '')[:8]})"
    )


def strip_comments(text: str) -> str:
    """text without its // and /* */ comments, as TypeScript and Go write
    them, reading strings as strings: a // or /* within quotes or
    backquotes stays."""
    out, i, n, quote = [], 0, len(text), ""
    while i < n:
        ch = text[i]
        if quote:
            out.append(ch)
            if ch == "\\" and quote != "`" and i + 1 < n:
                out.append(text[i + 1])
                i += 2
                continue
            if ch == quote or (ch == "\n" and quote != "`"):
                quote = ""
            i += 1
        elif ch in "'\"`":
            quote = ch
            out.append(ch)
            i += 1
        elif text.startswith("//", i):
            end = text.find("\n", i)
            i = n if end < 0 else end
        elif text.startswith("/*", i):
            end = text.find("*/", i + 2)
            i = n if end < 0 else end + 2
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def isolation_of(
    sources: list[tuple[str, str]],
    storage: list[tuple[str, str]] | None,
    elsewhere: list[tuple[str, str]] | None = None,
) -> str:
    """The strictest isolation a Chromium case needs, with each finding and
    where it is. sources are the names and texts of its code; storage is
    what its loads read and left that other cases leave and read, as
    classed findings, or None when no probed load ran it. elsewhere is the
    code of other packages it reaches, read for history alone: a helper's
    NewProfile is the harness's, not the case's."""
    found: list[tuple[str, str]] = []
    for cls, pattern in ISOLATION:
        for name, text in sources + ((elsewhere or []) if cls == "own tab" else []):
            m = re.search(pattern, strip_comments(text))
            if not m:
                continue
            what = f"{m.group(0).rstrip('(')} in {name}"
            shared = shared_history(name) if cls == "own tab" else ""
            found.append(("", f"{what}, {shared}") if shared else (cls, what))
    if storage is None:
        # A page sets and reads storage as it loads, so code that touches
        # none does not show what its loads do.
        for name, text in sources:
            m = re.search(STORAGE_CODE, strip_comments(text))
            if m:
                found.append(("", f"{m.group(0)} in {name}"))
        found.append(
            (UNPROBED, "no probed load ran it, so what its pages read and leave is not known")
        )
    else:
        found += storage
    notes = list(dict.fromkeys(f for _, f in found))
    classes = [c for c, _ in found if c]
    if not classes:
        history = any("history" in n for n in notes)
        notes.insert(0, SHARES_WHY + ("" if history else ", and its code reads no history"))
    cls = min(classes, key=ORDER_OF_ISOLATION.index) if classes else SHARES
    return cls + ": " + "; ".join(notes)


HISTORY_CALL = re.compile(ISOLATION[1][1])


def described_history(row: dict[str, str]) -> str:
    """A Chromium case's isolation, told when its doc comment or its
    description names history but the code read for it calls none, so a
    reader of both columns sees why they differ."""
    iso = row["isolation"]
    cls = iso.split(":")[0]
    if "history" not in row["essential"].split(", ") or cls not in ORDER_OF_ISOLATION[2:-1]:
        return iso
    if HISTORY_CALL.search(iso):
        return iso
    where = "its doc comment" if row["layer"] == "go test" else "its description"
    none = "no code read for it reads history.length or goes back or forward"
    if ", and its code reads no history" in iso:
        return iso.replace(
            ", and its code reads no history", f", and {none}, though {where} names history"
        )
    return f"{iso}; {where} names history, but {none}"


def strictest(values: list[str]) -> str:
    """Of the isolations of several cases, the strictest, with its findings."""
    known = [v for v in values if v.split(":")[0] in ORDER_OF_ISOLATION]
    if not known:
        return ""
    return min(known, key=lambda v: ORDER_OF_ISOLATION.index(v.split(":")[0]))


def probed(root: Path | None) -> dict[tuple[str, str], dict[str, set[str]]]:
    """What each top-level test's loads read before they set it and left in
    storage, and their origins, by its test binary and name, over the
    probe's samples in root."""
    out: dict[tuple[str, str], dict[str, set[str]]] = {}
    for f in sorted(root.glob("*.json")) if root else []:
        r = json.loads(f.read_text())
        for s in r.get("trace", []):
            if s.get("kind") == "load" and s.get("probed"):
                key = (s["binary"], s.get("test", "").split("/")[0])
                seen = out.setdefault(key, {"left": set(), "read": set(), "origins": set()})
                seen["left"].update(s.get("left") or [])
                seen["read"].update(s.get("read") or [])
                seen["origins"].add(s.get("origin") or "")
    return out


def name_list(names: list[str], most: int = 4) -> str:
    more = len(names) - most
    return ", ".join(names[:most]) + (f" and {more} more" if more > 0 else "")


def origins_of(row: dict[str, Any]) -> set[str]:
    """Where a test's pages keep their storage. A package's test binary
    runs a Chromium of its own, so storage is never shared across packages.
    In one, every file:// page shares one origin, and a page a test serves
    has a port of its own server, so its origin is that test's alone."""
    pkg, name = row["id"].split(":", 1)
    return {
        f"the file:// pages of {pkg}" if o in ("file://", "null", "") else f"{name}'s own server"
        for o in row["probe"]["origins"]
    }


def code_class(row: dict[str, Any]) -> str:
    """The isolation a Chromium Go test's code alone asks for."""
    return isolation_of(row.get("sources", []), [], row.get("elsewhere")).split(":")[0]


def which(names: list[str], verb: str) -> str:
    """ "which <names> <verb>", the verb agreeing with them."""
    plural = len(names) > 1 or names == ["its own loads"]
    return f"which {name_list(names)} {verb}{'' if plural else 's'}"


def storage_findings(rows: list[dict[str, Any]]) -> None:
    """Sets each probed Chromium Go test's "storage" to its classed
    findings: the keys it leaves that another case on one of its origins
    reads before it sets them, and the keys it reads that a case on one of
    its origins leaves, its own loads too.

    A leaver whose code opens a context of its own keeps its keys there,
    wherever a later wave puts the other cases, so its readers are told of
    it but not classed by it. Any other leaver is classed leaves storage,
    and its readers reads storage: either side's clearing keeps the key
    from the other, and nothing clears it today. A key a case's own loads
    leave keeps it from no other case."""
    seen = [r for r in rows if r.get("probe") is not None]
    where = {id(r): origins_of(r) for r in seen}
    own = {id(r): code_class(r) for r in seen}

    def on(r: dict[str, Any], others: list[dict[str, Any]]) -> str:
        shared = set().union(*(where[id(o)] for o in others)) & where[id(r)]
        return " and ".join(sorted(shared))

    def name(o: dict[str, Any]) -> str:
        return o["id"].split(":")[-1]

    for r in seen:
        near = [o for o in seen if o is not r and where[id(o)] & where[id(r)]]
        findings: list[tuple[str, str]] = []
        for key in sorted(r["probe"]["left"]):
            readers = [o for o in near if key in o["probe"]["read"]]
            if readers:
                findings.append(
                    (
                        LEAVES,
                        f"leaves {key} on {on(r, readers)}, "
                        f"{which([name(o) for o in readers], 'read')}",
                    )
                )
        for key in sorted(r["probe"]["read"]):
            leavers = [o for o in near if key in o["probe"]["left"]]
            apart = [o for o in leavers if own[id(o)] == "own context"]
            open_ = [o for o in leavers if o not in apart]
            if open_:
                findings.append(
                    (
                        READS,
                        f"reads {key} on {on(r, open_)}, "
                        f"{which([name(o) for o in open_], 'leave')}",
                    )
                )
            if apart:
                many = len(apart) > 1
                findings.append(
                    (
                        "",
                        f"reads {key} on {on(r, apart)}, "
                        f"{which([name(o) for o in apart], 'leave')} in "
                        + ("contexts of their own" if many else "a context of its own"),
                    )
                )
            if key in r["probe"]["left"]:
                findings.append(("", f"reads {key}, which its own loads leave"))
        r["storage"] = findings


# How a test opens its pages now, by the browsertest call its code makes.
HARNESS = [
    ("a context of its own with a tab per load", r"\bNewProfile\("),
    ("one tab that clears storage between loads", r"\bNewTab\("),
    ("the binary's shared context with a tab per load", r"\bShared\("),
    ("a context and a tab per load", r"\bbrowsertest\.Browse\("),
]

ESSENTIAL = [
    ("focus", r"\bfocus"),
    ("native dialog", r"\b(dialog|:modal|showModal)\b"),
    ("scroll", r"\bscroll"),
    ("theme/CSS", r"\b(theme|colour|contrast|css|style)\b"),
    ("layout", r"\b(fit|overflow|width|wider|layout|geometry|measure)"),
    ("history", r"\b(history|Back|Forward|reload|popstate)\b"),
    ("bubbling", r"\bbubbl"),
    ("node identity", r"\b(identity|replac\w+ only|same node|node replacement)\b"),
    ("script order", r"\b(order of the scripts|load in their order|script order|live order)\b"),
]

FAULTS = {
    "real browser": "the check's data-failure text as `browser: <url>: <text>`, or "
    "`context deadline exceeded` when the page never reports",
    "DOM binding": "`node --test <files>: exit status 1` with the failing case's assertion",
    "transition": "`node --test` names the failing *.test.ts case and its assertion",
    "emitted markup": "`t.Errorf`/`t.Fatalf` quoting the markup that differs",
    "selector": "`t.Errorf` naming the id, class or data- attribute that is missing",
    "Go contract": "`t.Errorf`/`t.Fatalf` in the test's file naming the broken rule",
}

MISSING = "missing: no fault recorded against it"


def read(path: Path) -> str:
    try:
        return path.read_text()
    except OSError:
        return ""


def rel(path: Path) -> str:
    return str(path.relative_to(ROOT))


def functions(files: list[Path]) -> dict[str, tuple[Path, str, str]]:
    """Every top-level func of files: its file, doc comment and body."""
    out: dict[str, tuple[Path, str, str]] = {}
    for f in files:
        text = read(f)
        starts = [m for m in re.finditer(r"^func (?:\([^)]*\) )?(\w+)", text, re.M)]
        for i, m in enumerate(starts):
            end = starts[i + 1].start() if i + 1 < len(starts) else len(text)
            doc_lines = []
            for line in reversed(text[: m.start()].splitlines()):
                if not line.startswith("//"):
                    break
                doc_lines.insert(0, line[2:].strip())
            out[m.group(1)] = (f, " ".join(doc_lines), text[m.start() : end])
    return out


def reach(name: str, funcs: dict[str, tuple[Path, str, str]]) -> str:
    """The bodies of name and of the package's funcs it calls, transitively,
    nearest first and each in the order its caller calls it, so the first
    message found does not hang on the order of a set."""
    seen, todo, bodies = {name}, [name], []
    while todo:
        body = funcs[todo.pop(0)][2]
        bodies.append(body)
        for callee in dict.fromkeys(re.findall(r"\b(\w+)\(", body)):
            if callee in funcs and callee not in seen and not callee.startswith("Test"):
                seen.add(callee)
                todo.append(callee)
    return "\n".join(bodies)


def imports_of(files: list[Path]) -> dict[str, Path]:
    """The folders of the module's packages files import, by the name the
    files call each by."""
    out: dict[str, Path] = {}
    pattern = r'^\s*(?:import\s+)?(?:(\w+)\s+)?"(' + re.escape(MODULE) + r'[^"]+)"'
    for f in files:
        for alias, path in re.findall(pattern, read(f), re.M):
            out[alias or path.rsplit("/", 1)[1]] = GO / path.removeprefix(MODULE)
    return out


PACKAGES: dict[Path, tuple[dict[str, list[tuple[Path, str]]], dict[str, Path]]] = {}


def package(d: Path) -> tuple[dict[str, list[tuple[Path, str]]], dict[str, Path]]:
    """The funcs and methods of the package in d, its tests left out, each
    name with the file and body of each func or method it names, and what
    the package imports."""
    if d not in PACKAGES:
        files = sorted(f for f in d.glob("*.go") if not f.name.endswith("_test.go"))
        funcs: dict[str, list[tuple[Path, str]]] = {}
        for f in files:
            text = read(f)
            starts = list(re.finditer(r"^func (?:\([^)]*\) )?(\w+)", text, re.M))
            for i, m in enumerate(starts):
                end = starts[i + 1].start() if i + 1 < len(starts) else len(text)
                funcs.setdefault(m.group(1), []).append((f, text[m.start() : end]))
        PACKAGES[d] = (funcs, imports_of(files))
    return PACKAGES[d]


def reach_elsewhere(code: str, imported: dict[str, Path]) -> list[tuple[str, str]]:
    """The bodies of the funcs and methods of the module's other packages
    that code calls, and of those they call in turn in any package of the
    module, each named by its file. A func is found by its package's name;
    a method, called on a value such as one another package's func
    returned, by its name alone, in every package of the module the
    imports reach, so a method of the same name in another of them is read
    too."""
    near, todo_dirs = set(), list(imported.values())
    while todo_dirs:
        d = todo_dirs.pop()
        if d not in near:
            near.add(d)
            todo_dirs += list(package(d)[1].values())

    def calls(text: str, d: Path | None, imports: dict[str, Path]) -> list[tuple[Path, str]]:
        found = [(imports[a], f) for a, f in re.findall(r"\b(\w+)\.(\w+)\(", text) if a in imports]
        found += [
            (e, m)
            for a, m in re.findall(r"\b(\w+)\.(\w+)\(", text)
            if a not in imports
            for e in sorted(near)
            if m in package(e)[0]
        ]
        if d is not None:
            found += [(d, c) for c in re.findall(r"\b(\w+)\(", text) if c in package(d)[0]]
        return found

    todo = calls(code, None, imported)
    seen: set[tuple[Path, str]] = set()
    out = []
    while todo:
        d, name = todo.pop(0)
        funcs, imports = package(d)
        if (d, name) in seen or name not in funcs:
            continue
        seen.add((d, name))
        for f, body in funcs[name]:
            out.append((rel(f), body))
            todo += calls(body, d, imports)
    return out


ORDER = ["go", "tsc", "biome", "node", "jsdom", "chromium"]


def canon(engine: str) -> str:
    parts = {p for p in engine.replace("node+jsdom", "node+jsdom").split("+") if p}
    return "+".join(p for p in ORDER if p in parts)


def engine_of(code: str) -> str:
    engines = []
    if re.search(r"\.Browse\(|browsertest\.Browse\(|NewTab\(", code):
        engines.append("chromium")
    if "browsertest.Components(" in code:
        engines.append("node+jsdom")
    if re.search(r'"node"|LookPath\("node"\)', code) and "Components(" not in code:
        engines.append("node")
    if re.search(r'"tsc"', code):
        engines.append("tsc")
    if re.search(r'"biome"', code):
        engines.append("biome")
    return canon("+".join(engines)) or "go"


def owner_of(name: str, engine: str, path: Path) -> tuple[str, str]:
    """The proposed owner of a Go test, and what it was read from: the
    engine its code starts, which holds, or its name or file, a guess."""
    if "chromium" in engine:
        return "real browser", "engine"
    if "jsdom" in engine:
        return "DOM binding", "engine"
    if name == "TestPageModulesInNode":
        return "transition", "engine"
    if path.name in ("selector_test.go", "ids_test.go"):
        return "selector", "guess: file name"
    if re.search(r"Selector|Ids?\b|IDs", name):
        return "selector", "guess: test name"
    if re.search(r"Markup|Template|HTML|Render|Draws|Carries|Escape|Parts|Shows", name):
        return "emitted markup", "guess: test name"
    return "Go contract", "guess: no other rule matched"


def harness_of(code: str) -> str:
    return "; ".join(label for label, p in HARNESS if re.search(p, code))


def literals(code: str, pattern: str) -> list[str]:
    return sorted(set(re.findall(pattern, code)))


def essential_of(text: str) -> str:
    return ", ".join(k for k, p in ESSENTIAL if re.search(p, text, re.I))


GO_MESSAGE = re.compile(r'\b(?:t|tb)\.(?:Errorf|Fatalf|Error|Fatal)\(\s*"((?:[^"\\]|\\.)*)"')
TS_CASE = re.compile(r"\b(?:test|it)\(\s*(['\"`])(.*?)\1")
# A case whose name the suite computes, such as scenario + ' at ' + width.
TS_CASE_ANY = re.compile(r"\b(?:test|it)\(\s*([^,()]{3,80}),")


def clean(message: str) -> str:
    """A failure message as a person reads it: format verbs and template
    parts become an ellipsis."""
    message = re.sub(r"%[-+# 0-9.]*[a-zA-Z]|\$\{[^}]*\}|'\s*\+\s*\w[\w.()]*\s*\+\s*'", "…", message)
    return " ".join(message.replace("\\n", " ").split())[:160]


def go_message(own: str, code: str) -> str:
    m = GO_MESSAGE.search(own) or GO_MESSAGE.search(code)
    return clean(m.group(1)) if m else ""


CALL = re.compile(r"\b(?:check|assert\.\w+|fail|throw new Error)\(")
STRING = re.compile(r"""'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`""")


def last_argument(text: str, start: int) -> str:
    """The last argument of the call whose ( is at start, or ""."""
    depth, quote, arg = 0, "", start + 1
    for k in range(start, min(len(text), start + 2000)):
        ch = text[k]
        if quote:
            if ch == "\\":
                continue
            if ch == quote and text[k - 1] != "\\":
                quote = ""
        elif ch in "'\"`":
            quote = ch
        elif ch in "([{":
            depth += 1
        elif ch in ")]}":
            depth -= 1
            if depth == 0:
                return text[arg:k].strip()
        elif ch == "," and depth == 1:
            arg = k + 1
    return ""


def ts_message(text: str) -> str:
    """The first failure message a check, assertion, fail or throw gives,
    its literal parts kept and the rest an ellipsis."""
    for m in CALL.finditer(text):
        expr = last_argument(text, m.end() - 1)
        parts = STRING.findall(expr)
        if not parts:
            continue
        words = []
        rest = expr
        for lit in parts:
            before, rest = rest.split(lit, 1)
            if before.strip(" +"):
                words.append("…")
            words.append(lit[1:-1])
        if rest.strip(" +"):
            words.append("…")
        msg = clean(" ".join(w.strip() for w in words if w.strip()))
        if len(msg.replace("…", "").strip()) >= 3:
            return msg
    return ""


def generic(owner: str) -> str:
    """The symptom of an owner, for a group whose own message the script
    cannot read: marked generic, so no one takes it for the group's."""
    return "generic: " + FAULTS[owner]


# What a README evidence cell says when no fault was run against the test,
# and the words it uses when one was.
NOT_COMPARED = re.compile(r"Not compared|No faulty script|None compared")
FAILED = re.compile(r"\b(failed|lost|saw|caught|rejected)\b")


def evidence_rows() -> list[tuple[list[str], str]]:
    """The rows of the README's tables of replacements, under "Which test
    covers a change", each with the names its first three cells give and
    its control: demonstrated or missing, with the evidence cell."""
    readme = read(FRONT / "ts/README.md")
    section = readme[
        readme.index("### Which test covers a change") : readme.index(
            "### Simple and Gen cases kept in Chromium"
        )
    ]
    out = []
    for line in section.splitlines():
        if not line.startswith("| ") or line.startswith("| ---") or "Parity evidence" in line:
            continue
        cells = [c.strip() for c in line.strip("|").split("|")]
        if len(cells) < 4:
            continue
        evidence = cells[-1]
        if NOT_COMPARED.search(evidence):
            verdict = "missing: " + evidence
        elif FAILED.search(evidence):
            verdict = "demonstrated: " + evidence
        else:
            verdict = "unclassified: " + evidence
        text = " ".join(cells[:3])
        names = re.findall(r"`([\w./-]+)`", text) + re.findall(r"\b(Test\w+)", text)
        names += re.findall(r"\b([A-Z]{1,2}\d{1,2})\b", cells[0])
        names += [n.rsplit("/", 1)[-1] for n in names if "/" in n]
        out.append((names, verdict))
    return out


def demonstrated() -> dict[str, str]:
    """Each name the README's tables of replacements give, with its control:
    demonstrated when every row naming it records a fault that failed it,
    missing when none does, and partly when some do."""
    verdicts: dict[str, list[str]] = {}
    for names, verdict in evidence_rows():
        for n in dict.fromkeys(names):
            verdicts.setdefault(n, []).append(verdict)
    return {n: combine(v) for n, v in verdicts.items()}


def combine(verdicts: list[str]) -> str:
    shown = [v for v in verdicts if v.startswith("demonstrated")]
    if len(shown) == len(verdicts):
        return shown[0][:200]
    if not shown:
        return verdicts[0][:200]
    other = next(v for v in verdicts if not v.startswith("demonstrated"))
    return f"partly: {len(shown)} of {len(verdicts)} README rows demonstrated; {other}"[:200]


def web_runs() -> list[str]:
    text = read(ROOT / "nix/dev/go-packages.toml")
    block = text[text.index("\nweb = [") : text.index("\nstructure-vocabulary")]
    return [m.strip() for m in re.findall(r"\{([^{}]*packages[^{}]*)\}", block)]


def samples(root: Path) -> list[dict[str, Any]]:
    out = []
    for f in sorted(glob.glob(str(root / "*pinned-2cpu-warm*.json"))):
        r = json.loads(Path(f).read_text())
        if r.get("profile") == "pinned-2cpu" and r.get("cache") == "warm":
            out.append(r)
    return out


def run_index(args: str) -> int:
    """The index in checks.web of the go test call args."""
    for i, run in enumerate(web_runs()):
        pkgs = re.findall(r'"(\./[^"]+)"', run)
        flt = re.search(r'(run|skip) = "([^"]+)"', run)
        if all(p in args for p in pkgs) and (not flt or f"-{flt.group(1)} {flt.group(2)}" in args):
            return i
    return -1


CHECK_DIRS = [
    FRONT / "render/testdata/checks",
    FRONT / "linemap/testdata/checks",
    FRONT / "web/simple/testdata",
    GO / "internal/cli/testdata",
    GO / "sitegen/sitetest/testdata",
]

# The names of the check scripts there are, so a name a doc comment gives
# as an example is no check.
SCRIPTS = {f.name for d in CHECK_DIRS for f in d.rglob("*.ts")}


def script_path(name: str, near: Path) -> Path | None:
    """The check script name, the one beside the folder near when two
    share the name."""
    paths = sorted(
        (f for d in CHECK_DIRS for f in d.rglob(name)),
        key=lambda f: not str(f).startswith(str(near)),
    )
    return paths[0] if paths else None


def script_sources(names: list[str], near: Path) -> list[tuple[str, str]]:
    return [(n, read(p)) for n in names if (p := script_path(n, near))]


def script_message(name: str, near: Path) -> tuple[str, str]:
    """The first failure message of the check script name, the one beside
    the folder near when two share the name, and where it is."""
    paths = sorted(
        (f for d in CHECK_DIRS for f in d.rglob(name)),
        key=lambda f: not str(f).startswith(str(near)),
    )
    for f in paths:
        msg = ts_message(read(f))
        if msg:
            return msg, rel(f)
    return "", ""


def go_symptom(
    test: str, engine: str, checks: list[str], d: Path, f: Path, own: str, code: str
) -> tuple[str, str]:
    """What a failure of the Go test prints, and the message in it."""
    for c in checks:
        if c in HELPERS:
            continue
        msg, where = script_message(c, d)
        if not msg:
            continue
        if "chromium" in engine:
            return f"`browser: <page>: {msg}`, the data-failure of {where}", msg
        if "jsdom" in engine:
            return f"`node --test` fails with `{msg}`, from {where}", msg
    gm = go_message(own, code)
    if gm:
        return f"`{gm}`, from t.Errorf or t.Fatalf in {f.name}", gm
    suite = re.search(r'Components\(t, "[^"]*", "([^"]+)"', code)
    if suite:
        return f"`node --test` fails a case of the suite `{suite.group(1)}`, naming it", ""
    return "", ""


def go_rows(
    rs: list[dict[str, Any]],
    marks: dict[str, str],
    probes: dict[tuple[str, str], dict[str, set[str]]],
) -> list[dict[str, Any]]:
    times: dict[str, list[float]] = {}
    owner: dict[str, int] = {}
    for r in rs:
        for c in r.get("go_calls", []):
            for key, t in c.get("tests", {}).items():
                if t.get("elapsed_s") is not None:
                    times.setdefault(key, []).append(t["elapsed_s"])
                owner[key] = run_index(c["args"])
    by_pkg: dict[str, list[str]] = {}
    for key in owner:
        pkg, test = key.split(" ", 1)
        by_pkg.setdefault(pkg, []).append(test)
    rows = []
    for pkg, tests in sorted(by_pkg.items()):
        d = GO / pkg.removeprefix(MODULE)
        funcs = functions(sorted(d.glob("*_test.go")))
        imported = imports_of(sorted(d.glob("*_test.go")))
        widths_decl = " ".join(
            body for name, (_, _, body) in funcs.items() if name in ("widths", "sizes")
        )
        widths_decl += " ".join(
            re.findall(
                r"var (?:widths|sizes)\b[^\n]*", "\n".join(read(f) for f in d.glob("*_test.go"))
            )
        )
        rel_pkg = "./" + pkg.removeprefix(MODULE)
        for test in sorted(tests):
            key = f"{pkg} {test}"
            f, doc, own_body = funcs.get(test, (d, "", ""))
            code = reach(test, funcs) if test in funcs else ""
            engine = engine_of(code)
            checks = sorted(
                {c for lit in literals(code, r'"([\w./+-]+\.ts)"') for c in lit.split("+")}
                & SCRIPTS
            )
            if "widths" in code or "sizes" in code:
                code += widths_decl
            own, basis = owner_of(test, engine, Path(f))
            inherited = [marks[c] for c in checks if c in marks and engine != "go"]
            symptom, msg = go_symptom(test, engine, checks, d, Path(f), own_body, code)
            if not symptom:
                symptom = generic(own)
            control = marks.get(test) or (combine(inherited) if inherited else "") or MISSING
            browser = "chromium" in engine
            # Its isolation waits for every test's storage: storage_findings.
            probe = probes.get((Path(rel_pkg).name + ".test", test)) if browser else None
            sources = [(Path(f).name, code), *script_sources(checks, d)] if browser else []
            # The code of the module's other packages it reaches, read for
            # history alone.
            elsewhere = reach_elsewhere(code, imported) if browser else []
            rows.append(
                {
                    "id": f"{rel_pkg}:{test}",
                    "layer": "go test",
                    "file": rel(Path(f)) if isinstance(f, Path) and f.is_file() else rel(d),
                    "runnable": f"go test -count=1 -run '^{test}$' {rel_pkg}",
                    "web_run": str(owner[key]),
                    "engine": engine,
                    "fixtures": " ".join(literals(code, r'"([\w./-]+\.toml)"')),
                    "widths": " ".join(literals(code, r'"(\d{3,4},\d{3,4})"')),
                    "themes": " ".join(
                        t
                        for t, p in (("dark", r"\bDark\b|\"dark\""), ("reduced motion", "Reduced"))
                        if re.search(p, code)
                    ),
                    "checks": " ".join(checks),
                    "owner": own,
                    "owner_basis": basis,
                    "essential": essential_of(doc) if browser else "",
                    "isolation": "" if browser else NO_PAGE,
                    "isolation_now": harness_of(code) if browser else "",
                    "fault_symptom": symptom,
                    "control": control,
                    "overlap": "",
                    "median_s_2cpu": f"{statistics.median(times[key]):.2f}" if key in times else "",
                    "probe": probe,
                    "sources": sources,
                    "elsewhere": elsewhere,
                }
            )
    return rows


def case_symptom(text: str, owner: str) -> str:
    """What node --test prints when the first case of a suite fails, by its
    name and its first assertion's message."""
    cases = [n for _, n in TS_CASE.findall(text) if n.strip()] or [
        "<" + " ".join(n.split()) + ">" for n in TS_CASE_ANY.findall(text)
    ]
    msg = ts_message(text)
    if not cases and not msg:
        return generic(owner)
    case = clean(cases[0]) if cases else ""
    symptom = "`node --test` fails" + (f" case `{case}`" if case else "")
    return symptom + (f" with `{msg}`" if msg else "")


def component_rows(go: list[dict[str, str]], marks: dict[str, str]) -> list[dict[str, str]]:
    suites = {
        "expert/" + a: "./internal/front/render:TestLiveComponents"
        for a in ("confirm", "core", "notes", "op", "requests", "shell", "trail")
    }
    suites.update(
        {
            "expert/core/scenario": "./internal/front/render (each TestLive* scenario test)",
            "expert/core/parity": "./internal/front/parity:TestTheSameRunShowsTheSameFacts",
            "simple": "./internal/front/web/simple:TestSimpleComponents",
            "linemap": "./internal/front/linemap:TestLineComponents",
            "linemap/line": "./internal/front/linemap:TestLineModels",
            "linemap/rows": "./internal/front/linemap:TestRowComponents",
            "linemap/shell": "./internal/front/linemap:TestShellComponents",
            "../../cli/testdata": "./internal/cli:TestStatusWeb* (statusComponents)",
        }
    )
    runs = {r["id"]: r["web_run"] for r in go}
    rows = []
    files = sorted(FRONT.glob("ts/**/*.component.ts")) + sorted(
        (GO / "internal/cli/testdata").glob("*.component.ts")
    )
    for f in files:
        folder = (
            "../../cli/testdata"
            if "cli/testdata" in str(f)
            else str(f.parent.relative_to(FRONT / "ts"))
        )
        owner = suites.get(folder, "")
        text = read(f)
        names = TS_CASE.findall(text)
        static = "; ".join(sorted({n for _, n in names}))[:200]
        kind = "transition" if "linemap/line" in folder else "DOM binding"
        symptom = case_symptom(text, kind)
        control = marks.get(rel(f).split("ts/", 1)[-1]) or marks.get(f.name) or MISSING
        rows.append(
            {
                "id": rel(f),
                "layer": "component suite",
                "file": rel(f),
                "runnable": f"go test -count=1 -run '^{owner.split(':')[-1]}$' "
                + owner.split(":")[0]
                if ":" in owner
                else owner,
                "web_run": runs.get(owner, ""),
                "engine": "node+jsdom" if "linemap/line" not in folder else "node",
                "fixtures": "fixtures.json from the Go test",
                "widths": " ".join(literals(text, r"\b(390|1440|1280|820|320)\b")),
                "themes": "",
                "checks": static,
                "owner": kind,
                "owner_basis": "engine",
                "essential": essential_of(text[:3000]),
                "isolation": NO_PAGE,
                "isolation_now": "",
                "fault_symptom": symptom,
                "control": control,
                "overlap": "",
                "median_s_2cpu": "",
            }
        )
        if not rows[-1]["web_run"]:
            rows[-1]["web_run"] = {"expert/core/scenario": "0 1", "../../cli/testdata": "7"}.get(
                folder, "not run by the web check"
            )
    return rows


def unit_rows(go: list[dict[str, str]]) -> list[dict[str, str]]:
    owner = "./internal/front/render:TestPageModulesInNode"
    run = next((r["web_run"] for r in go if r["id"] == owner), "")
    rows = []
    for f in sorted(FRONT.glob("ts/**/*.test.ts")):
        text = read(f)
        symptom = case_symptom(text, "transition")
        rows.append(
            {
                "id": rel(f),
                "layer": "page module unit",
                "file": rel(f),
                "runnable": "go test -count=1 -run '^TestPageModulesInNode$' "
                "./internal/front/render",
                "web_run": run,
                "engine": "node+jsdom" if "loadWindow" in text else "node",
                "fixtures": " ".join(literals(text, r"([\w-]+\.cases\.json)")),
                "widths": "",
                "themes": "",
                "checks": "",
                "owner": "transition" if "loadWindow" not in text else "DOM binding",
                "owner_basis": "engine",
                "essential": "",
                "isolation": NO_PAGE,
                "isolation_now": "",
                "fault_symptom": symptom,
                "control": MISSING,
                "overlap": "",
                "median_s_2cpu": "",
            }
        )
    return rows


# Check scripts a helper loads by a path no test names: the test that runs
# each, by its id, and its command when the web check does not run it.
KNOWN = {
    "node": ("./sitegen/sitetest:TestThePagesInNode", ""),
    "live-parity.ts": (
        "./internal/front/parity:TestTheSameRunShowsTheSameFacts",
        "go test -count=1 -run '^TestTheSameRunShowsTheSameFacts$' ./internal/front/parity",
    ),
}


# Scripts every page of a suite loads before its checks: the fake server
# and the fixtures. They assert nothing of their own, so running them in two
# engines is no overlap.
HELPERS = {"live-prelude.ts", "live-search.ts", "live-state-run.ts", "kit.ts", "design.ts"}

# Scripts that drive other checks and assert nothing of their own: the
# error guard, the frame collector and the press that opens a view.
DRIVERS = {"guard.ts", "frames.ts", "press.ts"}


def check_rows(go: list[dict[str, str]], marks: dict[str, str]) -> list[dict[str, str]]:
    rows = []
    for d in CHECK_DIRS:
        for f in sorted(d.rglob("*.ts")):
            if f.name.endswith((".d.ts", ".component.ts")):
                continue
            users = [r for r in go if f.name in r["checks"].split()]
            known = KNOWN.get(f.parent.name if f.parent.name == "node" else f.name)
            if not users and known:
                users = [r for r in go if r["id"] == known[0]] or [
                    {
                        "runnable": known[1],
                        "web_run": "not run by the web check",
                        "engine": "node+jsdom",
                        "widths": "",
                    }
                ]
            engines = canon("+".join(r["engine"] for r in users)).split("+")
            msg = ts_message(read(f)) or body_message(read(f))
            kind = "real browser" if engines == ["chromium"] else "DOM binding"
            if f.name in HELPERS or f.name in DRIVERS:
                symptom = "none of its own: a helper the checks after it call"
            elif msg and "chromium" in engines:
                symptom = f"`browser: <page>: {msg}` as the page's data-failure"
            elif msg:
                symptom = f"`node --test` fails with `{msg}`"
            else:
                symptom = generic(kind)
            control = marks.get(f.name) or MISSING
            helper = f.name in HELPERS or f.name in DRIVERS
            if helper:
                control = "none: it asserts nothing; its checks' rows hold the faults"
            # A test that opens its own context does so to carry storage
            # from one load to the next, which the script then reads.
            carried = [
                (f"{u['id'].split(':')[-1]}'s code", "NewProfile(")
                for u in users
                if u.get("isolation", "").startswith("own context")
            ]
            # What the loads that run it read and leave, over the probed
            # Chromium tests that run it, each by its test.
            probed_users = [u for u in users if u.get("storage") is not None]
            storage = (
                [
                    (c, f"in {u['id'].split(':')[-1]}, {t}")
                    for u in probed_users
                    for c, t in u["storage"]
                ]
                if probed_users
                else None
            )
            if "chromium" not in engines:
                isolation = NO_PAGE
            elif helper:
                own = isolation_of([(f.name, read(f))], [])
                isolation = "as each test that loads it" + (
                    "" if own.startswith(SHARES) else "; it adds " + own
                )
            else:
                isolation = isolation_of([(f.name, read(f)), *carried], storage)
            overlap = ""
            if "chromium" in engines and "jsdom" in engines and f.name not in HELPERS:
                overlap = "review: the same script runs in jsdom and in Chromium"
            rows.append(
                {
                    "id": rel(f),
                    "layer": "check script",
                    "file": rel(f),
                    "runnable": "; ".join(r["runnable"] for r in users)[:300]
                    or "none found by name: loaded by a helper or the package's prelude",
                    "web_run": " ".join(sorted({r["web_run"] for r in users})),
                    "engine": "+".join(engines),
                    "fixtures": "",
                    "widths": " ".join(sorted({w for r in users for w in r["widths"].split()})),
                    "themes": "",
                    "checks": "",
                    "owner": kind,
                    "owner_basis": "engine",
                    "essential": "",
                    "isolation": isolation,
                    "isolation_now": "; ".join(
                        dict.fromkeys(
                            x for u in users for x in u.get("isolation_now", "").split("; ") if x
                        )
                    ),
                    "fault_symptom": symptom,
                    "control": control,
                    "overlap": overlap,
                    "median_s_2cpu": "",
                }
            )
    return rows


def row_bodies(rows_ts: str, rid: str) -> list[str]:
    """The checks of row id rid, in every table of rows.ts that keys a
    check by it: rows, perStop, layerChecks, cardChecks."""
    out = []
    for start in (m.start() for m in re.finditer(rf"\n\s+{rid}: ", rows_ts)):
        end = re.search(r"\n\s+[A-Z]{1,3}\d+: |\n  };", rows_ts[start + 1 :])
        out.append(rows_ts[start : start + 1 + end.start()] if end else rows_ts[start:])
    return out


def row_message(rows_ts: str, rid: str) -> str:
    """The first message a check of row id rid returns."""
    return next((msg for body in row_bodies(rows_ts, rid) if (msg := body_message(body))), "")


def body_message(body: str) -> str:
    m = re.search(r"return\s+(['\"`])((?:(?!\1).){3,160})\1\s*[;:)]", body)
    if m:
        return clean(m.group(2))
    m = re.search(r"(?:return|\?)\s+(['\"`])((?:(?!\1).){3,160})\1\s*\+", body)
    if m:
        return clean(m.group(2).strip() + " …")
    m = re.search(r"return\s+[\w.()\[\]']+\s*\+\s*(['\"`])((?:(?!\1).){3,160})\1", body)
    if m:
        return clean("… " + m.group(2).strip())
    m = re.search(r"\?\s*(['\"`])((?:(?!\1).){3,160})\1\s*:", body)
    if m:
        return clean(m.group(2))
    m = re.search(r"\b(?:is|same|once)\(\s*'([^']+)'", body)
    return clean(m.group(1) + " is not what the definition gives") if m else ""


def visual_rows(go: list[dict[str, Any]], marks: dict[str, str]) -> list[dict[str, str]]:
    visuals = read(FRONT / "linemap/VISUALS.md")
    rows_ts = read(FRONT / "linemap/testdata/checks/rows.ts")
    block = rows_ts[rows_ts.index("const measured = new Set([") :]
    measured = set(re.findall(r"'([A-Z]+\d+)'", block[: block.index("]);")]))
    runs = {r["id"]: r["web_run"] for r in go}
    drawn = next((r for r in go if r["id"] == "./internal/front/linemap:TestEachRowIsDrawn"), {})
    rows = []
    for m in re.finditer(r"^\| ([A-Z]{1,3}\d+) \| ([^|]*)\|", visuals, re.M):
        rid, text = m.group(1), m.group(2).strip()
        browser = rid in measured
        msg = row_message(rows_ts, rid)
        control = marks.get(rid) or MISSING
        isolation = (
            isolation_of(
                [(f"rows.ts {rid}", "\n".join(row_bodies(rows_ts, rid)))], drawn.get("storage")
            )
            if browser
            else NO_PAGE
        )
        runnable = "go test -count=1 -run '^TestRowComponents$' ./internal/front/linemap"
        if browser:
            runnable += (
                f"; go test -count=1 -run '^TestEachRowIsDrawn$/{rid}$' ./internal/front/linemap"
            )
        rows.append(
            {
                "id": f"VISUALS.md:{rid}",
                "layer": "visual row",
                "file": "looprail/internal/front/linemap/testdata/checks/rows.ts",
                "runnable": runnable,
                "web_run": " ".join(
                    sorted(
                        {runs.get("./internal/front/linemap:TestRowComponents", "")}
                        | (
                            {runs.get("./internal/front/linemap:TestEachRowIsDrawn", "")}
                            if browser
                            else set()
                        )
                    )
                ),
                "engine": "node+jsdom+chromium" if browser else "node+jsdom",
                "fixtures": "every fixture and folder of linemap/testdata; Chromium: rowPages",
                "widths": "390,844 1440,1000",
                "themes": "",
                "checks": f"rows.ts {rid}",
                "owner": "real browser" if browser else "DOM binding",
                "owner_basis": "the set measured of rows.ts",
                "essential": essential_of(text),
                "isolation": isolation,
                "isolation_now": drawn.get("isolation_now", "") if browser else "",
                "fault_symptom": f"`{rid}: {msg or '<the message its check builds>'}` "
                "in the batch's "
                "node --test output"
                + (
                    f"; in Chromium the sub-test TestEachRowIsDrawn/<page>/{rid}" if browser else ""
                ),
                "control": control,
                "overlap": "review: measured in Chromium and checked in jsdom" if browser else "",
                "median_s_2cpu": "",
            }
        )
    return rows


# Each replay group, its package, the tests that replay it, and the names
# of the README's rows of replacements whose Chromium assertions it keeps.
REPLAYS = {
    "trail": ("./internal/front/render", "^TestLive(Trail|Components)$", ["live-trail.ts"]),
    "keys": ("./internal/front/render", "^TestLive(Keys|Components)$", ["live-keys.ts"]),
    "flat": ("./internal/front/render", "^TestLive(Flat|Components)$", ["live-flat.ts"]),
    "link": ("./internal/front/render", "^TestLive(Link|Components)$", ["live-link.ts"]),
    "updates": (
        "./internal/front/web/simple",
        "^TestSimpleComponents$",
        ["TestAnUpdateSwapsThePartsIn", "TestAFirstUpdateThatDrawsThePageTheSameSwapsNothing"],
    ),
    "chips": (
        "./internal/front/web/simple",
        "^TestSimpleComponents$",
        ["TestTheHeaderChipsCopyTheirPaths", "TestTheHeaderKeepsItsChipsAsItIsDrawnAnew"],
    ),
}


def replay_rows(go: list[dict[str, str]]) -> list[dict[str, str]]:
    rows = evidence_rows()
    out = []
    for g, (pkg, run, sources) in REPLAYS.items():
        verdicts = [v for names, v in rows if any(s in names for s in sources)]
        control = combine(verdicts) if verdicts else "missing: no README row names it"
        # The Chromium tests whose assertions the group replays: those named,
        # and those that load the scripts named.
        kept = [
            r
            for r in go
            if "chromium" in r["engine"]
            and (r["id"].split(":")[-1] in sources or set(sources) & set(r["checks"].split()))
        ]
        msg = next((m for m, _ in (script_message(x, FRONT) for x in sources) if m), "")
        symptom = (
            f"`browser: <page>: {msg}` as the replayed page's data-failure"
            if msg
            else "the replayed Chromium probe's `browser: <url>: <text>`, from "
            + ", ".join(sources)
        )
        out.append(
            {
                "id": f"LOOPRAIL_BROWSER_REPLAY={g}",
                "layer": "replay group",
                "file": "looprail/internal/front/ts/README.md#replaying-a-reduction",
                "runnable": f"LOOPRAIL_BROWSER_REPLAY={g} go test -count=1 -run '{run}' {pkg}",
                "web_run": "not run by the web check",
                "engine": "node+jsdom+chromium",
                "fixtures": "",
                "widths": "",
                "themes": "",
                "checks": " ".join(sources),
                "owner": "real browser",
                "owner_basis": "engine",
                "essential": "",
                "isolation": strictest([r["isolation"] for r in kept])
                or isolation_of(
                    [(x, read(p)) for x in sources if (p := script_path(x, FRONT))], None
                ),
                "isolation_now": "; ".join(
                    dict.fromkeys(x for r in kept for x in r["isolation_now"].split("; ") if x)
                ),
                "fault_symptom": symptom,
                "control": control,
                "overlap": "review: replays the Chromium assertions a component case replaced",
                "median_s_2cpu": "",
            }
        )
    return out


def flag_overlaps(rows: list[dict[str, str]]) -> None:
    by_checks: dict[str, list[dict[str, str]]] = {}
    for r in rows:
        if r["layer"] != "go test":
            continue
        for c in r["checks"].split():
            by_checks.setdefault(c, []).append(r)
    for c, users in by_checks.items():
        if c in HELPERS:
            continue
        browser = [u for u in users if "chromium" in u["engine"]]
        jsdom = [u for u in users if "jsdom" in u["engine"] and "chromium" not in u["engine"]]
        if not browser or not jsdom:
            continue
        for u in browser + jsdom:
            others = [o["id"].split(":")[-1] for o in (jsdom if u in browser else browser)]
            note = f"review: {c} also runs in {', '.join(others)[:120]}"
            u["overlap"] = "; ".join(filter(None, [u["overlap"], note]))[:300]


def main(argv: list[str]) -> int:
    if len(argv) not in (2, 3, 4):
        print(__doc__)
        return 2
    rs = samples(Path(argv[0]))
    marks = demonstrated()
    go = go_rows(rs, marks, probed(Path(argv[2]) if len(argv) > 2 else None))
    if len(argv) > 3:
        ONE_TAB.update(json.loads(Path(argv[3]).read_text()))
    storage_findings(go)
    for r in go:
        if not r["isolation"]:
            r["isolation"] = isolation_of(r["sources"], r.get("storage"), r["elsewhere"])
    rows = (
        go
        + component_rows(go, marks)
        + unit_rows(go)
        + check_rows(go, marks)
        + visual_rows(go, marks)
        + replay_rows(go)
    )
    flag_overlaps(rows)
    for r in rows:
        r["isolation"] = described_history(r)
    with open(argv[1], "w", newline="") as f:
        w = csv.DictWriter(f, COLUMNS, delimiter="\t", lineterminator="\n")
        w.writeheader()
        for r in rows:
            w.writerow({k: " ".join(r[k].split()) for k in COLUMNS})
    print(json.dumps({"rows": len(rows), "samples": len(rs)}))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
