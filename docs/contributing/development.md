# Development

This page covers working on this repo's code: the environment, where code goes, code style, versioning, tests, generated files and which doc a change updates. The rules an agent follows are in [AGENTS.md](../../AGENTS.md) and the skills it names, and the checks in [Repository checks](checks.md).

## Environment

`nix develop` (`nix/dev/shell.nix`) is the development environment. The flake provides every tool needed to build, test and run the code, so use it rather than system tools.

- `looprail-dev` is on the PATH inside `nix develop`.
- Entering it registers the repo's Git hooks, as [Git hooks](checks.md#git-hooks) says.
- On Linux it provides the `chromium` the browser tests run. It is wrapped with `DBUS_SESSION_BUS_ADDRESS=disabled:`, so its launches stay off the desktop's session bus, whose `xdg-desktop-portal` leaks memory on each one.
- It also provides `dbus-daemon`, which the notifier's test starts as a private session bus with no services, so no test reaches the desktop.

`looprail-dev` has two kinds of commands:

- The day-to-day commands for working on the code: `check`, `hook`, `auto-fix`, `lint`, `test`, `gen`, `diff`, `scratch`, `run` and `demo`.
- The workflow helpers, the shell steps of the looprails in `.agents/looprails/`: `merge`, `branch`, `worktree`, `ticket`, `task`, `pr`, `scope`, `wave`, `followup`, `planned`, `release`, `fix-main` and `decide`.

Each use is one nushell module in `nix/dev/looprail-dev/`, and the helpers several uses share are in `shared.nu`. A use with one action of its own is a top-level command, such as `looprail-dev diff`. A use with several nests them as `looprail-dev <group> <action>`, such as `looprail-dev merge start`.

Run `looprail-dev --help` for the list of commands, and `looprail-dev <command> --help` for what one does and its flags. That help is the reference for humans and agents alike, and this page does not repeat it. `nix/dev/looprail-dev/cli.nu` builds it from the commands' signatures, and prints it on stdout. A bare `looprail-dev`, or a group such as `looprail-dev merge` with no action, prints the help on stderr and exits 2. An unknown word prints `looprail-dev: "<words>" is not a command` and exits 2.

**Temp files and diffs.**

- Inside a looprail run, `looprail-dev` keeps its temp files, and `go`'s, in the run's `TMPDIR` and `GOTMPDIR`. Every looprail of `.agents/looprails/` declares them in `[config.tmpdirs]` ([Where the temp folders go](../../site/mds/run-folder.md#where-the-temp-folders-go)).
- Outside a run it keeps them in the checkout's scratch folder, and makes that folder on first use. `looprail-dev scratch` prints it, for the commands run outside `looprail-dev`. The folder is in one of two places:
  - `/tmp/lrt-<uid>/<hash of the checkout path>` when `/tmp` is on disk. `looprail-dev` makes `/tmp/lrt-<uid>` with mode 0700.
  - `lrt/<hash of the checkout path>` under `$XDG_CACHE_HOME` or `~/.cache` when `/tmp` is a tmpfs, which fills up, or its type cannot be read, or `/tmp/lrt-<uid>` is a symlink or belongs to another user.
- `looprail-dev` deletes a worktree's scratch folder from both places when it removes the worktree: `looprail-dev worktree remove`, `looprail-dev pr scrap`, and `looprail-dev fix-main push` once it pushed the fix. A worktree removed with plain `git worktree remove` leaves its folder behind.
- `looprail-dev diff [remote/branch]` fetches the named branch (default `origin/main`) and prints a patch from its merge base with HEAD to the current worktree. It includes committed changes, staged and unstaged edits, and non-ignored untracked files. Each invocation uses a temporary index. A binary file shows as one `Binary files ... differ` line, without its bytes.

`looprail-dev` runs the main checkout's `nix/dev/looprail-dev/*.nu` on every call, so a running looprail, the MCP server and an open shell all pick up a change to them on the next call. The main checkout is the one the worktrees hang off, found through `git rev-parse --git-common-dir`.

- The launcher, `nix/dev/looprail-dev-launcher.sh`, picks the scripts, and `looprail-dev check tooling` tests its choice.
- The launcher quotes each argument that is not a plain word, and the value of a `--name=VALUE` by the same rule, so `--issue=7` stays a number. That way a flag value or a positional that starts with `-`, such as an issue titled `--json: …`, reaches the command whole. `nu main.nu <args>` would leave such an argument unquoted, and split it or run it. Only an argument that is one flag-shaped word, such as `--json` or `-x`, is still read as a flag where a positional is expected.
- It hands nu `source <dir>/main.nu; main <args>` to run. When an argument is `-h` or `--help`, the launcher instead hands nu `looprail-dev-help` (`nix/dev/looprail-dev/cli.nu`) the line it would have run and the arguments, which prints looprail-dev's own help for the command they name. `looprail-dev-help` runs the line when each `-h` or `--help` is the value of a flag, as in `--comment -h`.
- A change to the scripts in the main checkout, pulled or edited, committed or not, takes effect on the next call.
- A worktree runs main's scripts too, which match main's looprail files, and its own edits do not change the checks that judge it. To try a branch's scripts, set `LOOPRAIL_DEV_SRC=<worktree>/nix/dev/looprail-dev`. A folder with no `main.nu` fails the call.
- `LOOPRAIL_DEV_SRC=store` runs the build from when the shell was entered. So does a call in a checkout whose main checkout has no `nix/dev/looprail-dev/main.nu`, such as another repo, or outside any checkout.
- Adding a tool to the dev shell still needs `nix develop` re-entered, or `direnv reload`. The Python checks and fixers call `ruff`, `ty`, `python3` and `python3.11` from the PATH, and fail when one is missing, saying to run inside `nix develop`.

## Where code goes

- `looprail/`: the Go code, and where `go` commands run. It is the repo's only Go module.
- `looprail/cmd/`: the binaries, `looprail` and `looprail-gen`, which writes the two JSON Schemas, the Python protocol module and the Python `Looprail` model.
- `looprail/internal/spec`: the looprail file format.
- `looprail/internal/agent/`: the agent harnesses and sessions.
- `looprail/internal/run/`: running a looprail, which `internal/runner` starts.
- `looprail/internal/front/`: the front ends, which follow a run through `--std`, as [Front-end parity](parity.md) says.
- `looprail/internal/harnessauth` and `internal/procpty`: signing in to agent harnesses, and the pseudo-terminal a terminal sign-in runs in. `harnessauth` imports nothing under `internal/run/` or `internal/front/`, and `procpty` nothing of looprail, as their doc comments say and `TestPackagesKeepTheirImportRules` holds.
- `looprail/lrp`: the LRPs and the migration guides, as [Proposals in the code](#proposals-in-the-code) says.
- `looprail/sitegen/`: the site generator, which [The website](site.md) covers.
- `looprail/bgtask` and `looprail/lrinfo`: outside `internal/`, because another repo imports them.
- `python/`: the `looprail` Python package. Its layout, version and release are [The Python package](#the-python-package).
- `nix/` and `flake.nix`: the Nix files. `nix/dev/looprail-dev/` is `looprail-dev`: one nushell module per use, and the helpers several uses share in `shared.nu`.
- `.githooks/`: the Git hooks, which call `looprail-dev hook`, as [Git hooks](checks.md#git-hooks) says.
- `README.md`, `CONTRIBUTING.md` and `docs/`: the pitch, the way in for human contributors, the maintainers' docs and the examples, as [Updating the docs](updating-docs.md#the-layout) lays out.
- `site/`: the site's sources, which the generator builds into `out/`, as [The website](site.md#the-layout) lays out.

A Go package's doc comment, its `// Package <name>` line or a command's `// Command <name>`, says what it holds, what it may import and the rules for code in it. Read it with `go doc ./internal/<pkg>` from `looprail/` before you add code to a package, and update it in the same change. In `internal/front/parity/layering_test.go`, which `looprail-dev check parity` runs, `TestEveryPackageHasADocComment` fails on a package with none, and `TestPackagesKeepTheirImportRules` holds each package `importRules` names to the import rule its comment states.

- Each package does one job, and those under `looprail/internal/` stay internal. Put new code where its job is, and don't create a package for a single function.
- Test helpers several packages share have packages of their own: waits in `internal/waitfor`, git in `internal/gittest`, a HOME of a package's own in `internal/hometest`, Linux pseudo-terminals in `internal/ptytest`, and the fakes in `internal/agent/acptest`, `internal/systemone/systemonetest` and `internal/telemetry/telemetrytest`.
- Headless Chromium and Node/jsdom runners live in `internal/front/render/browsertest`, with `browserd`, which serves `check web`'s one Chromium to its test binaries on the unix socket `LOOPRAIL_BROWSER` names. Tests borrow tabs with `browsertest.Pooled`, and take several sizes or themes in one load with `looprailTest.look`: [one browser](web-baseline/one-browser.md). `internal/browsertest` (test-only, importing nothing of looprail) compiles strict TypeScript browser checks with `internal/front/ts/testkit` into JavaScript.
- A fresh clone runs `go generate ./...` in `looprail/` before a plain `go build`, which fails until then with `undefined: run_go_generate_in_looprail_first`. [The pages' TypeScript](../../looprail/internal/front/ts/README.md) says how the build works.
- `go generate` also writes the packs the binary embeds in place of text files, which `internal/packfs` serves: the pages' scripts and styles, `render`'s sprite of kind icons, `assets/sprite.svg`, and the LRPs and guides of `looprail/lrp`. Run it again after changing one of those files, as `looprail-dev` does before every command that compiles Go. A test that reads a stale pack fails, saying to.
- `go generate` also writes, through `internal/tmplgen`, the Go renderers of the binary's templates, `tmpl_gen.go`, which the binary calls in place of `text/template` and `html/template`, and, through `internal/htmlsafe/escgen`, the escapers they call, `escape_gen.go`, copied from the toolchain's `html/template`. Run it again after changing a template or Go. A test that finds a stale renderer fails, saying to. [Size and startup](checks.md#size-and-startup) says why.

### Commands

Each command of `looprail` is a node of the registry, `internal/cli/registry.go`, declared in a file of its own, so a new command edits no shared table. `go doc ./internal/cli` says what each node declares, how a command prints, how to rename one and how long an old name works, and which tests hold each rule.

### The packages looprail-dev runs

`nix/dev/go-packages.toml` lists each Go check's packages and filters, both generators, the binary's build target, the demo folder and the packages whose tests read repo files.

- `[check_paths]` selects [local checks](checks.md#the-checks) by changed path. CI and `check --all` ignore these rules.
- `[split_coverage]` tells `test affected` which packages the selected checks' combined `-run` and `-skip` filters cover in full.
- `looprail-dev` reads this file from the checkout on every command. A change that moves a package updates that file and needs no re-entry of the shell.
- Never write a package path into the `.nu` sources.
- `looprail-dev`'s bash, zsh, fish and nu completions are generated at package build: `nix/dev/looprail-dev.nix` writes them with `cli.nu`'s `looprail-dev-completions`, read from the commands' signatures, and `cli.nu` builds the help from them too. A new command or flag completes with no other change.

## Code style

- Few comments. Code should document itself.
- Add a comment only when the code really is unclear, such as a non-obvious reason, a protocol quirk or a race.
- Don't add comments that repeat the code, section banners or doc comments on obvious functions.
- Follow the existing style: short functions, early returns, errors wrapped with `%w`, and user-facing text written plainly.
- Key struct literals for types from other packages, or `go vet` will complain.
- Keep a function's arguments, results and locals from using a package's name.

## Versioning

A version is semver: `YYYY.M.D+<short commit>` for a stable release, such as `2026.12.2+e67c989`, and `YYYY.M.D-dev+<short commit>` for every other build. [`looprail version`](https://looprails.io/guide/#command-version) prints one, beside the spec version.

- `nix/packages/version.nix` builds both from the commit's UTC date, without the time or leading zeros, and its short rev, which ends in `-dirty` for an uncommitted tree. `-dev` is a pre-release, so it sorts below the stable version of its date, and the commit is build metadata. `release_test.nu` holds this.
- There is no release counter: a version without `-dev` is stable, and only a release is stamped with one.
- The default `looprail` package carries the `-dev` form, passed with `-X main.version`. A plain `go build` stays `dev`.
- `looprail-release` (`nix/packages/looprail-release.nix`) builds the static binary of each target in `nix/packages/release-targets.json`, stamped with the stable form and compressed with `gzip -9 -n` as `looprail-<os>-<arch>.gz`, and the `SHA256SUMS` of those `.gz` files. `-n` keeps the name and the time out of each `.gz`, so the build is reproducible. The 32,000,000-byte budget in `nix/packages/looprail.nix` still holds the uncompressed binary. The release attaches its output, and the site's page and `install.sh` download it from the latest release, as [The website](site.md) says.
- Telemetry stays off for `dev` and a `-dev` version. A stable version ending in `-dirty` sends, and reports that whole version; the update check still skips it.
- Don't hardcode a version anywhere.

### The Python package

`python/` is the `looprail` distribution, in a src layout, so a test cannot import an uninstalled checkout. `python/src/looprail/__init__.py` exports `__version__`, `Looprail`, `cli_path`, `CLINotFoundError`, the client and its options. `protocol.py`, the protocol's stdlib dataclasses, `looprail_model.py`, the pydantic `Looprail` model of a looprail file, and `options.py`, the pydantic `RunOptions` and `ResumeOptions`, are generated. `py.typed` marks the package typed. pydantic v2 is the one runtime dependency, for the model and the options.

`_cli.py` holds `cli_path()`, which finds the CLI to run: the path given, `LOOPRAIL_CLI`, the CLI a platform wheel carries at `looprail/_bin/looprail`, then `looprail` on `PATH`. A wrong path given or `LOOPRAIL_CLI` set raises at once, so a wrong choice never runs another CLI.

`client.py` is the asyncio client. It runs `looprail run --std --stop-with-parent` or `looprail runs resume --std --stop-with-parent` in its own process group, and reads and writes the lines only through the types of `protocol.py`, so it names no field of the protocol. `commands.py` wraps the `--json` commands `runs`, `runs status` and `validate`. Its tests run against a fake CLI that prints recorded lines, and `test_client_e2e.py` against a real one, skipped when `cli_path()` finds none. [Driving a run from Python](../../site/mds/python-client.md) is its guide.

`nix/packages/version.nix` adds `python` beside the CLI versions, which stay as they are. A local build is `YYYY.M.D.dev0+g<shortrev>`. A dirty rev replaces `-` with `.`, so the label stays a PEP 440 local version. With no rev it is `YYYY.M.D.dev0+dirty`.

A release's version is the commit's UTC date, `day`, as `YYYY.M.D`, the date of the looprail release `looprail-YYYY.M.D` it is attached to. There is one looprail release a day, so the date alone is a unique version, and a broken wheel is fixed by the next day's release. `nix/packages/looprail-python-dist.nix` takes that public version and `day` when `release` is true, and refuses a development stamp or a date that is not `day`. `nix/dev/python-archive.py build` stamps, builds, checks and imports the archives, and the `python-dist` check runs the same command, so the two cannot drift.

The archive rules name no module of the package, so adding one needs no change to them. They require `protocol.py`, `py.typed`, `_version.py` and the license, and in the sdist `pyproject.toml`, `README.md`, `looprail_model.py` and the tests too. They reject by kind what must never ship: Go files, schema JSON, `looprail-gen`, site, docs and docgen files. They also check the version stamp and metadata, `RECORD`, the wheel tags and the bundled CLI.

The release workflow takes the version from the release's tag, and `python-version-of-tag` in `release.nu` fails unless it is the tag's commit's day. The git copy of `_version.py` stays `0.dev0`. The stamp is written only in the temporary copy the archives are built from. The CLI's `+rev` is a local version a public upload rejects, so the Python release version omits it and the release keeps the commit.

So a platform wheel's version is its CLI's without the `+rev`: `looprail version` of the bundled CLI says `YYYY.M.D+rev` in the wheel `YYYY.M.D`, and `YYYY.M.D-dev+rev` in the local build `YYYY.M.D.dev0+g<rev>`. `cli_version_problem` in `nix/dev/python-archive.py` is that rule. The CLI has no `--version` flag. `nix/dev/python_archive_test.py` feeds the archive rules a pure wheel with a new module or a forbidden file, and bad platform wheels, and the `tooling` check runs it.

`.github/workflows/python-release.yml` runs when a release tagged `looprail-YYYY.M.D` is published, and by hand with such a tag, to rerun the Python release of an existing looprail release. The tag's commit must be on main. Its jobs but `run-cli` run on the Nix runners, through `nix develop`. It builds one platform wheel for each target of `nix/packages/release-targets.json`, carrying the CLI of the same commit, the pure `py3-none-any` wheel and the sdist.

The release checks every archive's rules. Its `run-cli` job then runs, for each target, on a GitHub runner of that target: the Nix runners cannot run the CLI of every target, so it is the one job off them. It runs `looprail version` of the CLI unpacked from the uploaded wheel and fails unless it says the commit's stable CLI version, which must be that wheel's version (`python-archive.py said`).

Once every target passes, `publish` checks `SHA256SUMS-python` and uploads the wheels, the sdist and `SHA256SUMS-python` to the looprail release. It fails, uploading nothing, when the release holds one of them already. It creates no release, and leaves the release's `SHA256SUMS`, title, notes and latest mark as they are. Install from the asset URL, as [the package page](../../python/README.md) says.

GitHub Releases is the only channel until PyPI publishing returns, on the Nix runners, in its own issue.

### Releasing

`.agents/looprails/release.toml` releases looprail from main. Run it in the main checkout, on a clean main, with `gh` logged in. It waits for active CI as described below, then runs `looprail-dev release check|build|publish`.

1. `check` fast-forwards main and finds the last release, the newest GitHub release tagged `looprail-*`, or the `since` input. It stops the run when nothing under `release_paths` in `release.nu` changed since it, when today or HEAD's date has a release already, since there is one stable release a day, or when `main-checks` did not pass on HEAD.
2. Once `check` passes, `notes` has an agent write the notes, `## Features` then `## Fixes and small changes`.
3. Beside `notes`, `build` builds `looprail-release` at HEAD, and fails unless this machine's binary, decompressed from its `.gz`, prints a stable version of HEAD.
4. `approve` shows a person the version, the commit, the checksums and the notes. Publishing requires confirmation.
5. `publish` creates the GitHub release on HEAD, tagged `looprail-<YYYY.M.D>` and titled `Looprails <YYYY.M.D>`, marked latest, with the compressed binaries, `looprail-<os>-<arch>.gz`, and `SHA256SUMS`, and no uncompressed binary. `install.sh` checks a `.gz` against `SHA256SUMS` before it decompresses it. Its body opens with `assets/favicon.svg` beside the name, then the notes. A test holds that file equal to the pages' favicon.

The release does not sync the docs. `looprail-dev release docs` commits and pushes what a docs-sync run left changed on main, when you run one by hand.

The run hands back the release's link and its tag. `publish` creates the release with your `gh`, so it starts `.github/workflows/pages.yml`, which deploys the site from that tag to GitHub Pages, as [The website](site.md#deploying-it) says. It also starts `.github/workflows/python-release.yml`, which attaches the Python package to that release, as [The Python package](#the-python-package) says.

### Nested looprails

In `.agents/looprails/` and `docs/examples/`, always set `input` on a `kind = "looprail"` step. Use `input = {}` to pass no arguments. An explicit mapping disables all implicit matching by name, including fields of a `for_each` item. Omitted arguments use the child’s defaults.

### Single tasks and tickets

Use `task-single.toml` with a text `task` or `ticket-single.toml` with an issue number. The task branch is `task/<hash>`, where the hash is the first 12 hex digits of SHA-256 over the exact task text. Repeating the task offers to reuse its open pull request or start over. Both workflows push coder changes before checks, leave open merges for the merge step to commit and push, and file remaining must-fix findings in one follow-up issue after landing.

### The start check of the heavy looprails

The ticket workflows check CI before starting work on the target branch. The release workflow checks CI before building. Each uses the latest `main-checks.yml` run on the commit fetched from origin.

- When a run is active, `watch-ci` watches its GitHub Actions run ID locally and signals the sibling wait step `ci-finished`. The wait and watcher each have a two-hour timeout.
- After the wait, or immediately when no run is active, the gate checks the branch commit again. A failed, cancelled or missing run reports the commit and what to do next.
- GitHub starts `main-checks` on pushes to main. For another base, start it with `gh workflow run main-checks.yml --ref <base>`.
- The ticket gate offers retry, skip and stop. The release check requires successful CI to proceed.
- A parent that handles CI passes `check_main = false` to its child. A standalone `ticket-batch` checks CI after approval and before starting its waves.

`ticket-waves` takes `waves` as an array of arrays of issue numbers, such as `[[16,17],[19]]`. Its optional `wave_issues` lists one parent issue per wave in the same order. Both planners return the same wave structure for filed or existing tickets.

## Feature flags

A feature flag lets a feature merge to `main` switched off, so a person turns it on in `~/.looprail/config.toml` before it is on for everyone. Every flag is off by default. [Feature flags](../../site/mds/configuration.md#feature-flags) says what a person sees.

To add one:

1. Add a line to `Flags` in `internal/feature/flags.go`: its name, `[a-z][a-z0-9_]*`, a one-line doc and the stage `feature.Preview`. There is no default to set. `userconfig` makes the key `features.<name>` and the variable `LOOPRAIL_FEATURE_<NAME>` from it, so `looprail config`, the config view and completion take it with no code of their own.
2. Gate the feature through `userconfig.Feature(file, environment, "<name>")`, the only way code asks whether a flag is on. A name that is no live flag panics in a test.
3. Add the flag's row, ``| `features.<name>` | preview | what it turns on |``, to the table of the [Feature flags](../../site/mds/configuration.md#feature-flags) section, which a test of `internal/userconfig` checks against `Flags`, and name it on the feature's own page.

When the feature graduates, or is taken out, remove the gate and, in the same pull request, change the line's stage to `feature.Retired`, with `Why` saying what became of it, such as `the Gen view is always on`. Never delete the line: a person's file that still sets the flag then loads with a warning, rather than stopping every command on an unknown key. Change its row on the Configuration page to say it is retired.

## Tests

Run tests through `looprail-dev test <mode>` inside `nix develop`. Outside it `go` is not on the PATH, and the tests that need `claude-agent-acp`, `tsc`, `biome`, `node`, `chromium`, `dbus-daemon`, `zsh`, `fish` or `nushell` (`nu`) skip themselves, so the run proves less. The tests that call outside tools are in [Repository checks](checks.md#harness-contract-tests).

| Mode       | Runs                                                        | Use it                                      |
| ---------- | ----------------------------------------------------------- | ------------------------------------------- |
| `prepare`  | `go generate ./...` once and prints `{"ready":true}`. On failure, `--state` records a `go generate` failure and prints `{"ready":false}`. | Before parallel checks and tests in the checks looprail. |
| `unit`     | `go test ./...` from `looprail/`                            | While editing.                              |
| `affected` | The packages the branch's changes reach.                    | After changing the code. The pre-push hook runs it. |
| `race`     | `affected` with `-race`                                     | To prove a race fix on the test itself.     |
| `all`      | `go test -count=1 ./...`                                    | A full run with nothing from the cache.     |

- `affected` covers the changed packages, everything importing them, and the packages whose tests read a changed file. Those are `read_by_tests` in `nix/dev/go-packages.toml`.
- `affected` selects every package when `go.mod`, `go.sum` or the flake changed.
- After preparation succeeds, the checks looprail runs `test affected --prepared --checked <names>` to reuse the generated files and skip tests covered by the comma-separated list of checks.
- Narrow a run with `--run <pattern>`, `--count N` and `-v`, or name packages after the mode.
- Every mode but `race` runs without `-race`. CI runs the tests only under `-race`: `go test -race -count=1` in one job per package that `go list ./...` finds, named `race <package>`, which run side by side. Its `tests (-race)` job passes when every one of them passed. Rerun a failed package's job alone.
- The page's pure decisions, which need no DOM, are TypeScript under `looprail/internal/front/ts/`, with their tests beside them as `<name>.test.ts`. `TestPageModulesInNode` runs every `*.test.ts` under `ts/` with `node --test`, the compiled scripts loaded through `ts/load.ts`. `TestPageScriptsTypeCheck` checks them, the strict `*.component.ts` suites and `ts/dom.ts` with `tsc -p ../ts/tsconfig.test.json --noEmit --typeRoots "$LOOPRAIL_NODE_TYPES"`, so every mode that runs `render` runs them and a change to the page's scripts reaches them in `affected`.
- Put DOM behaviour in [component tests](../../looprail/internal/front/ts/README.md#component-tests) beside the scripts, as strict `*.component.ts`. Go generates the fixtures for `TestLiveComponents` in `render`, `TestSimpleComponents` in `web/simple`, and `TestLineComponents`, `TestRowComponents`, `TestShellComponents` and `TestLineModels`, which needs no page, in `linemap`. See [walks and row pages](../../looprail/internal/front/linemap/VISUALS.md#representative-keyboard-walks).
- Re-enter `nix develop` when `nix/dev/page-tests/package-lock.json` changes, so the shell updates `LOOPRAIL_PAGE_MODULES` (pinned jsdom) and `LOOPRAIL_NODE_TYPES` (pinned `@types/node`). Without those variables, component tests, the unit tests that run in jsdom (the `*.test.ts` that call `loadWindow`) and the `tsconfig.test.json` type check skip locally and fail in CI.
- Use Chromium for served pages, native interactions, real focus, styles and geometry.

With `--json`, stdout contains one document, `{"tests":[...]}`, with one result per package-qualified top-level test. If `--run` selects one result, stdout contains that object directly. An empty selection gives `{"tests":[]}`.

Each object has `name`, `status` and `report`. A passed test has an empty report, and a failed or skipped test includes its Go output, including subtests. A package that fails to build or fails outside an individual test gets a failure result. Go's exit code is preserved.

`--state` is for a looprail's shell step. It appends each `failed` result to the looprail's `failures` state, and exits 0 even when a test failed. Add `--json` for the document. Without it, the output is what `go test` prints, rebuilt from its events, and comes when the run ends.

Tests stay deterministic under `-race`:

- Call `t.Error` and `t.Fatal` only from the test's own goroutine. Cleanups count. A goroutine sends its result over a channel, and the test checks it. A goroutine that waits uses `waitfor.Until`, which takes no `t`, and sends what it returns.
- Don't add a package-level var as a knob for tests. Put the value on the struct, or in an unexported option that defaults to the production constant.
- `cli.Run` reads the environment and the working directory once, as an `environ`, and passes it to the commands that take one, such as `mcp` and `list`. Such a command reads its variables, `HOME` and `NO_COLOR` among them, from the `environ`, and resolves a relative `--project` against the `environ`'s working directory. `list` takes the project as `--project`, with `--dir` its deprecated alias.
- Code below such a command takes the variables as an argument, as `supervisor.Config.Env` and `notify.ResolveIn` do, rather than calling `os.Getenv` or `os.UserHomeDir`. A test gives such a command its own `environ` instead of calling `t.Setenv` or `t.Chdir`, which keep it from calling `t.Parallel()`. A process the test starts gets them as its `cmd.Env` and `cmd.Dir`.
- No test reads the developer's `~/.looprail/config.toml`. A package whose tests reach code that reads `HOME` runs them through `hometest.Run` from its `TestMain`, as its doc comment says. A test that needs a config of its own sets `HOME` to a folder of `t.TempDir()`.
- Wait for background work with `waitfor.WaitFor`, which fails the test when it times out. Never use a hand-written loop, a fixed sleep, or one read straight after a related event.
- A harness whose work outlives the test registers a `t.Cleanup` after `t.TempDir()` that settles the work and waits for it within a bound. Otherwise the work can write after the dir is gone, or hang the test.
- Prove a race fix with `looprail-dev test race --run <Test> --count 20 <pkg>`. One passing run proves nothing.

Tests stay small and few. What costs time is what a test starts: each fake agent, runner or MCP server is the test binary started again. `looprail-dev test race` and each of CI's race jobs set `GORACE=atexit_sleep_ms=0`, since otherwise each such child that exits 0 sleeps a second before it exits. The `TestMain` of `oprun`, `flow`, `kinds` and `mcpserver`, whose tests start the most children, sets it for those children too, so a plain `go test -race` of them skips the sleep as well.

- Test a rule with a unit test of the function that decides it. Keep an integration or end-to-end test only for what the whole path alone proves: that the parts are wired together, what a person sees, or a contract with a real tool. One such test per path is enough.
- Group slow integration tests that check the same path into one test, a table of cases over one fixture, rather than a test each. A case that only changes the input to a decision belongs in that decision's unit test.
- Start a process once per test, not once per case, when one per test proves the same.
- A test that runs `doctor` or starts harnesses fakes `PATH`, so it never starts what the machine has installed.
- Before adding an integration test, look for one that already builds the same fixture, and add the case there.

## Generated files

`looprail-gen` writes the generated files, and `looprail-dev gen` runs it. Run it after a change to a source, commit what it rewrites, and never edit a generated file by hand. The files are `looprail/looprail.schema.json`, `looprail/looprail-std.schema.json`, `python/src/looprail/protocol.py`, `python/src/looprail/looprail_model.py` and `python/src/looprail/options.py`.

[`nix/dev/generated-files.toml`](../../nix/dev/generated-files.toml) lists each with the source it is generated from. `looprail-dev scope` reads it to refuse a plan that names a generated file, and `looprail-dev gen --help` points to it.

- `TestTheManifestListsWhatTheGeneratorWrites`, in `looprail/cmd/looprail-gen/`, fails when the manifest and what the generator writes differ, or when it writes a page. A change that makes the generator write a new file adds its entry there.
- `looprail-dev gen --check` fails when generating would change a tracked file, or add, remove or rewrite an untracked one. [The generated check](checks.md#the-generated-check) holds each schema to what `looprail spec` prints, and the Python modules to a fresh generation.
- `looprail/looprail-std.schema.json`, which `looprail spec --std` prints, is the JSON Schema of the protocol's lines, from the files of `internal/protocol/events` through its `schema.go`. Each line's type is reflected, and each field's doc becomes its description. A field with no doc, or a doc of no field, fails the generator.
- `looprail/internal/docgen/python` reads those bytes and writes `protocol.py`: one frozen dataclass for each event and reply. It also reads `looprail/looprail.schema.json` and writes `looprail_model.py`: a pydantic v2 `Looprail` model, one class for each schema definition, with the schema's descriptions as field docs and `extra="forbid"`, so an unknown field fails at construction.
  Each scalar is a pydantic strict type, such as `StrictInt`, so a value of another type fails and is never coerced, and the containers stay lax. Its tests fail when the module drifts, when generation is not repeatable, or when a shaped field is typed as open JSON. An unsupported schema shape fails with the schema path.
- `looprail-gen` also calls `cli.HelpDocument`, the table `looprail help --json` prints, and `looprail/internal/docgen/python/options.go` writes `options.py` from the flags of `run` and `runs resume`. Its table lists each command's exposed flags, each with a shape, `bool`, `str`, `path`, `list` or `pairs`, and the flags the client owns, such as `--std`.
  Generation fails on a flag in neither list, a listed flag the command lacks, and an exposed flag whose help entry does not fit its shape. So a new flag of either command fails `TestTheCommittedOptionsMatchTheCLI` until it is placed. Each field's description is its flag's help, and the `conflicts_with` and `requires` between exposed flags are checked at construction. No help JSON is committed, since it carries the binary's version.

The spec and the reference are no files. `looprail spec` serves the spec's pages from memory, and the site's build makes both into its Spec page, as [The spec page](site.md#the-spec-page) says. Link either by its address on the site, such as `https://looprails.io/guide/#cli`.

- Each reference page is built from its template in `looprail/sitegen/guide/pages/`. A template holds a page's prose, such as each README's and the telemetry page's, so edit the template to change it.
- The MCP pages take each tool's summary and details from `internal/front/mcpserver/catalog.go`, its arguments from the `jsonschema` tags of the handler inputs, and the run states from `States()`. The protocol pages take one file per event and per reply of `internal/protocol/events`, with its summary, details, field descriptions and example.
- The telemetry page takes from `internal/telemetry/events.go` the event structs and their `desc` tags, `Envelope` and `ErrorClasses`. It also takes install.sh's event, the `install_script` entry of `Events()` with `Script` set, and `SiteEvents()`, the pages' events and their values.
- The command line's index and the page per command take each command's summary, details, arguments, flags and exit codes from its node of the registry in `internal/cli`, as `looprail help --json` prints it, through the templates `cli.md.tmpl` and `command.md.tmpl`.
- `lrinfo` holds the one Markdown renderer, which the site's pages and the Spec page render through, and `sitegen/guide` the rules of the Spec page's links and raw HTML, as their doc comments say.

The spec's pages are built from the templates of `internal/docgen/specdoc/pages/`, which `go generate` writes as Go renderers, keyed by the paths below:

- `README.md` is the index, from `pages/index.md.tmpl`.
- Each subject has a page, from `pages/<name>.md.tmpl`.
- Each step kind has a page, from `pages/kinds/<kind>.md.tmpl`, under a header generated from `spec.KindFields`. A new kind with no template fails `specdoc`, naming it.
- Each rule group has a page, `rules/<group>.md`, generated whole. A new group needs its line in `groupDescs`, or `specdoc` fails naming it.
- Write a link as `#anchor` wherever its heading is. Anchors are unique across the pages, and `specdoc` fails on a link that goes nowhere.
- Each field table and each example section is shown exactly once across the pages.

A new load check adds a rule, in `internal/spec/rules.go` or `internal/spec/tmpl/rules.go`, and an example in `internal/docgen/specdoc` that breaks only that rule. `specdoc` fails, naming the field or rule, when a description or example is missing.

### Proposals in the code

[LRP-0000](../../looprail/lrp/proposals/0000-spec-proposals.md) sets out what an LRP covers and its life. In the code:

- An LRP is `looprail/lrp/proposals/<NNNN>-<slug>.md`, and a migration guide `looprail/lrp/migrations/<version>.md`. The binary embeds both, packed by `go generate`, so `looprail spec` and the MCP tools serve them.
- The spec version is `spec.Version`. `looprail/lrp` holds the one spec-version parser and order: `Version`, `ParseVersion`, `Version.Compare` and `CompareVersionStrings`. `internal/spec`, `internal/spec/migrate`, `internal/runner` and `internal/front/mcpserver` use them.
- A new or changed field or kind needs an entry in `spec.SinceTable`, keyed by its place (`KindPlace(kind)` for a kind). The entry names the LRP and the spec version, which must match the LRP's `since` once it is implemented. The implementing pull request adds these entries along with the `spec.Version` bump.

`specdoc` puts each LRP and guide into the spec's pages, with an index of the LRPs and a changelog of the implemented ones by version. It adds the LRP's number to each heading of its body, and a guide's version to each of its headings, so their anchors stay unique across the spec. `go doc ./internal/docgen/specdoc` lists what it fails on, such as a field or kind with no `since` entry, or a guide's step with no fix id or no mark.

The pull request of a breaking LRP, a MAJOR version, holds, beside the LRP and the `spec.Version` bump:

- the guide, `looprail/lrp/migrations/<version>.md`, with a fix id and a mark on each step, as `specdoc` checks;
- the migrator, `internal/spec/migrate/v<version>.go`, registered in `migrators`, with a [fix](../../site/mds/glossary.md#fix) per step of the guide: the same ids, marks and order;
- a `before` and `after` pair per fix, in TOML and JSON, under `internal/spec/migrate/testdata/<version>/<fix id>/`, which that fix alone turns one into the other;
- a corpus under `testdata/<version>/corpus/`, the repo's looprails copied from main before the change, and their copies moved by hand under `testdata/<version>/moved/`.

A change with nothing mechanical still ships a migrator, whose fixes are all by hand, so the offer names each place. A MINOR or PATCH version has no guide and no migrator. The current loader loads only the output of the last hop, the latest migrator. An earlier migrator writes a spec it no longer reads, so its own pairs alone check it, and a released migrator's test data is frozen. The `lrp` check fails on a change to that frozen data and runs the `internal/spec/migrate` tests, which fail on a missing migrator, fix or pair, as [The lrp check](checks.md#the-lrp-check) says.

## Which doc to update

Update the matching doc in the same change.

| A change to | Updates |
| ----------- | ------- |
| The looprail file format, as [LRP-0000](../../looprail/lrp/proposals/0000-spec-proposals.md#what-an-lrp-covers) bounds it | Its sources, `internal/spec/` and `internal/docgen/specdoc/`, from which `looprail spec` and the site's Spec page build the spec's pages; and a proposal, an LRP, in `looprail/lrp/proposals/`, as LRP-0000 sets out. |
| The format, in a breaking way | Also a migration guide in `looprail/lrp/migrations/`, and its migrator in `internal/spec/migrate/` with its test data, as [Proposals in the code](#proposals-in-the-code) lists. `specdoc` fails on a breaking LRP with no guide, and the `lrp` check on a guide with no migrator. |
| How looprail implements the format: the CLI, the front ends, the run folder, logs, events, telemetry, scheduling, process control or the operator's internals | No LRP. The rows below, and the user doc for the behaviour. |
| The `--std` line protocol or the MCP tools | Their sources, from which the site builds the reference with the templates of `looprail/sitegen/guide/pages/`: the protocol's from `internal/protocol/events/`, the MCP tools' from `internal/front/mcpserver/`, telemetry's from `internal/telemetry/` and the command line's from `internal/cli/`. No LRP. |
| A command, its flags or its exit codes | Its node in the registry of `internal/cli`, from which the site builds [Command line](https://looprails.io/guide/#cli) |
| What a run shows or how it is answered | [Running a looprail](../../site/mds/running.md) for the ways to run one and what each shows. [Run control](../../site/mds/run-control.md) for answering a failure, changing a step for one run with `--set`, the limits across runs and agent steps during a run |
| The run folder, checkpoints, `runs` or `status` | [The run folder](../../site/mds/run-folder.md) |
| Install or upgrade | [Installing looprail](../../site/mds/install.md), which Docs shows |
| A setting of `~/.looprail/config.toml`: its key, default, source order or who may write the file | [Configuration](../../site/mds/configuration.md), and the key in `internal/userconfig/schema.go` |
| A feature flag, added or retired | Its line in `internal/feature/flags.go`, and its row in [Feature flags](../../site/mds/configuration.md#feature-flags), as [Feature flags](#feature-flags) says |
| A harness or provider looprail knows | [Setting up agents](../../site/mds/agent-setup.md) |
| A telemetry event, field, switch, file or env var | [Telemetry](https://looprails.io/guide/#telemetry), from the sources under [Generated files](#generated-files): an event or field is its struct's `desc` tag, and a site event its entry of `SiteEvents`, which `site/ts/telemetry.ts` must match (`TestThePagesInNode`). |
| A check or a contract test | [Repository checks](checks.md) |
| The web check's cost, its runs in `checks.web`, the assertion groups it runs, or how the pages' TypeScript is compiled, checked or bundled | [The web baseline](web-baseline/README.md): remeasure and rebuild its ledger. [decision.md](web-baseline/decision.md) is wave 2's go/no-go. For a compiler, module format or `nix/dev/ts_*.py`, redo [the trial](web-baseline/toolchain.md). `tooling` runs `ts_toolchain_test.py` and `web_faults_test.py` |
| A test that a fault of `looprail/internal/front/render/testdata/faults.json` or `looprail/sitegen/sitetest/testdata/faults.json` names | It must still reject the fault, as [State](web-baseline/state-transitions.md), [Simple](web-baseline/simple-decisions.md), [Requests](web-baseline/request-flows.md) and [Shell](web-baseline/shell-transitions.md) say; `web_faults.py run OUT` runs them. Keep each `fails` test and message right |
| The site: Home, Docs' recipes, the cheat sheet, its build or what it publishes | [The website](site.md), and the page's sources as [Updating the docs](updating-docs.md#1-find-the-file-to-edit) says |
| A term the docs use | [Glossary](../../site/mds/glossary.md) |
| Looprail in `docs/examples/`, or quickstart runs | [Examples](../../site/mds/examples.md), and [Quick start](../../site/mds/quickstart.md) when it changes what `tidy` prints |
| A rule for agents | `AGENTS.md` when it holds for every agent. Otherwise the skill in `.agents/skills/` for the persona or the job it belongs to |

Designs that aren't built yet live as GitHub issues. When you build one, move what it describes into the docs above, and let the pull request close the issue.
