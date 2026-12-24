# The Blood rewrite under blood/: its packages, for CI's matrix, and how far
# its tests have caught up with Go's, in blood/PARITY.md.
use cli.nu [no-command]
use shared.nu [root git-files blood-dir blood-packages]

# Commands for the Blood workspace under blood/.
export def --wrapped "main blood" [...words: string] { no-command blood $words }

# Print the Blood packages of the workspace that have tests as a JSON list,
# such as ["cmd/looprail","internal/text"]: each folder under blood/ that
# holds a package.blood and a test, as `looprail-dev test blood-tsan
# <package>` takes it. CI's `blood tsan` jobs run one each. blood test fails
# on a package with no test, where go test passes one, so those are left out.
export def "main blood packages" [] {
  let top = root
  blood-packages $top | where {|p| (blood-test-count $top $p) > 0 } | to json --raw
}

# The sum of the numbers piped in, 0 for none, which math sum refuses.
def total [] { reduce --fold 0 {|n, sum| $sum + $n } }

# The page parity writes, relative to the checkout.
export const parity_file = "blood/PARITY.md"

# A Go test function's line in a _test.go file: a test, a fuzz target, a
# benchmark or an example, which go test runs. TestMain, which sets the
# others up, is none.
const go_test_line = '^func (Test|Fuzz|Benchmark|Example)\w*\('

# A Blood test's line: a test block, in a test file or beside the code.
const blood_test_line = '^\s*test "'

# The Go packages of TOP, as folders relative to looprail/ (. for its own),
# each with how many tests, fuzz targets, benchmarks and examples its
# _test.go files declare. Test data folders hold no package.
export def go-test-counts [top: path] {
  let files = git-files $top ls-files --cached --others --exclude-standard "looprail/*.go"
    | where {|f| $f !~ '/testdata/' and ($top | path join $f | path exists) }
  $files | group-by {|f| $f | path dirname } | transpose dir files | each {|p|
    let tests = $p.files | where {|f| $f | str ends-with "_test.go" } | each {|f|
      open --raw ($top | path join $f) | lines | where {|l| $l =~ $go_test_line and $l !~ '^func TestMain\(' } | length
    } | total
    { package: ($p.dir | path relative-to looprail | if $in == "" { "." } else { $in }), go: $tests }
  } | sort-by package
}

# How many tests the .blood files directly in the folder DIR of TOP's Blood
# workspace declare, or null when DIR is no Blood package.
export def blood-test-count [top: path, dir: string] {
  let folder = blood-dir $top | path join $dir
  if not ($folder | path join package.blood | path exists) { return null }
  glob ($folder | path join "*.blood") | where {|f| ($f | path type) == file } | each {|f|
    open --raw $f | lines | where {|l| $l =~ $blood_test_line } | length
  } | total
}

# Whether the Blood package in the folder DIR of TOP's workspace is ported:
# a .blood file directly in it is code, not package.blood, a test file or a
# generated file. A package that holds only the generated embed_gen.blood and
# its tests stands in for a Go package's go:embed until its port lands.
export def blood-ported [top: path, dir: string] {
  let folder = blood-dir $top | path join $dir
  glob ($folder | path join "*.blood") | where {|f| ($f | path type) == file } | any {|f|
    let name = $f | path basename
    $name != "package.blood" and not ($name | str ends-with "_tests.blood") and not ($name | str ends-with "_gen.blood")
  }
}

# The text of PARITY.md for TOP: one row per Go package, with the Blood
# package at the same path under blood/ and their test counts, then the
# totals and any Blood package with no Go package of its path, the
# vendored ones under vendor/ left out: they are not ports.
export def parity-text [top: path] {
  let go = go-test-counts $top
  let rows = $go | each {|g|
    let blood = blood-test-count $top $g.package
    { package: $g.package, go: $g.go, blood: $blood, ported: ($blood != null and (blood-ported $top $g.package)) }
  }
  let extra = blood-packages $top | where {|p| $p not-in $go.package and not ($p | str starts-with "vendor/") } | each {|p|
    { package: $p, go: null, blood: (blood-test-count $top $p), ported: (blood-ported $top $p) }
  }
  let all = $rows ++ $extra
  let cell = {|n| if $n == null { "-" } else { $n | into string } }
  let table = $all | each {|r| $"| `($r.package)` | (do $cell $r.go) | ($r.blood | default 0) |" }
  let ported = $all | where {|r| $r.ported } | length
  [
    "# Blood test parity"
    ""
    "How many tests each Go package under `looprail/` has, beside the Blood package at the same path under `blood/`. `looprail-dev blood parity` writes this page: run it again after porting a package or adding tests, and never edit it by hand."
    ""
    "- A Go count is the `func Test…`, `func Fuzz…`, `func Benchmark…` and `func Example…` of the package's `_test.go` files, without `TestMain`."
    "- A Blood count is the `test \"…\"` blocks of the `.blood` files directly in its folder, 0 for a package not ported yet. `-` is a Blood package with no Go package at its path. A package vendored under `blood/vendor/` is left out."
    "- A package counts as ported once its folder holds Blood code: one with only `package.blood`, generated `*_gen.blood` files and tests, such as a package's `embed_gen.blood` before its port, does not."
    ""
    "| Go package | Go tests | Blood tests |"
    "| ---------- | -------: | ----------: |"
    ...$table
    $"| **Total**, ($ported) of ($all | length) packages ported | ($all | get go | compact | total) | ($all | get blood | compact | total) |"
    ""
  ] | str join "\n"
}

# Write blood/PARITY.md: each Go package's test count beside its Blood
# package's, so a port can show it kept every test. --check writes nothing
# and fails when the page differs from what it would write.
export def "main blood parity" [
  --check # fail when blood/PARITY.md is out of date, writing nothing
] {
  let top = root
  let text = parity-text $top
  let file = $top | path join $parity_file
  if $check {
    let now = if ($file | path exists) { open --raw $file } else { "" }
    if $now != $text {
      error make --unspanned { msg: $"($parity_file) is out of date: run looprail-dev blood parity." }
    }
    return
  }
  $text | save --raw --force $file
  print --stderr $"Wrote ($parity_file)."
}
