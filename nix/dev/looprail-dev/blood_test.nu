# Regression tests for looprail-dev's Blood commands and helpers: the package
# list CI's matrix reads, blood's environment, the test results and the
# parity page. Run by `looprail-dev check tooling`.
use std/assert
use shared.nu [blood-env blood-packages blood-binaries blood-state scratch-dir go-packages]
use test.nu *
use blood.nu *

const top = path self | path dirname | path join .. .. .. | path expand

def repo [] {
  let dir = ^mktemp -d -t looprail-blood-test.XXXXXX | str trim
  ^git -C $dir init -q -b main
  ^git -C $dir config user.email test@example.com
  ^git -C $dir config user.name test
  "committed\n" | save ($dir | path join file.txt)
  ^git -C $dir add file.txt
  ^git -C $dir commit -q -m init
  $dir
}

# Writes TEXT to the file PATH below DIR, making its folders.
def put [dir: path, path: string, text: string] {
  let file = $dir | path join $path
  mkdir ($file | path dirname)
  $text | save --force $file
}

def "test the packages are the folders that hold a package.blood, sorted, stores left out" [] {
  let dir = repo
  put $dir blood/workspace.blood "Workspace { members: [\"bgtask\", \"cmd/*\", \"internal/**\", \"sitegen/*\"] }\n"
  put $dir blood/internal/text/package.blood "Package { name: \"looprail.text\" }\n"
  put $dir blood/internal/front/model/package.blood "Package { name: \"looprail.front.model\" }\n"
  put $dir blood/cmd/looprail/package.blood "Package {\n    name: \"looprail\"\n    entry: \"looprail.main\"\n}\n"
  put $dir blood/bgtask/package.blood "Package { name: \"looprail.bgtask\" }\n"
  put $dir blood/sitegen/highlight/package.blood "Package { name: \"looprail.sitegen.highlight\" }\n"
  put $dir blood/.blood/pkgs/x/package.blood "Package { name: \"x\" }\n"
  put $dir blood/internal/text/.blood/y/package.blood "Package { name: \"y\" }\n"
  assert equal (blood-packages $dir) ["bgtask" "cmd/looprail" "internal/front/model" "internal/text" "sitegen/highlight"] "a package outside cmd/ and internal/ is one too"
  assert equal (blood-binaries $dir) [{ package: "cmd/looprail", entry: "looprail.main" }]
  put $dir blood/internal/text/text_tests.blood "namespace looprail.text\n\ntest \"one\" {\n    assert true\n}\n"
  put $dir blood/cmd/looprail/main_tests.blood "namespace looprail\n\n    test \"two\" {\n    assert true\n}\n"
  put $dir blood/bgtask/bgtask_tests.blood "namespace looprail.bgtask\n\ntest \"three\" {\n    assert true\n}\n"
  put $dir blood/sitegen/highlight/highlight_tests.blood "namespace looprail.sitegen.highlight\n\ntest \"four\" {\n    assert true\n}\n"
  assert equal (do { cd $dir; main blood packages } | from json) ["bgtask" "cmd/looprail" "internal/text" "sitegen/highlight"] "a package with no test has no job, as blood test fails on it"
  rm --recursive --force $dir
}

def "test the packages of the checkout include the binary and the text library" [] {
  let packages = blood-packages $top
  assert ("cmd/looprail" in $packages)
  assert ("internal/text" in $packages)
  assert ({ package: "cmd/looprail", entry: "looprail.main" } in (blood-binaries $top))
}

# The packages the member globs of ROOT's blood/workspace.blood take in,
# relative to blood/ and sorted, stores left out.
def blood-members [root: path] {
  let dir = $root | path join blood | path expand
  let members = open --raw ($dir | path join workspace.blood) | parse --regex 'members:\s*\[(?<m>[^\]]*)\]' | get m.0
    | parse --regex '"(?<g>[^"]+)"' | get g
  $members | each {|m| glob ($dir | path join $m package.blood) --exclude ["**/.blood/**"] } | flatten
  | each {|f| $f | path dirname | path relative-to $dir } | uniq | sort
}

def "test the generator of embedded files that gen builds is a binary of the workspace" [] {
  let entry = go-packages $top blood_embed
  assert ((blood-binaries $top | where entry == $entry | length) == 1) $"($entry) is no entry of a package.blood under blood/"
}

def "test every package of the checkout is a member of its workspace" [] {
  let packages = blood-packages $top
  assert ("bgtask" in $packages) "a package outside cmd/ and internal/ is listed"
  assert ("sitegen/highlight" in $packages)
  assert equal (blood-members $top) $packages "blood/workspace.blood has a member glob for each folder that holds a package.blood"
}

def "test the workspace pins the toolchain the dev shell provides" [] {
  let nix = open --raw ($top | path join nix packages blood.nix) | parse --regex 'version = "(?<v>[^"]+)";' | get v.0
  let pin = open --raw ($top | path join blood workspace.blood) | parse --regex 'toolchain:\s*"(?<v>[^"]+)"' | get v.0?
  assert equal $pin $nix "blood/workspace.blood pins the version of nix/packages/blood.nix"
}

def "test blood keeps its state in the scratch folder, offline, one store per folder" [] {
  let vars = blood-env $top $top
  let state = blood-state $top
  assert ($state | str starts-with (scratch-dir $top)) "the state is the checkout's scratch folder's"
  for key in [HOME XDG_CACHE_HOME XDG_STATE_HOME BLOOD_OBJ_CACHE BLOOD_PKG_CACHE BLOOD_DB] {
    assert (($vars | get $key) | str starts-with $state) $"($key) is in the state folder"
  }
  assert equal $vars.BLOOD_OFFLINE "1"
  assert equal $vars.BLOOD_TOOLCHAIN_AUTO "0" "blood never fetches the toolchain a workspace pins"
  let staged = blood-env $top ($top | path join .tmp staged)
  assert ($staged.BLOOD_DB != $vars.BLOOD_DB) "a staged export has a store of its own"
  assert equal (blood-env $top $top).BLOOD_DB $vars.BLOOD_DB "the same folder keeps its store"
}

def "test the JSON report of blood gives one result per test, refused and silent failures included" [] {
  let report = {
    choices: [
      { name: "a.passes", refusal: "", observation: { stop: "Complete", detail: "", stdout: "", stderr: "", rerun: "" } }
      { name: "a.fails", refusal: "", observation: { stop: "Failed", detail: "assert failed", stdout: "", stderr: "", rerun: "blood test 'a.fails'" } }
      { name: "a.refused", refusal: "type_mismatch", observation: null }
      { name: "a.skipped", refusal: "", observation: { stop: "Skipped", detail: "", stdout: "", stderr: "", rerun: "" } }
    ]
    refusals: []
  }
  let results = blood-results $report "" 1
  assert equal ($results | select name status) [
    { name: "a.passes", status: passed }
    { name: "a.fails", status: failed }
    { name: "a.refused", status: failed }
    { name: "a.skipped", status: skipped }
  ]
  assert equal ($results | where name == "a.passes" | get report.0) ""
  assert str contains ($results | where name == "a.fails" | get report.0) "assert failed"
  assert str contains ($results | where name == "a.fails" | get report.0) "blood test 'a.fails'"
  assert str contains ($results | where name == "a.refused" | get report.0) "type_mismatch"
  assert equal (blood-results {} "no_project" 2) [{ name: "blood test", status: failed, report: "no_project" }] "a failure with no test is a result of its own"
  assert equal (blood-results { choices: [] } "" 0) []
}

def "test the blood modes run blood test from blood/, tsan uncached, in a home of their own" [] {
  let dir = repo
  put $dir blood/workspace.blood "Workspace { members: [] }\n"
  let bin = ^mktemp -d -t looprail-blood-bin.XXXXXX | str trim
  let calls = $bin | path join calls
  [
    '#!/bin/sh'
    'echo "$(pwd -P)|$HOME|${BLOOD_NO_VERDICT_CACHE:-}|${BLOOD_DB:-}|$*" >> "$BLOOD_CALLS"'
  ] | str join "\n" | save ($bin | path join blood)
  ^chmod +x ($bin | path join blood)
  let run = {|tests: closure|
    rm --force $calls
    with-env { PATH: ($env.PATH | prepend $bin), BLOOD_CALLS: $calls } { do { cd $dir; do $tests } }
    open --raw $calls | lines | each {|l| $l | split row "|" }
  }
  let home = $env.HOME
  let plain = do $run { main test blood }
  assert equal ($plain | length) 1
  assert equal $plain.0.0 ($dir | path join blood | path expand) "it runs in blood/"
  assert ($plain.0.1 != $home) "blood gets a home of its own"
  assert equal $plain.0.2 "" "the plain mode keeps blood's verdict cache, as go test keeps its own"
  assert ($plain.0.3 | is-not-empty) "the store is outside the checkout"
  assert equal $plain.0.4 "test"
  let tsan = do $run { main test blood-tsan --run clip internal/text }
  assert equal $tsan.0.2 "1" "--tsan bypasses the verdict cache"
  assert equal $tsan.0.4 "test --tsan -k clip internal/text"
  assert equal (do $run { main test blood --count 3 } | length) 3
  rm --recursive --force $dir $bin
}

def "test the parity page counts the tests of each Go package beside its Blood package" [] {
  let dir = repo
  put $dir looprail/internal/a/a.go "package a\n"
  put $dir looprail/internal/a/a_test.go "package a\n\nfunc TestMain(m *testing.M) {}\nfunc TestOne(t *testing.T) {}\nfunc FuzzTwo(f *testing.F) {}\nfunc BenchmarkThree(b *testing.B) {}\nfunc ExampleFour() {}\nfunc testHelper() {}\n"
  put $dir looprail/internal/b/b.go "package b\n"
  put $dir looprail/internal/b/testdata/x/x.go "package x\n"
  put $dir looprail/cmd/c/main.go "package main\n"
  put $dir looprail/cmd/c/main_test.go "package main\n\nfunc TestC(t *testing.T) {}\n"
  put $dir blood/internal/a/package.blood "Package { name: \"looprail.a\" }\n"
  put $dir blood/internal/a/a_tests.blood "namespace looprail.a\n\ntest \"one\" {\n    assert true\n}\n\ntest \"two\" {\n    assert true\n}\n"
  put $dir blood/internal/extra/package.blood "Package { name: \"looprail.extra\" }\n"
  put $dir blood/internal/extra/extra.blood "namespace looprail.extra\n"
  put $dir looprail/internal/e/e.go "package e\n"
  put $dir looprail/internal/e/e_test.go "package e\n\nfunc TestE(t *testing.T) {}\nfunc TestF(t *testing.T) {}\n"
  put $dir blood/internal/e/package.blood "Package { name: \"looprail.e\" }\n"
  put $dir blood/internal/e/embed_gen.blood "namespace looprail.e\n"
  put $dir blood/internal/e/embed_tests.blood "namespace looprail.e\n\ntest \"fresh\" {\n    assert true\n}\n"
  put $dir looprail/bgtask/bgtask.go "package bgtask\n"
  put $dir looprail/bgtask/bgtask_test.go "package bgtask\n\nfunc TestD(t *testing.T) {}\n"
  put $dir blood/bgtask/package.blood "Package { name: \"looprail.bgtask\" }\n"
  put $dir blood/bgtask/bgtask_tests.blood "namespace looprail.bgtask\n\ntest \"d\" {\n    assert true\n}\n"
  put $dir blood/bgtask/bgtask.blood "namespace looprail.bgtask\n"
  put $dir blood/internal/a/a.blood "namespace looprail.a\n"
  let text = parity-text $dir
  assert str contains $text "| `bgtask` | 1 | 1 |"
  assert str contains $text "| `cmd/c` | 1 | 0 |"
  assert str contains $text "| `internal/a` | 4 | 2 |"
  assert str contains $text "| `internal/b` | 0 | 0 |"
  assert str contains $text "| `internal/extra` | - | 0 |"
  assert not ($text | str contains "testdata")
  assert str contains $text "| `internal/e` | 2 | 1 |"
  assert str contains $text "| **Total**, 3 of 6 packages ported | 8 | 4 |"
  do { cd $dir; main blood parity }
  assert equal (open --raw ($dir | path join $parity_file)) $text
  do { cd $dir; main blood parity --check }
  put $dir looprail/internal/b/b_test.go "package b\n\nfunc TestB(t *testing.T) {}\n"
  let stale = try { do { cd $dir; main blood parity --check }; "" } catch {|e| $e.msg }
  assert str contains $stale "out of date"
  rm --recursive --force $dir
}

def main [] {
  let tests = [
    { name: "the packages are the folders that hold a package.blood, sorted, stores left out", run: { test the packages are the folders that hold a package.blood, sorted, stores left out } }
    { name: "the packages of the checkout include the binary and the text library", run: { test the packages of the checkout include the binary and the text library } }
    { name: "the generator of embedded files that gen builds is a binary of the workspace", run: { test the generator of embedded files that gen builds is a binary of the workspace } }
    { name: "every package of the checkout is a member of its workspace", run: { test every package of the checkout is a member of its workspace } }
    { name: "the workspace pins the toolchain the dev shell provides", run: { test the workspace pins the toolchain the dev shell provides } }
    { name: "blood keeps its state in the scratch folder, offline, one store per folder", run: { test blood keeps its state in the scratch folder, offline, one store per folder } }
    { name: "the JSON report of blood gives one result per test, refused and silent failures included", run: { test the JSON report of blood gives one result per test, refused and silent failures included } }
    { name: "the blood modes run blood test from blood/, tsan uncached, in a home of their own", run: { test the blood modes run blood test from blood/, tsan uncached, in a home of their own } }
    { name: "the parity page counts the tests of each Go package beside its Blood package", run: { test the parity page counts the tests of each Go package beside its Blood package } }
  ]
  let failed = $tests | each {|t|
    try { do $t.run; print $"ok  ($t.name)"; null } catch {|e| print --stderr $"FAIL ($t.name): ($e.msg)"; $t.name }
  } | compact
  if ($failed | is-not-empty) { exit 1 }
}
