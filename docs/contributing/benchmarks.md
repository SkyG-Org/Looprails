# Benchmarks

This page covers `looprail-dev bench`: the benchmarks of the looprail binary, the checks that gate them, and how to run two binaries side by side while the Go code is rewritten. The other checks are in [Repository checks](checks.md).

## What it measures

`nix/dev/bench/benches.toml` lists the black-box benchmarks, each in a group. Each group is a check of its own, `bench-<group>`, and the Go micro-benchmarks are `bench-micro`. `looprail-dev bench list` prints them all as JSON.

| Check | Benchmarks | What runs |
| ----- | ---------- | --------- |
| `bench-size` | `size` | The binary's bytes, built as the release builds it |
| `bench-start` | `version`, `statusline`, `spec` | `version`, `statusline` with `{}` on stdin, `spec --all` |
| `bench-validate` | `validate-big`, `validate-tree`, `render-tree`, `list-project` | `validate` of 2000 chained steps, `validate` and `render --raw` of a parent that runs 20 looprails, `list --json` of a project of 24 |
| `bench-run` | `run-chain`, `run-fan`, `run-logs` | `run --std` of 50 chained shell steps, of 200 `for_each` items 8 at a time, and of 8 items that each print 20,000 lines |
| `bench-std` | `std-asks` | 20 chained questions over `--std`, each answered as soon as it comes |
| `bench-mcp` | `mcp-tools` | `mcp`: `initialize`, then 20 `tools/list` |
| `bench-web` | `web-page` | `run --web`: the page, then 10 warm `GET`s, then SIGINT |
| `bench-micro` | 10 Go benchmarks | `spec.Parse`, `tmpl` parsing, rendering and `when`, `events.Decode` and encoding, and log writing and redaction |

- `nix/dev/bench/gen.py` writes the fixtures into the scratch folder before each run, the same bytes every time. The micro-benchmarks read theirs from `nix/dev/bench/fixtures/`, which `gen.py committed` writes, so a port of a package parses the same input.
- Every run gets a `HOME` of its own, telemetry, the update check and notifications off, `BROWSER=true`, no `CI` and none of the caller's `LOOPRAIL_` variables. A run folder is passed with `--dir` and removed before every run, through hyperfine's `--prepare`; `--fresh` would keep each old run under `previous/`.
- hyperfine runs the commands. `nix/dev/bench/drive.py` drives the interactive ones through their protocol, and counts the binary's instructions itself, with the same kernel counter.

## The metrics and the gates

Each benchmark reports the median of its runs:

- `instructions`: instructions counted in user space, by the binary and everything it starts.
- `rss`: the peak resident set of the largest process.
- `size`, `out_bytes` and `run_bytes`: the binary's bytes, the bytes it wrote that the benchmark read, and the bytes it left in its run folder.
  - Before they are counted, each absolute folder the benchmark ran in, its own and the fixtures', becomes `<dir>`, escaped as JSON or not, and each RFC 3339 time becomes `<time>`. A longer checkout or cache path, or a time whose trailing zeros Go drops, then counts the same on every machine.
  - The `run-*` benchmarks gate `run_bytes` but not `out_bytes`. Their `--std` stream holds a `limits` event each time the slots in use change, and how many it holds depends on how the items' ends interleave: `run-logs` sends 29 or 30 lines, 51 bytes apart.
- `wall` and `cpu`: wall time, and user and system time. They are reported, never gated: a loaded runner moves them by more than any regression worth catching.

Two gates fail a check:

- **Against the baseline.** Each metric `nix/dev/bench/tolerances.toml` gives a tolerance may not rise above its baseline by more than that fraction. The baseline holds a value per binary, by its `--bin` name, so Go and another binary each keep their own. A value that falls below by more than the tolerance is a note.
- **Across binaries.** When a check measures more than one binary, each but the reference, `go`, may not be worse than it on the same benchmark beyond the `[cross]` tolerance.

A failure names the benchmark, the binary, the metric, the measured value, the baseline and the tolerance, such as `bench run-fan (go): instructions is 6.6 G, 8.2% over the baseline 6.1 G in nix/dev/bench/baseline.json, past the tolerance of 6.0% in nix/dev/bench/tolerances.toml.`

The micro-benchmarks gate allocs/op and B/op, which are the same on every machine. ns/op is reported.

### Each machine is held to itself

Sizes, bytes and allocations are the same on every machine, and `baseline.json` holds one value of each. Peak RSS and instruction counts are not: the runners' 8 CPUs give `spec` a peak RSS 8% above that of a 32-CPU machine, and another CPU takes other code paths in Go's runtime. `machine_metrics` in `tolerances.toml` lists these, and `LOOPRAIL_BENCH_PROFILE` says what holds them:

| `LOOPRAIL_BENCH_PROFILE` | The machine metrics are held to |
| ------------------------ | ------------------------------- |
| unset, or `base` | The merge-base with `origin/main`, built once into the scratch folder and measured beside the checkout's binary, in the same run on the same machine |
| a name, such as `ci` | `profiles.<name>` of `baseline.json`, recorded on that machine. A missing profile, or a benchmark it lacks, fails, saying how to record it |
| `none` | Nothing: the report says the machine metrics are not gated |

- `base` needs no recorded numbers and holds any machine, a contributor's laptop included, to "this change against its base". It measures twice as much, builds the base once per merge-base, and never sees a drift that comes in under the tolerance one change at a time. With no `origin/main` it fails, saying to fetch it or set a profile.
- A profile catches that drift, since every change meets the same numbers, but holds only on the machine it was recorded on, and needs recording again when that machine changes.
- CI's `bench` jobs use the `ci` profile. Record it without a shell on a runner from the results the jobs upload: `gh run download <run> -R SkyG-Org/LoopRail -D <folder>`, then `looprail-dev bench baseline --from <folder> --profile ci`. Several runs' folders, comma-separated, give each value as the median of them.
- `bench baseline --update` writes the portable values, and the machine metrics into the profile `--profile` or `LOOPRAIL_BENCH_PROFILE` names. `dev` is the 32-CPU machine the first baseline was taken on.
- The cross gate compares two binaries of the same run, so it needs no baseline and holds on any machine.

### Instruction counts need perf counters

The kernel gives a user-space instruction counter when `/proc/sys/kernel/perf_event_paranoid` is 2 or less and the CPU's counters reach the machine, which a VM must pass through. Without one, the instruction gates are skipped: each report says `instructions skipped: no perf counters`, and the other gates still hold. The line goes on with `perf_event_paranoid`, the error `perf_event_open` gave, and the evidence `drive.py counters` gathers: the process's `Seccomp`, `NoNewPrivs` and `CapEff`, the kernel's lockdown, a container's marks, and whether a software counter opens.

- `ENOENT`, `EOPNOTSUPP` or `ENODEV` with a software counter that opens: the machine has no hardware counter, such as a VM whose PMU is not passed through.
- `EACCES` or `EPERM` above level 2: the level refuses it.
- `EPERM` at level 2 or less with `Seccomp 2`, and a software counter that fails too: a seccomp filter refuses the call. `serviceOverrides.SystemCallFilter = [ "perf_event_open" ]` allows it for a NixOS runner.
  - NixOS's `services.github-runners` sandboxes its unit, but its default `SystemCallFilter` denies nothing of `@debug`, which holds `perf_event_open`, and a call it denies kills the process rather than return `EPERM`.
  - A filter that returns `EPERM` is an allow-list such as `@system-service` with `SystemCallErrorNumber=EPERM`, set through the runner's `serviceOverrides`, or a container's default seccomp profile.
- `EPERM` at level 2 or less with no seccomp filter: an LSM, such as SELinux or AppArmor, or a kernel patched to refuse it at level 2.

hyperfine and `drive.py` open the same counter: the instructions of the process and all it starts, in user space, from its exec, with the flags `disabled`, `inherit`, `exclude_kernel`, `exclude_hv` and `enable_on_exec`.

`LOOPRAIL_BENCH_REQUIRE_COUNTERS=1` makes that skip fail. CI sets it, so a runner needs `kernel.perf_event_paranoid` at 2 or less, NixOS's default, and hardware counters: a bare-metal runner, or a VM with its PMU passed through.

### Another binary, and what it does not run yet

`LOOPRAIL_BENCH_BINS`, such as `blood=/path/to/looprail`, adds binaries to every bench check beside the Go one it builds. `looprail-dev bench` takes them as `--bin blood=<path>`.

No CI job sets it yet, so the cross gate runs only where a person passes a second binary, until the Blood build makes a `looprail` binary for CI to pass.

`nix/dev/bench/allowlist.toml` holds the cross gate's reviewed decisions:

- `[pending]` lists, per binary, the benchmarks it does not run yet. One that fails on it is reported as not implemented and does not fail. A failure on a benchmark that is not listed fails. A listed one that runs fails until its name leaves the list, so the list only shrinks, and it must be empty before the binary replaces Go.
- Each `[[exception]]` accepts a known gap: a binary, a benchmark, a metric, a `max_ratio` to the reference and a `reason`. The gate reports the gap with its reason, fails past the ratio, and says when the exception is no longer needed.

## The noise behind the tolerances

`looprail-dev bench noise all --repeat 10` measured every benchmark ten times on the Go binary, on a 32-CPU machine whose load average stayed between 7 and 10. Each tolerance is about twice the largest spread it found, (max − min) / median of the ten medians:

| Metric | Largest spread, and where | Tolerance |
| ------ | ------------------------- | --------- |
| `instructions` | 2.9% (`web-page`); 2.4% `statusline`, 2.3% `run-chain`, 1.3% or less elsewhere | 6% |
| `instructions` of `validate-big` | 13.2%: a run takes 3.07 G or 3.51 G, as the garbage collector runs once more or not | 20% |
| `rss` | 4.2% (`run-fan`); 4.1% `run-logs`, 3.7% `spec` | 10% |
| `out_bytes`, `run_bytes` | 0.3% (`run-fan`, `run-logs`), none for the commands that print no time; with folders and times normalised, 0.003% (`run-fan`'s `run_bytes`) from two checkouts whose bench folders differ by 223 characters | 1% |
| `size` | none | 1% |
| `wall` | 5.8% (`run-logs`) to 193% (`std-asks`) | not gated |
| `cpu` | 5.7% (`spec`) to 27.6% (`version`) | not gated |
| allocs/op | 0.9% (`spec/Parse`), and 21 to 26 for `run/logs/Redact`, whose regular expressions reuse machines when one is free | 2%, `Redact` 30% |
| B/op | 0.5% (`spec/Parse`) | 2% |

The cross tolerances, 10% for instructions, 20% for peak RSS, 10% for size and 1% for bytes, are a design choice rather than noise: a port may differ from Go by that much before it needs a reviewed exception.

## When they run

`bench-size` and `bench-start` are in the `commit` tier, and the rest in the `push` tier, as [Git hooks](checks.md#git-hooks) says. Each builds the binary first, which takes under a second with a warm Go cache. The base build of a new merge-base takes longer once.

Times here, with a profile and with `base`, which measures the merge-base build too:

| Check | Profile | `base` |
| ----- | ------- | ------ |
| `bench-size` | 2 s | 2 s |
| `bench-start` | 2 s | 3 s |
| `bench-validate` | 5 s | 9 s |
| `bench-std` | 3 s | 5 to 6 s |
| `bench-web` | 3 s | 4 to 5 s |
| `bench-mcp` | 9 s | 15 to 17 s |
| `bench-run` | 17 to 18 s | 31 to 32 s |
| `bench-micro` | 61 s | 61 s: its allocations are the same on every machine |

## Running it

`looprail-dev bench <name|group|all>` measures and gates, and `looprail-dev check bench-<group>` runs one check as the hooks and CI do. `looprail-dev bench --help` lists the commands and their flags.

- `bench baseline --update [names] [--bin <impl>=<path>]` measures and rewrites the measured binaries' entries of `baseline.json`, and `micro` among the names does the micro-benchmarks. Review the diff and commit it, with the reason in the commit.
- `bench noise [names] --repeat N` measures each benchmark N times and prints each metric's spread, from which the tolerances are set.
- `bench micro` runs the micro-benchmarks, `bench compare <a> <b>` prints the ratios of two `results.json` files, and `--out <dir>` writes `results.json` and `report.md`.
- `bench micro --blood` runs the `bench_` functions of the Blood packages at the paths of the Go benchmarks' packages too, with `blood bench`, as impl `blood`. `looprail.spec.bench_parse` is `spec/Parse`, and allocs/op and B/op are the heap's per iteration. `bench baseline --update micro --blood` records them: until `baseline.json` holds them, each fails, saying so. [Blood's spec beside Go's](blood-spec.md#the-benchmark) says how `bench_parse` reads Go's fixture.
- With `LOOPRAIL_BENCH_OUT` set, each bench check writes its `results.json` and `report.md` below it. CI's `bench` jobs, one per check, upload them and write the report to the run's summary.
- The binary is built with the release's flags, `-trimpath -s -w` and `CGO_ENABLED=0`, into the check's temp folder, never the checkout.
