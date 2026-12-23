# Benchmarks of the looprail binaries, and the gates that hold them to a
# baseline and to each other. docs/contributing/benchmarks.md covers them.
#
# The harness drives each binary given as --bin <impl>=<path> through the
# same commands and the same protocol, so it holds nothing of the language a
# binary is written in. Only the default binary, built when no --bin is
# given, and `bench micro`, which runs `go test -bench`, know it is Go.
use shared.nu *
use python-tools.nu [python-tool]

# The files of the suite, below the checkout: they are read from the
# checkout every time, as the packages file is.
export const bench_dir = "nix/dev/bench"

# The metrics a result can hold, with their units and how a report shows
# them. Which of them gate is tolerances.toml's to say.
export const metrics = [
  [name unit about];
  [instructions count "instructions counted in user space, the process and all it starts"]
  [rss bytes "peak resident set of the largest process"]
  [size bytes "the binary's bytes"]
  [out_bytes bytes "the bytes the binary wrote: its stdout, a driver's reads, the web page"]
  [run_bytes bytes "the bytes the run left in its run folder"]
  [wall seconds "wall time, the median"]
  [cpu seconds "user and system time, the median"]
]

# The micro-benchmarks' metrics, per operation.
export const micro_metrics = [allocs_op bytes_op ns_op]

def file-in [top: path, name: string] { $top | path join $bench_dir $name }

# What TOP's bench file NAME holds, parsed. Fails naming the file.
export def bench-file [top: path, name: string] {
  let file = file-in $top $name
  if not ($file | path exists) {
    error make --unspanned { msg: $"($bench_dir)/($name) is missing from ($top)." }
  }
  try { open $file } catch {|e| error make --unspanned { msg: $"($bench_dir)/($name) does not parse: ($e.msg)" } }
}

# Every benchmark of TOP's benches.toml, in file order, each with its name.
export def benches [top: path] {
  bench-file $top benches.toml | get bench | transpose name b | each {|e|
    { name: $e.name, runs: 10, warmup: 1, args: [], cwd: null, stdin: null } | merge $e.b
  }
}

# The groups of BENCHES, in the order they first appear.
export def groups [benches: list] { $benches | get group | uniq }

# The check that runs the benchmarks of GROUP.
export def check-name [group: string] { $"bench-($group)" }

# The micro-benchmarks have a check of their own.
export const micro_check = "bench-micro"

# Every bench check, in order: one per group, then the micro-benchmarks.
export def bench-checks [top: path] {
  groups (benches $top) | each {|g| check-name $g } | append $micro_check
}

# The benchmarks WORDS name, each a benchmark, a group or all, in file order.
# Fails naming each word that names none.
export def select-benches [all: list, words: list<string>] {
  let words = if ($words | is-empty) { [all] } else { $words }
  let known = [all ...($all | get name) ...(groups $all)]
  let unknown = $words | where {|w| $w not-in $known }
  if ($unknown | is-not-empty) {
    error make --unspanned { msg: $"No benchmark or group is named ($unknown | str join ', '). `looprail-dev bench list` lists them." }
  }
  $all | where {|b| "all" in $words or $b.name in $words or $b.group in $words }
}

# ARGS, what follows `bench` and is not one of its declared flags, as the
# words it names and the binaries of each --bin <impl>=<path> or
# --bin=<impl>=<path>, in order. Fails on a --bin with no impl or path, an
# impl given twice and any other flag.
export def parse-args [args: list<string>] {
  mut words = []
  mut bins = []
  mut i = 0
  while $i < ($args | length) {
    let a = $args | get $i
    let value = if $a == "--bin" {
      $i += 1
      $args | get --optional $i
    } else if ($a | str starts-with "--bin=") {
      $a | str substring 6..
    } else if ($a | str starts-with "-") {
      error make --unspanned { msg: $"bench: unknown flag ($a); see looprail-dev bench --help" }
    } else {
      $words ++= [$a]
      null
    }
    if $a == "--bin" or ($a | str starts-with "--bin=") {
      let parts = $value | default "" | parse --regex '^(?<impl>[A-Za-z0-9_-]+)=(?<path>.+)$'
      if ($parts | is-empty) {
        error make --unspanned { msg: $"bench: --bin takes <impl>=<path>, such as go=./looprail, not ($value | default 'nothing')" }
      }
      let bin = $parts.0
      if $bin.impl in ($bins | get --optional impl | default []) {
        error make --unspanned { msg: $"bench: --bin gives ($bin.impl) twice" }
      }
      $bins ++= [{ impl: $bin.impl, path: ($bin.path | path expand) }]
    }
    $i += 1
  }
  { words: $words, bins: $bins }
}

# The binaries LOOPRAIL_BENCH_BINS adds to a bench check's own, each as
# <impl>=<path>, separated by spaces or commas.
export def extra-bins [value] {
  if ($value | is-empty) { return [] }
  let args = $value | split row --regex '[\s,]+' | where {|w| $w != "" } | each {|w| ["--bin" $w] } | flatten
  (parse-args $args).bins
}

# Builds the checkout's looprail into OUT with the release's flags, unstamped.
export def build-go [top: path, out: path] {
  cd ($top | path join looprail)
  let gen = ^go generate ./... | complete
  if $gen.exit_code != 0 { error make --unspanned { msg: $"go generate: ($gen.stderr)" } }
  let built = with-env { CGO_ENABLED: "0" } {
    ^go build -trimpath "-ldflags=-s -w" -o $out (go-packages $top binary) | complete
  }
  if $built.exit_code != 0 { error make --unspanned { msg: $"go build: ($built.stderr)" } }
  $out
}

# A word quoted for hyperfine, which splits a command as a POSIX shell does.
export def sh-quote [s: string] { $"'($s | str replace --all "'" "'\\''")'" }

# ARGS with {fixtures} and {dir} filled in.
export def fill [args: list<string>, fixtures: path, dir: path] {
  $args | each {|a| $a | str replace --all "{fixtures}" $fixtures | str replace --all "{dir}" $dir }
}

# The environment every benchmark runs in: a HOME of its own, telemetry,
# the update check and notifications off, no browser and no CI.
export def bench-env [home: path, tmp: path] {
  {
    HOME: $home
    XDG_CONFIG_HOME: ($home | path join .config)
    XDG_CACHE_HOME: ($home | path join .cache)
    XDG_DATA_HOME: ($home | path join .local share)
    XDG_STATE_HOME: ($home | path join .local state)
    TMPDIR: $tmp
    LOOPRAIL_TELEMETRY: "off"
    LOOPRAIL_UPDATE_CHECK: "off"
    LOOPRAIL_NOTIFY: "off"
    BROWSER: "true"
    NO_COLOR: "1"
    TERM: "dumb"
  }
}

# Runs CMD in ENV, with no CI and none of the caller's LOOPRAIL_ variables,
# such as those of the looprail run a check runs in, reading STDIN, or
# nothing: a command never reads the caller's own stdin, which may stay open.
def --wrapped clean-run [vars: record, --stdin: path = "/dev/null", cmd: string, ...args: string] {
  let drop = $env | columns | where {|k| $k == CI or ($k | str starts-with LOOPRAIL_) }
  hide-env --ignore-errors ...$drop
  with-env $vars { open --raw $stdin | ^$cmd ...$args | complete }
}

# The median of XS, rounded for counts, or null when any is null or XS is empty.
export def median-of [xs: list] {
  if ($xs | is-empty) or ($xs | any {|x| $x == null }) { return null }
  $xs | math median
}

def tail-of [text: string] {
  let t = $text | str trim
  if ($t | str length) > 600 { $"…($t | str substring (-600)..)" } else { $t }
}

# What a byte count leaves out of what a binary wrote, since it depends on
# the machine and not on the binary: each of PREFIXES, the absolute folders
# the benchmark ran in, as it is and with its slashes escaped as JSON in a
# script may write them, and each RFC 3339 time, whose digits of a second
# Go trims when they end in zeros.
export const rfc3339 = '\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})'

# The forms of each of FOLDERS a binary may write, longest first, so a
# folder inside another is replaced before it.
export def path-forms [folders: list<string>] {
  $folders | each {|f| [$f ($f | path expand)] } | flatten | uniq
  | each {|f| [$f ($f | str replace --all "/" '\/')] } | flatten | uniq
  | sort-by --reverse {|f| $f | str length }
}

# TEXT with each of FORMS, what path-forms gives, as <dir>, and each time as <time>.
export def normalised [text: string, forms: list<string>] {
  $forms | reduce --fold $text {|f, t| $t | str replace --all $f "<dir>" }
  | str replace --all --regex $rfc3339 "<time>"
}

# The bytes of DATA once normalised, or as they are when they are not text.
export def counted-bytes [data, forms: list<string>] {
  let raw = $data | into binary
  let text = try { $raw | decode utf-8 } catch { return ($raw | bytes length) }
  normalised $text $forms | into binary | bytes length
}

# The bytes of the files below DIR, each counted as counted-bytes counts
# them, 0 when it is missing.
def dir-bytes [dir: path, forms: list<string>] {
  if not ($dir | path exists) { return 0 }
  ls --all ($dir | path join "**/*" | into glob) | where type == file
  | each {|f| counted-bytes (open --raw $f.name) $forms } | math sum | default 0 | into int
}

# A result: what one benchmark measured of one binary.
def result [b: record, bin: record, status: string, values: record, error: string = ""] {
  {
    bench: $b.name
    group: $b.group
    impl: $bin.impl
    bin: $bin.path
    status: $status
    metrics: ($values.metrics? | default {})
    extra: ($values.extra? | default {})
    runs: ($values.runs? | default 0)
    error: $error
  }
}

# The metrics of hyperfine's JSON export of one command: medians, and null
# instructions when the kernel gave hyperfine no counter.
export def hyperfine-metrics [export: record] {
  let s = $export.results.0
  let summary = $s.summary? | default {}
  let pick = {|key| $summary | get --optional $key | get --optional median }
  let instructions = do $pick instructions
  let runs = $s.exit_codes? | default [] | length
  {
    metrics: {
      instructions: (if $instructions == null { null } else { $instructions | math round | into int })
      rss: (do $pick memory_peak_resident | default 0 | math round | into int)
      wall: (do $pick time_wall_clock | default ($s.median? | default 0))
      cpu: (do $pick time_cpu | default (($s.user? | default 0) + ($s.system? | default 0)))
    }
    runs: (if $runs == 0 { $s.times? | default [] | length } else { $runs })
  }
}

def measure-size [b: record, bin: record] {
  if not ($bin.path | path exists) { return (result $b $bin failed {} $"($bin.path) does not exist") }
  result $b $bin measured { metrics: { size: (ls --long $bin.path | get 0.size | into int) }, runs: 1 }
}

# A folder of its own for B and BIN below WORK, with its HOME, temp and run
# folders, all removed before each run.
def bench-place [work: path, b: record, bin: record] {
  let base = $work | path join $"($b.name)-($bin.impl)"
  {
    base: $base, home: ($base | path join home), tmp: ($base | path join tmp), dir: ($base | path join run), cwd: ($base | path join cwd)
    forms: (path-forms [$base $work])
  }
}

def reset [p: record] {
  rm --recursive --force $p.home $p.tmp $p.dir
  mkdir $p.home $p.tmp $p.cwd
}

# The command that resets P's folders before each hyperfine run.
def reset-command [p: record] {
  let script = 'rm -rf -- "$1" "$2" "$3" && mkdir -p -- "$1" "$2"'
  [sh -c $script sh $p.home $p.tmp $p.dir] | each {|w| sh-quote $w } | str join " "
}

def measure-command [b: record, bin: record, work: path, fixtures: path, runs: int, warmup: int] {
  let p = bench-place $work $b $bin
  mkdir $p.base
  reset $p
  let cwd = if $b.cwd == null { $p.cwd } else { $fixtures | path join $b.cwd }
  let args = fill $b.args $fixtures $p.dir
  let vars = bench-env $p.home $p.tmp
  let stdin = if $b.stdin == null { null } else { $fixtures | path join $b.stdin }
  cd $cwd
  let probe = clean-run $vars --stdin ($stdin | default /dev/null) $bin.path ...$args
  if $probe.exit_code != 0 {
    return (result $b $bin failed {} $"exit status ($probe.exit_code): (tail-of $probe.stderr)")
  }
  let out_bytes = counted-bytes $probe.stdout $p.forms
  let run_bytes = dir-bytes $p.dir $p.forms
  let export = $p.base | path join hyperfine.json
  let command = [$bin.path ...$args] | each {|w| sh-quote $w } | str join " "
  let input = if $stdin == null { [] } else { [--input $stdin] }
  let timed = (clean-run $vars hyperfine -N --style none --runs ($runs | into string) --warmup ($warmup | into string)
    --prepare (reset-command $p) ...$input --export-json $export $command)
  if $timed.exit_code != 0 {
    return (result $b $bin failed {} $"hyperfine: (tail-of ($timed.stdout + $timed.stderr))")
  }
  let m = hyperfine-metrics (open $export)
  let has_dir = $b.args | any {|a| $a =~ '\{dir\}' }
  let extra_metrics = if $has_dir { { out_bytes: $out_bytes, run_bytes: $run_bytes } } else { { out_bytes: $out_bytes } }
  result $b $bin measured { metrics: ($m.metrics | merge $extra_metrics), runs: $m.runs }
}

# The latencies a driver reports beside the common metrics.
const driver_common = [exit instructions rss wall out_bytes]

def measure-driver [top: path, b: record, bin: record, work: path, fixtures: path, runs: int, warmup: int] {
  let p = bench-place $work $b $bin
  mkdir $p.base
  let script = file-in $top drive.py
  let py = python-tool python3
  mut samples = []
  for i in 0..<($runs + $warmup) {
    reset $p
    cd $p.cwd
    let args = fill $b.args $fixtures $p.dir
    let capture = $p.base | path join captured
    let r = clean-run (bench-env $p.home $p.tmp) $py -I $script $b.measure $capture $bin.path ...$args
    if $r.exit_code != 0 {
      return (result $b $bin failed {} (tail-of ($r.stderr + $r.stdout)))
    }
    if $i >= $warmup {
      $samples ++= [($r.stdout | from json | upsert out_bytes (counted-bytes (open --raw $capture) $p.forms))]
    }
  }
  let samples = $samples
  let take = {|k| median-of ($samples | get --optional $k | default []) }
  let instructions = do $take instructions
  let extra = $samples.0 | columns | where {|k| $k not-in $driver_common } | each {|k| { $k: (do $take $k) } } | reduce --fold {} {|it, acc| $acc | merge $it }
  let metrics = {
    instructions: (if $instructions == null { null } else { $instructions | math round | into int })
    rss: (do $take rss | math round | into int)
    wall: (do $take wall)
    out_bytes: (do $take out_bytes | math round | into int)
  }
  result $b $bin measured { metrics: $metrics, extra: $extra, runs: ($samples | length) }
}

# Measures each of BENCHES for each of BINS, the binaries in turn on each
# benchmark, with the fixtures gen.py writes into WORK. RUNS and WARMUP,
# when given, replace each benchmark's own.
export def measure [top: path, benches: list, bins: list, work: path, --runs: int, --warmup: int] {
  let fixtures = $work | path join fixtures
  rm --recursive --force $fixtures
  let py = python-tool python3
  let gen = ^$py -I (file-in $top gen.py) fixtures $fixtures | complete
  if $gen.exit_code != 0 { error make --unspanned { msg: $"gen.py: ($gen.stderr)" } }
  $benches | each {|b|
    $bins | each {|bin|
      let r = $runs | default $b.runs
      let w = $warmup | default $b.warmup
      print --stderr $"bench ($b.name) \(($bin.impl)\): ($b.description)"
      match $b.measure {
        size => (measure-size $b $bin)
        command => (measure-command $b $bin $work $fixtures $r $w)
        _ => (measure-driver $top $b $bin $work $fixtures $r $w)
      }
    }
  } | flatten
}

# The tolerance tolerances.toml gives METRIC of BENCH under SECTION, default
# or cross: the bench's own entry, else the section's, else null, which
# leaves the metric ungated.
export def tolerance [tolerances: record, section: string, bench: string, metric: string] {
  let own = $tolerances | get --optional bench | get --optional $bench | get --optional $section | get --optional $metric
  if $own != null { return $own }
  $tolerances | get --optional $section | get --optional $metric
}

def pct [x: float] { $"($x * 100 | math round --precision 1)%" }

# VALUE of METRIC as a report shows it.
export def show [metric: string, value] {
  if $value == null { return "-" }
  let unit = $metrics | where name == $metric | get --optional unit.0 | default count
  match $unit {
    bytes => ($value | into int | into filesize | into string)
    seconds => $"($value * 1000 | math round --precision 2) ms"
    _ => (if $metric =~ '_op$' { $value | into string } else if $value < 1e6 { $value | into string } else if $value >= 1e9 { $"($value / 1e9 | math round --precision 3) G" } else { $"($value / 1e6 | math round --precision 2) M" })
  }
}

def finding [level: string, r: record, text: string, metric: string = ""] {
  { level: $level, bench: $r.bench, impl: $r.impl, metric: $metric, text: $"bench ($r.bench) \(($r.impl)\): ($text)" }
}

# What the gates find in RESULTS: each finding a record with its level,
# fail or note, and its text, which names the benchmark, the binary, the
# metric, the baseline, the measured value and the tolerance.
#
# BASELINE holds, per impl and bench, the committed values; TOLERANCES and
# ALLOWLIST are tolerances.toml and allowlist.toml. REQUIRE_COUNTERS makes a
# missing instruction count fail rather than note.
export def gate [results: list, baseline: record, tolerances: record, allowlist: record, --require-counters, --section: string = "black_box", --why: string = ""] {
  let pending = $allowlist.pending? | default {}
  let reference = $tolerances.cross?.reference? | default go
  let tol_file = $"($bench_dir)/tolerances.toml"
  let allow_file = $"($bench_dir)/allowlist.toml"
  let base_file = $"($bench_dir)/baseline.json"
  let update = {|r| if $section == micro { "micro" } else { $r.bench } }
  mut found = []
  for r in $results {
    let listed = $r.bench in ($pending | get --optional $r.impl | default [])
    if $r.status != measured {
      if $listed {
        $found ++= [(finding note $r $"not implemented: it is pending in ($allow_file), so it does not fail. ($r.error)")]
      } else {
        $found ++= [(finding fail $r $"the command failed: ($r.error)")]
      }
      continue
    }
    if $listed {
      $found ++= [(finding fail $r $"it runs now, but is still pending for ($r.impl) in ($allow_file): remove it there, so its gates hold.")]
      continue
    }
    let base = $baseline | get --optional $section | get --optional $r.impl | get --optional $r.bench
    if $base == null {
      $found ++= [(finding fail $r $"no baseline for ($r.impl) in ($base_file): run looprail-dev bench baseline --update (do $update $r) --bin ($r.impl)=<path> with this binary, and commit it.")]
      continue
    }
    for m in ($r.metrics | transpose metric value) {
      let tol = tolerance $tolerances default $r.bench $m.metric
      if $tol == null { continue }
      let was = $base | get --optional $m.metric
      if $m.value == null {
        let level = if $require_counters { "fail" } else { "note" }
        $found ++= [(finding $level $r $"($m.metric) skipped: no perf counters. ($why)" $m.metric)]
        continue
      }
      if $was == null {
        $found ++= [(finding fail $r $"($m.metric) has no baseline in ($base_file): run looprail-dev bench baseline --update (do $update $r)." $m.metric)]
        continue
      }
      let limit = $was * (1 + $tol)
      if $was == 0 {
        if $m.value > 0 { $found ++= [(finding fail $r $"($m.metric) is (show $m.metric $m.value), over the baseline 0 in ($base_file)." $m.metric)] }
        continue
      }
      let change = ($m.value - $was) / $was
      if $m.value > $limit {
        $found ++= [(finding fail $r $"($m.metric) is (show $m.metric $m.value), (pct $change) over the baseline (show $m.metric $was) in ($base_file), past the tolerance of (pct $tol) in ($tol_file)." $m.metric)]
      } else if $change < (0 - $tol) {
        $found ++= [(finding note $r $"($m.metric) is (show $m.metric $m.value), (pct (0 - $change)) under the baseline (show $m.metric $was): run looprail-dev bench baseline --update (do $update $r) to hold the gain." $m.metric)]
      }
    }
  }
  $found ++ (cross-gate $results $tolerances $allowlist $reference)
}

# The cross-implementation gate: each binary of RESULTS but REFERENCE, on a
# benchmark both measured, is no worse than REFERENCE beyond the cross
# tolerance of each metric, unless an [[exception]] of ALLOWLIST accepts the
# gap, up to its max_ratio.
export def cross-gate [results: list, tolerances: record, allowlist: record, reference: string] {
  let exceptions = $allowlist.exception? | default []
  let allow_file = $"($bench_dir)/allowlist.toml"
  let tol_file = $"($bench_dir)/tolerances.toml"
  let refs = $results | where impl == $reference and status == measured
  $results | where impl != $reference and status == measured | each {|r|
    let ref = $refs | where bench == $r.bench | get --optional 0
    if $ref == null { return [] }
    $r.metrics | transpose metric value | each {|m|
      let tol = tolerance $tolerances cross $r.bench $m.metric
      let was = $ref.metrics | get --optional $m.metric
      if $tol == null or $m.value == null or $was == null or $was == 0 { return null }
      let ratio = $m.value / $was
      let accepted = $exceptions | where {|e| $e.impl? == $r.impl and $e.bench? == $r.bench and $e.metric? == $m.metric } | get --optional 0
      if $ratio <= (1 + $tol) {
        if $accepted == null { return null }
        return (finding note $r $"($m.metric) is within (pct $tol) of ($reference) now: the exception in ($allow_file) is no longer needed." $m.metric)
      }
      let text = $"($m.metric) is (show $m.metric $m.value), ($ratio | math round --precision 2)x ($reference)'s (show $m.metric $was)"
      if $accepted != null and $ratio <= $accepted.max_ratio {
        finding note $r $"($text), accepted up to ($accepted.max_ratio)x in ($allow_file): ($accepted.reason)" $m.metric
      } else if $accepted != null {
        finding fail $r $"($text), past the ($accepted.max_ratio)x its exception in ($allow_file) accepts." $m.metric
      } else {
        finding fail $r $"($text), past the cross tolerance of (pct $tol) in ($tol_file); close the gap, or accept it with a reason in ($allow_file)." $m.metric
      }
    } | compact
  } | flatten
}

# What is wrong with ALLOWLIST against the benchmark NAMES: a pending entry
# or an exception that names no benchmark, or an exception with no reason
# or no max_ratio.
export def allowlist-problems [allowlist: record, names: list<string>] {
  let file = $"($bench_dir)/allowlist.toml"
  let pending = $allowlist.pending? | default {} | transpose impl list | each {|p|
    $p.list | where {|n| $n not-in $names } | each {|n| $"($file): pending.($p.impl) names ($n), which is no benchmark" }
  } | flatten
  let exceptions = $allowlist.exception? | default [] | enumerate | each {|e|
    let x = $e.item
    [
      (if ($x.bench? | default "") not-in $names { $"($file): exception ($e.index) names the benchmark ($x.bench? | default 'none'), which does not exist" })
      (if ($x.impl? | is-empty) or ($x.metric? | is-empty) { $"($file): exception ($e.index) needs an impl and a metric" })
      (if ($x.reason? | default "" | str trim | is-empty) { $"($file): exception ($e.index) has no reason: an accepted gap is a reviewed decision, so say why" })
      (if ($x.max_ratio? | describe) not-in [float int] { $"($file): exception ($e.index) has no max_ratio" })
    ] | compact
  } | flatten
  $pending ++ $exceptions
}

# The machine a run measured on, for its report.
# Why the kernel gives no instruction counter, from the paranoid level and
# the error perf_event_open gave, PROBE's {counter, error}.
export def counter-diagnosis [paranoid, probe: record] {
  let level = $"perf_event_paranoid is ($paranoid | default 'unreadable')"
  if $probe.counter { return $"($level), and perf_event_open gives a counter here." }
  let cause = match $probe.error {
    "EACCES" | "EPERM" => "the kernel refuses it: set kernel.perf_event_paranoid to 2 or less"
    "ENOENT" | "EOPNOTSUPP" | "ENODEV" | "ENOSYS" => "the machine has no hardware counter: a VM whose PMU is not passed through, or a CPU the kernel has no PMU driver for"
    _ => "see the perf_event_open man page"
  }
  $"($level); perf_event_open failed with ($probe.error), so ($cause)."
}

# Whether perf_event_open gives an instruction counter here, through drive.py.
def counter-probe [top: path] {
  let r = ^(python-tool python3) -I (file-in $top drive.py) counters | complete
  if $r.exit_code != 0 { return { counter: false, error: $"drive.py counters: ($r.stderr | str trim)" } }
  $r.stdout | from json
}

export def machine [] {
  let cpus = sys cpu | length
  let load = try { open --raw /proc/loadavg | split row " " | first | into float } catch { null }
  let paranoid = try { open --raw /proc/sys/kernel/perf_event_paranoid | str trim | into int } catch { null }
  let hyperfine = try { ^hyperfine --version | str trim } catch { "missing" }
  let commit = try { ^git rev-parse --short HEAD | str trim } catch { "" }
  { cpus: $cpus, load: $load, paranoid: $paranoid, kernel: (sys host | get kernel_version? | default ""), hyperfine: $hyperfine, commit: $commit }
}

# The report of RESULTS and FINDINGS, as Markdown lines.
export def report [results: list, findings: list, baseline: record, about: record, --section: string = "black_box"] {
  let shown = [instructions rss size out_bytes run_bytes wall cpu allocs_op bytes_op ns_op]
  let used = $shown | where {|m| $results | any {|r| ($r.metrics | get --optional $m) != null } }
  let head = $"| bench | impl | status | ($used | str join ' | ') |"
  let rule = $"|---|---|---|($used | each { '---:' } | str join '|')|"
  let rows = $results | each {|r|
    let base = $baseline | get --optional $section | get --optional $r.impl | get --optional $r.bench | default {}
    let fails = $findings | where bench == $r.bench and impl == $r.impl and level == fail
    let status = if $r.status != measured {
      if ($fails | is-empty) { "not implemented" } else { "FAILED" }
    } else if ($fails | is-empty) { "ok" } else { "FAIL" }
    let cells = $used | each {|m|
      let v = $r.metrics | get --optional $m
      let was = $base | get --optional $m
      if $v == null { "-" } else if $was == null or $was == 0 { show $m $v } else {
        let d = ($v - $was) / $was * 100 | math round --precision 1
        $"(show $m $v) \(($d | if $in >= 0 { $'+($in)' } else { $in | into string })%\)"
      }
    }
    $"| ($r.bench) | ($r.impl) | ($status) | ($cells | str join ' | ') |"
  }
  let load = if $about.load != null and $about.load > ($about.cpus / 2) {
    [$"Load average ($about.load) is above half of the ($about.cpus) CPUs: wall and CPU times are unreliable here. The gates use instruction counts, peak RSS and bytes, which load barely moves."]
  } else { [] }
  let lines = $findings | each {|f| $"- **($f.level)** ($f.text)" }
  [
    $"Measured on ($about.cpus) CPUs, load ($about.load), perf_event_paranoid ($about.paranoid), ($about.hyperfine), commit ($about.commit). The deltas are against ($bench_dir)/baseline.json."
    ...$load
    ""
    $head
    $rule
    ...$rows
    ...(if ($lines | is-empty) { [] } else { ["" ...$lines] })
  ]
}

# Writes RUN, {results, findings, machine}, into OUT: results.json and
# report.md.
export def write-out [out: path, run: record, lines: list<string>] {
  mkdir $out
  $run | to json | save --force ($out | path join results.json)
  $lines | str join "\n" | $"($in)\n" | save --force ($out | path join report.md)
}

# The gate's inputs from TOP: the baseline, the tolerances and the allowlist.
export def gate-inputs [top: path] {
  {
    baseline: (bench-file $top baseline.json)
    tolerances: (bench-file $top tolerances.toml)
    allowlist: (bench-file $top allowlist.toml)
  }
}

# Whether a missing instruction count fails: LOOPRAIL_BENCH_REQUIRE_COUNTERS
# set to 1, true, yes or on, as CI sets it.
export def require-counters [] {
  ($env.LOOPRAIL_BENCH_REQUIRE_COUNTERS? | default "" | str lowercase) in ["1" "true" "yes" "on"]
}

# Measures and gates the benchmarks WORDS name for BINS, prints the report on
# stderr, and returns {results, findings, machine, lines}.
export def bench-run [top: path, words: list<string>, bins: list, --runs: int, --warmup: int, --out: path] {
  let all = benches $top
  let chosen = select-benches $all $words
  let inputs = gate-inputs $top
  let problems = allowlist-problems $inputs.allowlist ($all | get name)
  if ($problems | is-not-empty) { error make --unspanned { msg: ($problems | str join "\n") } }
  let work = scratch-dir $top | path join bench
  mkdir $work
  let results = measure $top $chosen $bins $work --runs=$runs --warmup=$warmup
  let about = machine
  let why = counter-diagnosis $about.paranoid (counter-probe $top)
  let findings = gate $results $inputs.baseline $inputs.tolerances $inputs.allowlist --require-counters=(require-counters) --why $why
  let lines = report $results $findings $inputs.baseline $about
  print --stderr ($lines | str join "\n")
  let run = { results: $results, findings: $findings, machine: $about }
  if $out != null { write-out $out $run $lines }
  $run | merge { lines: $lines }
}

# The binaries a bench check measures: the checkout's own looprail, built
# into TMP, and those LOOPRAIL_BENCH_BINS adds.
export def check-bins [top: path, tmp: path] {
  let go = build-go $top ($tmp | path join looprail)
  [{ impl: go, path: $go }] ++ (extra-bins $env.LOOPRAIL_BENCH_BINS?)
}

# The bench check of GROUP, for check.nu's registry: C is the check's
# record. Writes the report to LOOPRAIL_BENCH_OUT when it is set, and fails
# with every failed gate's line.
export def bench-check [c: record, group: string] {
  let tmp = $c.log | path dirname
  let out = $env.LOOPRAIL_BENCH_OUT? | default null | if $in == null { null } else { $in | path join (check-name $group) }
  let run = if $group == micro {
    micro-run $c.root --out $out
  } else {
    bench-run $c.root [$group] (check-bins $c.root $tmp) --out $out
  }
  $"($run.lines | str join "\n")\n" | save --raw --append $c.log
  let fails = $run.findings | where level == fail
  if ($fails | is-not-empty) {
    error make --unspanned { msg: ($fails | get text | str join "\n") }
  }
}

# The Go micro-benchmarks' packages, from the packages file.
def micro-packages [top: path] { go-packages $top bench_micro }

# go test -bench's lines as results: one per benchmark, by its package's
# folder below looprail/internal/ and its name without the CPU suffix, with
# the medians of its repetitions.
export def micro-results [text: string] {
  mut pkg = ""
  mut rows = []
  for l in ($text | lines) {
    let p = $l | parse --regex '^pkg: \S+/looprail/(?:internal/)?(?<p>\S+)$'
    if ($p | is-not-empty) { $pkg = $p.0.p; continue }
    let m = $l | parse --regex '^Benchmark(?<name>\S+?)(?:-\d+)?\s+\d+\s+(?<ns>[\d.]+) ns/op(?:\s+(?<b>\d+) B/op\s+(?<a>\d+) allocs/op)?'
    if ($m | is-empty) { continue }
    let x = $m.0
    $rows ++= [{ bench: $"($pkg)/($x.name)", ns: ($x.ns | into float), b: ($x.b | default "" | if $in == "" { null } else { $in | into int }), a: ($x.a | default "" | if $in == "" { null } else { $in | into int }) }]
  }
  $rows | group-by bench | transpose bench rs | each {|g|
    {
      bench: $g.bench
      group: micro
      impl: go
      bin: "go test"
      status: measured
      metrics: { allocs_op: (median-of $g.rs.a), bytes_op: (median-of $g.rs.b), ns_op: (median-of $g.rs.ns) }
      extra: {}
      runs: ($g.rs | length)
      error: ""
    }
  }
}

# Runs the Go micro-benchmarks COUNT times, gates allocs/op and B/op against
# the baseline and prints the report on stderr.
export def micro-run [top: path, --count: int = 5, --bench: string = ".", --out: path] {
  cd ($top | path join looprail)
  let gen = ^go generate ./... | complete
  if $gen.exit_code != 0 { error make --unspanned { msg: $"go generate: ($gen.stderr)" } }
  let run = ^go test -run '^$' -bench $bench -benchmem -count $count ...(micro-packages $top) | complete
  if $run.exit_code != 0 { error make --unspanned { msg: $"go test -bench: (tail-of ($run.stdout + $run.stderr))" } }
  let results = micro-results $run.stdout
  let inputs = gate-inputs $top
  let own = $inputs.tolerances.micro_bench? | default {} | transpose name t | reduce --fold {} {|e, acc| $acc | insert $e.name { default: $e.t } }
  let tolerances = { default: ($inputs.tolerances.micro? | default {}), bench: $own, cross: {} }
  let findings = gate $results $inputs.baseline $tolerances {} --section micro
  let about = machine
  let lines = report $results $findings $inputs.baseline $about --section micro
  print --stderr ($lines | str join "\n")
  let r = { results: $results, findings: $findings, machine: $about }
  if $out != null { write-out $out $r $lines }
  $r | merge { lines: $lines }
}

# BASELINE with the measured values of RESULTS put in SECTION, by impl and
# bench. A value a result lacks, such as an instruction count on a machine
# with no counters, keeps the one it had.
export def updated-baseline [baseline: record, results: list, about: record, section: string = "black_box"] {
  mut b = $baseline
  for r in ($results | where status == measured) {
    let path = [$section $r.impl $r.bench]
    let old = $b | get --optional ($path | into cell-path) | default {}
    let new = $r.metrics | transpose k v | where v != null | reduce --fold $old {|e, acc| $acc | upsert $e.k $e.v }
    $b = ($b | upsert ($path | into cell-path) $new)
  }
  let impls = $results | where status == measured | get impl | uniq
  for impl in $impls {
    $b = ($b | upsert ([recorded $section $impl] | into cell-path) { commit: $about.commit, cpus: $about.cpus, kernel: $about.kernel, hyperfine: $about.hyperfine })
  }
  $b
}

def common-bins [top: path, bins: list] {
  if ($bins | is-not-empty) { return $bins }
  let tmp = scratch-dir $top | path join bench-bin
  mkdir $tmp
  print --stderr "No --bin given: building the checkout's looprail."
  [{ impl: go, path: (build-go $top ($tmp | path join looprail)) }]
}

# Run benchmarks of the looprail binaries and gate them.
#
# Each word names a benchmark, a group or all (the default); `bench list`
# lists them. --bin <impl>=<path>, which may be given more than once, names
# a binary to measure, such as --bin go=./looprail --bin blood=./looprail-blood;
# with none it builds the checkout's Go binary as go. Each binary is gated
# against its baseline in nix/dev/bench/baseline.json, and each but the
# reference against the reference. Exits 1 when a gate fails.
export def --wrapped "main bench" [
  --runs: int # measured runs of each benchmark, in place of its own
  --warmup: int # unmeasured runs before them
  --out: path # write results.json and report.md into this folder
  --json # print the results and findings as JSON on stdout
  ...args: string # benchmarks or groups, and --bin <impl>=<path>
] {
  let parsed = parse-args $args
  let top = root
  let run = bench-run $top $parsed.words (common-bins $top $parsed.bins) --runs=$runs --warmup=$warmup --out=$out
  if $json { print ($run | reject lines | to json) }
  if ($run.findings | where level == fail | is-not-empty) { exit 1 }
}

# List the benchmarks, their groups and the checks that run them, as JSON.
export def "main bench list" [] {
  let top = root
  let all = benches $top
  {
    benches: ($all | select name group measure description)
    groups: (groups $all)
    checks: (bench-checks $top)
  } | to json
}

# Run the Go micro-benchmarks and gate their allocs/op and B/op.
#
# Runs go test -bench over the packages bench_micro names in
# nix/dev/go-packages.toml, COUNT times, and gates the medians against
# nix/dev/bench/baseline.json. ns/op is reported, never gated.
export def "main bench micro" [
  --count: int = 5 # repetitions of each benchmark
  --bench: string = "." # the -bench pattern
  --out: path # write results.json and report.md into this folder
  --json # print the results and findings as JSON on stdout
] {
  let run = micro-run (root) --count $count --bench $bench --out=$out
  if $json { print ($run | reject lines | to json) }
  if ($run.findings | where level == fail | is-not-empty) { exit 1 }
}

# Compare two results files, as Markdown: each metric of the second as a ratio of the first's.
#
# Each file is the results.json of --out, or what --json prints. A
# benchmark is matched by its name and impl, or by its name alone when the
# two files measured one impl each.
export def "main bench compare" [
  a: path # the results to compare against
  b: path # the results to compare
] {
  let ra = open $a | get results | where status == measured
  let rb = open $b | get results | where status == measured
  let by_name = ($ra | get impl | uniq | length) == 1 and ($rb | get impl | uniq | length) == 1
  let lines = $rb | each {|r|
    let o = $ra | where {|x| $x.bench == $r.bench and ($by_name or $x.impl == $r.impl) } | get --optional 0
    if $o == null { return null }
    let cells = $r.metrics | transpose m v | where {|e| $e.v != null and ($o.metrics | get --optional $e.m) not-in [null 0] } | each {|e|
      $"($e.m) ($e.v / ($o.metrics | get $e.m) | math round --precision 3)x"
    }
    $"| ($r.bench) | ($o.impl) → ($r.impl) | ($cells | str join ', ') |"
  } | compact
  ["| bench | impls | ratios |" "|---|---|---|" ...$lines] | str join "\n"
}

# Measure the benchmarks and write them into nix/dev/bench/baseline.json.
#
# Takes the words and --bin flags `bench` takes, and `micro` for the Go
# micro-benchmarks. Only the measured binaries' entries change. Without
# --update it prints the baseline. Commit the file it writes: a new baseline
# is a reviewed decision.
export def --wrapped "main bench baseline" [
  --update # measure and rewrite the baseline
  --runs: int # measured runs of each benchmark, in place of its own
  --count: int = 5 # repetitions of each micro-benchmark
  ...args: string # benchmarks, groups or micro, and --bin <impl>=<path>
] {
  let top = root
  let file = file-in $top baseline.json
  if not $update { return (open --raw $file) }
  let parsed = parse-args $args
  let micro = "micro" in $parsed.words
  let words = $parsed.words | where {|w| $w != micro }
  mut baseline = bench-file $top baseline.json
  if not $micro or ($words | is-not-empty) {
    let run = bench-run $top $words (common-bins $top $parsed.bins) --runs=$runs
    $baseline = (updated-baseline $baseline $run.results $run.machine)
  }
  if $micro {
    let run = micro-run $top --count $count
    $baseline = (updated-baseline $baseline $run.results $run.machine micro)
  }
  $baseline | to json | $"($in)\n" | save --force $file
  print --stderr $"Wrote ($bench_dir)/baseline.json; review the diff and commit it."
}

# Measure each benchmark REPEAT times and print how much each metric moves.
#
# For each benchmark, binary and metric it prints the min, median and max
# of the REPEAT medians and their spread, (max - min) / median, from which
# tolerances.toml's margins are set. Takes the words and --bin flags `bench` takes.
export def --wrapped "main bench noise" [
  --repeat: int = 10 # how many times to measure each benchmark
  --runs: int # measured runs of each benchmark, in place of its own
  --json # print the table as JSON
  ...args: string # benchmarks or groups, and --bin <impl>=<path>
] {
  let parsed = parse-args $args
  let top = root
  let bins = common-bins $top $parsed.bins
  let chosen = select-benches (benches $top) $parsed.words
  let work = scratch-dir $top | path join bench
  let rounds = 1..$repeat | each {|i|
    print --stderr $"noise: round ($i) of ($repeat)"
    measure $top $chosen $bins $work --runs=$runs
  } | flatten
  let table = $rounds | where status == measured | group-by {|r| $"($r.bench) ($r.impl)" } | transpose key rs | each {|g|
    $g.rs.0.metrics | columns | each {|m|
      let vs = $g.rs | get metrics | get $m | compact
      if ($vs | is-empty) { return null }
      let mid = $vs | math median
      {
        bench: $g.rs.0.bench, impl: $g.rs.0.impl, metric: $m, n: ($vs | length)
        min: ($vs | math min), median: $mid, max: ($vs | math max)
        spread: (if $mid == 0 { 0 } else { ($vs | math max) - ($vs | math min) | $in / $mid })
      }
    } | compact
  } | flatten
  if $json { return ($table | to json) }
  $table | each {|r| $r | update spread { pct $r.spread } | update min { show $r.metric $r.min } | update median { show $r.metric $r.median } | update max { show $r.metric $r.max } } | table --expand
}
