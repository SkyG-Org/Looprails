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
- Every run gets the caller's `PATH` and nothing else of its environment, a `HOME` of its own, telemetry, the update check and notifications off, `BROWSER=true` and `TERM=dumb`. A run folder is passed with `--dir` and removed before every run, through hyperfine's `--prepare`; `--fresh` would keep each old run under `previous/`.
- Every run is on one CPU, with all it starts: `LOOPRAIL_BENCH_CPU`, or by default the last CPU the check may use. `LOOPRAIL_BENCH_CPU=all` leaves the runs on every CPU, to look at what pinning hides.
- The binaries of a check take turns run by run, as [Holding instruction counts still](#holding-instruction-counts-still) says. hyperfine runs each command once a turn. `nix/dev/bench/drive.py` drives the interactive ones through their protocol, and counts the binary's instructions itself, with the same kernel counter.

## The metrics and the gates

Each benchmark reports the median of its runs, but for instructions and peak RSS:

- `instructions`: instructions counted in user space, by the binary and everything it starts: the tenth percentile of its runs, the second lowest of ten.
- `rss`: the peak resident set of the largest process, its tenth percentile too, since a disturbed run's heap grows further before a collection ends.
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
- The `dev` and `ci` profiles were recorded on every CPU, in the caller's whole environment and as medians, before [Holding instruction counts still](#holding-instruction-counts-still). The `dev` profile's instruction counts are 0.93 to 2.76 times what a run measures now, so record both again before a check holds to one.
- A profile holds a tolerance of its own, `[profile]` in `tolerances.toml`, for the machine metrics: nothing runs in turns with it, so the load of another hour moves them.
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

## Holding instruction counts still

Instruction counts were chosen because load should barely move them, but on a shared 32-CPU machine at load 50 to 170 they moved by up to 20%, and bench checks failed with no change to the code. Twenty runs of each benchmark, idle and under load from 24 niced busy loops and 2 GB of page-fault churn, showed by how much:

| Benchmark | Spread of 20 runs, load 12 | Load 20 to 47 | Its median moved | 3 loops per CPU, on 8 CPUs |
| --------- | ----- | ----- | ----- | ----- |
| `version` | 30% | 39% | −2% | 1% |
| `statusline` | 9% | 12% | −1% | 2% |
| `spec` | 3% | 8% | +1% | 8% |
| `validate-big` | 15% | 18% | +5% | 11% |
| `validate-tree` | 3% | 44% | +5% | 28% |
| `render-tree` | 8% | 38% | +4% | 52% |
| `list-project` | 13% | 24% | +10% | 60% |
| `run-chain` | 13% | 22% | +10% | 46% |
| `run-fan` | 9% | 33% | +16% | 20% |
| `run-logs` | 17% | 11% | +15% | 14% |
| `std-asks` | 43% | 68% | +4% | 76% |
| `mcp-tools` | 4% | 8% | +5% | 8% |
| `web-page` | 8% | 37% | +20% | 45% |

### Why they moved

- **Go's runtime, on every CPU.** `perf record` of `run-logs` under load doubled the samples in `runtime.lock2`, which spins while another CPU holds the lock, and `version` spends a third of its instructions in collector and scheduler threads that run beside the program only while CPUs are free. Under load `version` runs 14 M instead of 24 M, as it exits before they ran.
- **The garbage collector, on one CPU too.** `validate-big`'s costliest run has twice the cheapest's samples in `findObject`, `scanObject` and `wbBufFlush1`: another process stretched its marking, and the program's writes went through the write barrier all that time.
- **The caller's environment.** looprail hands it to each step, and `run-chain` runs 1.49 G in the 85 kB environment of `nix develop` and 0.65 G with only `PATH`. Python adds `LC_CTYPE=C.UTF-8` to its own environment under the C locale, so a binary started through Python ran twice as many.
- **looprail's own timed loops.** A few work on a timer, so their work grows with wall time. They are the runner's look for its parent every 100 ms, the run folder reader's look every 250 ms, the web page's tail every 250 ms and the MCP server's rescan every 2 s. On one CPU an unchanged tree's `run-*` and `std-asks` ratios moved by under 1.5%, which bounds what they add.

Ruled out:

- **Kernel work.** Both counters exclude the kernel and the hypervisor, and at `perf_event_paranoid` 2 `perf stat -e instructions:k` is not supported. Page faults and scheduling count nothing.
- **Multiplexing.** Five hardware counters, as many as hyperfine opens, ran 100% of the time beside the NMI watchdog's under load.
- **Children raced at exit.** The counter is inherited, a child's count joins at its exit, and `run --std` and `run --web` wait for their runner, which waits for its steps: no process of a session outlives its main one. `run-chain`'s main process counts 14 M of its 730 M.
- **ASLR.** On one CPU `version` varies by 0.7% at most, with address randomisation on.

### What the harness does

- **One CPU.** Each run and all it starts are pinned to one CPU, through `drive.py pin`. Go's runtime then runs with one processor: it spins on no lock and runs no collector or scheduler thread beside the program. At load 35, `version`'s spread over 15 runs fell from 41% to 0.7%, `run-chain`'s from 36% to 2.4% and `run-fan`'s from 15% to 2.1%.
- **Turns.** The checkout's binary and the merge-base build, or any binaries a check measures, run in turns, one run each a round, first one first and then the other, so both meet the same load.
- **The tenth percentile.** A disturbed run only costs more instructions and memory, so the gate takes the second lowest of ten runs, not the median. The lowest alone is not used: on every CPU `version` now and then skips a third of its work.
- **Only `PATH`.** The caller's other variables are dropped, and `drive.py pin` and its drivers set nothing in the command's environment.
- **More runs where a run varies.** `render-tree` takes 40 runs, `list-project` 30, `validate-big`, `std-asks` and `web-page` 20 and `run-chain` 10, so the tenth percentile lands among the undisturbed runs.
- **Wider tolerances only where measured.** `validate-big`, `list-project` and `render-tree` collect garbage for as long as another process stretches them, and hold 10%, 8% and 10%. The rest hold 4%, so a 5% regression fails. `spec`'s peak RSS is 60 MB or 48 MB a run, always 60 MB on a quiet machine and often 48 MB under load, 25% apart, so it holds 30%.

## The noise behind the tolerances

Ten `looprail-dev bench` runs of an unchanged tree in base mode at each of three loads all passed. The table gives each benchmark's largest ratio to the merge-base build, |checkout / base − 1|, for instructions and peak RSS:

- **Load 5 to 24**: the machine's own.
- **Load 28 to 42**: 24 busy loops at nice 10 and 2 GB of page-fault churn over all 32 CPUs.
- **3 loops per CPU**: the same loops and churn, and the check, confined to 8 CPUs. Each of those CPUs then queued as many tasks as load 100 would over 32.

| Benchmark | Load 5 to 24 | Load 28 to 42 | 3 loops per CPU | Instructions' tolerance |
| --------- | ------------ | ------------- | --------------- | ----------------------- |
| `version` | 0.21%, rss 0.6% | 0.26%, rss 0.0% | 0.27%, rss 0.0% | 4% |
| `statusline` | 0.15%, rss 0.0% | 0.14%, rss 0.0% | 0.14%, rss 0.0% | 4% |
| `spec` | 0.05%, rss 0.4% | 0.15%, rss 19.5% | 0.37%, rss 23.6% | 4%, rss 30% |
| `validate-big` | 1.15%, rss 1.5% | 4.58%, rss 0.9% | 4.45%, rss 0.5% | 10% |
| `validate-tree` | 0.27%, rss 0.0% | 0.16%, rss 0.0% | 0.30%, rss 0.0% | 4% |
| `render-tree` | 1.04%, rss 0.5% | 0.71%, rss 0.5% | 4.58%, rss 0.7% | 10% |
| `list-project` | 0.21%, rss 0.9% | 4.14%, rss 0.9% | 1.57%, rss 0.9% | 8% |
| `run-chain` | 1.27%, rss 0.9% | 0.52%, rss 1.1% | 0.30%, rss 0.2% | 4% |
| `run-fan` | 1.00%, rss 0.9% | 1.03%, rss 0.9% | 1.32%, rss 0.7% | 4% |
| `run-logs` | 1.59%, rss 2.9% | 0.88%, rss 0.9% | 0.54%, rss 1.0% | 4% |
| `std-asks` | 1.52%, rss 0.9% | 2.00%, rss 0.9% | 0.86%, rss 0.9% | 4% |
| `mcp-tools` | 0.44%, rss 2.4% | 0.27%, rss 3.7% | 0.34%, rss 1.2% | 4% |
| `web-page` | 1.81%, rss 0.7% | 1.38%, rss 2.0% | 1.32%, rss 2.2% | 4% |

- **A regression still fails.** A copy of the tree whose `spec` parse reads its input 27 more times runs 5.0% more instructions in `validate-tree`. `looprail-dev bench validate --bin go=<it>` failed `validate-tree` at each of the three loads, at 5.1%, 5.0% and 5.2% over the base.
- **The other metrics.** The tolerances of `rss`, 10%, `out_bytes` and `run_bytes`, 1%, and `size`, 1%, are as before: their noise, 4.2%, 0.3% and none, was measured with `bench noise` on a machine at load 7 to 10.
- **The micro-benchmarks.** allocs/op moved by 0.9% (`spec/Parse`), and by 21 to 26 for `run/logs/Redact`, whose regular expressions reuse machines when one is free: they hold 2%, and `Redact` 30%. B/op moved by 0.5% and holds 2%.
- **Measuring it again.** `looprail-dev bench noise --base [names] --repeat N` measures the merge-base build in turns beside the checkout's binary, and prints each metric's ratio to it.

The cross tolerances, 10% for instructions, 20% for peak RSS, 10% for size and 1% for bytes, are a design choice rather than noise: a port may differ from Go by that much before it needs a reviewed exception.

## When they run

`bench-size` and `bench-start` are in the `commit` tier, and the rest in the `push` tier, as [Git hooks](checks.md#git-hooks) says. Each builds the binary first, which takes under a second with a warm Go cache. The base build of a new merge-base takes longer once.

Times here at load 6 to 22, with `base`, which measures the merge-base build too. A profile measures the one binary, in about half the time but for the build:

| Check | `base` |
| ----- | ------ |
| `bench-size` | 2 s |
| `bench-start` | 11 s |
| `bench-validate` | 26 s |
| `bench-std` | 13 s |
| `bench-web` | 12 s |
| `bench-mcp` | 22 s |
| `bench-run` | 65 s: on one CPU, `run-fan`'s 8 items at a time take turns |
| `bench-micro` | 64 s: its allocations are the same on every machine |

## Running it

`looprail-dev bench <name|group|all>` measures and gates, and `looprail-dev check bench-<group>` runs one check as the hooks and CI do. `looprail-dev bench --help` lists the commands and their flags.

- `bench baseline --update [names] [--bin <impl>=<path>]` measures and rewrites the measured binaries' entries of `baseline.json`, and `micro` among the names does the micro-benchmarks. Review the diff and commit it, with the reason in the commit.
- `bench noise [names] --repeat N` measures each benchmark N times and prints each metric's spread, from which the tolerances are set. With `--base` it adds each metric's ratio to the merge-base build, measured in turns with it.
- `bench micro` runs the micro-benchmarks, `bench compare <a> <b>` prints the ratios of two `results.json` files, and `--out <dir>` writes `results.json` and `report.md`.
- `bench micro --blood` runs the `bench_` functions of the Blood packages at the paths of the Go benchmarks' packages too, with `blood bench`, as impl `blood`. `looprail.spec.bench_parse` is `spec/Parse`, and allocs/op and B/op are the heap's per iteration. `bench baseline --update micro --blood` records them: until `baseline.json` holds them, each fails, saying so. [Blood's spec beside Go's](blood-spec.md#the-benchmark) says how `bench_parse` reads Go's fixture.
- With `LOOPRAIL_BENCH_OUT` set, each bench check writes its `results.json` and `report.md` below it. CI's `bench` jobs, one per check, upload them and write the report to the run's summary.
- The binary is built with the release's flags, `-trimpath -s -w`, `-buildvcs=false` and `CGO_ENABLED=0`, into the check's temp folder, never the checkout. With no VCS stamp the merge-base build, made from an archive below the scratch folder, holds the same build information, and a repository above the scratch folder cannot fail it.
