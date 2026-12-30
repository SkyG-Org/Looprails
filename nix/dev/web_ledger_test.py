"""The isolation web_ledger.py gives a Chromium case. A history call asks
for a tab of its own, but a file named history.go does not, nor a word in a
comment. Storage in the code, or a key the probe saw a load leave, asks for
storage cleared before the next case. A case no probed load ran is not
probed, and a script whose history use passed in a shared tab shares a
page. check_test.nu runs it: python3 -P web_ledger_test.py.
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


class IsolationTest(unittest.TestCase):
    def test_a_history_call_asks_for_a_tab_of_its_own(self) -> None:
        for code in ("history.back();", "history.go(-1);", "const n = history.length;"):
            with self.subTest(code=code):
                self.assertEqual(kind(ledger.isolation_of([("a.ts", code)], [])), "own tab")

    def test_a_file_named_history_go_asks_for_nothing(self) -> None:
        code = 'f, err := os.Open("testdata/history.go")\nhistory.golden := 1'
        self.assertEqual(kind(ledger.isolation_of([("a_test.go", code)], [])), "shares a page")

    def test_a_comment_asks_for_nothing(self) -> None:
        code = "// It goes back with history.back(), and keeps localStorage.\n"
        code += "/* history.length */\nf();"
        self.assertEqual(kind(ledger.isolation_of([("a.ts", code)], [])), "shares a page")

    def test_a_url_hides_no_code_after_it(self) -> None:
        code = "const u = 'http://example.com/'; localStorage.getItem('k');"
        self.assertEqual(kind(ledger.isolation_of([("a.ts", code)], [])), "cleared storage")

    def test_a_key_its_loads_leave_asks_for_cleared_storage(self) -> None:
        got = ledger.isolation_of([("a.ts", "f();")], ["local:looprail-mode"])
        self.assertEqual(kind(got), "cleared storage")
        self.assertIn("local:looprail-mode", got)

    def test_a_case_no_probed_load_ran_is_not_probed(self) -> None:
        self.assertEqual(kind(ledger.isolation_of([("a.ts", "f();")], None)), "not probed")

    def test_the_strictest_need_wins(self) -> None:
        sources = [("a_test.go", "p := browsertest.NewProfile(t)"), ("a.ts", "history.back();")]
        self.assertEqual(kind(ledger.isolation_of(sources, ["local:k"])), "own context")

    def test_history_that_passed_in_a_shared_tab_shares_a_page(self) -> None:
        got = ledger.isolation_of([("rows.ts T1", "const start = history.length;")], [])
        self.assertEqual(kind(got), "shares a page")
        self.assertIn("history.length in rows.ts T1, which passed", got)

    def test_strictest_of_several_cases(self) -> None:
        values = ["shares a page: x", "cleared storage: y", "", "own tab: z"]
        self.assertEqual(ledger.strictest(values), "own tab: z")


if __name__ == "__main__":
    unittest.main()
