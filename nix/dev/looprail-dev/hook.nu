# The Git hooks, which .githooks/ calls: each runs one tier of the check registry.
use cli.nu [no-command]
use shared.nu *
use check.nu [registry tier-checks selected-checks prepare-checks run-checks]
use test.nu *

# Each hook and the tier of checks it runs. pre-commit checks what is staged.
export const hook_tiers = { pre-commit: commit, pre-push: push }

# Runs HOOK's tier of checks against TOP, and at pre-push then TESTS, by
# default `looprail-dev test affected`, also after a check failed. Returns
# the failed names, `tests` among them when the tests failed.
export def run-hook [top: path, hook: string, --registry: record, --tests: closure] {
  let checks = $registry | default (registry)
  let tier = $hook_tiers | get --optional $hook
  if $tier == null {
    error make --unspanned { msg: $"Unknown hook: ($hook). Use one of: ($hook_tiers | columns | str join ', ')." }
  }
  let staged = $hook == "pre-commit"
  let names = tier-checks $tier --registry $checks
  let selected = if $registry == null {
    let candidates = if $staged { $names | append security } else { $names }
    selected-checks $top $candidates --staged=$staged
  } else { $names }
  let prepared = $registry == null and not $staged and (prepare-checks $top $selected)
  # Git may push branches other than HEAD. The hook does not pass their IDs.
  let failed = run-checks $top $selected --staged=$staged --registry $checks --prepared=$prepared --all-refs=($hook == "pre-push")
  if $hook != "pre-push" { return $failed }
  # Not `default`: it would run the closure and hand back its result.
  let checked = $selected | where {|name| $name not-in $failed } | str join ","
  let tests = if $tests == null { {|| main test affected --checked $checked --prepared=$prepared } } else { $tests }
  print "==> tests"
  let passed = try { do $tests; true } catch {|e| print --stderr $"tests: ($e.msg)"; false }
  if $passed { $failed } else { $failed ++ [tests] }
}

def hook [name: string] {
  let failed = run-hook (root) $name
  if ($failed | is-not-empty) {
    print --stderr $"Failed: ($failed | str join ', '). The ($name) hook stops here; fix what failed, or skip the hook once with --no-verify."
    exit 1
  }
}

# The Git hooks that nix develop registers through core.hooksPath.
export def --wrapped "main hook" [...words: string] { no-command hook $words }

# Run the affected commit checks and scan staged changes for secrets.
#
# Reports every check that fails, and exits 1 when any did.
export def "main hook pre-commit" [] { hook pre-commit }

# Run the affected push checks, then `looprail-dev test affected`, as the
# pre-push hook.
#
# Checks the checkout as it is, uncommitted changes included. Reports every
# check that fails and the tests, and exits 1 when any failed.
export def "main hook pre-push" [] { hook pre-push }
