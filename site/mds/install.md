Get the `looprail` binary, check it, then let your agents run looprails. The binary stands alone: a machine that only runs looprails needs it, what its shell steps run and the harnesses its looprails name.

### Get the binary

On Linux or Apple silicon macOS, the installer verifies the download, decompresses it and puts `looprail` in `~/.local/bin`. Add that folder to your `PATH`.

```sh
curl -fsSL https://looprails.io/install.sh | sh
```

- The installer sends one anonymous `install_script` event, with the OS, the architecture and the outcome, and prints a one-line notice on stderr. `LOOPRAIL_TELEMETRY=off` or `DO_NOT_TRACK=1` turns it off, as [Telemetry](../guide/#telemetry) says.

Or download it from the latest GitHub release. Every release is on the [releases page](https://github.com/SkyG-Org/Looprails/releases).

| System | Binary |
| ------ | ------ |
| Linux x86_64 | [looprail-linux-amd64.gz](https://github.com/SkyG-Org/Looprails/releases/latest/download/looprail-linux-amd64.gz) |
| Linux arm64 | [looprail-linux-arm64.gz](https://github.com/SkyG-Org/Looprails/releases/latest/download/looprail-linux-arm64.gz) |
| macOS arm64 | [looprail-darwin-arm64.gz](https://github.com/SkyG-Org/Looprails/releases/latest/download/looprail-darwin-arm64.gz) |
| Checksums | [SHA256SUMS](https://github.com/SkyG-Org/Looprails/releases/latest/download/SHA256SUMS) |

Each binary is compressed with gzip, and `SHA256SUMS` holds the checksums of the `.gz` files. Check the download, then decompress it and put it on `PATH` as `looprail`:

```sh
bin=looprail-linux-amd64   # or looprail-linux-arm64, looprail-darwin-arm64
grep " $bin\.gz\$" SHA256SUMS | sha256sum -c   # on macOS: | shasum -a 256 -c
gunzip "$bin.gz"
chmod +x "$bin"
mv "$bin" ~/.local/bin/looprail   # or another folder on PATH
```

### Check the install

```sh
looprail version           # the build you run, such as 2026.12.2+e67c989
looprail version --check   # also asks GitHub whether a newer release is out
looprail doctor            # the harnesses installed, and the models they offer
looprail spec              # the looprail file format; looprail spec <page> for one page
```

### Let an agent run looprails

```sh
looprail install            # this project
looprail install --global   # your home folder
```

`install` registers looprail's [MCP](../guide/#glossary-mcp) server and writes the `looprail` skill for the selected harnesses below. In a project it also offers to [set up your editor](#set-up-your-editor). Restart the harness session afterwards, except for OpenCode, which reloads its config live.

- At an interactive terminal, `install` opens a picker pre-populated from `install.harnesses` in `~/.looprail/config.toml` (defaulting to every detected harness in its default mode) so you can toggle harnesses and cycle integration modes (`full`, `native`, `embedded` or `mcp`). Pressing `Esc` cancels without writing any files.
- `--harnesses <spec>` applies and saves a selection without prompting: `all`, or comma-separated `<id>` or `<id>:<mode>` entries (`claude`, `codex`, `grok`, `goose`, `pi`, `opencode`), such as `--harnesses claude:mcp,codex` or `--harnesses opencode:native`. `--yes` skips interactive prompts and uses the saved selection.
- `--project <path>` installs into another project, and `--json` prints what was written (non-interactive, using the saved selection).
- A project install runs `looprail` from `PATH`, so start the harness from the project's root. A global install runs the binary you installed with, so run it again after you move or upgrade that binary.
- Existing files are merged: other servers, keys and comments stay. Deselecting a harness or switching it to a narrower mode removes managed files it no longer needs while keeping user-owned keys in shared config files.
- `install` records an anonymous `install` event, and prints the telemetry notice on stderr.

[`looprail install`](../guide/#command-install-details) in the spec says how `install` marks each file it writes, and when it removes one.

#### Claude Code

- Modes: `full` (default: MCP, skill, progress hook, status line) and `mcp` (MCP and skill only).
- The server goes in `.mcp.json`, or `~/.claude.json` with `--global`, and the skill in `.claude/skills/`.
- In `full` mode, `.claude/settings.json`, or `~/.claude/settings.json`, gets a hook that shows a run's steps after each looprail tool call and a status line, `looprail statusline`, that shows the active runs under the prompt unless you already set one.
- [Claude](../guide/#agent-setup-claude) in the spec says what the `claude` provider starts, and [Pick a harness](#harness) how to install it.

#### Codex

- The server goes in `.codex/config.toml`, or `$CODEX_HOME/config.toml` with `--global`, and the skill in `.agents/skills/`. `$CODEX_HOME` is `~/.codex` when unset.
- [Codex](../guide/#agent-setup-codex) in the spec sets up the harness.

#### Grok

- `install` writes for Grok only when it finds `grok` on `PATH`, or `$GROK_HOME` or `~/.grok/`. Otherwise it says `Grok not found, skipped`.
- The server goes in `.grok/config.toml`, or `$GROK_HOME/config.toml` with `--global`, and the skill in `.grok/skills/`. `$GROK_HOME` is `~/.grok` when unset.
- [Grok](../guide/#agent-setup-grok) in the spec sets up the harness.

#### goose

- goose reads no project config, so only `install --global` registers the server, in `~/.config/goose/config.yaml`. The skill goes in `.agents/skills/`.
- A new entry gets `enabled: true` and `timeout: 300`. An existing entry keeps its own.
- [goose](../guide/#agent-setup-goose) in the spec sets up the harness.

#### pi

- `install` writes for pi only when it finds `pi` on `PATH`, or `$PI_CODING_AGENT_DIR` or `~/.pi/agent/`.
- Modes: `full` (default: MCP, skill, extension) and `mcp` (MCP and skill only).
- The server goes in `.pi/mcp.json`, or `$PI_CODING_AGENT_DIR/mcp.json` with `--global`, and the skill in `.agents/skills/`. `$PI_CODING_AGENT_DIR` is `~/.pi/agent` when unset.
- In `full` mode, the extension goes in `.pi/extensions/looprail/`, or `$PI_CODING_AGENT_DIR/extensions/looprail/` with `--global`. Switching to `mcp` mode drops the extension and removes those managed files on the next install.

#### OpenCode

- `install` writes for OpenCode only when it finds `opencode` on `PATH`, or its global config folder. Otherwise it says `OpenCode not found, skipped`.
- Modes: `mcp` (default: MCP and skill), `native` (MCP, skill and plugin) and `embedded` (MCP, skill and the plugin with looprail's own web page and terminal UI).
- The server goes in `mcp.servers.looprail` of `opencode.jsonc` or `opencode.json`, whichever exists, `opencode.jsonc` first. With neither, `install` creates `opencode.jsonc`. The skill goes in `.agents/skills/`.
- With `--global` those files are in `$XDG_CONFIG_HOME/opencode/`, which is `~/.config/opencode/` when `$XDG_CONFIG_HOME` is unset.
- `install` owns only the entry's `type` and `command`. Keys you add to it, such as `disabled` or `environment`, stay.
- In `native` and `embedded` mode, the plugin goes in `.opencode/plugins/looprail/`, or `$XDG_CONFIG_HOME/opencode/plugins/looprail/` with `--global`. Switching mode removes the managed files the new mode does not write on the next install, and `mcp` mode keeps the server entry.
- The plugin follows the project's runs through [`looprail runs status --std`](../guide/#command-runs-status-details), and `looprail run --std` and `looprail runs resume --std` for the runs it starts. It shows them in a Looprail panel that `/looprail` or `ctrl+l` opens in the TUI, and in the prompt's footer and the sidebar. There `p`, `r`, `k`, `a` and `s` pause, resume, kill, answer and start a run with no LLM turn. A request of a run a session started is also asked as a session form.
- A run whose process died shows as interrupted. The plugin checks it again every 15 seconds, and one that ended once the run list shows it unfinished again. It follows it again once another process resumes it, from a terminal, a detached run or another front end. The panels then hear its new and closed requests and its end.
- A run that ended and is resumed elsewhere is followed again once the run list or its record shows a later start. A resume begins a new session: the run is live again, and the requests of its earlier session close. The panels hear it end once, when its latest session ends, even when it ends as it did before. A run that is not resumed is not checked again.
- In `embedded` mode, the footers, sidebar, banner, commands and notifications stay, but the panel shows looprail's own front end of the run instead. Closing the panel or picking another run detaches, and the run goes on.
- The OpenCode server runs the TUI panel's `looprail runs status` and the Desktop page's `looprail runs status --web` while the panel keeps them. One its panel stopped keeping for a minute, as when its client crashed, reloaded or lost the server, detaches. A TUI panel or Desktop page that detached offers to open it again, the TUI panel on `Enter`. A failed keep-alive raises no error and keeps the terminal. One OpenCode server holds at most 16 at once, for all its TUIs and Desktops together: one more is refused, and never closes another panel's.
- In the TUI that panel is [`looprail runs status <run>`](../guide/#command-runs-status-details), drawn from a terminal the plugin runs it in. The panel's keys go to it, except `ctrl+tab` for the next run, `ctrl+f` for fullscreen and `ctrl+q` to close the panel. Once its terminal ended or detached, `Enter` opens a new one of the run.
- In OpenCode Desktop it is the run's page from `looprail runs status --web`, or the terminal UI with the TUI toggle, under a header that picks the run and pauses, resumes, kills and starts runs.
- It runs `looprail` from `PATH`, or the command in `$LOOPRAIL_COMMAND`.
- OpenCode reloads its config live, so its sessions need no restart.

### Set up your editor

In a project at a terminal, `looprail install` asks whether to set up `tombi.toml`. Yes adds a `[[schemas]]` entry that gives the project's looprail files the JSON Schema. Most IDEs then give tab completion, field descriptions on hover and checks as you type.

- `--tombi=yes` or `--tombi=no` answers without asking, for scripts and CI. With neither, with no terminal, with `--yes` or with `--json`, `install` asks nothing.
- An existing `tombi.toml` keeps its other keys and comments. Once you say yes, each later `install` keeps the entry current, and `--check` reports it.
- A global install neither asks nor writes it.
- [The JSON Schema](../guide/#format-the-json-schema) in the spec says how to add the entry by hand, and that tombi is the preferred formatter and linter for looprail files.

### Keep it current

- A stable release comes at most once a day, and its GitHub release is marked latest. Its version, such as `2026.12.2+e67c989`, is the commit's date and short commit.
- A stable build asks GitHub for the latest release at most once a day, in the background, and says when it is older. `LOOPRAIL_UPDATE_CHECK=off` or `DO_NOT_TRACK=1` turns that off.
- To update, run the installer again. There is no command that updates looprail itself.
- A newer looprail can write a different skill or registration. `looprail install --check` checks the harnesses and modes saved in `install.harnesses`, and `looprail install --auto-update on` saves `install.auto_update = true` in `~/.looprail/config.toml` and keeps only the saved selection current.

[`looprail version`](../guide/#command-version-details) in the spec covers when the update check asks GitHub, and [`looprail install`](../guide/#command-install-details) how `install` keeps its files current.
