# Regression tests for looprail-dev bench: its arguments, how it reads
# hyperfine and go test, and its gates. `looprail-dev check tooling` runs it.
use std/assert
use bench.nu *
use check.nu [registry]
use python-tools.nu [python-tool]

const top = path self | path dirname | path join .. .. .. | path expand

def error-of [run: closure] {
  try { do $run; "" } catch {|e| $e.msg }
}

def result-of [bench: string, impl: string, metrics: record, status: string = "measured"] {
  { bench: $bench, group: g, impl: $impl, bin: $"/bin/($impl)", status: $status, metrics: $metrics, extra: {}, runs: 5, error: (if $status == measured { "" } else { "exit status 2: unknown command" }) }
}

const tolerances = {
  default: { instructions: 0.05, rss: 0.15 }
  bench: { slow: { default: { instructions: 0.20 } } }
  cross: { reference: go, instructions: 0.10, rss: 0.20 }
}

const baseline = {
  black_box: {
    go: { fast: { instructions: 1000, rss: 100, wall: 1.0 }, slow: { instructions: 1000, rss: 100 } }
    blood: { fast: { instructions: 1100, rss: 200 } }
  }
}

def fails [found: list] { $found | where level == fail | get text }

def "test --bin pairs and words come apart, in order" [] {
  let p = parse-args [run --bin go=/a/looprail start --bin=blood=/b/x]
  assert equal $p.words [run start]
  assert equal $p.bins [{ impl: go, path: /a/looprail } { impl: blood, path: /b/x }]
  assert str contains (error-of { parse-args [--bin /a/looprail] }) "<impl>=<path>"
  assert str contains (error-of { parse-args [--bin] }) "<impl>=<path>"
  assert str contains (error-of { parse-args [--bin go=/a --bin go=/b] }) "gives go twice"
  assert str contains (error-of { parse-args [--fast] }) "unknown flag --fast"
  assert equal (extra-bins "blood=/b/x, other=/c") [{ impl: blood, path: /b/x } { impl: other, path: /c }]
  assert equal (extra-bins null) []
}

def "test a word names a benchmark, a group or all" [] {
  let all = benches $top
  assert equal (select-benches $all [] | length) ($all | length)
  assert equal (select-benches $all [version] | get name) [version]
  assert equal (select-benches $all [run] | get group | uniq) [run]
  assert str contains (error-of { select-benches $all [nope] }) "No benchmark or group is named nope"
}

def "test every group has its check in the registry, and every bench check a group" [] {
  let checks = bench-checks $top
  let registered = registry | columns | where {|n| $n starts-with "bench-" }
  assert equal ($checks | sort) ($registered | sort)
  for b in (benches $top) {
    assert ($b.measure in [size command std mcp web]) $"($b.name) measures ($b.measure)"
    assert ($b.description? | is-not-empty) $"($b.name) has no description"
  }
}

def "test each run of hyperfine is read, and missing counters are null" [] {
  let run = {
    time_wall_clock: { value: 0.006, unit: second }
    time_cpu: { value: 0.009, unit: second }
    memory_peak_resident: { value: 22953984.0, unit: byte }
    instructions: { value: 24662355 }
    exit_code: 0
  }
  let export = { results: [{ command: x, measurements: [$run] }] }
  assert equal (hyperfine-samples $export) [{ instructions: 24662355, rss: 22953984, wall: 0.006, cpu: 0.009 }]
  let bare = hyperfine-samples ($export | update results.0.measurements.0 { reject instructions })
  assert equal $bare.0.instructions null
}

def "test instructions and peak RSS are the tenth percentile of the runs, the rest their medians" [] {
  assert equal (quantile-of [5 1 4 2 3] 0.25) 2
  assert equal (quantile-of [5 1 4 2 3] 0.1) 2
  assert equal (quantile-of [30 10 20] 0.0) 10
  assert equal (quantile-of [1 null] 0.1) null
  # Runs a slow machine pushed up, and one that skipped work, move neither.
  let runs = [100 101 102 103 104 105 106 160 170 60] | each {|i| { instructions: $i, rss: ($i * 10), wall: ($i / 100) } }
  assert equal (summarise $runs [instructions rss wall]) { instructions: 100, rss: 1000, wall: 1.035 }
  assert equal (summarise [{ instructions: null, rss: 5 }] [instructions rss]) { instructions: null, rss: 5 }
}

def "test a recorded profile is held to the profile tolerances, the merge-base to the default ones" [] {
  let t = $tolerances | insert profile { instructions: 0.08 }
  assert equal (mode-tolerances $t base) $t
  assert equal (mode-tolerances $t none) $t
  let ci = mode-tolerances $t ci
  assert equal $ci.default { instructions: 0.08, rss: 0.15 }
  assert equal (tolerance $ci default slow instructions) 0.20 "a bench's own tolerance still wins"
  assert equal (fails (gate [(result-of fast go { instructions: 1070, rss: 100 })] $baseline $ci {})) []
  assert equal (fails (gate [(result-of fast go { instructions: 1070, rss: 100 })] $baseline (mode-tolerances $t base) {}) | length) 1
}

def "test a benchmark keeps PATH of the caller environment and nothing else" [] {
  let caller = { PATH: [/a /b], CI: "1", LOOPRAIL_CURRENT_RUN_DIR: /r, TERM: xterm, BIG: (1..1000 | each { "x" } | str join) }
  assert equal (bench-vars { HOME: /h, TERM: dumb } $caller) ["PATH=/a:/b" "HOME=/h" "TERM=dumb"]
  assert equal (bench-vars { HOME: /h } { PATH: "/a:/b" }) ["PATH=/a:/b" "HOME=/h"]
  assert equal (bench-vars { HOME: /h } {}) ["HOME=/h"]
  let words = clean-words { HOME: /h } { PATH: [/a], LANG: C.UTF-8 } [/bin/looprail version] [py -I drive.py pin "3"]
  assert equal $words [py -I drive.py pin "3" env -i PATH=/a HOME=/h /bin/looprail version] "the pin's Python comes before env -i, and sets nothing the command sees"
}

def "test the runs go on the last CPU allowed, or the one LOOPRAIL_BENCH_CPU names" [] {
  assert equal (last-cpu "0-31") 31
  assert equal (last-cpu "0-3,8-11\n") 11
  assert equal (last-cpu "5") 5
  assert equal (last-cpu "") null
  assert equal (with-env { LOOPRAIL_BENCH_CPU: "3" } { bench-cpu }) 3
  assert equal (with-env { LOOPRAIL_BENCH_CPU: "all" } { bench-cpu }) null
  assert str contains (error-of { with-env { LOOPRAIL_BENCH_CPU: "fast" } { bench-cpu } }) "give a CPU's number, or all"
  assert ((with-env { LOOPRAIL_BENCH_CPU: "" } { bench-cpu }) != null) "by default the runs are pinned"
}

def "test the binaries alternate, each as often first as last" [] {
  assert equal (round-order 2 0) [0 1]
  assert equal (round-order 2 1) [1 0]
  assert equal (round-order 3 1) [2 1 0]
  let rounds = 0..3 | each {|i| round-order 2 $i }
  assert equal ($rounds | each { first }) [0 1 0 1]
  assert equal (round-order 1 1) [0]
}

def "test a value past its tolerance fails, naming metric, baseline, value and tolerance" [] {
  let found = gate [(result-of fast go { instructions: 1060, rss: 100, wall: 9.0 })] $baseline $tolerances {}
  let text = fails $found
  assert equal ($text | length) 1
  assert str contains $text.0 "bench fast (go): instructions is 1060, 6.0% over the baseline 1000"
  assert str contains $text.0 "past the tolerance of 5.0%"
  assert str contains $text.0 "nix/dev/bench/tolerances.toml"
  assert equal (fails (gate [(result-of fast go { instructions: 1049, rss: 114 })] $baseline $tolerances {})) [] "within tolerance passes"
  assert equal (fails (gate [(result-of slow go { instructions: 1190, rss: 100 })] $baseline $tolerances {})) [] "a bench's own tolerance wins"
  let gain = gate [(result-of fast go { instructions: 900, rss: 100 })] $baseline $tolerances {}
  assert equal (fails $gain) []
  assert str contains ($gain | where level == note | get text | str join "\n") "under the baseline"
}

def "test a bench own false leaves its metric ungated" [] {
  let t = $tolerances | upsert bench.fast { default: { rss: false } }
  assert equal (tolerance $t default fast rss) null
  assert equal (fails (gate [(result-of fast go { instructions: 1000, rss: 900 })] $baseline $t {})) []
}

def "test wall time is reported and never gated" [] {
  assert equal (fails (gate [(result-of fast go { instructions: 1000, rss: 100, wall: 100.0 })] $baseline $tolerances {})) []
}

def "test no perf counters is a visible skip, and a failure when counters are required" [] {
  let found = gate [(result-of fast go { instructions: null, rss: 100 })] $baseline $tolerances {}
  assert equal (fails $found) []
  assert str contains ($found | where level == note | get text | str join "\n") "instructions skipped: no perf counters"
  let required = gate [(result-of fast go { instructions: null, rss: 100 })] $baseline $tolerances {} --require-counters
  assert str contains (fails $required).0 "no perf counters"
}

def "test a missing baseline fails, saying how to make one" [] {
  let text = fails (gate [(result-of new go { instructions: 1 })] $baseline $tolerances {})
  assert str contains $text.0 "no baseline for go"
  assert str contains $text.0 "bench baseline --update new"
}

def "test a pending command is not implemented, a broken one fails, and a pending one that runs fails" [] {
  let allow = { pending: { blood: [fast] } }
  let missing = gate [(result-of fast blood {} failed)] $baseline $tolerances $allow
  assert equal (fails $missing) []
  assert str contains ($missing | where level == note | get text | str join "\n") "not implemented"
  assert str contains (fails (gate [(result-of slow blood {} failed)] $baseline $tolerances $allow)).0 "the command failed"
  let runs = gate [(result-of fast blood { instructions: 1000, rss: 100 })] $baseline $tolerances $allow
  assert str contains (fails $runs).0 "still pending for blood"
}

def "test the candidate may not be worse than the reference beyond the cross tolerance" [] {
  let go = result-of fast go { instructions: 1000, rss: 100 }
  let worse = result-of fast blood { instructions: 1000, rss: 130 }
  let text = fails (gate [$go $worse] $baseline $tolerances {})
  assert equal ($text | length) 1
  assert str contains $text.0 "rss is"
  assert str contains $text.0 "1.3x go's"
  assert str contains $text.0 "accept it with a reason"
  let close = result-of fast blood { instructions: 1090, rss: 110 }
  assert equal (fails (gate [$go $close] $baseline $tolerances {})) []
}

def "test an exception accepts a gap up to its max_ratio, with its reason" [] {
  let go = result-of fast go { instructions: 1000, rss: 100 }
  let allow = { exception: [{ impl: blood, bench: fast, metric: rss, max_ratio: 1.5, reason: "the arena is preallocated" }] }
  let ok = gate [$go (result-of fast blood { instructions: 1000, rss: 130 })] $baseline $tolerances $allow
  assert equal (fails $ok) []
  assert str contains ($ok | where level == note | get text | str join "\n") "the arena is preallocated"
  let past = gate [$go (result-of fast blood { instructions: 1000, rss: 160 })] $baseline $tolerances $allow
  assert str contains (fails $past).0 "past the 1.5x"
  let closed = gate [$go (result-of fast blood { instructions: 1000, rss: 100 })] $baseline $tolerances $allow
  assert str contains ($closed | where level == note | get text | str join "\n") "no longer needed"
}

def "test the allowlist names real benchmarks and gives every exception a reason" [] {
  assert equal (allowlist-problems (bench-file $top allowlist.toml) (benches $top | get name)) []
  let bad = { pending: { blood: [nope] }, exception: [{ impl: blood, bench: fast, metric: rss, max_ratio: 2 }] }
  let problems = allowlist-problems $bad [fast]
  assert ($problems | any {|p| $p =~ "names nope, which is no benchmark" })
  assert ($problems | any {|p| $p =~ "has no reason" })
}

def "test go test -bench lines become results with medians" [] {
  let text = [
    "goos: linux"
    "pkg: github.com/SkyG-Org/Looprail/looprail/internal/spec/tmpl"
    "BenchmarkParse-32    	  246952	      5462 ns/op	    8512 B/op	     231 allocs/op"
    "BenchmarkParse-32    	  246952	      5000 ns/op	    8512 B/op	     231 allocs/op"
    "BenchmarkParse-32    	  246952	      6000 ns/op	    8600 B/op	     232 allocs/op"
    "pkg: github.com/SkyG-Org/Looprail/looprail/internal/run/logs"
    "BenchmarkWrite	     613	   2006127 ns/op	  753972 B/op	    5113 allocs/op"
  ] | str join "\n"
  let rs = micro-results $text
  assert equal ($rs | get bench) ["spec/tmpl/Parse" "run/logs/Write"]
  assert equal $rs.0.metrics { allocs_op: 231, bytes_op: 8512, ns_op: 5462.0 }
  assert equal $rs.0.runs 3
}

def "test the report of blood bench becomes results named as Go names them" [] {
  let text = '{"ok":true,"benchmarks":[{"name":"looprail.spec.bench_parse","stats":{"samples":15,"median_ns_per_iter":11596201.0,"allocs_per_iter":176943.0,"heap_bytes_per_iter":53576164.0}},{"name":"looprail.spec.tmpl.bench_parse_when","stats":{"samples":3,"median_ns_per_iter":10.5,"allocs_per_iter":2.4,"heap_bytes_per_iter":96.0}}]}'
  let rs = blood-micro-results $text
  assert equal ($rs | get bench) ["spec/Parse" "spec/tmpl/ParseWhen"]
  assert equal ($rs | get impl | uniq) [blood]
  assert equal $rs.0.metrics { allocs_op: 176943, bytes_op: 53576164, ns_op: 11596201.0 }
  assert equal $rs.1.metrics.allocs_op 2
  assert equal $rs.0.runs 15
}

def "test a new baseline keeps what a result lacks and leaves other binaries alone" [] {
  let about = { commit: abc, cpus: 4, kernel: k, hyperfine: h }
  let b = updated-baseline $baseline [(result-of fast go { instructions: null, rss: 120 })] $about
  assert equal $b.black_box.go.fast { instructions: 1000, rss: 120, wall: 1.0 }
  assert equal $b.black_box.blood $baseline.black_box.blood
  assert equal $b.recorded.black_box.go.commit abc
}

def "test the committed micro-benchmark fixtures are what gen.py writes" [] {
  let dir = ^mktemp -d -t looprail-bench-test.XXXXXX | str trim
  let py = python-tool python3
  ^$py -I ($top | path join $bench_dir gen.py) committed $dir
  let committed = $top | path join $bench_dir fixtures
  let names = ls $committed | get name | path basename | sort
  assert equal (ls $dir | get name | path basename | sort) $names
  for n in $names {
    assert ((open --raw ($dir | path join $n)) == (open --raw ($committed | path join $n))) $"fixtures/($n) differs from gen.py's: run python3 -I ($bench_dir)/gen.py committed ($bench_dir)/fixtures"
  }
  rm --recursive --force $dir
}

def "test a byte count leaves out the folders it ran in and the times" [] {
  let short = path-forms ["/w/size-go" "/w"]
  let long = path-forms ["/a/much/longer/cache/bench/size-blood" "/a/much/longer/cache/bench"]
  let a = '{"dir":"/w/size-go/run","path":"/w/fixtures/big.toml","page":"\/w\/size-go\/run"}'
  let b = '{"dir":"/a/much/longer/cache/bench/size-blood/run","path":"/a/much/longer/cache/bench/fixtures/big.toml","page":"\/a\/much\/longer\/cache\/bench\/size-blood\/run"}'
  assert equal (normalised $a $short) (normalised $b $long)
  assert equal (counted-bytes $a $short) (counted-bytes $b $long)
  assert equal (normalised "at 2026-12-23T18:11:58.4361Z, 2026-12-23T18:11:58.43612Z and 2026-01-01T00:00:00+01:00" []) "at <time>, <time> and <time>"
  assert equal (counted-bytes 0x[ff fe 00] []) 3 "bytes that are not text count as they are"
}

def "test the counter diagnosis tells a strict kernel from a machine with no counter" [] {
  assert str contains (counter-diagnosis 3 { counter: false, error: EACCES }) "perf_event_paranoid is 3; perf_event_open failed with EACCES, so the kernel refuses it at that level"
  let seccomp = { counter: false, error: EPERM, software_counter: false, software_error: EPERM, status: { Seccomp: "2", Seccomp_filters: "3", NoNewPrivs: "1", CapEff: "0000000000000000" }, lockdown: "[none] integrity confidentiality", container: "" }
  let text = counter-diagnosis 2 $seccomp
  assert str contains $text "the level is not the cause: a seccomp filter refuses the call"
  assert str contains $text "seccomp 2 with 3 filters"
  assert str contains $text "a software counter, task-clock, fails with EPERM"
  assert str contains (counter-diagnosis 2 ($seccomp | update status.Seccomp "0")) "no seccomp filter is set: look at an LSM"
  assert str contains (counter-diagnosis 2 { counter: false, error: ENOENT }) "no hardware counter: a VM whose PMU is not passed through"
  assert str contains (counter-diagnosis 2 { counter: true, error: "" }) "gives a counter here"
}

def "test the machine metrics come from the profile, and the rest from the committed baseline" [] {
  let b = {
    black_box: { go: { fast: { out_bytes: 10, rss: 1 } } }
    profiles: { ci: { black_box: { go: { fast: { rss: 200, instructions: 3000 } } } } }
  }
  let mode = machine-mode $top $b ci
  assert equal $mode.against "the ci profile of nix/dev/bench/baseline.json"
  let eff = effective-baseline $b $mode.values [instructions rss]
  assert equal $eff.black_box.go.fast { out_bytes: 10, rss: 200, instructions: 3000 }
  let found = gate [(result-of fast go { rss: 240, out_bytes: 10 })] $eff $tolerances {} --machine [instructions rss] --against $mode.against --hint $mode.hint
  assert str contains (fails $found).0 "rss is 240 B, 20.0% over the baseline 200 B in the ci profile of nix/dev/bench/baseline.json"
  let missing = machine-mode $top $b laptop
  assert str contains $missing.against "does not hold yet"
  let none = effective-baseline $b (machine-mode $top $b laptop).values [instructions rss]
  let text = fails (gate [(result-of fast go { rss: 230 })] $none $tolerances {} --machine [rss] --against $missing.against --hint $missing.hint)
  assert str contains $text.0 "rss has no baseline in the laptop profile"
  assert str contains $text.0 "bench baseline --from <folder> --profile laptop"
}

def "test the values of the base build stand in for the machine metrics" [] {
  let base = base-values [(result-of fast go-merge-base { rss: 100, instructions: 900 })]
  let eff = effective-baseline { black_box: { go: { fast: { out_bytes: 5 } } } } $base [instructions rss]
  assert equal $eff.black_box.go.fast { out_bytes: 5, rss: 100, instructions: 900 }
}

def "test a profile is written from results files, with the median of each metric" [] {
  let dir = ^mktemp -d -t looprail-bench-test.XXXXXX | str trim
  let about = { commit: abc, cpus: 8, kernel: k, hyperfine: h }
  for v in [[100 10] [300 30] [200 20]] {
    let f = $dir | path join $"($v.0)" results.json
    mkdir ($f | path dirname)
    { results: [(result-of fast go { rss: $v.0, out_bytes: $v.1 })], machine: $about } | to json | save $f
  }
  let merged = merged-results [$dir]
  assert equal $merged.files 3
  assert equal $merged.results.0.metrics { rss: 200, out_bytes: 20 }
  let b = updated-baseline { black_box: { go: { fast: { out_bytes: 7 } } } } $merged.results $merged.machine --only [rss] --profile ci
  assert equal $b.profiles.ci.black_box.go.fast { rss: 200 }
  assert equal $b.black_box.go.fast { out_bytes: 7 } "the committed values stay"
  rm --recursive --force $dir
}

def main [] {
  let tests = [
    { name: "the machine metrics come from the profile, and the rest from the committed baseline", run: { test the machine metrics come from the profile, and the rest from the committed baseline } }
    { name: "the values of the base build stand in for the machine metrics", run: { test the values of the base build stand in for the machine metrics } }
    { name: "a profile is written from results files, with the median of each metric", run: { test a profile is written from results files, with the median of each metric } }
    { name: "a bench own false leaves its metric ungated", run: { test a bench own false leaves its metric ungated } }
    { name: "the counter diagnosis tells a strict kernel from a machine with no counter", run: { test the counter diagnosis tells a strict kernel from a machine with no counter } }
    { name: "a byte count leaves out the folders it ran in and the times", run: { test a byte count leaves out the folders it ran in and the times } }
    { name: "--bin pairs and words come apart, in order", run: { test --bin pairs and words come apart, in order } }
    { name: "a word names a benchmark, a group or all", run: { test a word names a benchmark, a group or all } }
    { name: "every group has its check in the registry, and every bench check a group", run: { test every group has its check in the registry, and every bench check a group } }
    { name: "each run of hyperfine is read, and missing counters are null", run: { test each run of hyperfine is read, and missing counters are null } }
    { name: "instructions and peak RSS are the tenth percentile of the runs, the rest their medians", run: { test instructions and peak RSS are the tenth percentile of the runs, the rest their medians } }
    { name: "a benchmark keeps PATH of the caller environment and nothing else", run: { test a benchmark keeps PATH of the caller environment and nothing else } }
    { name: "the runs go on the last CPU allowed, or the one LOOPRAIL_BENCH_CPU names", run: { test the runs go on the last CPU allowed, or the one LOOPRAIL_BENCH_CPU names } }
    { name: "the binaries alternate, each as often first as last", run: { test the binaries alternate, each as often first as last } }
    { name: "a recorded profile is held to the profile tolerances, the merge-base to the default ones", run: { test a recorded profile is held to the profile tolerances, the merge-base to the default ones } }
    { name: "a value past its tolerance fails, naming metric, baseline, value and tolerance", run: { test a value past its tolerance fails, naming metric, baseline, value and tolerance } }
    { name: "wall time is reported and never gated", run: { test wall time is reported and never gated } }
    { name: "no perf counters is a visible skip, and a failure when counters are required", run: { test no perf counters is a visible skip, and a failure when counters are required } }
    { name: "a missing baseline fails, saying how to make one", run: { test a missing baseline fails, saying how to make one } }
    { name: "a pending command is not implemented, a broken one fails, and a pending one that runs fails", run: { test a pending command is not implemented, a broken one fails, and a pending one that runs fails } }
    { name: "the candidate may not be worse than the reference beyond the cross tolerance", run: { test the candidate may not be worse than the reference beyond the cross tolerance } }
    { name: "an exception accepts a gap up to its max_ratio, with its reason", run: { test an exception accepts a gap up to its max_ratio, with its reason } }
    { name: "the allowlist names real benchmarks and gives every exception a reason", run: { test the allowlist names real benchmarks and gives every exception a reason } }
    { name: "go test -bench lines become results with medians", run: { test go test -bench lines become results with medians } }
    { name: "the report of blood bench becomes results named as Go names them", run: { test the report of blood bench becomes results named as Go names them } }
    { name: "a new baseline keeps what a result lacks and leaves other binaries alone", run: { test a new baseline keeps what a result lacks and leaves other binaries alone } }
    { name: "the committed micro-benchmark fixtures are what gen.py writes", run: { test the committed micro-benchmark fixtures are what gen.py writes } }
  ]
  let failed = $tests | each {|t|
    try { do $t.run; print $"ok  ($t.name)"; null } catch {|e| print --stderr $"FAIL ($t.name): ($e.msg)"; $t.name }
  } | compact
  if ($failed | is-not-empty) { exit 1 }
}
