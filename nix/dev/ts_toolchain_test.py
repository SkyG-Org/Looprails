"""What ts_toolchain.py and ts_slice.py decide that the published numbers
rest on: the paths publish hides, the files a tsconfig compiles, whether a
tsc call writes scripts and what the stand-in passes on, the cut of a
sample at the check's retry, the sums and rows of the summary, and the
slice's rewrite into modules. check_test.nu runs it:
python3 -P ts_toolchain_test.py.
"""

import importlib.util
import io
import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from typing import Any
from unittest import mock

# Loading the scripts writes no __pycache__ into the checkout.
sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location(
    "ts_toolchain", Path(__file__).with_name("ts_toolchain.py")
)
assert _spec is not None and _spec.loader is not None
toolchain = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(toolchain)
esm = toolchain.esm


class ScrubTest(unittest.TestCase):
    def test_a_temp_folder_of_no_folder_replaces_no_slash(self) -> None:
        text = '{"a": "/nix/store/x", "u": "https://example.com/p", "t": "/tmp/T1/001"}'
        for tmp in ("/tmp", "/", "/tmp/"):
            out = toolchain.scrub(text, "/home/u/repo", tmp, "/home/u")
            self.assertIn('"/nix/store/x"', out, tmp)
            self.assertIn('"https://example.com/p"', out, tmp)
        self.assertIn('"<tmp>/T1/001"', toolchain.scrub(text, "/nowhere/repo", "/tmp", "/home/u"))

    def test_the_longest_folder_names_a_path(self) -> None:
        text = "/home/u/repo/looprail /home/u/.cache/run/1/x /home/u/notes"
        out = toolchain.scrub(text, "/home/u/repo", "/home/u/.cache/run/1", "/home/u")
        self.assertEqual(out, "<root>/looprail <tmp>/x ~/notes")

    def test_the_temp_folder_through_its_symlink_too(self) -> None:
        # By its real path, as the temp folder may itself be a symlink.
        d = Path(os.path.realpath(tempfile.mkdtemp()))
        self.addCleanup(shutil.rmtree, d)
        (d / "real").mkdir()
        (d / "link").symlink_to(d / "real")
        text = f"{d}/link/a {d}/real/b"
        out = toolchain.scrub(text, "/nowhere/repo", str(d / "link"), "/home/u")
        self.assertEqual(out, "<tmp>/a <tmp>/b")

    def test_other_steps_temp_folders_and_store_hashes(self) -> None:
        text = "/run/user/1000/lr-ab/0/T/001 /nix/store/" + "a" * 32 + "-tsc/bin"
        out = toolchain.scrub(text, "/nowhere/repo", "/tmp", "/home/u")
        self.assertEqual(out, "<tmp>/T/001 /nix/store/…-tsc/bin")


class ProjectTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)

    def project(self, cfg: dict) -> Path:
        p = self.dir / "page"
        p.mkdir(exist_ok=True)
        (p / "tsconfig.json").write_text(json.dumps(cfg))
        return p

    def test_sources_take_the_include_less_the_exclude_and_no_declarations(self) -> None:
        p = self.project({"include": ["**/*.ts", "../common/*.ts"], "exclude": ["**/*.test.ts"]})
        (self.dir / "common").mkdir()
        for f in ("a.ts", "b.test.ts", "c.d.ts", "sub/d.ts"):
            (p / f).parent.mkdir(parents=True, exist_ok=True)
            (p / f).write_text("")
        (self.dir / "common/e.ts").write_text("")
        got = sorted(os.path.relpath(f, self.dir) for f in toolchain.sources(p))
        self.assertEqual(got, ["common/e.ts", "page/a.ts", "page/sub/d.ts"])

    def test_sources_read_dotdot_by_its_text_as_tsc_does(self) -> None:
        # page sits behind a symlink; ../kit by its text is beside the link,
        # while through the link it would be beside the real folder.
        (self.dir / "deep/real").mkdir(parents=True)
        (self.dir / "kit").mkdir()
        (self.dir / "kit/k.ts").write_text("")
        (self.dir / "page").symlink_to(self.dir / "deep/real")
        (self.dir / "page/tsconfig.json").write_text(json.dumps({"include": ["../kit/*.ts"]}))
        got = toolchain.sources(self.dir / "page")
        self.assertEqual(got, [self.dir / "kit/k.ts"])

    def test_emits_follows_the_config_and_the_flags(self) -> None:
        page = self.project({"compilerOptions": {"declaration": True}})
        self.assertEqual(toolchain.emits(page, ["-p", str(page)]), (True, True))
        self.assertEqual(toolchain.emits(page, ["--emitDeclarationOnly"]), (False, False))
        self.assertEqual(toolchain.emits(page, ["--noEmit"]), (False, False))
        suite = self.project({"compilerOptions": {"noEmit": True}})
        self.assertEqual(toolchain.emits(suite, []), (False, False))
        self.assertEqual(toolchain.emits(suite, ["--noEmit", "false"]), (True, False))

    def test_split_args_keeps_what_tsc_checks_with(self) -> None:
        args = ["-p", "/s", "--noEmit", "false", "--outDir", "/o", "--rootDir", "/"]
        self.assertEqual(toolchain.split_args(args), ("/o", "/", ["--noEmit", "false"]))
        self.assertEqual(toolchain.split_args(["-p", "x"]), (None, None, []))


class FirstAttemptTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)
        self.bin = self.dir / "bin"
        self.bin.mkdir()
        self.real = self.dir / "real"
        self.real.mkdir()
        env = {
            "TS_TOOLCHAIN_BIN": str(self.bin),
            "TS_TOOLCHAIN_OUT": str(self.dir),
            # The stand-in's own folder first, as sample puts it.
            "PATH": f"{self.bin}{os.pathsep}{self.real}{os.pathsep}{os.environ['PATH']}",
        }
        self.enterContext(mock.patch.dict(os.environ, env))
        self.enterContext(mock.patch.object(sys, "stderr", io.TextIOWrapper(io.BytesIO())))

    def fake(self, body: str) -> None:
        f = self.real / "looprail-dev"
        f.write_text("#!/bin/sh\n" + body)
        f.chmod(0o755)
        # A stand-in in its own folder is not run again.
        (self.bin / "looprail-dev").write_text("#!/bin/sh\nexit 99\n")
        (self.bin / "looprail-dev").chmod(0o755)

    def test_the_retry_ends_the_check_and_what_it_started(self) -> None:
        pid = self.dir / "pid"
        self.fake(f"sleep 60 & echo $! > {pid}\necho '==> web {toolchain.RETRY}' >&2\nwait\n")
        began = time.monotonic()
        self.assertEqual(toolchain.first_attempt(["check", "web"]), 1)
        self.assertLess(time.monotonic() - began, 15)
        self.assertTrue(json.loads((self.dir / "first-attempt.json").read_text())["cut"])
        sleeper = int(pid.read_text())
        for _ in range(50):
            if not Path(f"/proc/{sleeper}").exists():
                break
            time.sleep(0.1)
        self.assertFalse(Path(f"/proc/{sleeper}").exists(), "the check's child outlived the cut")

    def test_a_check_with_no_retry_keeps_its_exit(self) -> None:
        self.fake("echo passed >&2\nexit 3\n")
        self.assertEqual(toolchain.first_attempt(["check", "web"]), 3)
        self.assertFalse(json.loads((self.dir / "first-attempt.json").read_text())["cut"])


class SummaryTest(unittest.TestCase):
    def test_parts_sum_a_rounds_projects(self) -> None:
        def project(check: float, emit: float) -> dict:
            return {"check": {"cpu_ms": check}, "emit": {"cpu_ms": emit, "wall_ms": 1.0}}

        built = {
            c: {"projects": {"a": project(10, 1), "b": project(20, 2)}}
            for c in toolchain.CANDIDATES[1:]
        }
        built["esbuild-go"]["projects"]["a"]["emit"]["api_ms"] = 5.0
        rounds = [{"pages": built, "suites": built}]
        got = toolchain.parts(rounds)
        self.assertEqual(got["pages"]["swc"]["check_cpu_ms"]["median"], 30)
        self.assertEqual(got["pages"]["swc"]["emit_cpu_ms"]["median"], 3)
        self.assertEqual(got["suites"]["esbuild-go"]["api_ms"]["median"], 5)
        self.assertNotIn("api_ms", got["pages"]["oxc"])

    def test_a_sample_is_a_row_of_its_revision_with_its_cut(self) -> None:
        out = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, out)
        d = out / "samples/esbuild/20261230T000000-pinned-2cpu-warm"
        d.mkdir(parents=True)
        (d / "sample.json").write_text(
            json.dumps(
                {
                    "id": d.name,
                    "profile": "pinned-2cpu",
                    "cache": "warm",
                    "exit": 1,
                    "retried": True,
                    "measure": {"wall_ms": 40e3, "cpu_usage_ms": 60e3, "memory_peak_kib": 1024**2},
                    "processes": {"distinct": {"node": 16}, "sampled_rss_peak_kib": 2048 * 1024},
                    "go_calls": [
                        {"args": "generate ./...", "wall_ms": 4e3, "cpu_ms": 5e3, "exit": 0}
                    ],
                    "browser": {"launches": 1},
                }
            )
        )
        env = {"revision": "d0e448d1aaaa", "dirty": False, "time": "t", "loadavg": "1 1 1"}
        (d / "environment.json").write_text(json.dumps(env))
        (d / "stdout.log").write_text(
            "--- FAIL: TestA (0.1s)\n--- FAIL: TestA (0.2s)\n--- FAIL: TestB (0s)\n"
        )
        call = {"args": ["-p", "x"], "wall_ms": 1, "cpu_ms": 2, "rss_kib": 3, "exit": 0}
        (d / "tsc.jsonl").write_text(json.dumps(call) + "\n")
        (d / "first-attempt.json").write_text(json.dumps({"cut": True}))
        rows = toolchain.summarize(out)["samples"]
        row = rows["pinned-2cpu/warm/esbuild@d0e448d1"]
        self.assertEqual(row["n"], 1)
        self.assertEqual(row["clean"], 0)
        each = row["each"][0]
        self.assertTrue(each["first_attempt_only"])
        self.assertEqual(each["failed_tests"], ["TestA", "TestB"])
        self.assertEqual(each["runs"][0]["args"], "generate ./...")
        self.assertEqual(len(each["tsc"]), 1)


NAMESPACE = """// A comment kept above.
namespace looprail.json {
  export function f(s: unknown): string {
    return looprail.escape.esc(s) + looprail.json.g();
  }
  export function g(): string {
    return looprail.values.mask;
  }
}
"""


class SliceTest(unittest.TestCase):
    def test_a_namespace_becomes_a_module_of_its_imports(self) -> None:
        got = esm.module("json", NAMESPACE)
        self.assertTrue(got.startswith("import * as ns_escape from './escape.ts';\n"))
        self.assertIn("import * as ns_values from './values.ts';\n", got)
        self.assertIn("// A comment kept above.\nexport function f(s: unknown): string {\n", got)
        self.assertIn("return ns_escape.esc(s) + g();", got)
        self.assertNotIn("namespace", got)
        self.assertFalse(got.rstrip().endswith("}\n}"))

    def test_the_order_copy_logs_each_module_before_its_code(self) -> None:
        got = esm.module("json", NAMESPACE, trace=True)
        at = got.index("'json',")
        self.assertLess(got.rindex("import "), at)
        self.assertLess(at, got.index("export function f"))

    def test_a_test_imports_what_it_loaded(self) -> None:
        text = (
            "import * as assert from 'node:assert/strict';\n"
            "import { load } from '../load.ts';\n\n"
            "const J = load('common/escape', 'common/json').json;\n"
            "type O = looprail.json.Opts;\n"
        )
        got = esm.test(text)
        self.assertNotIn("load(", got)
        self.assertNotIn("../load.ts", got)
        self.assertIn("import * as ns_json from './json.ts';\n", got)
        self.assertIn("const J = ns_json;", got)
        self.assertIn("type O = ns_json.Opts;", got)

    def test_the_page_holds_the_policy_and_the_bundle(self) -> None:
        page = esm.PAGE.format(policy=esm.POLICY, bundle="var looprail = 1;")
        self.assertIn(f'content="{esm.POLICY}"', page)
        self.assertIn("<script>var looprail = 1;</script>", page)
        self.assertIn("securitypolicyviolation", page)


class GenerationTest(unittest.TestCase):
    """generation counts go generate's five page builds alone: not sitegen's
    -p testdata/browser, which a test runs from its package with the same
    shape, nor the tests' builds and checks of the pages."""

    def call(self, *args: str, cpu: float = 100.0, **extra: bool) -> dict[str, Any]:
        return {
            "args": list(args),
            "wall_ms": cpu,
            "cpu_ms": cpu,
            "rss_kib": 1024 * cpu,
            "exit": 0,
            **extra,
        }

    def test_the_page_builds_and_no_test_call(self) -> None:
        pages = [
            self.call("-p", p, cpu=500.0)
            for p in (
                "../ts/linemap",
                "../ts/mcpapp",
                "../ts/expert",
                "../../ts/simple",
                "../../../site/ts",
            )
        ]
        tests = [
            self.call("-p", "testdata/browser", cpu=250.0),
            self.call("-p", "testdata/node", "--typeRoots", "x", cpu=200.0),
            self.call("-p", "../ts/expert", "--declaration", "--emitDeclarationOnly", cpu=900.0),
            self.call("-p", "<root>/site/ts", "--noEmit", cpu=480.0),
            self.call("--version", cpu=3.0),
        ]
        self.assertEqual([toolchain.generated(c) for c in pages], [True] * 5)
        self.assertEqual([toolchain.generated(c) for c in tests], [False] * 5)
        sample = {
            "id": "20261230T204430-pinned-2cpu-warm",
            "tree": {
                "revision": "7598425f00",
                "dirty": False,
                "loadavg": "9.12 19.57 28.92 4/2235 1",
            },
            "exit": 0,
            "retried": False,
            "first_attempt_only": False,
            "wall_s": 206.3,
            "cpu_s": 362.6,
            "runs": [{"args": "generate ./...", "wall_s": 3.2, "cpu_s": 4.6, "exit": 0}],
            "tsc": [*pages, *tests],
        }
        # tsc -b builds the five in the first call; the others do nothing.
        batched = {
            **sample,
            "tsc": [
                self.call("-p", "../ts/linemap", cpu=3800.0),
                *(self.call("-p", "../ts/mcpapp", cpu=0.0, skipped=True) for _ in range(4)),
                *tests,
            ],
        }
        g = toolchain.generation(
            {
                "samples": {
                    "p/warm/tsc@7598425f": {"each": [sample]},
                    "p/warm/tsc-b@7598425f": {"each": [batched]},
                }
            }
        )
        tsc, tsc_b = g["p/warm/tsc@7598425f"]["each"][0], g["p/warm/tsc-b@7598425f"]["each"][0]
        self.assertEqual(
            (tsc["generate_tsc_cpu_s"], tsc["generate_tsc_processes"], tsc["other_tsc_cpu_s"]),
            (2.5, 5, 1.83),
        )
        self.assertEqual((tsc_b["generate_tsc_cpu_s"], tsc_b["generate_tsc_processes"]), (3.8, 1))
        self.assertTrue(tsc["clean"])
        self.assertIn("| 9.12 |", toolchain.generation_table(g))

    def test_a_sample_not_clean_has_no_distribution(self) -> None:
        sample = {
            "id": "x",
            "tree": {"revision": "r", "dirty": False},
            "exit": 1,
            "retried": True,
            "first_attempt_only": False,
            "wall_s": 1.0,
            "cpu_s": 1.0,
            "runs": [],
            "tsc": [],
        }
        g = toolchain.generation({"samples": {"p/warm/swc@r": {"each": [sample]}}})
        self.assertEqual((g["p/warm/swc@r"]["clean"], g["p/warm/swc@r"]["wall_s"]), (0, None))


if __name__ == "__main__":
    unittest.main()
