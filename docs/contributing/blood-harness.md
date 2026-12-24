# Blood's harness beside Go's

This page lists where `internal/agent/harness` and `internal/agent/acptest` in Blood differ from their Go packages. [Porting a Go package to Blood](blood-porting.md) links here from "Where Blood differs from Go".

## How the session reads the harness

Go's acp-go-sdk reads the harness in goroutines of its own and serves each request on one of its own. Blood has no task that outlives the call that starts it, so `internal/agent/acp` holds a `Transport` its caller reads, and the session handles every message in the order it came.

- `start`, `prompt`, `authenticate`, `logout` and `check_session` read the harness until their answer comes. What the harness sends between two calls is heard by the next one, before `prompt` opens its turn, so it counts for no turn. A late event of a turn that comes once the next prompt is sent counts for that prompt's turn, as in Go, which has no barrier either.
- A request the harness sends between two calls, a permission request or a file read, is answered only by the next call, where Go answers it at once. A harness that waits on it between turns waits that long.
- `Session.hear_between` reads between calls on demand, where Go hears such updates on its own, as the compaction between turns of `TestACompactionBetweenTurnsIsHeard` comes.
- The stops of autonomous turns dropped after an abandon move on only while a call reads. The next prompt waits for them, as Go's does, so only their timing differs.
- A permission request that names no kind waits for its call's announcement in that same loop, up to `ANNOUNCE_WAIT`. Go waits on a goroutine of its own.
- `acp.parse` reads a line as the SDK's `anyMessage` does: any `jsonrpc`, params of any type, a lone surrogate as U+FFFD, the last of a repeated member, member names in any case, and an `id` of null as none. It nests at most 128 levels, where Go's decoder takes 10,000, and takes a line of any length, where the SDK's scanner ends the connection past 10 MiB.
- The SDK's slog lines are `looprail: failed to parse incoming message: <line>` and `looprail: failed to handle notification <method>` in the session's log. A line with neither an id nor a method is logged as one that does not parse.
- A write to the harness reads what it sends meanwhile, as the SDK's reading goroutine does, so a harness that floods looprail while it reads nothing cannot stall it. A cancel ends a write of a request at once, and the line may go out in part.

## The caller's side

- Go's func fields of `Spec` are the `Hooks` trait. Blood's traits are pure, so a hook does no I/O: `override` answers from what the caller holds, where Go's can ask a person. `Hooks.cancel` stands for a hook that calls the context's cancel.
- Go's context is a `Ctx`, a deadline and a descriptor that cancels it, which a `Canceller`, a pipe, makes readable. A cancel's cause is always `Canceled` or `DeadlineExceeded`.
- `Spec.stderr` names a file the harness's stderr and the log lines are appended to, where Go takes an `io.Writer`.
- `prompt` returns its turn with its error, as Go's two results do.
- `kill` and `close` take the session, so neither can run while a `prompt` borrows it, where Go's `Kill` from another goroutine is a person's stop. A caller that must stop a turn passes the prompt a `Ctx` of a `Canceller`, and another task writes to `Canceller.raw`: the prompt then ends at once, even mid-write, and `kill` follows. `TestKillEndsAHangingHarnessAtOnce` and "kill after a cancel mid prompt leaves no process of the harness" do so.
- A hook cannot write a log, emit an event or ask a person, which every streaming hook of `run/kinds` and `run/operator/oprun` does in Go. Until Blood's traits take effects, their port needs a call that hands back each event as it comes, for the caller to act on before it reads on.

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
- `isolated_env_of` takes the environment it filters, where Go's test sets the process's variables.
- The compaction contract's log of what a harness sent is its raw lines, not Go's summary of each update.
