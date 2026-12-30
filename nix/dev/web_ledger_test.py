"""The isolation web_ledger.py gives a Chromium case. A history call asks
for a tab of its own, also in a script a Go string holds or in another
package's code, a method called on a value it returned too, but a file
named history.go does not, nor a word in a comment, nor another package's
NewProfile. A case leaves storage when another case of its package, on
its origin, reads a key it leaves, and that reader reads storage, unless
the leaver opens a context of its own; a key a case's own loads leave
classes it as nothing; served pages have an origin of their own. A case no probed
load ran is not probed. A row's history use asks for no tab of its own
only when the recorded one-tab run passed it, and a row whose doc names
history its code does not use says so. check_test.nu runs it:
python3 -P web_ledger_test.py.
"""

import importlib.util
import sys
import unittest
from pathlib import Path

# Loading web_ledger.py writes no __pycache__ into the checkout.
sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location(
    "web_ledger", Path(__file__).with_name("web_ledger.py")
)
assert _spec is not None and _spec.loader is not None
ledger = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ledger)


def kind(isolation: str) -> str:
    return isolation.split(":")[0]


def case(
    name: str, left: set[str], read: set[str], origin: str = "file://", code: str = ""
) -> dict:
    return {
        "id": f"./internal/front/render:{name}",
        "probe": {"left": left, "read": read, "origins": {origin}},
        "sources": [(f"{name}.go", code)],
    }


class IsolationTest(unittest.TestCase):
    def tearDown(self) -> None:
        ledger.ONE_TAB.clear()

    def test_a_history_call_asks_for_a_tab_of_its_own(self) -> None:
        for code in ("history.back();", "history.go(-1);", "const n = history.length;"):
            with self.subTest(code=code):
                self.assertEqual(kind(ledger.isolation_of([("a.ts", code)], [])), "own tab")

    def test_a_file_named_history_go_asks_for_nothing(self) -> None:
        code = 'f, err := os.Open("testdata/history.go")\nhistory.golden := 1'
        self.assertEqual(kind(ledger.isolation_of([("a_test.go", code)], [])), "shares a page")

    def test_a_comment_asks_for_nothing(self) -> None:
        for code in ("// It goes back with history.back().\nf();", "/* history.length */\nf();"):
            with self.subTest(code=code):
                got = ledger.isolation_of([("a.ts", code)], [])
                self.assertEqual(kind(got), "shares a page")

    def test_a_script_in_a_go_string_counts(self) -> None:
        code = 'page := "<script>history.back()</script>"'
        self.assertEqual(kind(ledger.isolation_of([("a_test.go", code)], [])), "own tab")

    def test_a_string_hides_no_code_after_it(self) -> None:
        code = "const u = 'http://example.com/ // not a comment'; history.back();"
        self.assertEqual(kind(ledger.isolation_of([("a.ts", code)], [])), "own tab")

    def test_a_case_no_probed_load_ran_is_not_probed(self) -> None:
        got = ledger.isolation_of([("a.ts", "localStorage.getItem('k');")], None)
        self.assertEqual(kind(got), "not probed")
        self.assertIn("localStorage in a.ts", got)

    def test_the_strictest_need_wins(self) -> None:
        sources = [("a_test.go", "p := browsertest.NewProfile(t)"), ("a.ts", "history.back();")]
        storage = [(ledger.READS, "reads local:k, which B leaves")]
        self.assertEqual(kind(ledger.isolation_of(sources, storage)), "own context")

    def test_history_in_another_package_asks_for_a_tab_but_its_profile_does_not(self) -> None:
        elsewhere = [("browsertest/browse.go", "p := NewProfile(t)")]
        self.assertEqual(kind(ledger.isolation_of([], [], elsewhere)), "shares a page")
        elsewhere.append(("browsertest/back.go", "chromedp.NavigateBack()"))
        got = ledger.isolation_of([], [], elsewhere)
        self.assertEqual(kind(got), "own tab")
        self.assertIn("NavigateBack in browsertest/back.go", got)

    def test_a_method_of_a_value_another_package_returned_is_read(self) -> None:
        d = ledger.ROOT / "fake/pkga"
        ledger.PACKAGES[d] = (
            {
                "New": [(d / "a.go", "func New(t T) *P { return &P{} }")],
                "Back": [(d / "a.go", "func (p *P) Back() { chromedp.NavigateBack() }")],
            },
            {},
        )
        self.addCleanup(ledger.PACKAGES.pop, d)
        got = ledger.reach_elsewhere("p := pkga.New(t)\np.Back()", {"pkga": d})
        self.assertEqual([f for f, _ in got], ["fake/pkga/a.go", "fake/pkga/a.go"])
        self.assertEqual(kind(ledger.isolation_of([], [], got)), "own tab")

    def test_a_key_another_case_reads_is_left_storage_and_read_storage(self) -> None:
        rows = [
            case("TestA", {"local:k", "local:mode"}, set()),
            case("TestB", set(), {"local:k"}),
            case("TestC", {"local:mode"}, set()),
        ]
        ledger.storage_findings(rows)
        a, b, c = (kind(ledger.isolation_of([], r["storage"])) for r in rows)
        self.assertEqual((a, b, c), ("leaves storage", "reads storage", "shares a page"))
        self.assertEqual(
            rows[1]["storage"][0][1],
            "reads local:k on the file:// pages of ./internal/front/render, which TestA leaves",
        )

    def test_a_leaver_in_its_own_context_keeps_its_key(self) -> None:
        rows = [
            case("TestA", {"local:k"}, set(), code="p := browsertest.NewProfile(t)"),
            case("TestB", set(), {"local:k"}),
        ]
        ledger.storage_findings(rows)
        self.assertEqual(kind(ledger.isolation_of([], rows[1]["storage"])), "shares a page")
        self.assertIn("which TestA leaves in a context of its own", rows[1]["storage"][0][1])

    def test_a_key_its_own_loads_leave_keeps_it_from_no_case(self) -> None:
        rows = [case("TestA", {"local:k"}, {"local:k"})]
        ledger.storage_findings(rows)
        self.assertEqual(rows[0]["storage"], [("", "reads local:k, which its own loads leave")])

    def test_a_served_page_shares_no_storage_with_a_file(self) -> None:
        rows = [
            case("TestA", {"local:k"}, set(), "http://127.0.0.1:4000"),
            case("TestB", set(), {"local:k"}),
        ]
        ledger.storage_findings(rows)
        self.assertEqual([r["storage"] for r in rows], [[], []])

    def test_history_passed_in_the_one_tab_run_shares_a_page(self) -> None:
        sources = [("rows.ts T1", "const start = history.length;")]
        self.assertEqual(kind(ledger.isolation_of(sources, [])), "own tab")
        ledger.ONE_TAB.update({"test": "pass", "rows": {"T1": "pass"}, "revision": "abc"})
        got = ledger.isolation_of(sources, [])
        self.assertEqual(kind(got), "shares a page")
        self.assertIn("history.length in rows.ts T1, which passed", got)
        ledger.ONE_TAB["rows"]["T1"] = "fail"
        self.assertEqual(kind(ledger.isolation_of(sources, [])), "own tab")

    def test_a_doc_naming_history_its_code_does_not_use_says_so(self) -> None:
        row = {
            "layer": "go test",
            "essential": "layout, history",
            "isolation": ledger.isolation_of([("a_test.go", "browse(t)")], []),
        }
        got = ledger.described_history(row)
        self.assertEqual(kind(got), "shares a page")
        self.assertIn("though its doc comment names history", got)
        row["isolation"] = ledger.isolation_of([("a.ts", "history.back();")], [])
        self.assertEqual(ledger.described_history(row), row["isolation"])

    def test_strictest_of_several_cases(self) -> None:
        values = ["shares a page: x", "reads storage: y", "", "own tab: z"]
        self.assertEqual(ledger.strictest(values), "own tab: z")


if __name__ == "__main__":
    unittest.main()
