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

# Builds the checkout's looprail into OUT with the release's flags, unstamped:
# with no VCS stamp either, as Nix builds the release, so the checkout's
# binary and the merge-base's, built from an archive of it below the scratch
# folder, hold the same build information, and a repository that happens to
# hold the scratch folder does not fail the build.
export def build-go [top: path, out: path] {
  cd ($top | path join looprail)
  let gen = ^go generate ./... | complete
  if $gen.exit_code != 0 { error make --unspanned { msg: $"go generate: ($gen.stderr)" } }
  let built = with-env { CGO_ENABLED: "0" } {
    ^go build -trimpath -buildvcs=false "-ldflags=-s -w" -o $out (go-packages $top binary) | complete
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

# The caller's variables a benchmark keeps: the PATH it finds sh and the
# tools on. Every other one is dropped, such as CI, the LOOPRAIL_ variables
# of the looprail run a check runs in, and the rest of a Nix shell's.
#
# looprail hands its environment to each step it runs, and its instruction
# count grows with it: run-chain's more than doubles, from 0.65 G to 1.49 G,
# in the 85 kB environment of `nix develop`. Another shell, terminal or
# machine then moves the count, which the merge-base build, run beside it,
# would follow, but a recorded profile would not.
export const kept_vars = [PATH]

# The environment a benchmark's command gets: VARS, and what kept_vars
# keeps of CALLER, the caller's environment, as NAME=value words for env -i.
export def bench-vars [vars: record, caller: record] {
  let kept = $kept_vars | where {|k| $k in $caller } | each {|k|
    let v = $caller | get $k
    $"($k)=(if ($v | describe) =~ '^list' { $v | str join (char esep) } else { $v })"
  }
  $kept ++ ($vars | transpose k v | each {|e| $"($e.k)=($e.v)" })
}

# The words that run ARGV in VARS and what kept_vars keeps alone, after
# PIN, what pin-prefix gives. The pin goes first, so its Python sets nothing
# in the command's environment: Python adds LC_CTYPE=C.UTF-8 to its own
# under the C locale, and Nix's wrapper PYTHONNOUSERSITE, and a step's sh
# under LC_CTYPE=C.UTF-8 doubled run-chain's count.
export def clean-words [vars: record, caller: record, argv: list<string>, pin: list<string> = []] {
  [...$pin env -i ...(bench-vars $vars $caller) ...$argv]
}

# Runs ARGV as clean-words says, reading STDIN, or nothing: a command never
# reads the caller's own stdin, which may stay open.
def clean-argv [vars: record, argv: list<string>, --stdin: path = "/dev/null", --pin: list<string> = []] {
  let words = clean-words $vars $env $argv $pin
  open --raw $stdin | ^($words | first) ...($words | skip 1) | complete
}

# The median of XS, rounded for counts, or null when any is null or XS is empty.
export def median-of [xs: list] {
  if ($xs | is-empty) or ($xs | any {|x| $x == null }) { return null }
  $xs | math median
}

# The Q quantile of XS, 0 its least and 1 its greatest: the run at the
# place Q gives among them sorted, or the one just above it, never one
# between two. null when any is null or XS is empty.
export def quantile-of [xs: list, q: float] {
  if ($xs | is-empty) or ($xs | any {|x| $x == null }) { return null }
  let s = $xs | sort
  $s | get ((($s | length) - 1) * $q | math ceil | into int)
}

# Which of its runs a benchmark's instruction count and peak RSS are: their
# tenth percentile, the second lowest of ten runs, the third of twenty.
# Both rise with what delays a run. Another process that stretches a
# garbage collection's marking sends the program's writes through the write
# barrier for longer, and lets the heap grow further before it ends. The
# low runs are those the machine disturbed least. The lowest alone is not
# used: on every CPU, `version` now and then runs a third fewer
# instructions, when it exits before a collection's workers start.
export const low_metrics = [instructions rss]
export const low_quantile = 0.1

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

# The runs of hyperfine's JSON export of one command, each {instructions,
# rss, wall, cpu}, with null instructions when the kernel gave hyperfine no
# counter.
export def hyperfine-samples [export: record] {
  let s = $export.results.0
  $s.measurements? | default [] | each {|m|
    let pick = {|key| $m | get --optional $key | get --optional value }
    let instructions = do $pick instructions
    {
      instructions: (if $instructions == null { null } else { $instructions | math round | into int })
      rss: (do $pick memory_peak_resident | default 0 | math round | into int)
      wall: (do $pick time_wall_clock | default 0)
      cpu: (do $pick time_cpu | default 0)
    }
  }
}

# The metrics of a benchmark's SAMPLES, its measured runs of one binary:
# the low_quantile of the low_metrics and the medians of the rest. KEYS are
# the metrics to give.
export def summarise [samples: list, keys: list<string>] {
  $keys | reduce --fold {} {|k, acc|
    let xs = $samples | get --optional $k | default []
    let v = if $k in $low_metrics { quantile-of $xs $low_quantile } else { median-of $xs }
    let v = if $v == null { null } else if $k in [instructions rss out_bytes] { $v | math round | into int } else { $v }
    $acc | insert $k $v
  }
}

def measure-size [b: record, bin: record] {
  if not ($bin.path | path exists) { return (result $b $bin failed {} $"($bin.path) does not exist") }
  result $b $bin measured { metrics: { size: (ls --long $bin.path | get 0.size | into int) }, runs: 1 }
}

# A folder of its own for B and the binary at INDEX of those measured below
# WORK, with its HOME, temp and run folders, all removed before each run.
# It is named by the index, not the binary, so every binary's folders are as
# long, and so are the paths it reads and writes.
def bench-place [work: path, b: record, index: int] {
  let base = $work | path join $"($b.name)-($index)"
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

# The highest CPU of LIST, a CPU list as /proc/<pid>/status gives
# Cpus_allowed_list, such as 0-3,8-11; null when it names none.
export def last-cpu [list: string] {
  let cpus = $list | str trim | split row "," | where {|r| $r != "" } | each {|r| $r | split row "-" | last | into int }
  if ($cpus | is-empty) { null } else { $cpus | math max }
}

# The CPU every benchmark runs on, all it starts with it: LOOPRAIL_BENCH_CPU,
# a CPU's number, or all to leave them on every CPU; by default the last CPU
# this process may run on. null leaves them unpinned.
#
# On one CPU a Go binary's runtime neither spins on a lock whose holder
# another CPU runs nor runs its collector and scheduler threads beside the
# program, which is what made the instruction counts follow the machine's
# load. docs/contributing/benchmarks.md gives the evidence.
export def bench-cpu [] {
  let set = $env.LOOPRAIL_BENCH_CPU? | default "" | str trim
  if $set == "all" { return null }
  if $set != "" {
    return (try { $set | into int } catch { error make --unspanned { msg: $"LOOPRAIL_BENCH_CPU is ($set): give a CPU's number, or all" } })
  }
  let allowed = try { open --raw /proc/self/status | lines | where {|l| $l starts-with "Cpus_allowed_list:" } | first | split row ":" | last } catch { "" }
  last-cpu $allowed
}

# The words that run a command on CPU, through drive.py pin; none when CPU
# is null.
export def pin-prefix [top: path, cpu] {
  if $cpu == null { return [] }
  [(python-tool python3) -I (file-in $top drive.py) pin ($cpu | into string)]
}

# How a command benchmark B runs the binary BIN, the INDEX-th measured: its
# folders, environment and command, and the bytes of a first run, which
# hyperfine does not see; or the error that run ended in. PIN is what
# pin-prefix gives, which every run goes through.
def command-setup [b: record, bin: record, index: int, work: path, fixtures: path, pin: list<string>] {
  let p = bench-place $work $b $index
  mkdir $p.base
  reset $p
  let cwd = if $b.cwd == null { $p.cwd } else { $fixtures | path join $b.cwd }
  let args = fill $b.args $fixtures $p.dir
  let vars = bench-env $p.home $p.tmp
  let stdin = if $b.stdin == null { null } else { $fixtures | path join $b.stdin }
  cd $cwd
  let probe = clean-argv $vars --stdin ($stdin | default /dev/null) --pin $pin [$bin.path ...$args]
  if $probe.exit_code != 0 {
    return { error: $"exit status ($probe.exit_code): (tail-of $probe.stderr)" }
  }
  let out_bytes = counted-bytes $probe.stdout $p.forms
  let has_dir = $b.args | any {|a| $a =~ '\{dir\}' }
  let bytes = if $has_dir { { out_bytes: $out_bytes, run_bytes: (dir-bytes $p.dir $p.forms) } } else { { out_bytes: $out_bytes } }
  {
    error: "", p: $p, cwd: $cwd, vars: $vars, bytes: $bytes, pin: $pin
    command: ([$bin.path ...$args] | each {|w| sh-quote $w } | str join " ")
    input: (if $stdin == null { [] } else { [--input $stdin] })
  }
}

# One run of the command S sets up, through hyperfine: {error, sample}.
def command-sample [s: record] {
  cd $s.cwd
  let export = $s.p.base | path join hyperfine.json
  let timed = (clean-argv $s.vars --pin $s.pin [hyperfine -N --style none --runs 1 --warmup 0
    --prepare (reset-command $s.p) ...$s.input --export-json $export $s.command])
  if $timed.exit_code != 0 {
    return { error: $"hyperfine: (tail-of ($timed.stdout + $timed.stderr))" }
  }
  { error: "", sample: (hyperfine-samples (open $export) | first) }
}

# The latencies a driver reports beside the common metrics.
const driver_common = [exit instructions rss wall out_bytes]

def driver-setup [top: path, b: record, bin: record, index: int, work: path, fixtures: path, pin: list<string>] {
  let p = bench-place $work $b $index
  mkdir $p.base
  let drive = [(python-tool python3) -I (file-in $top drive.py) $b.measure]
  { error: "", p: $p, bin: $bin.path, drive: $drive, pin: $pin, args: (fill $b.args $fixtures $p.dir) }
}

# One session of the driver S sets up: {error, sample}.
def driver-sample [s: record] {
  reset $s.p
  cd $s.p.cwd
  let capture = $s.p.base | path join captured
  let r = clean-argv (bench-env $s.p.home $s.p.tmp) --pin $s.pin [...$s.drive $capture $s.bin ...$s.args]
  if $r.exit_code != 0 { return { error: (tail-of ($r.stderr + $r.stdout)) } }
  { error: "", sample: ($r.stdout | from json | upsert out_bytes (counted-bytes (open --raw $capture) $s.p.forms)) }
}

# The order the binaries 0..<N take in round I: forwards, then backwards, so
# that over two rounds each binary runs as often first as last, and none
# meets a change in the machine's load more than the others do.
export def round-order [n: int, i: int] {
  let order = 0..<$n | each {|k| $k }
  if ($i mod 2) == 0 { $order } else { $order | reverse }
}

# Measures B for each of BINS, alternating them: in each of WARMUP + RUNS
# rounds every binary runs once, in round-order, so a binary and the one it
# is gated against see the same machine. A binary whose run fails is not
# run again, and its result says why. Each run is on CPU, unless it is null.
def measure-bench [top: path, b: record, bins: list, work: path, fixtures: path, runs: int, warmup: int, cpu] {
  let command = $b.measure == command
  let pin = pin-prefix $top $cpu
  let setups = $bins | enumerate | each {|e|
    print --stderr $"bench ($b.name) \(($e.item.impl)\): ($b.description)"
    if $command { command-setup $b $e.item $e.index $work $fixtures $pin } else { driver-setup $top $b $e.item $e.index $work $fixtures $pin }
  }
  let n = $bins | length
  mut errors = $setups | get error
  mut samples = $bins | each { [] }
  for i in 0..<($warmup + $runs) {
    for k in (round-order $n $i) {
      if ($errors | get $k) != "" { continue }
      let s = $setups | get $k
      let got = if $command { command-sample $s } else { driver-sample $s }
      if $got.error != "" {
        $errors = ($errors | update $k $got.error)
      } else if $i >= $warmup {
        $samples = ($samples | update $k (($samples | get $k) ++ [$got.sample]))
      }
    }
  }
  let errors = $errors
  let samples = $samples
  $bins | enumerate | each {|e|
    let k = $e.index
    let err = $errors | get $k
    if $err != "" { return (result $b $e.item failed {} $err) }
    let got = $samples | get $k
    if $command {
      let metrics = summarise $got [instructions rss wall cpu] | merge ($setups | get $k | get bytes)
      result $b $e.item measured { metrics: $metrics, runs: ($got | length) }
    } else {
      let extra_keys = $got.0 | columns | where {|c| $c not-in $driver_common }
      let extra = $extra_keys | reduce --fold {} {|c, acc| $acc | insert $c (median-of ($got | get $c)) }
      result $b $e.item measured { metrics: (summarise $got [instructions rss wall out_bytes]), extra: $extra, runs: ($got | length) }
    }
  }
}

# Measures each of BENCHES for each of BINS, the binaries alternating run by
# run on each benchmark, with the fixtures gen.py writes into WORK, each run
# on CPU, as bench-cpu gives it. RUNS and WARMUP, when given, replace each
# benchmark's own.
export def measure [top: path, benches: list, bins: list, work: path, --runs: int, --warmup: int, --cpu: int] {
  let fixtures = $work | path join fixtures
  rm --recursive --force $fixtures
  let py = python-tool python3
  let gen = ^$py -I (file-in $top gen.py) fixtures $fixtures | complete
  if $gen.exit_code != 0 { error make --unspanned { msg: $"gen.py: ($gen.stderr)" } }
  $benches | each {|b|
    let r = $runs | default $b.runs
    let w = $warmup | default $b.warmup
    if $b.measure == size {
      $bins | each {|bin| measure-size $b $bin }
    } else {
      measure-bench $top $b $bins $work $fixtures $r $w $cpu
    }
  } | flatten
}

# The tolerance tolerances.toml gives METRIC of BENCH under SECTION, default
# or cross: the bench's own entry, else the section's, else null, which
# leaves the metric ungated. A bench's own entry of false ungates it.
export def tolerance [tolerances: record, section: string, bench: string, metric: string] {
  let own = $tolerances | get --optional bench | get --optional $bench | get --optional $section | get --optional $metric
  if $own == false { return null }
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
#
# MACHINE names the metrics whose baseline depends on the machine, which
# BASELINE holds from AGAINST, such as a profile or the merge-base build,
# and HINT says how to get one that is missing.
export def gate [results: list, baseline: record, tolerances: record, allowlist: record, --require-counters, --section: string = "black_box", --why: string = "", --machine: list<string> = [], --against: string = "", --hint: string = ""] {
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
      let src = if $m.metric in $machine { $against } else { $base_file }
      if $m.value == null {
        let level = if $require_counters { "fail" } else { "note" }
        $found ++= [(finding $level $r $"($m.metric) skipped: no perf counters. ($why)" $m.metric)]
        continue
      }
      if $was == null {
        let how = if $m.metric in $machine { $hint } else { $"run looprail-dev bench baseline --update (do $update $r)." }
        $found ++= [(finding fail $r $"($m.metric) has no baseline in ($src): ($how)" $m.metric)]
        continue
      }
      let limit = $was * (1 + $tol)
      if $was == 0 {
        if $m.value > 0 { $found ++= [(finding fail $r $"($m.metric) is (show $m.metric $m.value), over the baseline 0 in ($src)." $m.metric)] }
        continue
      }
      let change = ($m.value - $was) / $was
      if $m.value > $limit {
        $found ++= [(finding fail $r $"($m.metric) is (show $m.metric $m.value), (pct $change) over the baseline (show $m.metric $was) in ($src), past the tolerance of (pct $tol) in ($tol_file)." $m.metric)]
      } else if $change < (0 - $tol) {
        $found ++= [(finding note $r $"($m.metric) is (show $m.metric $m.value), (pct (0 - $change)) under the baseline (show $m.metric $was) in ($src)(if $m.metric in $machine { '.' } else { $': run looprail-dev bench baseline --update (do $update $r) to hold the gain.' })" $m.metric)]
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
# Why the kernel gives no instruction counter, in one line, from the
# paranoid level and PROBE, what `drive.py counters` prints: the error the
# hardware counter gave, whether a software counter opened, and the
# process's seccomp, no-new-privileges, capabilities, lockdown and container.
export def counter-diagnosis [paranoid, probe: record] {
  let level = $"perf_event_paranoid is ($paranoid | default 'unreadable')"
  if $probe.counter { return $"($level), and perf_event_open gives a counter here." }
  let st = $probe.status? | default {}
  let evidence = [
    $"seccomp ($st.Seccomp? | default '?') with ($st.Seccomp_filters? | default '?') filters"
    $"NoNewPrivs ($st.NoNewPrivs? | default '?')"
    $"CapEff ($st.CapEff? | default '?')"
    $"lockdown ($probe.lockdown? | default 'unreadable')"
    $"container ($probe.container? | default '' | if ($in | is-empty) { 'none seen' } else { $in })"
    (if ($probe.software_counter? | default false) { "a software counter, task-clock, opens" } else { $"a software counter, task-clock, fails with ($probe.software_error? | default '?')" })
  ] | str join ", "
  let strict = ($paranoid | describe) == int and $paranoid > 2
  let filtered = ($st.Seccomp? | default "0") == "2"
  let cause = match $probe.error {
    "EACCES" | "EPERM" => {
      if $strict {
        "the kernel refuses it at that level: set kernel.perf_event_paranoid to 2 or less"
      } else if $filtered {
        "the level is not the cause: a seccomp filter refuses the call. Under NixOS's services.github-runners that is a SystemCallFilter without @debug, which holds perf_event_open, and SystemCallErrorNumber=EPERM, set through serviceOverrides, or a container's default seccomp profile; allow it with serviceOverrides.SystemCallFilter = [ \"perf_event_open\" ], or run the container with a profile that allows it"
      } else {
        "the level is not the cause, and no seccomp filter is set: look at an LSM, such as SELinux or AppArmor, or a kernel patched to refuse it at level 2"
      }
    }
    "ENOENT" | "EOPNOTSUPP" | "ENODEV" | "ENOSYS" => "the machine has no hardware counter: a VM whose PMU is not passed through, or a CPU the kernel has no PMU driver for"
    _ => "see the perf_event_open man page"
  }
  $"($level); perf_event_open failed with ($probe.error), so ($cause). Evidence: ($evidence)."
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
  let stat = if $section == micro { "" } else { " Instructions and peak RSS are the tenth percentile of the runs, the other metrics their medians." }
  let pinned = if ($about.cpu? | default null) == null { "" } else { $", each run on CPU ($about.cpu) alone" }
  [
    $"Measured on ($about.cpus) CPUs($pinned), load ($about.load), perf_event_paranoid ($about.paranoid), ($about.hyperfine), commit ($about.commit).($stat) The deltas are against ($bench_dir)/baseline.json(if ($about.against? | default '' | is-not-empty) { $', and those of the machine metrics against ($about.against)' } else { '' })."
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

# The name the base build is measured under, beside the binaries given.
export const base_impl = "go-merge-base"

# LOOPRAIL_BENCH_PROFILE: the profile of baseline.json whose machine metrics
# this machine is held to, such as ci; base, the default, for the merge-base
# build measured beside the checkout's; none to gate no machine metric.
export def profile-name [] {
  $env.LOOPRAIL_BENCH_PROFILE? | default "" | str trim | if ($in | is-empty) { "base" } else { $in }
}

# Where the machine metrics' baseline comes from for PROFILE: {name, against,
# hint, values, bin}. values holds a profile's {<impl>: {<bench>: metrics}};
# bin is the merge-base build to measure, for base.
export def machine-mode [top: path, baseline: record, profile: string] {
  if $profile == none {
    return { name: none, against: "", hint: "", values: {}, bin: null }
  }
  if $profile != base {
    let values = $baseline | get --optional profiles | get --optional $profile | get --optional black_box
    let against = if $values == null {
      $"the ($profile) profile, which ($bench_dir)/baseline.json does not hold yet"
    } else { $"the ($profile) profile of ($bench_dir)/baseline.json" }
    let hint = $"record it on that machine with looprail-dev bench baseline --update --profile ($profile), or from a bench job's results with looprail-dev bench baseline --from <folder> --profile ($profile)."
    return { name: $profile, against: $against, hint: $hint, values: ($values | default {}), bin: null }
  }
  let built = try { { bin: (base-bin $top), error: "" } } catch {|e| { bin: null, error: $e.msg } }
  if $built.bin == null {
    let against = "the merge-base build, which could not be built"
    let hint = $"($built.error | str trim); fetch origin/main, or set LOOPRAIL_BENCH_PROFILE to a profile of ($bench_dir)/baseline.json, or to none."
    return { name: base, against: $against, hint: $hint, values: {}, bin: null }
  }
  let sha = $built.bin | path dirname | path basename | str substring 0..7
  {
    name: base
    against: $"the merge-base build ($sha), measured beside it on this machine"
    hint: $"the merge-base build ($sha) did not run this benchmark."
    values: {}
    bin: $built.bin
  }
}

# TOLERANCES as the gate applies them under PROFILE, the name machine-mode
# gives: a recorded profile was not measured beside the binary, so the load
# of another hour moves the machine metrics against it, and [profile]'s
# tolerances replace [default]'s for them; the merge-base build, measured
# run by run beside the binary, keeps [default]'s.
export def mode-tolerances [tolerances: record, profile: string] {
  if $profile in [base none] { return $tolerances }
  $tolerances | upsert default (($tolerances.default? | default {}) | merge ($tolerances.profile? | default {}))
}

# The Go binary of the checkout's merge-base with origin/main, built once
# per commit into the scratch folder, from that commit's own files.
export def base-bin [top: path] {
  let sha = merge-base $top
  if $sha == null { error make --unspanned { msg: "no merge-base with origin/main" } }
  let dir = scratch-dir $top | path join bench-base $sha
  let bin = $dir | path join looprail
  if ($bin | path exists) { return $bin }
  let src = $dir | path join src
  rm --recursive --force $src
  mkdir $src
  let archived = ^git -C $top archive --format=tar --output ($dir | path join src.tar) $sha | complete
  if $archived.exit_code != 0 { error make --unspanned { msg: $"git archive ($sha): ($archived.stderr)" } }
  let unpacked = ^tar -x -f ($dir | path join src.tar) -C $src | complete
  if $unpacked.exit_code != 0 { error make --unspanned { msg: $"tar: ($unpacked.stderr)" } }
  print --stderr $"Building the merge-base ($sha | str substring 0..7) to compare with."
  build-go $src ($dir | path join looprail.part)
  mv ($dir | path join looprail.part) $bin
  rm --recursive --force $src ($dir | path join src.tar)
  $bin
}

# The machine metrics' values of the base build's RESULTS, as the checkout's
# own binary's: {go: {<bench>: metrics}}.
export def base-values [results: list] {
  { go: ($results | where status == measured | reduce --fold {} {|r, acc| $acc | upsert $r.bench $r.metrics }) }
}

# BASELINE's black_box section with each impl and bench's METRICS taken from
# VALUES and the rest left as committed: what the gate holds a run to.
export def effective-baseline [baseline: record, values: record, metrics: list<string>] {
  let portable = $baseline.black_box? | default {} | transpose impl benches | reduce --fold {} {|i, acc|
    $acc | upsert $i.impl ($i.benches | transpose bench m | reduce --fold {} {|e, a| $a | upsert $e.bench ($e.m | reject --optional ...$metrics) })
  }
  mut out = $portable
  for i in ($values | transpose impl benches) {
    for e in ($i.benches | transpose bench m) {
      let path = [$i.impl $e.bench] | into cell-path
      let mine = $e.m | transpose k v | where {|x| $x.k in $metrics and $x.v != null } | reduce --fold {} {|x, a| $a | upsert $x.k $x.v }
      $out = ($out | upsert $path ($out | get --optional $path | default {} | merge $mine))
    }
  }
  $baseline | upsert black_box $out
}

# Measures and gates the benchmarks WORDS name for BINS, prints the report on
# stderr, and returns {results, findings, machine, lines}.
#
# GIT is the checkout whose merge-base the base build is, which is TOP but
# for a staged check, whose TOP is an export of the index.
export def bench-run [top: path, words: list<string>, bins: list, --runs: int, --warmup: int, --out: path, --git: path] {
  let all = benches $top
  let chosen = select-benches $all $words
  let inputs = gate-inputs $top
  let problems = allowlist-problems $inputs.allowlist ($all | get name)
  if ($problems | is-not-empty) { error make --unspanned { msg: ($problems | str join "\n") } }
  let work = scratch-dir $top | path join bench
  mkdir $work
  let mode = machine-mode ($git | default $top) $inputs.baseline (profile-name)
  let extra = if $mode.bin == null { [] } else { [{ impl: $base_impl, path: $mode.bin }] }
  let cpu = bench-cpu
  let measured = measure $top $chosen ($bins ++ $extra) $work --runs=$runs --warmup=$warmup --cpu=$cpu
  let results = $measured | where impl != $base_impl
  let values = if $mode.bin == null { $mode.values } else { base-values ($measured | where impl == $base_impl) }
  let machine_metrics = $inputs.tolerances.machine_metrics? | default []
  let effective = effective-baseline $inputs.baseline $values $machine_metrics
  let about = machine | merge { profile: $mode.name, against: $mode.against, cpu: $cpu }
  let why = counter-diagnosis $about.paranoid (counter-probe $top)
  let tolerances = mode-tolerances $inputs.tolerances $mode.name
  let findings = (gate $results $effective $tolerances $inputs.allowlist --require-counters=(require-counters) --why $why
    --machine (if $mode.name == none { [] } else { $machine_metrics }) --against $mode.against --hint $mode.hint)
  let skipped = if $mode.name == none {
    [{ level: note, bench: "", impl: "", metric: "", text: $"($machine_metrics | str join ', ') are not gated: LOOPRAIL_BENCH_PROFILE is none." }]
  } else { [] }
  let findings = $skipped ++ ($findings | where {|f| not ($mode.name == none and $f.metric in $machine_metrics and $f.text =~ 'no baseline') })
  let lines = report $results $findings $effective $about
  print --stderr ($lines | str join "\n")
  let run = { results: $results, base: ($measured | where impl == $base_impl), findings: $findings, machine: $about }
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
    bench-run $c.root [$group] (check-bins $c.root $tmp) --out $out --git $c.top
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

# The name a Blood benchmark function stands for: looprail.spec.bench_parse
# is Go's BenchmarkParse of internal/spec, spec/Parse, as micro-results names
# it.
export def blood-micro-name [fn: string] {
  let parts = $fn | str replace --regex '^looprail\.' '' | split row "."
  let own = $parts | last | str replace --regex '^bench_' '' | split row "_" | each {|w| $w | str capitalize } | str join
  $parts | drop 1 | append $own | str join "/"
}

# blood bench --json's report as results, as micro-results gives Go's: one
# per benchmark function, impl blood, allocs/op and B/op the heap's per
# iteration, ns/op the median.
export def blood-micro-results [text: string] {
  $text | from json | get benchmarks | each {|b|
    {
      bench: (blood-micro-name $b.name)
      group: micro
      impl: blood
      bin: "blood bench"
      status: measured
      metrics: { allocs_op: ($b.stats.allocs_per_iter | math round | into int), bytes_op: ($b.stats.heap_bytes_per_iter | math round | into int), ns_op: ($b.stats.median_ns_per_iter | into float) }
      extra: {}
      runs: $b.stats.samples
      error: ""
    }
  }
}

# Runs the bench_ functions of the Blood packages at the paths of the Go
# micro-benchmarks' packages, those that have one, with `blood bench`.
def blood-micro-run [top: path] {
  require-blood
  let pkgs = micro-packages $top | each {|p| $p | str replace --regex '^\./' '' } | where {|p|
    glob ($top | path join blood $p "*.blood") | any {|f| (open --raw $f) =~ '(?m)^pub fn bench_' }
  }
  if ($pkgs | is-empty) { return [] }
  let run = with-env (blood-env $top $top) { cd ($top | path join blood); ^blood bench -k bench_ --json ...$pkgs | complete }
  if $run.exit_code != 0 { error make --unspanned { msg: $"blood bench: (tail-of ($run.stdout + $run.stderr))" } }
  blood-micro-results ($run.stdout | lines | where {|l| $l starts-with '{"ok"' } | last)
}

# Runs the Go micro-benchmarks COUNT times, gates allocs/op and B/op against
# the baseline and prints the report on stderr. With BLOOD it runs the Blood
# ports' bench_ functions too, as impl blood.
export def micro-run [top: path, --count: int = 5, --bench: string = ".", --out: path, --blood] {
  let blood_results = if $blood { blood-micro-run $top } else { [] }
  cd ($top | path join looprail)
  let gen = ^go generate ./... | complete
  if $gen.exit_code != 0 { error make --unspanned { msg: $"go generate: ($gen.stderr)" } }
  let run = ^go test -run '^$' -bench $bench -benchmem -count $count ...(micro-packages $top) | complete
  if $run.exit_code != 0 { error make --unspanned { msg: $"go test -bench: (tail-of ($run.stdout + $run.stderr))" } }
  let results = (micro-results $run.stdout) ++ $blood_results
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
#
# With ONLY it writes those metrics alone, and with PROFILE it writes them
# under profiles.<profile> instead.
export def updated-baseline [baseline: record, results: list, about: record, section: string = "black_box", --only: list<string>, --profile: string] {
  let prefix = if $profile == null { [$section] } else { [profiles $profile $section] }
  mut b = $baseline
  for r in ($results | where status == measured) {
    let path = [...$prefix $r.impl $r.bench]
    let old = $b | get --optional ($path | into cell-path) | default {}
    let new = $r.metrics | transpose k v | where {|e| $e.v != null and ($only == null or $e.k in $only) }
    if ($new | is-empty) { continue }
    $b = ($b | upsert ($path | into cell-path) ($new | reduce --fold $old {|e, acc| $acc | upsert $e.k $e.v }))
  }
  let impls = $results | where status == measured | get impl | uniq
  for impl in $impls {
    $b = ($b | upsert ([recorded ...$prefix $impl] | into cell-path) { commit: $about.commit, cpus: $about.cpus, kernel: $about.kernel, hyperfine: $about.hyperfine })
  }
  $b
}

# The results of the results.json files in PATHS, or below the folders
# among them, as one result per bench and impl with the median of each
# metric, and the number of files each came from.
export def merged-results [paths: list<string>] {
  let files = $paths | each {|p|
    if ($p | path type) == dir { glob ($p | path join "**" results.json) } else { [$p] }
  } | flatten
  if ($files | is-empty) { error make --unspanned { msg: $"no results.json in ($paths | str join ', ')" } }
  let all = $files | each {|f| open $f | get results | where status == measured } | flatten
  let about = $files | each {|f| open $f | get machine } | first
  let results = $all | group-by {|r| $"($r.bench) ($r.impl)" } | transpose key rs | each {|g|
    let names = $g.rs | get metrics | each { columns } | flatten | uniq
    let metrics = $names | reduce --fold {} {|m, acc|
      let vs = $g.rs | get metrics | get --optional $m | compact
      let mid = median-of $vs
      $acc | insert $m (if $mid != null and ($vs | all {|v| ($v | describe) == int }) { $mid | math round | into int } else { $mid })
    }
    $g.rs.0 | merge { metrics: $metrics, runs: ($g.rs | length) }
  }
  { results: $results, machine: $about, files: ($files | length) }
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
# nix/dev/bench/baseline.json. ns/op is reported, never gated. With --blood
# it runs blood bench over the Blood packages at the same paths too.
export def "main bench micro" [
  --count: int = 5 # repetitions of each benchmark
  --bench: string = "." # the -bench pattern
  --out: path # write results.json and report.md into this folder
  --json # print the results and findings as JSON on stdout
  --blood # run the Blood ports' bench_ functions too, as impl blood
] {
  let run = micro-run (root) --count $count --bench $bench --out=$out --blood=$blood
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
  --from: string # take the machine metrics from these results.json files or folders, comma-separated, such as a bench job's downloaded artifacts
  --profile: string # the profile to write the machine metrics into; LOOPRAIL_BENCH_PROFILE by default
  --runs: int # measured runs of each benchmark, in place of its own
  --count: int = 5 # repetitions of each micro-benchmark
  --blood # with micro, record the Blood ports' bench_ functions too
  ...args: string # benchmarks, groups or micro, and --bin <impl>=<path>
] {
  let top = root
  let file = file-in $top baseline.json
  let profile = $profile | default (profile-name)
  let named = $profile not-in [base none]
  let machine_metrics = (bench-file $top tolerances.toml).machine_metrics? | default []
  let portable = $metrics | get name | where {|m| $m not-in $machine_metrics }
  if $from != null {
    if not $named { error make --unspanned { msg: "bench baseline --from needs --profile <name>, such as ci" } }
    let merged = merged-results ($from | split row "," | each { str trim } | where {|p| $p != "" })
    let b = updated-baseline (bench-file $top baseline.json) $merged.results $merged.machine --only $machine_metrics --profile $profile
    $b | to json | $"($in)
" | save --force $file
    let least = $merged.results | get runs | math min
    print --stderr $"Wrote the ($profile) profile from ($merged.files) results files; each benchmark from ($least) or more of them. Review the diff and commit it."
    if $least < 3 { print --stderr "Fewer than three runs back some values: record it again from more runs' artifacts once there are some." }
    return
  }
  if not $update { return (open --raw $file) }
  let parsed = parse-args $args
  let micro = "micro" in $parsed.words
  let words = $parsed.words | where {|w| $w != micro }
  mut baseline = bench-file $top baseline.json
  if not $micro or ($words | is-not-empty) {
    let run = with-env { LOOPRAIL_BENCH_PROFILE: none } { bench-run $top $words (common-bins $top $parsed.bins) --runs=$runs }
    $baseline = (updated-baseline $baseline $run.results $run.machine --only $portable)
    if $named {
      $baseline = (updated-baseline $baseline $run.results $run.machine --only $machine_metrics --profile $profile)
    } else {
      print --stderr $"The machine metrics, ($machine_metrics | str join ', '), were not recorded: give --profile <name> to record this machine's."
    }
  }
  if $micro {
    let run = micro-run $top --count $count --blood=$blood
    $baseline = (updated-baseline $baseline $run.results $run.machine micro)
  }
  $baseline | to json | $"($in)\n" | save --force $file
  print --stderr $"Wrote ($bench_dir)/baseline.json; review the diff and commit it."
}

# Measure each benchmark REPEAT times and print how much each metric moves.
#
# For each benchmark, binary and metric it prints the min, median and max
# of the REPEAT values the gate would take, and their spread, (max - min) /
# median, from which tolerances.toml's margins are set. With --base it
# measures the merge-base build too, alternating with the others as a bench
# check does, and adds each metric's ratio to it, which is what the gate
# holds in base mode: an unchanged tree's ratios show the gate's own noise.
# Takes the words and --bin flags `bench` takes.
export def --wrapped "main bench noise" [
  --repeat: int = 10 # how many times to measure each benchmark
  --runs: int # measured runs of each benchmark, in place of its own
  --base # measure the merge-base build beside them, and report the ratios to it
  --json # print the table as JSON
  ...args: string # benchmarks or groups, and --bin <impl>=<path>
] {
  let parsed = parse-args $args
  let top = root
  let bins = common-bins $top $parsed.bins
  let bins = if $base { $bins ++ [{ impl: $base_impl, path: (base-bin $top) }] } else { $bins }
  let chosen = select-benches (benches $top) $parsed.words
  let work = scratch-dir $top | path join bench
  let cpu = bench-cpu
  let rounds = 1..$repeat | each {|i|
    print --stderr $"noise: round ($i) of ($repeat)"
    let measured = measure $top $chosen $bins $work --runs=$runs --cpu=$cpu | where status == measured
    let ratios = if not $base { [] } else {
      $measured | where impl != $base_impl | each {|r|
        let o = $measured | where impl == $base_impl and bench == $r.bench | get --optional 0
        if $o == null { return null }
        let m = $r.metrics | transpose k v | where {|e| $e.v != null and ($o.metrics | get --optional $e.k) not-in [null 0] } | reduce --fold {} {|e, acc| $acc | insert $"($e.k)/base" ($e.v / ($o.metrics | get $e.k)) }
        $r | update metrics $m | update impl $"($r.impl)/($base_impl)"
      } | compact
    }
    $measured ++ $ratios
  } | flatten
  let table = $rounds | group-by {|r| $"($r.bench) ($r.impl)" } | transpose key rs | each {|g|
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
  let shown = {|metric, v| if ($metric | str ends-with "/base") { $v | math round --precision 4 | into string } else { show $metric $v } }
  $table | each {|r| $r | update spread { pct $r.spread } | update min { do $shown $r.metric $r.min } | update median { do $shown $r.metric $r.median } | update max { do $shown $r.metric $r.max } } | table --expand
}
