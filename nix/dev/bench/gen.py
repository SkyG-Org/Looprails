"""Writes the benchmarks' fixtures: the same bytes on every run, from no seed.

    python3 -I gen.py fixtures DIR    the black-box fixtures, into DIR
    python3 -I gen.py committed DIR   the micro-benchmarks' inputs, into DIR

looprail-dev bench writes the black-box ones into its scratch folder before
each run. The committed ones live in nix/dev/bench/fixtures/, where the Go
benchmarks and a later port read the same bytes; bench_test.nu fails when a
fresh `committed` run differs from them.
"""

import json
import sys
from pathlib import Path

SPEC_VERSION = "1.2.0"


def head(name: str, description: str) -> str:
    return (
        f'[metadata]\nspec_version = "{SPEC_VERSION}"\n'
        f'name = "{name}"\ndescription = "{description}"\n'
    )


def items(n: int) -> str:
    return "[" + ", ".join(str(i) for i in range(n)) + "]"


def chain(n: int) -> str:
    out = head("chain", f"{n} trivial shell steps in a chain.")
    for i in range(n):
        needs = f'needs = ["s{i - 1}"]\n' if i else ""
        out += f'\n[[step.s{i}]]\nkind = "shell"\ndescription = "Step {i}."\n'
        out += f'{needs}run = ["true"]\n'
    return out


def big(n: int) -> str:
    """N chained shell steps, each a templated run and one declared output."""
    out = head("big", "A large synthetic looprail.")
    out += "\n[inputs.static]\n"
    out += 'items = {\n  description = "Items.",\n  schema = { type = "array" },\n'
    out += "  default = [1, 2, 3]\n}\n"
    for i in range(n):
        needs = f'needs = ["s{i - 1}"]\n' if i else ""
        out += f'\n[[step.s{i}]]\nkind = "shell"\ndescription = "Step {i}."\n'
        out += f'run = ["echo {{{{ inputs.items }}}} > /dev/null"]\n{needs}'
        out += f"\n[step.s{i}.outputs]\n"
        out += 'v = { description = "A value.", schema = { type = "string" } }\n'
    return out


def fan(n: int, parallel: int) -> str:
    out = head("fan", "Fan-out of trivial shell items.")
    out += "\n[inputs.static]\n"
    out += 'items = { description = "Items.", schema = { type = "array" }, '
    out += f"default = {items(n)} }}\n"
    out += f"\n[limits.shell]\nmax_parallel = {parallel}\n"
    out += '\n[[step.each]]\nkind = "shell"\ndescription = "One item."\n'
    out += 'for_each = "{{ inputs.items }}"\nrun = ["true"]\n'
    return out


def logs(n: int, lines: int) -> str:
    out = head("logs", "Shell steps that write a lot of output.")
    out += "\n[inputs.static]\n"
    out += 'items = { description = "Items.", schema = { type = "array" }, '
    out += f"default = {items(n)} }}\n"
    out += f'\n[[step.spew]]\nkind = "shell"\ndescription = "Writes {lines} lines."\n'
    out += f'for_each = "{{{{ inputs.items }}}}"\nrun = ["seq 1 {lines}"]\n'
    return out


def asks(n: int) -> str:
    out = head("asks", "Questions in a chain.")
    for i in range(n):
        needs = f'needs = ["q{i - 1}"]\n' if i else ""
        out += f'\n[[step.q{i}]]\nkind = "human"\ndescription = "Asks {i}."\n'
        out += f'ask = "ok {i}?"\n{needs}'
    return out


def tree(children: int) -> dict[str, str]:
    """A parent that runs CHILDREN looprails, each of which runs one shared."""

    def step(name: str, body: str) -> str:
        return f'\n[[step.{name}]]\ndescription = "Runs {name}."\n{body}'

    files = {
        "shared.toml": head("shared", "A synthetic looprail.")
        + step("check", 'kind = "shell"\nrun = ["true"]\n')
        + step("after", 'kind = "shell"\nneeds = ["check"]\nrun = ["true"]\n'),
    }
    parent = head("parent", "A synthetic looprail.")
    for i in range(children):
        child = f"child{i}"
        files[f"{child}.toml"] = head(child, "A synthetic looprail.") + step(
            "shared", 'kind = "looprail"\nlooprail = "shared.toml"\n'
        )
        parent += step(child, f'kind = "looprail"\nlooprail = "{child}.toml"\n')
    files["parent.toml"] = parent
    return files


def project_looprail(i: int, steps: int) -> str:
    """One looprail of the project: three inputs, then templated steps."""
    out = head(f"Project {i}", f"Synthetic project looprail {i}.")
    out += "\n[inputs.static]\n"
    out += 'topic = { description = "The topic.", schema = { type = "string" }, '
    out += f'default = "t{i}" }}\n'
    out += 'count = { description = "How many.", schema = { type = "integer" }, '
    out += f"default = {i} }}\n"
    out += 'tags = { description = "Tags.", schema = { type = "array", '
    out += 'items = { type = "string" } }, default = ["a", "b"] }\n'
    for s in range(steps):
        needs = f'needs = ["s{s - 1}"]\n' if s else ""
        out += f'\n[[step.s{s}]]\nkind = "shell"\ndescription = "Step {s}."\n'
        out += f'run = ["echo {{{{ inputs.topic }}}} {{{{ inputs.count }}}} {s}"]\n{needs}'
    return out


def project(n: int, steps: int) -> dict[str, str]:
    return {f".agents/looprails/p{i:02d}.toml": project_looprail(i, steps) for i in range(n)}


def fixtures() -> dict[str, str]:
    files = {
        "big.toml": big(2000),
        "chain.toml": chain(50),
        "fan.toml": fan(200, 8),
        "logs.toml": logs(8, 20000),
        "asks.toml": asks(20),
        "statusline.json": "{}",
    }
    files |= {f"tree/{k}": v for k, v in tree(20).items()}
    files |= {f"project/{k}": v for k, v in project(24, 12).items()}
    return files


def templates() -> str:
    """Templates and when expressions over a fixed set of values."""
    texts = [
        "plain text with no reference",
        "{{ inputs.topic }}",
        "echo {{ inputs.topic }} {{ inputs.count }} > /dev/null",
        "Review {{ outputs.plan.summary }} for {{ inputs.topic }}.",
        "{{ each }}",
        "{{ state.notes }} and {{ inputs.tags }}",
        "git commit -m {{ outputs.plan.summary }} -- {{ inputs.path }}",
    ] + [f"line {i}: {{{{ inputs.topic }}}} {{{{ outputs.s{i}.v }}}}" for i in range(16)]
    whens = [
        "{{ inputs.count == 7 }}",
        "{{ inputs.topic == 't1' }}",
        "{{ outputs.plan.summary != '' && inputs.count != 1 }}",
        '{{ !(inputs.count == 0) || inputs.topic == "x" }}',
    ]
    values = {
        "inputs": {
            "topic": "the topic's name",
            "count": 7,
            "tags": ["a", "b", "c"],
            "path": "docs/a file.md",
        },
        "outputs": {"plan": {"summary": "A plan: do it; then check it."}}
        | {f"s{i}": {"v": f"value {i}"} for i in range(16)},
        "state": {"notes": "some notes"},
        "each": "item",
    }
    doc = {"templates": texts, "whens": whens, "values": values}
    return json.dumps(doc, indent=2, sort_keys=True) + "\n"


def events(n: int) -> str:
    """A --std event stream of a for_each run of N items."""
    run_dir = "/runs/fan-000000000000"
    head_fields = {"dir": run_dir, "logs": "logs", "checkpoint": "checkpoint.json"}
    lines: list[dict[str, object]] = [
        {
            "event": "design",
            "looprail": "fan",
            "description": "Fan-out of trivial shell items.",
            "path": "/fixtures/fan.toml",
            "steps": [
                {
                    "step": "each",
                    "kind": "shell",
                    "description": "One item.",
                    "for_each": "{{ inputs.items }}",
                }
            ],
            "limits": {"shell": 8},
        },
        {"event": "run", "state": "starting"},
        {"event": "run", "state": "starting"} | head_fields,
        {"event": "run", "state": "running"}
        | head_fields
        | {"inputs": {"": {"items": list(range(n))}}, "controls": True},
        {"event": "limits", "limits": {"shell": {"max": 8, "in_use": 0, "waiting": 0}}},
    ]
    started = "2026-01-01T00:00:00.000000000Z"
    commands: list[str] = []
    for i in range(n):
        commands.append(f"echo '{i}'")
        lines.append(
            {
                "event": "step",
                "step": "each",
                "status": "running",
                "loops": 1,
                "started_at": started,
                "input": "One item.",
                "files": {"commands": list(commands)},
            }
        )
        lines.append({"event": "limits", "limits": {"shell": {"max": 8, "in_use": i % 8}}})
    lines.append(
        {
            "event": "step",
            "step": "each",
            "status": "passed",
            "loops": 1,
            "started_at": started,
            "finished_at": "2026-01-01T00:00:01.000000000Z",
            "input": "One item.",
            "files": {"commands": commands},
        }
    )
    lines.append({"event": "run", "state": "done"} | head_fields)
    lines.append({"event": "done", "exit": 0, "end": "passed"})
    return "".join(json.dumps(line, separators=(",", ":")) + "\n" for line in lines)


def output(n: int) -> str:
    """What a chatty shell step prints: N lines of mixed widths."""
    words = ["build", "test", "lint", "ok", "warning: unused", "PASS", "FAIL"]
    return "".join(
        f"{i:05d} {words[i % len(words)]} {'x' * (i % 97)} token-{i * 7919 % 10007}\n"
        for i in range(n)
    )


def committed() -> dict[str, str]:
    return {
        "medium.toml": big(200),
        "templates.json": templates(),
        "events.jsonl": events(60),
        "output.txt": output(1000),
    }


def write(files: dict[str, str], dest: Path) -> None:
    for name, text in sorted(files.items()):
        path = dest / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)


def main(argv: list[str]) -> int:
    makers = {"fixtures": fixtures, "committed": committed}
    if len(argv) != 2 or argv[0] not in makers:
        print(__doc__, file=sys.stderr)
        return 2
    write(makers[argv[0]](), Path(argv[1]))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
