# Formatting, vet and staticcheck, for people at work in the checkout.
use shared.nu *
use autofix.nu [fixers]

# The auto-fix registry's formatter of NAME as a lint step.
def formatter [name: string] {
  let fixer = fixers | get $name
  { name: $name, run: { do $fixer.run (root) } }
}

def go-lint-steps [] {
  [
    (formatter go-format)
    { name: "go generate", run: { go-generate (root) } }
    { name: "go vet", run: { cd (go-dir); ^go vet ./... } }
    { name: "staticcheck", run: { cd (go-dir); ^staticcheck ./... } }
  ]
}

def nix-lint-steps [] { [(formatter nix-format)] }

# blood lint --fix, the auto-fix registry's blood-lint, then blood check and
# blood lint, which report what the fix left.
def blood-lint-steps [] {
  let blood = {|...args|
    let top = root
    require-blood
    cd (blood-dir $top)
    with-env (blood-env $top $top) { ^blood ...$args }
  }
  [
    (formatter blood-lint)
    { name: "blood check", run: { do $blood check } }
    { name: "blood lint", run: { do $blood lint } }
  ]
}

def lint-steps [target: string] {
  match $target {
    "go" => (go-lint-steps)
    "nix" => (nix-lint-steps)
    "blood" => (blood-lint-steps)
    "all" => ((go-lint-steps) ++ (blood-lint-steps) ++ (nix-lint-steps))
    _ => (error make --unspanned { msg: $"unknown lint target '($target)': use go, blood, nix or all" })
  }
}

def lint-pattern [target: string] {
  match $target {
    "go" => '\.go$|^looprail/go\.(mod|sum)$'
    "nix" => '\.nix$'
    "blood" => '\.blood$'
    _ => '\.go$|^looprail/go\.(mod|sum)$|\.nix$|\.blood$'
  }
}

# Fix and check formatting, vet and staticcheck. TARGET is go, blood, nix or all.
#
# The formatters are the auto-fix registry's go-format, blood-lint and
# nix-format, which rewrite files in place. go vet, staticcheck, blood check
# and what blood lint cannot fix only report.
export def "main lint" [
  target: string@[go blood nix all] = "all" # go, blood, nix or all
  --watch (-w) # rerun on every change
] {
  let steps = lint-steps $target
  if not $watch {
    return (run-steps $steps)
  }
  try { run-steps $steps }
  print $"(ansi default_dimmed)watching ($target), ctrl-c to stop(ansi reset)"
  cd (root)
  let pattern = lint-pattern $target
  let top = root
  watch . --debounce 500ms {|op, path, _|
    let rel = $path | path relative-to $top
    if $op in ["Write" "Create"] and ($rel =~ $pattern) and ($rel !~ '^(\.git|\.direnv|\.worktrees|result)/|/vendor/|(^|/)\.blood/') {
      print $"(ansi default_dimmed)changed: ($rel)(ansi reset)"
      try { run-steps $steps }
    }
  }
}
