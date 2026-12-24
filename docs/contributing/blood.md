# The Blood rewrite

This page covers `blood/`, where the Go code under `looprail/` is being rewritten in [Blood](https://github.com/anomalyco/blood), package by package: its layout, the toolchain and the commands. [Porting a Go package to Blood](blood-porting.md) says how to port one package and what Blood does differently from Go. Blood is pre-alpha. The Go code stays the shipped one, and its checks and tests stay as [Development](development.md) and [Repository checks](checks.md) say.

## The layout

`blood/` is one Blood workspace, laid out as `looprail/` is, so each Go package has its Blood package at the same path.

| Path | Holds |
| ---- | ----- |
| `blood/workspace.blood` | The members, by glob, and the toolchain pin |
| `blood/cmd/looprail/` | The `looprail` binary, package `looprail`, entry `looprail.main`. It has only `version` so far |
| `blood/internal/<pkg>/` | The port of `looprail/internal/<pkg>`, package and namespace `looprail.<pkg>`, with dots for nested folders, such as `looprail.front.model` |
| `blood/vendor/<pkg>/` | A package of Blood's own, copied in, package and namespace `<pkg>`, as [Vendored packages](#vendored-packages) says |
| `blood/internal/agent/acp/` | The ACP wire types that Go's harness takes from acp-go-sdk, which has no Blood port |
| `blood/internal/agent/rpc/` | The JSON-RPC connection that ACP and MCP share, on the vendored `jsonrpc`. It has no Go package of its own |
| `blood/internal/agent/mcp/` | The MCP layer Go takes from go-sdk, as [The MCP layer in Blood](blood-mcp.md) says. It has no Go package of its own |
| `blood/internal/agent/acptest/fake/` | The binary of `acptest`'s fake agent, which its tests build |
| `blood/internal/run/rundir/holdrun/` | A binary that holds a run's record until `SIGINT`, which the tests of `run/rundir` build: [The run folder in Blood](blood-rundir.md) |
| `blood/internal/front/tui/` | The run's screen, rewritten on the vendored `tui`, as [The terminal UI on pkg/tui](blood-tui.md) says |
| `blood/internal/scriptworker/` | The client of the Go program `looprail/cmd/looprail-scriptworker`, which runs jq and Starlark: [The script worker](blood-scriptworker.md). It has no Go package of its own |
| `blood/internal/gostd/` | What looprail reads of Go's standard library that std lacks: functions of `strings`, `strconv`, `path/filepath`, `net/url` and `time`, such as `strings.TrimSpace`, `strconv.Quote` and `time.ParseDuration`, and `fmt.Sprint` of a float64. Held to Go by `testdata/gen.go`. No Go package |
| `blood/internal/mdx/` | The Markdown that `lrinfo`, `front/web/simple`, `front/tui` and `sitegen/guide` render, on the vendored `md`: [Blood's Markdown beside Go's](blood-markdown.md). It has no Go package of its own |
| `blood/<pkg>/` | The port of a package outside `internal/`, such as `bgtask`, `lrp` and `sitegen/highlight`, package and namespace `looprail.<pkg>`, such as `looprail.sitegen.highlight` |
| `blood/internal/httpd/`, `blood/internal/httpclient/` | looprail's HTTP server and client over the vendored `http`, which stand in for Go's `net/http`, so they have no Go package at their path |
| `blood/internal/structure/` | The structure gates, Go's `internal/structure` for the Blood tree, and the table of Go's imports that holds each package to its Go package's: [The structure rules in Blood](blood-structure.md) |
| `blood/PARITY.md` | Each Go package's test count beside its Blood package's, which `looprail-dev blood parity` writes |

- Blood has no imports, and a member can use another member's public names with no `Dep` in its `package.blood`. So a package's import rule is a test that reads its sources, as `internal/text`'s `it uses no other package of looprail` does.
- `looprail.gostd` stands with std in that rule, as Go's packages import `strings`, `strconv`, `path/filepath` and `net/url` freely. Each import test lets any package use it, with the same one-line comment. Nothing goes in it that std does with Go's results.
- Tests go in a sibling `<name>_tests.blood`, one Blood `test` per Go test: a table of cases stays one test. A test runs in the folder `blood` was started in, which looprail-dev makes `blood/`.
- A new folder that no glob of `members` takes in needs its own: `looprail-dev check tooling` fails on a package that none does.
- A package from outside the workspace with C sources fails to link on NixOS: vendor it as a workspace member instead. No check fetches one.
- `internal/procgroup/libc` is the one package that declares C symbols of its own, for the calls std binds nowhere. A new one goes there.
- A `Dep` with a `.Path` source must be a workspace member, so a vendored package is one, under `vendor/*`.
- No file can be embedded: `looprail-dev gen` writes it into `const`s of at most 64 KiB each, as [Embedded files](blood-embed.md) says. A byte array much bigger passes `blood check` and fails `blood build`, so the `blood-build` check runs too.

## Vendored packages

The checks run `blood` offline, so a package of Blood's own that a port uses is copied into `blood/vendor/`, from the Blood release the toolchain pins.

| Package | Used by | From |
| ------- | ------- | ---- |
| `regex` | `internal/spec/schema`, for `pattern` and `patternProperties`, `internal/run/operator`, and `internal/spec/migrate`'s check of shell steps | `pkg/regex` of Blood v0.0.20, commit `aca318dd3399` |
| `toml` | `internal/spec/tomldoc`, `internal/run/operator`'s proposals, the spans `internal/spec/migrate` edits by, and the tests of `internal/spec/schema` | `pkg/toml` of Blood v0.0.20, commit `aca318dd3399` |
| `jsonrpc` | `internal/agent/acp`, the ACP connection of `internal/agent/harness` and `acptest` | `pkg/jsonrpc` of Blood v0.0.20, commit `aca318dd3399` |
| `regex` | `internal/spec/schema`, for `pattern` and `patternProperties` | `pkg/regex` of Blood v0.0.20, commit `aca318dd3399` |
| `toml` | `internal/spec/tomldoc`, and the tests of `internal/spec/schema` | `pkg/toml` of Blood v0.0.20, commit `aca318dd3399` |
| `jsonrpc` | `internal/agent/rpc`, `internal/agent/acp`, `internal/agent/mcp`, the ACP connection of `internal/agent/harness` and `acptest` | `pkg/jsonrpc` of Blood v0.0.20, commit `aca318dd3399` |
| `tui` | `internal/front/tui`, as [The terminal UI on pkg/tui](blood-tui.md) says | `pkg/tui` of Blood v0.0.20, commit `aca318dd3399` |
| `terminal` | `tui`: the terminal host, raw mode, input decoding and colour detection | `pkg/terminal` of Blood v0.0.20, commit `aca318dd3399` |
| `ansi` | `terminal`: its control sequence scanner | `pkg/ansi` of Blood v0.0.20, commit `aca318dd3399` |
| `ui.tokens`, in `vendor/ui-tokens` | `tui` and `terminal`: the theme, key names, widths and wrapping | `pkg/ui/tokens` of Blood v0.0.20, commit `aca318dd3399` |
| `ui.doc`, in `vendor/ui-doc` | `tui`: the document behind a text input | `pkg/ui/doc` of Blood v0.0.20, commit `aca318dd3399` |
| `fuzzy` | `tui`: the matcher of its command filter | `pkg/fuzzy` of Blood v0.0.20, commit `aca318dd3399` |
| `md` | `internal/mdx`: Markdown read as CommonMark and GFM, as [Blood's Markdown beside Go's](blood-markdown.md) says | `pkg/md` of Blood v0.0.20, commit `aca318dd3399` |

- A vendored copy holds the package's sources, `README.md` and Blood's `LICENSE`, and `regex`, `terminal` and `ui.tokens`, whose tables are Unicode's data, Blood's `UNICODE-LICENSE.txt` too. `terminal` leaves out its `AGENTS.md`, which is for Blood's own tree. `tui` keeps its `README.md` and `INTERFACE.md` as `.txt` files, since their long lines break the docs rules.
| `jsonrpc` | `internal/agent/acp`, the ACP connection of `internal/agent/harness` and `acptest`, and `internal/scriptworker`'s protocol | `pkg/jsonrpc` of Blood v0.0.20, commit `aca318dd3399` |
| `ansi` | `internal/front/ui`, for escapes, and `terminal` | `pkg/ansi` of Blood v0.0.20, commit `aca318dd3399` |
| `ui.tokens`, in `vendor/ui-tokens` | `terminal` | `pkg/ui/tokens` of Blood v0.0.20, commit `aca318dd3399` |
| `terminal` | `internal/front/ui`, for colour depth, styles and the terminal's answers | `pkg/terminal` of Blood v0.0.20, commit `aca318dd3399` |

- A vendored copy holds the package's sources, `README.md` and Blood's `LICENSE`, and `regex`, `terminal` and `ui.tokens`, whose tables are Unicode's data, Blood's `UNICODE-LICENSE.txt` too.
| `http`, with `http.tls` in `vendor/http/tls` | `internal/httpd`, `internal/httpclient`, `systemone` and the HTTP link of `internal/agent/mcp`: the HTTP server and client | `pkg/http` of Blood v0.0.20, commit `aca318dd3399`, less `h3` |
| `tls`, with `tls.io` in `vendor/tls/io` | `http`'s HTTPS client | `pkg/tls` of Blood v0.0.20, commit `aca318dd3399` |
| `schedule` | `http`'s retries | `pkg/schedule` of Blood v0.0.20, commit `aca318dd3399` |
| `http` | `internal/front/render`, whose pages are built on `http.HtmlBuf` | `html.blood` of `pkg/http` of Blood v0.0.20, commit `aca318dd3399`, alone |
| `jsonrpc` | `internal/agent/rpc`, `internal/agent/acp`, `internal/agent/mcp`, the ACP connection of `internal/agent/harness` and `acptest`, and `internal/scriptworker`'s protocol | `pkg/jsonrpc` of Blood v0.0.20, commit `aca318dd3399` |

- A vendored copy holds the package's sources, `README.md` and Blood's `LICENSE`, and `regex`, whose UCD tables are Unicode's data, Blood's `UNICODE-LICENSE.txt` too.
- It leaves out its `*_tests.blood`, so `blood-test` runs none of them: they test Blood, and some need its `verify` package. The tests of `internal/spec/schema` hold what looprail needs of `regex` and `toml`.
- Its `package.blood` drops `test_deps` and `batches`, whose paths name Blood's own tree. A `Dep` on another vendored package gets a `.Path` source, as `tui`'s on `terminal` does.
- It leaves out its `*_tests.blood`, so `blood-test` runs none of them: they test Blood, and some need its `verify` package. The tests of `internal/spec/schema` and `internal/spec/tomldoc` hold what looprail needs of `regex` and `toml`.
- Its `package.blood` drops `test_deps` and `batches`, whose paths name Blood's own tree.
- `blood lint` lints every member, and reads `blood-lint.json` only at the workspace's root, so no rule can be allowed for one package. `blood/vendor/regex-lint.patch` holds the changes that clear `regex`'s findings, none of which changes what it does.
- `blood/vendor/tui-lint.patch` likewise holds the changes that clear the findings of `terminal` and `fuzzy`: five large structs lose `Copy`, one loop reserves before it grows, and one discarded `try` becomes a `truncate`.
- It also holds one fix to `ui.tokens`: its DTCG colour parser checks a character boundary before it slices a value at `oklch(` or at a hue's unit, where Blood's `dtcg.blood` traps on a multi-byte character. `internal/front/tui`'s `tokens_tests.blood` tests it.
- `blood/vendor/md-lint.patch` holds the one change that clears `md`'s finding: its 36,914-byte entity table loses `Copy`. Its `package.blood` names its `ansi` by `.Path`, and it keeps its `README.md` and its `inline/` folder.
- `toml`, `jsonrpc`, `tui`, `ansi` and `ui.doc` have no finding and no change.
- `toml` and `jsonrpc` have no finding and no change.
- On 2026-12-24 `blood/vendor/jsonrpc` was compared byte for byte with `pkg/jsonrpc` of the `bloodSrc` store path, whose hash is `srcHash`. Its five sources and `README.md` are the same bytes. It lacks `client_batch_tests.blood` and `jsonrpc_tests.blood`, adds the source's root `LICENSE`, and its `package.blood` drops `batches` and ends with a newline.
- Its `package.blood` drops `test_deps` and `batches`, whose paths name Blood's own tree. `terminal`'s drops its `test_caps` too.
- `blood lint` lints every member, and reads `blood-lint.json` only at the workspace's root, so no rule can be allowed for one package. `blood/vendor/regex-lint.patch` holds the changes that clear `regex`'s findings, none of which changes what it does.
- `blood/vendor/tui-lint.patch` holds the same for `terminal`: it drops `Copy` from five large structs and reads one discarded `try`. Its `package.blood` names its `ansi` and `ui.tokens` by `.Path`.
- `toml`, `jsonrpc` and `ansi` have no finding and no change.
- `http` leaves out `h3` and `refusals/`, Blood's compile-fail cases, and its `package.blood` drops `unloaded`, which names them. `tls` leaves out `tls-audit-onboarding.md`, and `http` and `tls/io` their `README.md`, whose long lines break the docs rules: read them in Blood's source.
- `blood/vendor/http-lint.patch` and `tls-lint.patch` clear 11 of their 28 findings, none of which changes what they do. `schedule` has none.
- The other 17 are `large_copy_struct`, which `blood/blood-lint.json` allows for the whole workspace. Dropping `Copy` from those structs cascades into fixed arrays of `tls`'s curve arithmetic and into every user of its `Cert`, a rewrite of unaudited cryptography.
- `vendor/tls/io` and `vendor/http/tls` are packages of their own, so `members` names them: `vendor/*` takes one level.
- Blood's own documentation calls `tls` and `http`'s TLS early pre-alpha and unaudited. The owner chose on 2026-12-24 to make looprail's HTTPS on them. Updating `tls` is a deliberate act: read its changes before you bump the commit above. [HTTP in Blood](blood-http.md) says what looprail adds over `http` and what it lacks beside Go's.
- `http` holds only `html.blood`, less `Response.html`, and `html_support.blood`, which copies the four items it reads from `http.blood`. Each change is marked `looprail:`. Vendoring the whole package replaces both files.
- `looprail-dev blood parity` lists each as a Blood package with no Go one, and counts it as ported in the total.

To update one, after a toolchain bump:

1. Take `pkg/<pkg>` of the Blood source that `nix/packages/blood.nix` fetches as `bloodSrc`, in the Nix store. Or, in a scratch project outside the checkout, run `blood pkg add <pkg>`, then `blood pkg fetch`: the copy lands under `$HOME/.cache/blood/pkgs/`, named by its hash, and `package.lock` names its commit.
2. Replace `blood/vendor/<pkg>/` with it, less its `*_tests.blood`, and keep `LICENSE` and `UNICODE-LICENSE.txt`, which are at the root of Blood's source. Drop `test_deps` and `batches` from its `package.blood`.
3. For `regex`, apply `regex-lint.patch` with `patch -p1` in `blood/vendor/`, for `terminal`, `fuzzy` and `ui.tokens` `tui-lint.patch`, and for `md` `md-lint.patch`, or fix the findings `looprail-dev check blood-lint` names and write the patch again. Give `tui`, `terminal` and `md` their `.Path` sources again.
3. For `regex` and `terminal`, apply `regex-lint.patch` and `tui-lint.patch` with `patch -p1` in `blood/vendor/`, or fix the findings `looprail-dev check blood-lint` names and write the patch again.
3. For `regex`, `http` and `tls`, apply `<pkg>-lint.patch` with `patch -p1` in `blood/vendor/`, or fix the findings `looprail-dev check blood-lint` names and write the patch again.
4. Set the commit in the table above, then run `looprail-dev check blood-check`, `blood-lint` and `blood-test`. A change in what `regex` reads or matches fails `internal/spec/schema`'s pattern tests: update the pages [Where Blood differs from Go](blood-porting.md#where-blood-differs-from-go) links to.

## The toolchain

`nix/packages/blood.nix` packages one release of Blood, and `nix develop` puts its `blood` on the PATH, with nixpkgs' Clang to link with on Linux.

- A Blood standard library, `std-store/`, works only with the exact bytes of the compiler that sealed it. On Linux, patching the release's binaries for NixOS changes those bytes, so the package seals a new `std-store` from the Blood sources of the same tag.
- The wrapper sets `BLOOD_TOOLCHAIN_AUTO=0`, so `blood` never downloads the toolchain a workspace pins: a pin it is not fails, naming the version.

To bump it:

1. In `nix/packages/blood.nix`, set `version`, the three archive hashes, from the release's `SHA256SUMS.txt`, and `srcHash`, which the first build reports.
2. Set `toolchain` in `blood/workspace.blood` to the same version. `blood` refuses a pin older than itself, and `blood_test.nu` fails when the two differ.
3. Update each vendored package to the new tag, as [Vendored packages](#vendored-packages) says.
4. Re-enter `nix develop`, then run `looprail-dev check blood-check`, `blood-lint`, `blood-build` and `blood-test`. Read the release's `share/migrations/UPGRADE.md` first: Blood keeps no backward compatibility before 1.0.

## Vendored packages

`blood/vendor/`, which `members` holds, keeps a copy of each package from outside the workspace that the ports use. A member that uses one names it in a `Dep` with its `.Path` and `allow_ffi: true`, as `internal/procpty` does: without it the package's C code is not linked into the member's tests.

| Folder | Holds | Used by |
| ------ | ----- | ------- |
| `blood/vendor/pty/` | `pkg/pty` of the Blood sources of the pinned tag, with Blood's `LICENSE` and one change of ours: `SpawnOptions.argv0`, so a program found in `PATH` keeps `argv[0]` as it is given, as Go's `exec.Command` does | `internal/procpty` |

To update `pty` to the tag the toolchain pins:

1. Replace `blood/vendor/pty/` with `pkg/pty/` of the Blood sources of that tag, from [github.com/anomalyco/blood](https://github.com/anomalyco/blood), and copy their `LICENSE` beside it.
2. Delete `pty_tests.blood`. One of its tests runs `sleep` from `/usr/bin:/bin`, which NixOS lacks, and `internal/procpty`'s tests run the package instead. With no test, `looprail-dev blood packages` leaves it out of CI's matrix.
3. Delete the `batches` field of its `package.blood`, whose paths are those of Blood's own workspace.
4. Make our change again, unless the tag has its own way to set `argv[0]`: the lines marked `looprail:` in `pty.blood` and `pty.c` add `SpawnOptions.argv0`, and pass `blood_pty_spawn` the program to run before the child's `argv`.
5. Run `looprail-dev test blood-tsan internal/procpty`.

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
- A throwaway Go program outside the checkout may import `internal/` packages when its module path starts with `github.com/SkyG-Org/Looprail/looprail/`, with a `replace` of the looprail module to a checkout. That checkout needs `go generate`'s files, such as `lrp/pack_gen.go`, or `lrp` does not build.
- Its Blood side is a scratch workspace outside the checkout, holding copies of the packages it reaches and a binary that reads the same cases, as [Porting a Go package to Blood](blood-porting.md#tests) says of symbolic links.

## Where blood keeps its state

`blood` writes caches under `$HOME/.cache/blood` and a store, `.blood/`, beside the workspace. Git ignores `.blood/`, and looprail-dev moves both into the checkout's scratch folder, under `blood/`, as `blood-env` in `nix/dev/looprail-dev/shared.nu` does.

- `XDG_CACHE_HOME`, `XDG_STATE_HOME`, `BLOOD_OBJ_CACHE` and `BLOOD_PKG_CACHE` move most of it. `blood` still writes `toolchain/` and `plan.key` under `$HOME/.cache/blood`, so looprail-dev gives it a `HOME` of its own too. `BLOOD_CACHE_DIR` moves nothing.
- `BLOOD_DB` points at one store per folder: the checkout, and each staged export the hooks check. A store holds a few hundred MB.
- `BLOOD_OFFLINE=1` keeps it off the network.
- A `blood` run by hand writes `blood/.blood/` and `$HOME/.cache/blood`, as `go` writes its own caches under `$HOME`.

## The Nix build

`nix build .#looprail-blood` builds `looprail.main` with `nix/packages/looprail-blood.nix`, beside the Go package, which stays the shipped one. It reaches no network: the packages from outside the workspace are members under `vendor/`, and the standard library is the sealed `std-store` of `blood.nix`. Its output is the same bytes on every build.

- It writes `cmd/looprail/version_gen.blood` first, with the `-dev` version of `nix/packages/version.nix`, so `looprail version` prints what the Go package's does, such as `2026.12.24-dev+51589ea (spec 1.2.8)`. The tracked file says `dev`, as a plain `go build` does.
- On Linux it is one static executable, linked against musl, as `--target <arch>-unknown-linux-musl` with `BLOOD_MUSL_SYSROOT` links it. A plain `blood build` links the build machine's glibc dynamically, through a Nix store path, and runs nowhere else.
- nixpkgs' wrapped clang compiles the C sources against glibc's headers, with fortify calls musl lacks. So `BLOOD_CC` is a script that runs the unwrapped clang with musl's headers, compiler-rt in place of libgcc, and lld.
- `.#packages.aarch64-linux.looprail-blood` builds the arm64 one natively, or under QEMU on an amd64 host whose Nix lists `aarch64-linux` in `extra-platforms`.
- On macOS it links `libSystem` dynamically, as Go does: Apple ships no static C library. No one has built it there yet.
- It checks the stamped version, that the Linux binary is static, and the Go package's size budget of 31,000,000 bytes.
- A binary whose package reaches a member with C sources of its own, such as `internal/browser`, names that member in a `Dep` with `allow_ffi: true`, or its link fails with `undefined symbol`.

## What is not covered yet

- The checks and CI run on linux amd64 only. The aarch64 Linux and macOS archives are packaged, and no check builds or runs them.
- `looprail-dev test affected`, and so the pre-push hook's tests, run Go's alone. The push tier's `blood-test` check runs the Blood tests.
- `looprail-dev check blood-build` builds the dynamic, unstamped binary. Only `nix build .#looprail-blood` stamps and links it statically, and no check runs that yet.
