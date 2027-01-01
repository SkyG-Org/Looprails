# Repository checks

This page covers the repo's read-only checks, the tests that call outside tools, and the Git hooks. The test modes are in [Development](development.md#tests).

## Running checks

Enter `nix develop` and run `looprail-dev check` for the checks affected by your changes. Use `looprail-dev check <name>` for one check. To run every check without path filters, as CI does, use `looprail-dev check --all` or `looprail-dev check all`.

- `looprail-dev check list --affected` shows the local selection used by [the checks looprail](../../.agents/looprails/checks.toml). The [Git hooks](#git-hooks) apply the same path rules within each tier.
- Locally, `security` scans changes for secrets and runs `govulncheck` when `looprail/go.mod` or `looprail/go.sum` changes. The local selection includes `nix-build` only for changes to [package inputs](#git-hooks).
- `--json` prints one object for a named check, such as `{"name":"docs","status":"passed","report":""}`, and `{"checks":[...]}` in execution order for all of them. Progress and tool output go to stderr.
- A status is `passed`, `flaky` or `failed`, as [Failure files](#failure-files) says, and `report` holds the failure. The command exits 1 if any result is `failed` and 0 otherwise.
- `--state` is for a looprail's shell step. It appends each `failed` result to the looprail's `failures` state, and exits 0 even when a check failed.

### Automated checks

- CI runs every check, the auto-fixes and the tests on `main`, the tests under `-race` with one job per Go package. Its `lint` job fails when `looprail-dev auto-fix all` changes a tracked file or leaves an untracked one, which also covers stale generated files.
- The `site` workflow builds and checks the site, as [The website](site.md#how-it-is-checked) says.
- An agent runs only the checks and tests its change touches, and never all of them as a last pass unless its brief asks.

## Fixing what they find

Checks change nothing. Review what a fixer rewrites yourself.

- `looprail-dev auto-fix all` runs every fixer of the registry in `nix/dev/looprail-dev/autofix.nu`. Each rewrites files so the check it names passes: formatting, `go mod tidy`, the Python lint fixes and the generated files. The Python fixers leave alone every file that the checkout's `nix/dev/generated-files.toml` names.
- `looprail-dev auto-fix <group>` or `<fixer>` runs only those. A fixer that fails prints its error and the others still run.
- `looprail-dev lint [go|nix|all]` formats, then runs `go generate`, `go vet` and `staticcheck`, which only report: fix those by hand. `--watch` reruns it when a Go or Nix file changes.

## The checks

The registry in `nix/dev/looprail-dev/check.nu` lists every check and its tier. Each run reads the Go checks' packages and test filters from `nix/dev/go-packages.toml` in the checkout.

- `[check_paths]` maps checks to local path rules. A check with a rule runs when a changed path matches. Checks without a rule always run, except for the separate `nix-build` input filter.
- `[split_coverage]` lists the packages that several filtered runs cover in full. For partial coverage, `test affected --checked` reverses the checks' `-run` and `-skip` filters to run the remaining tests.

| Area                  | Checks                                                                          | What they guard                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| The tree              | `conflicts`, `binaries`, `docs`, `naming`, `security`                           | No merge markers, no compiled executable or object file, the four [docs rules](updating-docs.md#the-rules-every-doc-follows), each repo looprail's title, known vulnerabilities and secrets |
| Formatting            | `go-format`, `nix-format`, `toml-format`, `toml-lint`                           | Formatted Go, Nix and TOML, and TOML that lints with no warning                                                                         |
| Go                    | `vet`, `staticcheck`, `tidy`                                                    | `go vet`, `staticcheck` and a tidy `go.mod`                                                                                             |
| Python                | `python-lint`, `python-format`, `python-types`, `python-unit`, `python-dist`    | Every Python file under `python/` and `nix/dev/` linted, formatted and typed by the package's rules, its unit tests, and the sdist, the pure wheel and one platform wheel per release target. Each must build and pass the archive rules. The host's wheel runs a looprail through its CLI |
| The file format       | `lrp`, `format`, `generated`, `looprails`                                       | A format change has its LRP, the schema matches the loader, generated files match their sources, and every repo looprail loads         |
| The protocols         | `std`, `mcp`, `acp`, `shell`                                                    | The `--std` wire, the MCP tools, the harness argv passed unchanged, and a shell step's environment                                      |
| The front ends        | `parity`, `web`                                                                 | The page, the TUI and MCP show the same run, and the pages and the site work, in jsdom, with headless Chromium for layout              |
| The module's design   | `structure`, `structure-vocabulary`                                             | No new copy, denied import or re-declared vocabulary, as [The structure checks](structure.md) say                                       |
| The repo's own tools  | `tooling`, `nix-build`                                                          | The `looprail-dev` commands and hooks, the tests of `nix/dev/`'s scripts, such as `python_archive_test.py` and `ts_toolchain_test.py`, and the Nix packages when what they are built from changed                                       |

- Go checks run with `-count=1` and a five-minute timeout per `go test` run. A package too slow for one runs as several, each with `run` or `skip` in `nix/dev/go-packages.toml`. None calls a paid model or needs credentials.
- The checks catch regressions. They do not prove backwards compatibility, or replace reviewing a deliberate format or protocol change.
- Nor do they enforce design beyond what `parity` and `structure` name, comment quality, every documentation rule, or deterministic concurrency.

### The lrp check

It compares the checkout with its merge-base with origin/main, and passes on main.

- A format change is a change to the looprail schema beyond its descriptions, to the tables of `internal/spec/since.go`, its top-level `var` declarations, beyond their comments, or to the set of load-rule ids. A rule may be reworded or move file with no LRP.
- The loader already treats `""` as unset for the tmpdir's `max_size` and `on_full`. For those two properties under `$defs.tmpdir.properties`, wrapping the existing `pattern` or `enum`, respectively, in an `anyOf` with `{"const": ""}` first is no format change. The exception covers only that wrapper; changing the constraint, removing the blank alternative, or adding one elsewhere still counts as a format change.
- A format change fails unless it adds a new LRP under `looprail/lrp/proposals/` and bumps `spec.Version`, and that LRP's `since` is the new version. A bump with no new LRP fails too.
- A released migrator is frozen: its test data, for a version at or below the merge-base's, may not change or go.
- It then runs the `internal/spec/migrate` tests, which fail on a missing migrator, fix or before-and-after pair, and migrate the corpus of past-spec looprails.

### The binaries check

- It fails when a tracked or staged file, or without `--staged` an untracked file Git does not ignore, starts with the bytes of an executable or object file: ELF, Mach-O, fat Mach-O or a Java class, PE, wasm or an `ar` archive. Names and extensions do not count, and other binary files, such as images and gzip archives, pass.
- The commit helpers of `looprail-dev`, which skip the hooks, refuse the same files on what they stage, and commit nothing.
- To check that Go code compiles, run `go build -o /dev/null ./...` or `go vet ./...`, never a bare `go build` or `go test -c` in the checkout.

### The generated check

- `looprail-gen` writes the two JSON Schemas, `python/src/looprail/protocol.py`, `python/src/looprail/looprail_model.py` and `python/src/looprail/options.py`. The check fails when a committed one differs from a fresh generation.
- The spec's pages and the reference are built in memory and written nowhere. The check builds them from the checkout, so each failure [The spec page](site.md#the-spec-page) lists fails it.
- It also holds the docs' relative links to files that exist and the glossary's terms to their links, and fails on a retired name of the project or of a command.

### The web check

- It type-checks and lints the pages' TypeScript, with the rules in `looprail/internal/front/lint/README.md`. The lint covers every `.ts` under `front/`, the checks of each `testdata/` folder too.
- `TestRepoTracksNoRawJavaScript`, in `looprail/internal/front/render/rawjs_test.go`, fails on a `.js`, `.mjs` or `.cjs` file that Git tracks or would track anywhere in the repo. Only the vendored scripts that `render/assets/vendor/README.md` lists pass.
- It runs the Expert page, the Simple page and the live page in headless Chromium, against faked and recorded runs, only for what needs a layout: a fit, a scroll, real focus, a colour or a native dialog.
- `TestPageModulesInNode` runs the pure modules. `TestLiveComponents`, `TestSimpleComponents`, `TestLineComponents`, `TestRowComponents` and `TestShellComponents` run the [component tests](../../looprail/internal/front/ts/README.md#component-tests) in Node with jsdom. `TestLineModels` runs the line map's models in Node with no window.
- `TestTheNodeTestsRejectTheirFaults`, in `render/faults_test.go`, puts each fault of `render/testdata/faults.json` in one script through `LOOPRAIL_FAULT`, and runs the Node tests the fault names.
  - They must fail within two minutes on each assertion of the fault's `fails`, a test and the start of its message, and on no error that is not an assertion. `TestCaughtNeedsTheAssertionTheFaultNames` holds that reading.
  - `nix/dev/web_faults.py run OUT [--faults FILE] [ID...]` runs the same faults against the Go and Chromium journeys too. `--faults` reads them from another file in `faults.json`'s format, for old tests whose assertions differ from `faults.json`'s. It keeps every generated file and puts it back after each fault, runs a control with no fault first, and sorts each test as caught, survived, invalid, error or not run.
  - Its doc comment lists its other commands: `order`, `table`, `history`, `parts`, `budget` and `split`. No check runs it; `tooling` runs its tests, `web_faults_test.py`, through `check_test.nu`.
- `TestTheSiteTestsRejectTheirFaults`, in `sitegen/sitetest/faults_test.go`, does the same for `sitetest/testdata/faults.json`: the site's scripts, its templates, the theme-head script and the Go sources the site's and the CLI's tests hold. It reads the outcomes by the same rule, `browsertest.Caught`. A fault with no Node tests is held by Go tests alone, which `web_faults.py run` runs.
- `front/parity`'s replay, `TestTheSameRunShowsTheSameFacts` and `TestAStepsTypedQuestionShowsEveryOption`, runs the page in jsdom the same way, through `ts/expert/core/parity/parity.component.ts`. `check parity` runs the second, and the first runs with the tests alone.
- The dev shell sets `LOOPRAIL_PAGE_MODULES` and `LOOPRAIL_NODE_TYPES` from `nix/dev/page-tests/package-lock.json`. An unset path skips component tests, the unit tests that run in jsdom (the `*.test.ts` that call `loadWindow`) or the `tsconfig.test.json` unit-test type check locally, and fails them in CI. A path with missing modules or declarations fails in either case.
- It builds the site and checks every page, as [The website](site.md#how-it-is-checked) says.
- Its runs share one Chromium, which `browserd` serves from before the first to after the last, on a unix socket only its user may open, and which it stops whether they pass or fail. [One browser](web-baseline/one-browser.md) says how it runs and what it costs.
  - Each binary connects through `LOOPRAIL_BROWSER` and keeps its own contexts, and its tests borrow tabs from its pool, which clears each before it lends it again. A `go test` with the variable unset launches its own browser.
  - A check that asserts a page at several sizes or themes takes them as looks in one load, with `looprailTest.look`. The check shuffles each run's tests and prints each step's span and the browser's use.
- [The web baseline](web-baseline/README.md) times each of its runs from entry to exit, locally and on two CPUs, and its [ledger](web-baseline/ledger.md) lists every assertion group it runs.
- [The toolchain trial](web-baseline/toolchain.md) compares compilers on the whole web check without changing it. No check runs `nix/dev/ts_toolchain.py`; `tooling` runs its tests, `ts_toolchain_test.py`, through `check_test.nu`.
- A missing `tsc`, `biome` or `node` skips its tests, or fails them when `CI` is set.

### Front-end parity

The page, the TUI and the MCP server show the same run, each from `front/model` alone. [Front-end parity](parity.md) says what each part covers, what its failure says, and what to do when you add an event, a field, a reply, a tool or a resource.

## Tests no check runs

`looprail-dev test` runs these, and each test's doc comment says what it checks.

### Command line tests

The `internal/cli` tests hold every node of the command registry, as [Commands](development.md#commands) says: each node is complete, dispatches, completes and prints its help. The help goldens are in `internal/cli/testdata/help/`, and the test's `-update` flag rewrites them. The completion tests source the script in bash, zsh, fish and nushell, and a missing shell skips its test.

### Size and startup

- The `nix build` of `looprail` fails when the Linux binary is over its size budget, `maxSize` in `nix/packages/looprail.nix`, and CI's `nix build` job builds it.
  - The MCP SDK links `encoding/gob`, which its `mcp` package uses for page cursors, and `segmentio/encoding`, through its `internal/json`. The two come to about 250 KB. Release v1.9.1 still links both, so only a change upstream can drop them.
  - To check a newer release, copy `go.mod` and `go.sum` out of the checkout, `go get -modfile=<copy> github.com/modelcontextprotocol/go-sdk@latest`, then look for `encoding/gob` and `segmentio` in `go list -modfile=<copy> -deps ./cmd/looprail`.
- The binary parses no template. `go generate` runs `internal/tmplgen`, which turns the templates of the pages, the Simple page's parts and the spec's pages into typed Go renderers, `tmpl_gen.go` in each package, which Git ignores. So the linker keeps no exported method for a name `text/template` looks up as it runs.
  - Built with Go 1.27.5 as `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w -X main.version=audit" ./cmd/looprail` from `looprail/`, the binary was 31,043,744 bytes before the renderers, at `e40a2a58`, and 28,471,456 bytes with them: 2,572,288 bytes, or 8.3%, less.
  - `TestTheBinaryLinksNoTemplate` in `internal/tmplgen` fails when a package the binary links, but termenv, imports `text/template` or `html/template`, when one embeds or packs a `.tmpl` file, or, without `-short`, when the built binary holds `text/template.(*state).evalField`. termenv only names `text/template`'s `FuncMap` type, which the binary never runs.
  - A new page or fragment is a template that a target of `internal/tmplgen` lists, rendered by the function the target names. The Simple page's parts are the target's `Parts`, from which tmplgen writes `simple.Parts` and their renderers, so the list is in one place, and `TestThePartsAreTheTemplatesParts` in `internal/front/web/simple` fails when the template's `data-part`s are not that list. A template that does not parse, escape or type-check fails `go generate`, naming its file, line and column.
  - tmplgen escapes each entry and each part as `html/template` does when it first runs it, and fails on an action of an HTML template that holds no escaper, so a part no entry calls is still escaped.
  - The renderers escape with `html/template`'s own escapers, which `internal/htmlsafe/escgen` copies from the toolchain's `html/template` and `text/template` sources into `internal/htmlsafe/escape_gen.go`, which Git ignores, as `go generate` runs. So a Go release that fixes `html/template`'s escaping fixes the binary's. `go generate` fails when a release moves a declaration escgen leaves out or takes, and `TestTheEscapersAreTheToolchains` there fails when `escape_gen.go` is not what the toolchain's sources give.
  - `TestTheRenderersMatchTheTemplates` there runs each HTML package's parity test with the build tag `tmplparity`, under which `internal/htmlsafe`'s content types are `html/template`'s, and which holds each renderer to its template run by `html/template`, byte for byte. The spec's pages are held to theirs by `TestTheGeneratedBodiesAreTheTemplates` in `internal/docgen/specdoc`.
- `TestStartupStaysLight` in `cmd/looprail` fails when package init, which every command pays, allocates over its budget. It reads the runtime's own counts, which are the same on every machine.
- `BenchmarkStartup` there times `version`, `statusline`, `validate`, `render` and `spec`, each a process of its own, on synthetic looprails. Compare two commits' runs with benchstat.
  - The targets are 5 ms for `version` and `statusline`, and 40 ms for `spec`. Run `go test -run '^$' -bench BenchmarkStartup -count 5 ./cmd/looprail/` from `looprail/` on a quiet machine, since a busy one swamps a process's start.
  - Most of `spec`'s time goes to loading every example looprail that should fail, to print its error (`exampleErrors` in `internal/docgen/specdoc`).

### Harness contract tests

A contract test checks that an outside tool still behaves as looprail expects. `TestACPContract*`, in `internal/agent/harness`, start each built-in harness with an empty `HOME`, and with no harness's settings and no provider's key or token from your environment (`acptest.IsolatedEnv`), and check the ACP handshake. Others check a read-only session, a blocking tool call and a compaction.

- `nix develop` provides `claude-agent-acp`, `codex-acp` and `pi-acp`. The others come from your machine's PATH.
- A missing binary skips its test, or fails it when `LOOPRAIL_HARNESS_TESTS=1` is set.
- The claude tests run against a fake Anthropic API and need no login. A test that prompts another harness's real model uses your own login, so it skips unless `LOOPRAIL_PAID_TESTS=1` is set.
- `LOOPRAIL_BLOCKING_TOOL_WAIT`, a Go duration, sets how long the blocking tool waits. A run longer than `go test`'s `-timeout` needs that flag raised, with `go test` from `looprail/`.
- No CI job runs them, and the `acp` check leaves them out, because they run the tools on your PATH.

**The sign-in contract.** `TestACPContractAuth`, in `internal/agent/harness`, starts each built-in harness to sign in, with an empty `HOME` and a browser stand-in first on `PATH`. It checks what [Signing in to agent harnesses](../../site/mds/harness-sign-in.md) relies on, against `authContracts`, and logs each harness's row of this table:

| Harness | Methods it advertises | `auth_required` from `session/new` | `authenticate` | Link the stand-in catches |
| ------- | --------------------- | ---------------------------------- | -------------- | ------------------------- |
| claude-agent-acp 0.112.0 | `claude-login`, `console-login`, both `terminal` | No: it takes a session, so a check calls it unconfirmed and a run finds out at the prompt | Not called: no `agent` method | None: the terminal method prints its own |
| codex-acp 2.9.0 | `api-key`, `chat-gpt`, both `agent` | Yes | `chat-gpt` blocks until the browser comes back | Yes, its `redirect_uri` on `127.0.0.1:1455` |
| grok | `grok.com`, `agent` | Yes | Blocks while the device code waits | Yes, a device-code link, which needs the network |
| goose 1.60.2 | `goose-provider`, `agent` | No: a missing provider is an internal error | Returns at once and signs nothing in | None |
| pi-acp 0.0.35 | `pi_terminal_login`, `terminal` | Yes | Not called: no `agent` method | None: pi draws its own login screen |

- Whether `authenticate` returns once the sign-in completes needs a person, so no test proves it. The fake of `internal/agent/acptest` stands in for each shape, and `internal/harnessauth`'s tests drive the form through it.
- A harness that is not on `PATH` skips its case, as above.

### pi extension, OpenCode plugin and page module tests

`looprail/internal/install/pi` tests and lints the pi extension that `looprail install` writes, and `looprail/internal/install/opencode` the OpenCode plugin, with the `node`, `tsc`, `biome` and `pi` of `nix develop`. The OpenCode plugin's type check takes `@types/node` from the `pi` on `PATH`. `TestPageModulesInNode` runs `node --test` on every `*.test.ts` under `looprail/internal/front/ts/`, so a new module's test needs no change to it. A missing tool skips either, or fails it when `CI` is set.

### System One live tests

`TestLive*`, in `looprail/internal/systemone/live_test.go`, make real calls to each decision-model provider preset, with that provider's API key from the environment.

- They skip under `-short`, when their key is not set, and when the provider is overloaded or unreachable.
- With `LOOPRAIL_HARNESS_TESTS=1`, every skip except `-short` is a failure.
- The offline tests check each preset against the fake server in `systemonetest`.

## What the tests leave out

These areas are accepted as untested. A change of mind means adding the job or the measure and taking the line out of this table.

| Area                  | Not tested                                                              | What covers part of it                                         |
| --------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------- |
| Platforms             | linux arm64 and darwin arm64: every check and test runs on linux amd64  | `nix-build` cross-compiles every release target, but runs none. The Python release's `run-cli` job runs each target's bundled CLI on a runner of that target |
| System One live calls | No CI job has an API key, so none calls a real provider                 | The fake backend and the offline tests                         |
| The page's scripts    | Nothing measures which lines of the page's scripts the tests reach      | Headless Chromium tests and the build's strict `tsc`           |
| Smaller               | The spec loader has no fuzz target                                      | The `format` check's tests of the loader                       |

## Failure files

- A check that fails runs once more on its own, and passes if that rerun passes. Nothing is skipped.
- A check that fails both runs exits 1 and writes the rerun's output to `.tmp/checks/<name>.failure`.
- A check that passes only on the rerun is flaky: it writes the first failure's output to `.tmp/checks/<name>.flaky`, says so on stderr and exits 0.
- A check that passes removes the file it did not write. `.tmp/` is ignored by Git.

## Git hooks

`nix develop` registers the repo's hooks: entered inside a checkout, it sets `git config core.hooksPath .githooks`. The path is relative, so each worktree runs the hook files of its own branch. A value that points somewhere else is left alone, and the shell says so on entry.

| Hook         | Runs                                                                        | On                                                  |
| ------------ | --------------------------------------------------------------------------- | --------------------------------------------------- |
| `pre-commit` | `looprail-dev hook pre-commit` runs affected `commit` checks and adds `security` to scan staged changes for secrets. | The Git index, with `--staged` |
| `pre-push`   | `looprail-dev hook pre-push` runs affected `push` checks, then `looprail-dev test affected --checked <names>` for the packages and tests those checks did not cover. | Changes since the merge base with `origin/main`, including uncommitted changes |

- Pre-push scans the full history of all refs for secrets because Git can push branches other than `HEAD`.
- Each hook reports every failure and stops the commit or push if anything failed.
- Skip a hook once with `git commit --no-verify` or `git push --no-verify`.
- Hooks are local and can be skipped. They are not a server-side merge check or a security boundary.

To run a hook's checks yourself:

```sh
looprail-dev hook pre-commit
looprail-dev check tidy --staged
```

- **The staged export.** A `--staged` check runs on a copy of the staged files, outside the checkout, so untracked files and unstaged edits cannot make it pass. Ignored local files and Git submodules are missing from it, so checks must not need them.
- **The Nix build.** `nix-build` builds the packages listed in `nix_build` when a file under `nix_build_sources` changes. Local selection ignores `.go` files under `looprail/` and Markdown under `docs/` and `site/mds/` for this check. The build refuses untracked inputs, so review and stage them first.
- **A hash mismatch.** After a dependency change causes one, review the update, then set `vendorHash` in `flake.nix` to the reported `got:` hash.
