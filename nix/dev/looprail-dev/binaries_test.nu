# Regression tests for keeping compiled executables out of commits and their
# bytes out of the review's diff: the binaries check, the guard of the commit
# helpers and the diff, run by `looprail-dev check tooling`.
use std/assert
use check.nu [registry run-checks]
use shared.nu [executable-format failure-dir merging refuse-staged-executables]
use branch.nu *
use merge.nu *
use diff.nu *

const looprail_dev = path self | path dirname

def tmp [name: string] { ^mktemp -d -t $"looprail-binaries-($name).XXXXXX" | str trim }

def git-user [dir: path] {
  ^git -C $dir config user.email test@example.com
  ^git -C $dir config user.name test
}

# A checkout on the branch work, whose origin's main has one commit, as
# {origin, top}.
def repos [] {
  let seed = tmp seed
  ^git -C $seed init -q -b main
  git-user $seed
  "committed\n" | save ($seed | path join file.txt)
  ^git -C $seed add file.txt
  ^git -C $seed commit -q -m init
  let origin = tmp origin
  ^git clone -q --bare $seed $origin
  rm --recursive --force $seed
  let top = tmp top
  ^git clone -q $origin $top
  git-user $top
  ^git -C $top switch -q -c work
  { origin: $origin, top: $top }
}

# The start of an ELF executable, padded with SIZE bytes of zeros.
def elf [size: int = 64] { 0x[7f454c46 02 01 01 00] | bytes add --end (0..<$size | each { 0x[00] } | bytes collect) }

# A PE executable: MZ, the offset of its signature at byte 60, and PE\0\0 there.
def pe [] {
  let head = 0x[4d5a] | bytes add --end (0..<58 | each { 0x[00] } | bytes collect)
  $head | bytes add --end 0x[40000000] | bytes add --end 0x[50450000] | bytes add --end 0x[4c01]
}

def commits [top: path] { ^git -C $top rev-list --count HEAD | str trim }

def "test executable-format finds executables by their bytes and passes other binaries" [] {
  assert equal (executable-format (elf)) ELF
  assert equal (executable-format (pe)) PE
  for m in [0x[feedface] 0x[feedfacf] 0x[cefaedfe] 0x[cffaedfe]] {
    assert equal (executable-format ($m | bytes add --end 0x[0000])) Mach-O
  }
  assert equal (executable-format 0x[cafebabe0000]) "fat Mach-O or Java class"
  assert equal (executable-format 0x[0061736d01000000]) wasm
  assert equal (executable-format ("!<arch>\nfile.o/" | into binary)) "ar archive"
  let mz_text = "MZ is how this note starts, and it goes on long enough to have a byte 60 and beyond it.\n"
  assert equal (executable-format ($mz_text | into binary)) null "a text starting with MZ is no PE"
  assert equal (executable-format 0x[89504e470d0a1a0a0000]) null "a PNG passes"
  assert equal (executable-format 0x[1f8b08000000]) null "a gzip file passes"
  assert equal (executable-format 0x[]) null
}

def "test the binaries check fails on an executable at any path, staged or not, and passes other binaries" [] {
  let r = repos
  let top = $r.top
  assert equal (registry | get binaries.tier) commit
  0x[89504e470d0a1a0a0000] | save ($top | path join og.png)
  0x[1f8b08000000] | save ($top | path join run.jsonl.gz)
  ^git -C $top add --all
  assert equal (run-checks $top [binaries]) []
  assert equal (run-checks $top [binaries] --staged) []

  mkdir ($top | path join looprail internal front)
  elf | save ($top | path join looprail internal front stamp)
  assert equal (run-checks $top [binaries] --staged) [] "an untracked file is not staged"
  assert equal (run-checks $top [binaries]) [binaries]
  let failure = open --raw (failure-dir $top | path join binaries.failure)
  assert str contains $failure "looprail/internal/front/stamp (ELF)"
  assert str contains $failure "go build -o /dev/null"

  ^git -C $top add --all
  assert equal (run-checks $top [binaries] --staged) [binaries]
  assert str contains (open --raw (failure-dir $top | path join binaries.failure)) "looprail/internal/front/stamp"

  ^git -C $top rm -q --cached looprail/internal/front/stamp
  "stamp\n" | save ($top | path join .gitignore)
  assert equal (run-checks $top [binaries]) [] "an ignored file passes"
  rm --recursive --force $top $r.origin
}

def "test branch commit, branch start and merge start commit nothing with an executable staged" [] {
  let r = repos
  let top = $r.top
  let before = commits $top
  elf | save ($top | path join stamp)
  "work\n" | save ($top | path join work.txt)
  let refused = {|run: closure|
    try { do { cd $top; do $run }; "" } catch {|e| $e.msg }
  }
  let msg = do $refused { main branch commit "the work" }
  assert str contains $msg "stamp (ELF)"
  assert str contains $msg "Nothing was committed"
  assert equal (commits $top) $before "branch commit"
  assert str contains (do $refused { main branch start }) "stamp"
  assert equal (commits $top) $before "branch start"

  let other = tmp other
  ^git clone -q $r.origin $other
  git-user $other
  "main\n" | save ($other | path join main.txt)
  ^git -C $other add main.txt
  ^git -C $other commit -q -m main
  ^git -C $other push -q origin main
  assert str contains (do $refused { main merge start "the work" }) "stamp"
  assert equal (commits $top) $before "merge start"
  assert not (merging $top) "merge start merged nothing"

  rm ($top | path join stamp)
  do { cd $top; main branch commit "the work" } | ignore
  assert equal (commits $top | into int) (($before | into int) + 1) "with the executable gone, the work is committed"
  rm --recursive --force $top $r.origin $other
}

def "test the commit guard reads what is staged, not the worktree" [] {
  let r = repos
  let top = $r.top
  let refused = { try { refuse-staged-executables $top; "" } catch {|e| $e.msg } }
  elf | save ($top | path join stamp)
  ^git -C $top add stamp
  "text now\n" | save --force ($top | path join stamp)
  assert str contains (do $refused) "stamp (ELF)" "an ELF staged and then overwritten in the worktree"
  rm ($top | path join stamp)
  assert str contains (do $refused) "stamp (ELF)" "an ELF staged and then deleted from the worktree"
  ^git -C $top rm -q --cached stamp
  "staged text\n" | save ($top | path join stamp)
  ^git -C $top add stamp
  elf | save --force ($top | path join stamp)
  assert equal (do $refused) "" "a text staged passes, whatever the worktree holds"
  rm --recursive --force $top $r.origin
}

def "test every commit of what git add --all staged checks for executables first" [] {
  let sources = glob ($looprail_dev | path join "*.nu") | where {|f| not ($f | path basename | str ends-with "_test.nu") }
  let calls = $sources | each {|f|
    let lines = open --raw $f | lines
    $lines | enumerate
      | where {|l| $l.item =~ '\^git\b.*\scommit\s' and $l.item !~ '--allow-empty' }
      | each {|l| { file: ($f | path basename), line: ($l.index + 1), before: ($lines | get ($l.index - 1) | str trim) } }
  } | flatten
  assert (($calls | length) >= 5) "the scan finds the commits of branch, merge, fix-main and release"
  let bare = $calls | where {|c| $c.before !~ '^refuse-staged-executables ' }
  assert equal $bare [] "a commit in looprail-dev does not run refuse-staged-executables just before it"
}

def "test diff shows an added executable as one line, without its bytes" [] {
  let r = repos
  let top = $r.top
  ^git -C $top fetch -q origin
  elf 4000000 | save ($top | path join stamp)
  let patch = do { cd $top; main diff } | into string
  assert str contains $patch "Binary files /dev/null and b/stamp differ"
  assert not ($patch | str contains "GIT binary patch")
  assert (($patch | str length) < 1000)
  rm --recursive --force $top $r.origin
}

def main [] {
  let tests = [
    { name: "executable-format finds executables by their bytes and passes other binaries", run: { test executable-format finds executables by their bytes and passes other binaries } }
    { name: "the binaries check fails on an executable at any path, staged or not, and passes other binaries", run: { test the binaries check fails on an executable at any path, staged or not, and passes other binaries } }
    { name: "branch commit, branch start and merge start commit nothing with an executable staged", run: { test branch commit, branch start and merge start commit nothing with an executable staged } }
    { name: "the commit guard reads what is staged, not the worktree", run: { test the commit guard reads what is staged, not the worktree } }
    { name: "every commit of what git add --all staged checks for executables first", run: { test every commit of what git add --all staged checks for executables first } }
    { name: "diff shows an added executable as one line, without its bytes", run: { test diff shows an added executable as one line, without its bytes } }
  ]
  let failed = $tests | each {|t|
    try { do $t.run; print $"ok  ($t.name)"; null } catch {|e| print --stderr $"FAIL ($t.name): ($e.msg)"; $t.name }
  } | compact
  if ($failed | is-not-empty) { exit 1 }
}
