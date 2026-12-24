# Blood's harness beside Go's

This page lists where `internal/agent/harness`, `internal/agent/acp` and `internal/agent/acptest` in Blood differ from their Go packages. [Porting a Go package to Blood](blood-porting.md) links here from "Where Blood differs from Go". Each difference says whether a looprail user can observe it.

## How the caller runs a turn

Go's `Spec` has func fields that do I/O while a turn runs. `run/kinds/agent.go` writes the step log, emits engine events and records spend from them. `run/operator/oprun/session.go` reads the operator's journal from `OnContext` and `OnTool`, and cancels the turn with a cause. Blood's traits are pure, so a turn is a loop the caller runs.

| Call | Does |
| ---- | ---- |
| `Session.begin_prompt(ctx, h, text)` | Starts the turn and returns at once. It first reads what the harness sent since the last call, and returns those events, which belong to no turn |
| `Session.next(h)` | Waits for the harness and returns the next `Event` as Go's hook would hear it, answering what the harness asks meanwhile. `Done { turn, err }` ends the turn with Go's `Prompt` results |
| `Session.decide(h, ask, allowance)` | Answers a `Permission { ask, call }` event. The harness waits for it, as it waits on Go's `Override` |
| `Session.cancel_turn(cause)` | Cancels the turn as Go's context does: `.None` is `context.Canceled`, and a cause is returned as Go returns `context.Cause` |
| `Session.poll(ctx, h)` | Reads and answers what the harness sends between turns, and returns its first event |
| `Session.prompt(ctx, h, text)` | The one call: `begin_prompt`, then `next` until `Done`, passing each event to its `Hooks` method |

- The events are `Message`, `Thought`, `Tool`, `File`, `Change`, `Context`, `Compaction`, `Waiting`, `Task`, `Permission` and `Done`. One update gives its events in the order Go's `SessionUpdate` calls its hooks.
- `Hooks` keeps the decisions every Go caller makes without I/O: `instead`, `redact` and `is_final`. Its `on_` methods, `override` and `cancel` serve the one-call calls.
- `Spec.override` stands for a non-nil `Override`. Unset, a call a read-only session would refuse is refused at once, as Go's nil `Override` refuses it. No Go caller sets `Override` outside its tests.
- A permission request the harness cancels while the caller decides is answered `Refuse`, as Go's `Override` fails with its context. One it cancels before the caller is asked is refused at once, with no `Permission`. Not observable: no caller sets `override`.
- `decide` answers only an ask a `Permission` gave, and the call as that event named it, as Go decides the call before `Override` asks. An update the harness sends meanwhile, which names the call another kind, changes neither the refusal nor the kind `AllowKind` allows.
- `start`, `authenticate`, `logout`, `check_session` and `hear_between` pass what they hear to the hooks as they read.

## Stopping a turn

Go's stop calls `Kill` from another goroutine while `Prompt` runs. In Blood the caller holds the session between two `next` calls.

- Between events, `Session.kill` stops the turn. It kills the harness's process group with its children, also a harness that ignores SIGTERM, `session/cancel` and the end of its stdin.
- While `next` waits, the turn's `Ctx` cancels it: make it from a `Canceller`, and have the task that hears the stop, such as a signal's watcher, call `cancel`. `next` then returns `Done` at once, and `kill` follows.
- `Session.close` and `kill` take the session, so neither runs inside `next`. Observable only in how long a stop takes, which the tests hold under `CLOSE_WAIT`.

## Requests between calls

Go's SDK answers each request at once, between turns too. A harness can send one then: an autonomous turn that a turn abandoned runs on, and can ask for a permission or read a file, and so can a task still live after an `Idle` error. The replay of `session/load` comes inside `start`.

- A Blood session reads only within a call. The caller's event loop calls `poll` while the session waits for its next turn, as the pool would for a session it keeps.
- Unpolled, such a request waits until the next call. The harness's tool call stalls, the stops of dropped turns move on only then, and a harness that writes more than a pipe holds blocks. The next `begin_prompt` answers it before its prompt goes out.
- Observable as a harness that stalls between steps, until a Blood caller polls.

## How the session reads the harness

Go's acp-go-sdk reads the harness in goroutines of its own. Blood has no task that outlives the call that starts it, so `internal/agent/acp` holds a `Transport` its caller reads, and the session handles every message in the order it came.

- What the harness sends between two calls counts for no turn. A late event of a turn that comes once the next prompt is sent counts for that prompt's turn, as in Go, which has no barrier either.
- A permission request that names no kind waits for its call's announcement in that same loop, up to `ANNOUNCE_WAIT`. Go waits on a goroutine of its own. Not observable.
- A line is read with the vendored `jsonrpc`, as the owner chose on 2026-12-24, so it nests at most `std.json.MAX_DEPTH`, 128 levels, where Go takes 10,000. A deeper line is refused, however deep, with no crash. Observable only with a harness that nests a message that deep.
- A line of `jsonrpc.DEFAULT_MAX_PAYLOAD_BYTES`, 16 MiB, or more ends the connection, so an endless line cannot grow the buffer, where the SDK's scanner ends it past 10 MiB. The calls in flight then fail as with a harness that closed its connection, and the log says so.
- The SDK's slog lines are `looprail: failed to parse incoming message: <line>` and `looprail: failed to handle notification <method>` in the session's log. A line with neither an id nor a method is logged as one that does not parse.
- A write to the harness reads what it sends meanwhile, as the SDK's reading goroutine does. Taking each line read costs its own length, however many wait. A cancel ends a write of a request at once, and the line may go out in part.

## The wire types

`acp.parse` reads each line with the vendored `jsonrpc`, which is strict JSON-RPC 2.0 where the SDK is lenient. It refuses a line with no `"jsonrpc":"2.0"`, an id that is no integer or string, params that are no array or object, a repeated envelope member, a member name in another case, or a response with both a result and an error. Real harnesses send none of these.

Our own code stays for two inputs only, as the owner's rule of 2026-12-24 allows.

| Input | Why there is no choice |
| ----- | ---------------------- |
| A string with a lone UTF-16 surrogate escape, such as a title a JavaScript harness cut inside a pair, which `JSON.stringify` escapes | `jsonrpc` refuses the line. Dropped, the permission request of that call is never answered, and the turn waits for ever. `acp.scrub_surrogates` writes each lone surrogate as `\ufffd`, and `jsonrpc` reads the line again |
| A request `jsonrpc` refuses whose id `std.json` reads | The harness waits for an answer, and the turn with it. `acp.refused_request_id` finds the id, and the session answers Invalid Request |

- Any other line `jsonrpc` refuses is logged and skipped. A request too deep or broken for `std.json` to read its id is not answered, so the turn waits until its `Ctx` ends or a stop, and looprail neither crashes nor blocks a stop. Observable only with a harness that breaks JSON-RPC.
- A message's id is the id `jsonrpc` reads, encoded again in its reply, where Go echoes the bytes it got: `1.0` is refused, and an escape in a string id may be written otherwise. Not observable: real harnesses send plain integer ids.
- The session and update types are read from `std.json` values, by exact member names. Go's SDK also matches names in any case, keeps the last of a repeated member, refuses a member of the wrong type that looprail never reads, and guesses a union's variant from its keys. None of that is ported. Observable only with a harness that breaks ACP's schema.
- The Invalid params texts of `session/request_permission`, `fs/read_text_file` and `fs/write_text_file` are Go's, from before this rule. A text that names a field's Go type, such as `acp.SessionId`, names `string`.

## The fake agent

- The fake is the binary `looprail.agent.acptest.fake.main`. `acptest.command` builds it with `blood build` into `$TMPDIR/looprail-acptest-<hash of its sources>/` once, and a lock file keeps two tests from building it at once. The tests need `blood` on `PATH`, as `nix develop` gives.
- Its `-think` chunks and the halves of its reply are cut on a character boundary, where Go cuts bytes and can split a character.
- Its browser sign-in listens nowhere: its link comes back to `127.0.0.1:1`, and it signs in once `<-auth-file>.approved` exists, as the device sign-in does.
- `-tools-stub` and `-blocking-stub` run it as the stdio MCP servers that Go's `TestToolsStub` and `TestBlockingToolStub` serve with the MCP SDK.
- The fake Anthropic API is an HTTP/1.1 server of its own that closes each connection after its answer, where Go uses `httptest`.

## The tests

- Blood 0.0.20 has no skip. A test that needs a harness which is not on `PATH`, or a paid one without `LOOPRAIL_PAID_TESTS=1`, passes with nothing checked and writes a line that starts `SKIP:`, which `blood test --show-output` shows, as `go test -v` shows a skip. `LOOPRAIL_HARNESS_TESTS=1` fails a test whose harness is missing, as Go's does.
- The tests of real harnesses keep their folders in a `TempDir` each, which the test's end removes, as Go's `t.TempDir` is.
- The synctest tests run on a simulated peer, `Transport.sim`, whose virtual clock a read moves. In `TestSettleKeepsATaskReportedByTheDeadline`, a task live at the deadline with no update comes between two waits, and a cancel's cause is `Canceled`, not a cause of the test's.
- The tests of the stepping API and of stops run sh scripts as harnesses, which wait on files the test makes, so when each event comes is exact. A test waits on a mark a harness writes, never on a sleep, and a turn of the fake has no deadline but the test's own.
- A throwaway Go program decoded 888 messages with acp-go-sdk v0.13.5 beside Blood's reading, on 2026-12-24. It found the differences above, which the owner's rule leaves as they are.
- `isolated_env_of` takes the environment it filters, where Go's test sets the process's variables.
- The compaction contract's log of what a harness sent is its raw lines, not Go's summary of each update.
