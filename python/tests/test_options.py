"""RunOptions and ResumeOptions: their fields, their rules and to_args(),
with no CLI."""

from __future__ import annotations

import unittest
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from looprail import ResumeOptions, RunOptions

# The flags the client owns, which no options field names.
OWNED = {"std", "web", "tui", "detach", "addr", "stop_with_parent", "offer_migrate", "json"}


def _flag(name: str, value: object) -> dict[str, Any]:
    return {name: value}


class TestRunOptions(unittest.TestCase):
    def test_it_carries_the_flags_a_caller_sets(self) -> None:
        fields = set(RunOptions.model_fields)
        self.assertEqual(
            fields, {"set", "yes", "unattended", "fresh", "continue_", "force", "redo"}
        )
        self.assertEqual(fields & OWNED, set())

    def test_each_field_is_described_by_the_flags_help(self) -> None:
        for name, info in RunOptions.model_fields.items():
            self.assertTrue(info.description, name)
        description = RunOptions.model_fields["continue_"].description or ""
        self.assertIn("checkpoint", description)

    def test_continue_is_a_python_keyword_so_it_takes_both_names(self) -> None:
        by_flag: dict[str, Any] = {"continue": True}
        self.assertEqual(RunOptions(**by_flag), RunOptions(continue_=True))
        self.assertEqual(RunOptions(continue_=True).to_args(), ["--continue"])

    def test_it_rejects_what_the_cli_rejects(self) -> None:
        rejected: list[dict[str, Any]] = [
            {"continue_": True, "fresh": True},
            {"force": True},
            {"redo": ["a"]},
        ]
        for kwargs in rejected:
            with self.subTest(kwargs=kwargs), self.assertRaises(ValidationError):
                RunOptions(**kwargs)
        RunOptions(continue_=True, force=True, redo=["a"])

    def test_an_assignment_is_checked_too(self) -> None:
        for name, value in (("force", True), ("redo", ["a"]), ("yes", "yes"), ("dir", ".")):
            options = RunOptions()
            with self.subTest(name=name), self.assertRaises(ValidationError):
                setattr(options, name, value)
        options = RunOptions(continue_=True)
        options.force = True
        self.assertEqual(options.to_args(), ["--continue", "--force"])

    def test_an_unknown_field_raises(self) -> None:
        for name in (
            "std",
            "stop_with_parent",
            "addr",
            "json",
            "offer_migrate",
            "web",
            "dir",
            "colour",
        ):
            with self.subTest(name=name), self.assertRaises(ValidationError):
                RunOptions(**_flag(name, True))

    def test_a_value_of_the_wrong_type_raises(self) -> None:
        with self.assertRaises(ValidationError):
            RunOptions(**_flag("yes", "yes"))

    def test_to_args_gives_a_flag_only_when_its_field_is_set(self) -> None:
        self.assertEqual(RunOptions().to_args(), [])
        self.assertEqual(
            RunOptions(set={"@coder": "model=opus"}).to_args(), ["--set", "@coder", "model=opus"]
        )
        self.assertEqual(
            RunOptions(continue_=True, redo=["a", "b"]).to_args(),
            ["--continue", "--redo", "a", "--redo", "b"],
        )
        self.assertEqual(
            RunOptions(yes=True, unattended=True, fresh=True).to_args(),
            ["--yes", "--unattended", "--fresh"],
        )


class TestResumeOptions(unittest.TestCase):
    def test_it_carries_the_flags_a_caller_sets(self) -> None:
        self.assertEqual(
            set(ResumeOptions.model_fields), {"unattended", "force", "redo", "project"}
        )

    def test_an_unknown_field_raises(self) -> None:
        for name in ("std", "continue", "fresh", "dir", "json", "detach"):
            with self.subTest(name=name), self.assertRaises(ValidationError):
                ResumeOptions(**_flag(name, True))

    def test_to_args_gives_a_flag_only_when_its_field_is_set(self) -> None:
        self.assertEqual(ResumeOptions().to_args(), [])
        self.assertEqual(
            ResumeOptions(unattended=True, force=True).to_args(), ["--unattended", "--force"]
        )
        self.assertEqual(
            ResumeOptions(redo=["a", "b"], project=Path("/p")).to_args(),
            ["--redo", "a", "--redo", "b", "--project", "/p"],
        )


if __name__ == "__main__":
    unittest.main()
