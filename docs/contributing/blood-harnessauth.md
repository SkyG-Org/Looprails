# Signing in to agent harnesses in Blood

This page covers `blood/internal/harnessauth`, the port of Go's `internal/harnessauth`: the check of each harness a run's agents use, the sign-in through the harness's own methods, the record of each check, and the intake. [Porting a Go package to Blood](blood-porting.md) covers the rest of the port, [Signing in to MCP servers in Blood](blood-mcpauth.md) the Asker it shares, and [Where Blood differs from Go](blood-differences.md) each difference in short.

## What it holds

| File | Holds |
| ---- | ----- |
| `harnessauth.blood` | The package's comment, `Harness`, `of`, `commands_of`, `name_of`, `elsewhere`, the hints and `usable` |
| `store.blood` | `Record` and `Store`: the record file, its lock and its folder |
| `session.blood` | `Options`, `Status`, `Error`, `Session`, the check, the sign-in and its waits |
| `form.blood` | `Live`, the form that changes as a sign-in goes, and `take`, which the intake and the form share |
| `intake.blood` | The intake's server, `deliver` and `to_redirect` |
| `browser.blood` | The browser shim, `find_links` and `loopback_redirect` |

## The simpler design

Go's sign-in runs a presenter goroutine, blocks in its `Asker`, and takes a `context.Context`. Blood has no goroutine that outlives its caller and stores no closure.

- The `Asker` is `mcpauth`'s shareable service. Each change of the form calls `show`, and every wait polls `answer` every 5 ms. Each answer shows the form again, as Go's presenter asks anew after each one.
- Go's context is the harness's `Ctx`. A wait ends when its deadline passes or its cancel descriptor is readable, with the error Go would return.
- A `Session` is a value its caller passes as `mut`. Go's `With` is `with_file`: the caller passes the same session to a looprail step's run, under the Asker it provides. One `mut` session runs one form at a time, which Go's forms mutex holds.
- `check` checks the harnesses one after another, where Go checks them at once, so a run whose harnesses all hang waits a minute for each. Reading the environment before the fork is not enough: `harness.start` and every call on its session reach an `extern service` that is not `shareable`. On 2026-12-24 a `check` that forked each probe, with the environment read up front, was refused as `worker_violation`. Making it concurrent needs that service marked shareable, in `agent/harness` or below.
- The intake's server runs in a fork for the whole form. The sign-in runs on the caller's task, since it starts the harness and the terminal.
- An agent method's `authenticate` blocks its task, so a watch in a fork looks at the link and the answers. On an answer that ends the sign-in it cancels `authenticate` through a `Canceller` of its own.
- A terminal method's loop types the lines the intake queued, and the intake waits until each is typed. Go's intake writes to the terminal itself.
- A form's id is `authorize-harness-` and a number from the random source, as in `mcpauth`.

## What a harness may reach

- A harness starts only through `looprail.agent.harness.start`, in a process group of its own that `close` or `kill` ends whole. A terminal method runs only through `looprail.procpty`, whose `kill` ends its group. Neither runs a shell, as Go's does not.
- The command, its arguments and its environment are Go's: the record's command, the shim first on `PATH` and as `BROWSER`, and a terminal method's arguments and variables over them.
- The browser shim is a folder of mode 0700 in the temp folder, with a `/bin/sh` script of mode 0700 for each command a harness may open a browser with, as Go's.
- An agent method's stderr goes to a file beside the shim, where Go keeps it in memory. The shim makes that file and the links file first, of mode 0600.
- While the harness runs, a fork cuts both files back to their first MiB every 5 ms, as Go drops what passes its first MiB. A harness that floods stderr grows the file by what it writes in one such pause, not without bound.
- A sign-in reads at most the first MiB of each, opened through no link and without blocking, so a link or a pipe put in a file's place is neither followed nor waited on. The folder goes when the sign-in ends, on every path.
- Each script is Go's byte for byte, but the links file's path is quoted for `/bin/sh` with each `'` written `'\''`. Go puts the path in single quotes alone, so a temp folder named with a quote breaks its scripts.
- The package reads no file of the harness's own. It never reads, copies or logs a token: a record holds the command, the names the harness gave, the method's id, the state and two times.
- The terminal's lines reach the form through `procpty.tail`, which hides each line typed, as Go's `Tail` does. Go's package redacts nothing else, and neither does this one.
- `deliver` and `to_redirect` each send through an `http.Client.Reactor` of their own under `looprail.httpclient`'s `Guard`, which sends plain HTTP to this machine alone. No `http.Client.Redirects` is under it, so they follow no redirect whatever client the caller provides, and read at most 4 KiB of an answer.
- `to_redirect` also refuses a redirect that pkg/http's parser does not place on this machine, where Go trusts the one `loopback_redirect` found. `deliver` refuses an address with userinfo, a space or a port out of range, which Go's sends to this machine.
- pkg/http writes a host in lower case, where Go keeps its case, so the host is also read as written. `deliver` refuses `LOCALHOST`, and `to_redirect` a paste whose host is spelled other than the redirect's, as Go does.
- The intake listens on 127.0.0.1 alone, at a random path of 16 bytes, for POST alone, as Go's. When the random source gives no word, the intake does not start, where Go's `crypto/rand` never fails. Neither checks the Host header: a page in a browser cannot reach the intake without the path, which only the form names.

## The record file

Go's `Store` and Blood's write one file per harness, `<key>.json`, in the `harnesses` folder of the auth folder. The key is the first 16 bytes of the SHA-256 of the command's words joined by NUL, in hex.

- The file is mode 0600, replaced whole through `looprail.fsx` with a flush, in a folder made and set to 0700. `<key>.lock` beside it is held under `mcpauth`'s exclusive `flock`.
- Its JSON has Go's members, order and omissions, with two spaces of indent. Its times are RFC 3339 text in UTC with nanoseconds, as Go writes them.
- So the format did not have to differ. On 2026-12-24 Blood read a record Go's `Store.Save` wrote, and Go read one Blood kept, with `<&>` in its command and U+2028 in its agent. Each found the same fields, and each called the other's fresh.

## How it was checked against Go

On 2026-12-24 a throwaway Go test outside the checkout, added to the package with `go test -overlay`, ran Go's package on 2,090 generated cases, and a Blood test copied in for the run ran Blood's on the same. Each harness was one shell script, the same for both, in a temp folder.

- 1,628 cases of the pure functions: the links of a text, the loopback redirect of each, the key, the hints, a paste and an intake. All agree on the links, keys and hints, and 1,310 on everything.
- 396 checks, each run twice and once more after `refused`. The harness took a session or refused one, offered no method or a mix of types, wrote garbage, exited, was missing, hung, or wrote 3 MB to stderr or a 20 MB line to stdout. Each also had a fresh or stale record of each state. All 396 agree on each state, method, name and record.
- 66 sign-ins with a scripted person, who cancels, retries, skips or picks a method on a failure or a choice. They cover agent and terminal methods, a browser shim, a link on stderr, several harnesses on one form, and a hang. All 66 agree on the error, every form shown, each record and each harness skipped.
- The other 318 differ on a paste, an intake or a redirect, and in each Go takes an address Blood refuses. All but 7 hold a space inside them. Those 7 end in a space or hold `<`, `>` or a byte past ASCII, which pkg/http's reader refuses. None passes in Blood that fails in Go.

## The review's differential

On 2026-12-24 a reviewer ran Go's package and Blood's on cases of their own, through `go test -overlay` and a Blood test copied in for the run. The harness was one `/bin/sh` script speaking ACP through `jq`, with its folder, `HOME` and the auth folder in a temp folder.

- 421 checks over every state, fresh and stale records, `recheck`, `refused` and `logout`, and a harness that exits, hangs, writes garbage or floods stderr. 369 agree on every state, method, name, record, start and logout.
- The other 52 differ in `agent/harness`, not here: a list of `authMethods` that holds a string fails Go's `initialize`, where Blood's skips the string. go-sdk also reads a method of `"type": "agent"` with a name as a terminal method, which runs the harness's first word bare in a terminal.
- 33 sign-ins with a scripted person, who cancels, retries, skips, picks a method, types into an agent method, and pastes garbage, the redirect or another address. 32 agree on the error, each failed or choice form, each delivery's answer, each record and each skip.
- In the other, a harness never answers `authenticate`, and both fail at the deadline with no record. Go's error is go-sdk's JSON-RPC wrapping of `context deadline exceeded`, and Blood's that text alone, from `agent/harness`.
- 62 refusals of `deliver` and `to_redirect`, `LOCALHOST` among them: Blood refuses all Go refuses, and more, as above.

## The tests

The four tests of Go's `session_test.go` are one Blood test each, against `acptest`'s fake, built in `TMPDIR` by `blood build`. Each runs in a temp folder of its own, with its own auth folder and sign-in file, so no test starts a real harness or reads a home folder.

- The person at the form sits in a fork at `mcpauthtest`'s `Desk`, and returns what went wrong, as a fork cannot assert.
- `acptest`'s fake listens nowhere for its browser method. Its redirect is `127.0.0.1:1`, which the intake's paste reaches and finds no harness at, and the test then approves the sign-in, as Go's fake signs in once the paste came.
- Ten more tests hold what Go tests elsewhere or not at all: the record file as Go keeps it, its states, the keys and hints, the links, `of`, a paste to a redirect address, `deliver`'s refusals, and the imports. Two more hold the review's attacks on `deliver` and a paste, and the shim's modes, quoting, trimming and links.
- The tests need `sh`, `printf` and `blood`, which the dev shell provides.

## Traps

- A struct with one `priv` field cannot be written as a literal outside its package, defaults or not. `harness.Spec` has `wire`, so `harness.Spec.new` gives one whose public fields a caller then sets.
- `text[a..b]` on a byte that is not a character boundary traps. Compare bytes with `text.byte(i)` when trimming punctuation off a match.
- The vendored regex's `\s` takes Unicode's spaces, U+00A0 too, where RE2's is ASCII. Write `[\t\n\f\r ]` out to match Go.
- A test's root that provides `std.os.Libc` needs `ffi: Ffi {}` in `package.blood`. One that runs `procpty` needs its `Dep` on `pty` with `allow_ffi`, or the link fails on `blood_pty_spawn`.
- Two tasks that send through one root `http.Client.Reactor` at once make ThreadSanitizer report a free in `Shared.release`, where the reactor parks. So no path of this package sends through its caller's client: the intake's task, the sign-in's and a front end's `deliver` each have their own reactor, and none needs `http.Client`. A merger who fixes that race need not change this package.
- A `for` cannot walk the `buf<Span>` that `regex.find_all` gives: index it with `len()`.
