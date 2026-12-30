"""The provenance web_baseline.py writes into the data. tree() keeps the
revision, whether the tree held changes and the time. publish adds to each
sample the tree its environment.json recorded, and writes nothing when one
lacks it. probe_cost puts first the tree it ran on before the test, in
place of a tree the test wrote, removes an older output before it runs, and
fails when the test wrote nothing. check_test.nu runs it:
python3 -P web_baseline_test.py.
"""

import contextlib
import importlib.util
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

# Loading web_baseline.py writes no __pycache__ into the checkout.
sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location(
    "web_baseline", Path(__file__).with_name("web_baseline.py")
)
assert _spec is not None and _spec.loader is not None
baseline = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(baseline)

TREE = {"revision": "abc123", "dirty": False, "time": "2026-12-30T10:00:00+0000"}
ENV = {**TREE, "base": "def456", "go": "go version go1.25"}


class ProvenanceTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)
        self.enterContext(contextlib.redirect_stderr(io.StringIO()))

    def raw(self, sid: str, sample: dict, env: dict | None) -> None:
        d = self.dir / "raw" / sid
        d.mkdir(parents=True)
        (d / "sample.json").write_text(json.dumps(sample))
        if env is not None:
            (d / "environment.json").write_text(json.dumps(env))

    def test_tree_keeps_the_revision_its_changes_and_the_time(self) -> None:
        with mock.patch.object(baseline, "environment", return_value=ENV):
            self.assertEqual(baseline.tree(), TREE)

    def test_publish_adds_the_tree_each_sample_recorded(self) -> None:
        self.raw("a", {"wall_s": 1.5, "tree": {"revision": "old"}}, ENV)
        self.raw("b", {"wall_s": 2.5}, {**ENV, "dirty": True})
        self.assertEqual(
            baseline.main(["publish", str(self.dir / "raw"), str(self.dir / "out")]), 0
        )
        a = json.loads((self.dir / "out/a.json").read_text())
        b = json.loads((self.dir / "out/b.json").read_text())
        self.assertEqual(a, {"wall_s": 1.5, "tree": TREE})
        self.assertEqual(b, {"wall_s": 2.5, "tree": {**TREE, "dirty": True}})

    def test_publish_writes_nothing_when_a_sample_lacks_its_tree(self) -> None:
        self.raw("a", {"wall_s": 1.5}, ENV)
        for sid, env in (("b", None), ("c", {"revision": "abc123", "dirty": None})):
            with self.subTest(sid=sid):
                self.raw(sid, {"wall_s": 2.5}, env)
                got = baseline.publish(self.dir / "raw", self.dir / "out")
                self.assertEqual(got, 1)
                self.assertFalse((self.dir / "out").exists())
                shutil.rmtree(self.dir / "raw" / sid)

    def probe_cost(self, out: Path, writes: dict | None, rc: int = 0) -> tuple[int, list[bool]]:
        """Runs probe_cost with a test that writes WRITES to OUT, and says
        whether OUT was there when the test began."""
        seen: list[bool] = []

        def scoped(
            profile: str, env: dict[str, str], *cmd: str
        ) -> subprocess.CompletedProcess[str]:
            self.assertEqual(env["LOOPRAIL_PROBE_COST"], str(out.resolve()))
            seen.append(out.exists())
            if writes is not None:
                out.write_text(json.dumps(writes))
            return subprocess.CompletedProcess(list(cmd), rc, stdout="")

        with (
            mock.patch.object(baseline, "environment", return_value=ENV),
            mock.patch.object(baseline, "scoped", side_effect=scoped),
        ):
            return baseline.probe_cost("pinned-2cpu", out), seen

    def test_probe_cost_puts_its_tree_first_in_place_of_the_tests(self) -> None:
        out = self.dir / "probe-cost.json"
        out.write_text(json.dumps({"tree": {"revision": "older"}, "calls": 1}))
        rc, seen = self.probe_cost(out, {"calls": 2, "tree": {"revision": "test"}})
        self.assertEqual((rc, seen), (0, [False]))
        got = json.loads(out.read_text())
        self.assertEqual(got, {"tree": TREE, "calls": 2})
        self.assertEqual(next(iter(got)), "tree")

    def test_probe_cost_fails_when_the_test_wrote_nothing(self) -> None:
        out = self.dir / "probe-cost.json"
        out.write_text(json.dumps({"tree": {"revision": "older"}, "calls": 1}))
        rc, _ = self.probe_cost(out, None)
        self.assertEqual(rc, 1)
        self.assertFalse(out.exists())

    def test_probe_cost_keeps_a_failed_tests_output_as_it_is(self) -> None:
        out = self.dir / "probe-cost.json"
        rc, _ = self.probe_cost(out, {"calls": 2}, rc=1)
        self.assertEqual(rc, 1)
        self.assertEqual(json.loads(out.read_text()), {"calls": 2})


if __name__ == "__main__":
    unittest.main()
