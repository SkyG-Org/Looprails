# Go tests, including the ones a change reaches.
use shared.nu *
use looprail_state_handlers.nu *

# A change to one of these runs every test.
const changes_everything = ["looprail/go.mod" "looprail/go.sum" "flake.nix" "flake.lock"]

# The Go packages whose tests the changed FILES reach, as import paths, or
# ./... when FILES is null (no merge base) or holds a file that changes
# everything. PKGS is [{path, dir, deps}], with dir relative to the repo root;
# READ_BY_TESTS maps a file, or a folder ending in /, to the package folders
# whose tests read it; MODULE is the Go module path.
export def affected-selection [files: any, pkgs: list, read_by_tests: record, module: string] {
  if $files == null or ($files | any {|f| $f in $changes_everything }) { return ["./..."] }
  let owners = $files | each {|f|
    let readers = $read_by_tests | transpose key dirs | where {|r|
      if ($r.key | str ends-with "/") { $f | str starts-with $r.key } else { $f == $r.key }
    } | get dirs | flatten
    let owner = $pkgs | where {|p| $f == $p.dir or ($f | str starts-with $"($p.dir)/") } | sort-by {|p| $p.dir | str length } | last
    $readers ++ (if $owner == null { [] } else { [$owner.dir] })
  } | flatten | uniq | each {|d| if $d == "looprail" { $module } else { $"($module)/($d | str replace 'looprail/' '')" } }
  if ($owners | is-empty) { return [] }
  $pkgs | where {|p| $p.path in $owners or ($p.deps | any {|d| $d in $owners }) } | get path
}

# The Go packages whose tests the branch's changes reach, as import paths. When
# it can't be sure, it is ./... .
def affected-packages [] {
  let top = root
  let base = merge-base $top
  let files = if $base == null { null } else { changed-files $top $base }
  if $files == null or ($files | any {|f| $f in $changes_everything }) { return ["./..."] }
  let read_by_tests = go-packages $top read_by_tests
  cd (go-dir)
  let module = ^go list -m | str trim
  let pkgs = ^go list -f '{{.ImportPath}} {{.Dir}} {{join .Deps ","}}' ./... | lines | each {|l|
    let f = $l | split row " "
    { path: $f.0, dir: ($f.1 | path relative-to $top), deps: ($f.2? | default "" | split row "," | where {|d| $d != "" }) }
  }
  affected-selection $files $pkgs $read_by_tests $module
}

# Unfiltered packages share a go test invocation. A package covered in
# part gets the opposite filters: -skip what checks ran, -run what they
# skipped. Multiple -run checks on one package contribute one union.
export def remaining-runs [selected: list, checked: list] {
  if ($selected | is-empty) { return [] }
  if ($checked | is-empty) { return [$selected] }
  let config = go-packages (root)
  let runs = $config.checks | transpose name runs | where {|c| $c.name in $checked } | get runs | flatten
  let whole = $runs | where {|r| $r.run? == null and $r.skip? == null } | get packages | flatten
  let split = $config.split_coverage? | default {} | transpose names packages
    | where {|s| $s.names | split row " " | all {|name| $name in $checked } } | get packages | flatten
  let covered = $whole ++ $split | uniq
  let tested = if ($covered | is-empty) { [] } else {
    let done = ^go list ...$covered | complete
    if $done.exit_code == 0 { $done.stdout | lines } else { [] }
  }
  let packages = if $selected == ["./..."] {
    let all = ^go list ./... | complete
    if $all.exit_code != 0 { return [$selected] }
    $all.stdout | lines
  } else { $selected }
  let module = ^go list -m | str trim
  let remaining = $packages | where {|p| $p not-in $tested }
  mut plain = []
  mut filtered = []
  for pkg in $remaining {
    let local = $pkg | str replace $module "."
    let filters = $runs | where {|r| $local in $r.packages }
    let ran = $filters | get --optional run | compact
    let skipped = $filters | get --optional skip | compact
    if ($ran | is-empty) and ($skipped | is-empty) {
      $plain ++= [$pkg]
    } else {
      $filtered ++= [[
        ...(if ($skipped | is-empty) { [] } else { [-run $skipped.0] })
        ...(if ($ran | is-empty) { [] } else { [-skip ($ran | str join "|")] })
        $pkg
      ]]
    }
  }
  if ($plain | is-empty) { $filtered } else { [$plain ...$filtered] }
}

# Go emits events for every subtest and every repetition of a test. Keep those
# diagnostics together under the top-level test that ran them.
def test-results [events: list, stderr: string, exit_code: int] {
  let builds = $events | where {|e| $e.Action == "build-output" } | group-by ImportPath
  let packages = $events | where {|e| $e.Package? != null } | group-by Package
  mut results = []
  for package in ($packages | transpose name events) {
    let tests = $package.events | where {|e| $e.Test? != null } | group-by {|e| $e.Test | split row "/" | first }
    mut test_failed = false
    for test in ($tests | transpose name events) {
      let actions = $test.events | where Test == $test.name | get Action
      let status = if "fail" in $actions { "failed" } else if "pass" in $actions { "passed" } else if "skip" in $actions { "skipped" } else { "failed" }
      let report = if $status == "passed" { "" } else { $test.events | get --optional Output | compact | str join }
      $results = ($results | append { name: $"($package.name).($test.name)", status: $status, report: $report })
      if $status == "failed" { $test_failed = true }
    }
    let package_events = $package.events | where {|e| $e.Test? == null }
    let failures = $package_events | where Action == fail
    if ($failures | is-not-empty) and not $test_failed {
      let build = $failures | first | get --optional FailedBuild
      let build_output = if $build != null { $builds | get --optional ([$build] | into cell-path) | default [] } else { [] }
      let report = $build_output ++ $package_events | get --optional Output | compact | str join
      $results = ($results | append { name: $package.name, status: failed, report: $report })
    }
  }
  if $exit_code != 0 and ($results | where status == failed | is-empty) {
    $results = ($results | append { name: "go test", status: failed, report: $stderr })
  }
  $results
}

# What go test prints, from its events: without -v, no output of a test that
# did not fail.
def plain-output [events: list, failed: list, verbose: bool] {
  $events
  | where {|e| $verbose or $e.Test? == null or $"($e.Package).($e.Test | split row '/' | first)" in $failed }
  | get --optional Output | compact | str join
}

def json-tests [batches: list, filtered: bool, verbose: bool, json: bool, state: bool] {
  mut results = []
  mut code = 0
  for args in $batches {
    let run = ^go test -json ...$args | complete
    print --stderr --no-newline $run.stderr
    if $run.exit_code != 0 { $code = $run.exit_code }
    let events = $run.stdout | lines | each {|line| $line | from json }
    let tests = test-results $events $run.stderr $run.exit_code
    let failed = $tests | where status == failed
    if $json {
      $results ++= $tests
      if $verbose { print --stderr --no-newline ($events | get --optional Output | compact | str join) }
    } else {
      print --no-newline (plain-output $events ($failed | get --optional name | default []) $verbose)
    }
    if $state {
      for result in $failed { lr-append-state failures ($result | to json --raw) }
    }
  }
  if $json {
    let output = if $filtered and ($results | length) == 1 { $results | first } else { { tests: $results } }
    print ($output | to json --raw)
  }
  if not $state and $code != 0 { exit $code }
}

# Keep stdout available for test results or the prepare step's outputs.
def generate-inputs [state: bool, json: bool] {
  let generate = ^go generate ./... | complete
  let report = $generate.stdout + $generate.stderr
  print --stderr --no-newline $report
  if $generate.exit_code == 0 { return true }
  let failed = { name: "go generate", status: failed, report: $report }
  if $state { lr-append-state failures ($failed | to json --raw); return false }
  if $json { print ({ tests: [$failed] } | to json --raw) }
  exit $generate.exit_code
}

# Prepare Go inputs or run tests.
#
#   prepare   generate once and write the ready flag as JSON
#   unit      go test ./... from looprail/
#   affected  go test of the packages the branch's changes reach
#   race      go test -race of the affected packages
#   all       go test ./... with -count=1, so nothing comes from the cache
export def "main test" [
  mode: string@[unit affected race all prepare] = "unit"
  --prepared # go generate already ran in this checkout
  --checked: string # comma-separated checks covering packages in this affected run
  --run (-r): string # go test -run pattern
  --count (-n): int # go test -count
  --verbose (-v)
  --json # write the test results as JSON on stdout
  --state # append the failed results to a looprail's failures state and exit 0
  ...pkgs: string # go packages instead of the mode's own selection
] {
  let extra = [
    ...(if $run != null { ["-run" $run] } else { [] })
    ...(if $count != null { [$"-count=($count)"] } else { [] })
    ...(if $verbose { ["-v"] } else { [] })
  ]
  cd (go-dir)
  if $mode == "prepare" {
    return ({ ready: (generate-inputs $state $json) } | to json --raw)
  }
  let affected = $mode in [affected race]
  let flags = match $mode {
    "unit" | "affected" => { [] }
    "race" => { ["-race"] }
    "all" => { ["-count=1"] }
    _ => { error make --unspanned { msg: $"unknown test mode '($mode)': use unit, affected, race or all" } }
  }
  let batches = try {
    let selected = if ($pkgs | is-not-empty) { $pkgs } else if $affected { affected-packages } else { ["./..."] }
    if $mode == "affected" and ($pkgs | is-empty) and $checked != null and $run == null {
      remaining-runs $selected ($checked | split row ",")
    } else if ($selected | is-empty) { [] } else { [$selected] }
  } catch {|e|
    if not $state { error make --unspanned { msg: $e.msg } }
    lr-append-state failures ({ name: "test selection", status: failed, report: $e.msg } | to json --raw)
    null
  }
  if $batches == null { return }
  if ($batches | is-empty) {
    print --stderr=$json "No packages to test."
    if $json { print ({ tests: [] } | to json --raw) }
    return
  }
  if $affected { print --stderr=$json ($batches | flatten | str join "\n") }
  if not $prepared and not (generate-inputs $state $json) { return }
  let args = $batches | each {|batch| $flags ++ $extra ++ $batch }
  let gorace = if $mode == "race" { [($env.GORACE? | default "") "atexit_sleep_ms=0"] | where {|o| $o != "" } | str join " " } else { $env.GORACE? | default "" }
  with-env { GORACE: $gorace } {
    if $json or $state or ($args | length) > 1 {
      json-tests $args ($run != null) $verbose $json $state
    } else { ^go test ...$args.0 }
  }
}
