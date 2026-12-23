# The Blood rewrite

This page covers `blood/`, where the Go code under `looprail/` is being rewritten in [Blood](https://github.com/anomalyco/blood), package by package: its layout, the toolchain and the commands. [Porting a Go package to Blood](blood-porting.md) says how to port one package and what Blood does differently from Go. Blood is pre-alpha. The Go code stays the shipped one, and its checks and tests stay as [Development](development.md) and [Repository checks](checks.md) say.

## The layout

`blood/` is one Blood workspace, laid out as `looprail/` is, so each Go package has its Blood package at the same path.

| Path | Holds |
| ---- | ----- |
| `blood/workspace.blood` | The members, by glob, and the toolchain pin |
| `blood/cmd/looprail/` | The `looprail` binary, package `looprail`, entry `looprail.main`. It has only `version` so far |
| `blood/internal/<pkg>/` | The port of `looprail/internal/<pkg>`, package and namespace `looprail.<pkg>`, with dots for nested folders, such as `looprail.front.model` |
| `blood/PARITY.md` | Each Go package's test count beside its Blood package's, which `looprail-dev blood parity` writes |

- Blood has no imports, and a member can use another member's public names with no `Dep` in its `package.blood`. So a package's import rule is a test that reads its sources, as `internal/text`'s `it uses no other package of looprail` does.
- Tests go in a sibling `<name>_tests.blood`, one Blood `test` per Go test: a table of cases stays one test. A test runs in the folder `blood` was started in, which looprail-dev makes `blood/`.
- A new folder outside `cmd/` and `internal/` needs its glob in `members`.
- A package from outside the workspace with C sources fails to link on NixOS: vendor it as a workspace member instead. No check fetches one.
- No file can be embedded: generate it into byte-array `const`s of at most 64 KiB each. A bigger one passes `blood check` and fails `blood build`, so the `blood-build` check runs too.

## The toolchain

`nix/packages/blood.nix` packages one release of Blood, and `nix develop` puts its `blood` on the PATH, with nixpkgs' Clang to link with on Linux.

- A Blood standard library, `std-store/`, works only with the exact bytes of the compiler that sealed it. On Linux, patching the release's binaries for NixOS changes those bytes, so the package seals a new `std-store` from the Blood sources of the same tag.
- The wrapper sets `BLOOD_TOOLCHAIN_AUTO=0`, so `blood` never downloads the toolchain a workspace pins: a pin it is not fails, naming the version.

To bump it:

1. In `nix/packages/blood.nix`, set `version`, the three archive hashes, from the release's `SHA256SUMS.txt`, and `srcHash`, which the first build reports.
2. Set `toolchain` in `blood/workspace.blood` to the same version. `blood` refuses a pin older than itself, and `blood_test.nu` fails when the two differ.
3. Re-enter `nix develop`, then run `looprail-dev check blood-check`, `blood-lint`, `blood-build` and `blood-test`. Read the release's `share/migrations/UPGRADE.md` first: Blood keeps no backward compatibility before 1.0.

## The commands

Run them inside `nix develop`. Each runs `blood` in `blood/`.

| Command | Runs | Go's counterpart |
| ------- | ---- | ---------------- |
| `looprail-dev check blood-check` | `blood check`: types and ownership of every package | `vet` |
| `looprail-dev check blood-lint` | `blood lint`, which fails on any finding | `staticcheck` |
| `looprail-dev check blood-build` | `blood build` of each binary, into the check's temp folder | the `looprails` build |
| `looprail-dev check blood-test` | `blood test` of the workspace, none from blood's verdict cache | the Go checks' `-count=1` tests |
| `looprail-dev test blood [pkg...]` | `blood test`, with the cache | `test unit` |
| `looprail-dev test blood-tsan [pkg...]` | `blood test --tsan`, with no cache | `test race` |
| `looprail-dev lint blood` | `blood lint --fix`, then `blood check` and `blood lint` | `lint go` |
| `looprail-dev auto-fix blood` | `blood lint --fix`, the one fixer Blood has: there is no formatter | `auto-fix go` |
| `looprail-dev blood packages` | The packages with a test, as a JSON list for CI's matrix: `blood test` fails on a package with none | `go list ./...` |
| `looprail-dev blood parity` | Writes `blood/PARITY.md`, or with `--check` fails when it is stale | none |

- `blood test` only checks the code a test reaches, which is why `blood-check` and `blood-build` run too.
- `--tsan` builds the tests with ThreadSanitizer, and a test that races fails, printing the report.
- The verdict cache skips a pure test whose code has not changed. `BLOOD_NO_VERDICT_CACHE=1` turns it off, as `blood-tsan`, `--count` and the `blood-test` check do.
- In `test blood`, `--run` is `blood test -k`, `--verbose` its `--show-output` and `--count N` runs it N times.
- CI runs `looprail-dev check all`, which holds the four Blood checks, and one `blood tsan <package>` job per package. Its `blood tests (--tsan)` job passes when each passed.

## Where blood keeps its state

`blood` writes caches under `$HOME/.cache/blood` and a store, `.blood/`, beside the workspace. Git ignores `.blood/`, and looprail-dev moves both into the checkout's scratch folder, under `blood/`, as `blood-env` in `nix/dev/looprail-dev/shared.nu` does.

- `XDG_CACHE_HOME`, `XDG_STATE_HOME`, `BLOOD_OBJ_CACHE` and `BLOOD_PKG_CACHE` move most of it. `blood` still writes `toolchain/` and `plan.key` under `$HOME/.cache/blood`, so looprail-dev gives it a `HOME` of its own too. `BLOOD_CACHE_DIR` moves nothing.
- `BLOOD_DB` points at one store per folder: the checkout, and each staged export the hooks check. A store holds a few hundred MB.
- `BLOOD_OFFLINE=1` keeps it off the network.
- A `blood` run by hand writes `blood/.blood/` and `$HOME/.cache/blood`, as `go` writes its own caches under `$HOME`.

## What is not covered yet

- The checks and CI run on linux amd64 only. The aarch64 Linux and macOS archives are packaged, and nothing builds or runs them.
- `looprail-dev test affected`, and so the pre-push hook's tests, run Go's alone. The push tier's `blood-test` check runs the Blood tests.
- No build stamps a version into the Blood binary: `looprail version` prints `dev (blood)`.
