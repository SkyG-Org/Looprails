# The script worker

jq filters and Starlark scripts stay on their Go interpreters, by the owner's decision, while the rest of looprail moves to Blood. The Go program `looprail/cmd/looprail-scriptworker` serves them to Blood's `looprail.scriptworker`. This page defines the protocol between the two, version 1, and how the client finds and runs the program. [Porting a Go package to Blood](blood-porting.md) links here.

## The worker

- It wraps `internal/jq` and `internal/scripting` and changes nothing of what they do: the same results, the same error texts, the same limits and the same refusals.
- One process serves many requests at once. Each request runs in a goroutine of its own, so a long run holds up no other request.
- It exits once its stdin ends. It first cancels each request still running, and writes each one's response.
- It takes no argument, assumes nothing of where it lives, and writes to stderr only when it fails.
- A panic in a request fails that request, and the worker serves on.

## Lines

The protocol is JSON-RPC 2.0, one message per line, ended by `\n`, in UTF-8. The client reads and writes it with the vendored `jsonrpc` and `std.json`.

| Message | From | Shape |
| ------- | ---- | ----- |
| `hello` | the worker, its first line | A notification: `{"jsonrpc": "2.0", "method": "hello", "params": {"protocol": 1, "build": "<name>", "jq_refused": [...], "starlark_surface": [...], "limits": {...}}}` |
| A request | the client | `{"jsonrpc": "2.0", "id": <id>, "method": "<method>", "params": {...}}` |
| `cancel` | the client | A notification: `{"jsonrpc": "2.0", "method": "cancel", "params": {"id": <id>}}` |
| `print` | the worker | A notification: `{"jsonrpc": "2.0", "method": "print", "params": {"id": <id>, "line": <text>}}`, before the request's response |
| A response | the worker | `{"jsonrpc": "2.0", "id": <id>, "result": {...}}`, or `"error"` in place of `"result"` |

- An id is a whole number from 0 to 2^53, which the client picks. Two requests that run at once never share one. Once its response came, the id is free again.
- A member of `params` that no method knows fails the request.
- A filter or script that fails is a result, which holds an `error`. A JSON-RPC error says the worker could not serve the request at all.
- A client reads the hello before it sends anything, and refuses a `protocol` it does not speak, or a `build` other than the one it wants.

### Values

| Value | On the wire |
| ----- | ----------- |
| A text: a filter, a script, a name, an input, an error's text, a printed line | A JSON string when its bytes are UTF-8, and `{"b64": "<standard base64>"}` when they are not, so no byte is lost |
| A 64-bit integer: a deadline, a limit, a step count | A decimal string, such as `"10000000000"`, since a client's numbers may be doubles. A request may give a JSON number too |
| A line or a column, an `n` | A JSON number |
| A JSON document, an input or a result | A text that holds the document as Go reads or writes it, so a whole number beyond 2^53 keeps every digit |
| A Starlark result's value, as `typed` | A text holding JSON: `null`, `true`, `false`, a text for a string, an array for a list, `{"int": "<decimal>"}` for an `int64` or a `*big.Int`, `{"float": "<shortest decimal>"}` for a `float64`, and `{"map": [[<key>, <value>], ...]}` for a map, its keys sorted |

`typed` keeps what Go's `Result.Value` tells apart and JSON does not: `1` from `1.0`. It is a text so a response nests no deeper than the 128 levels JSON-RPC readers take, as a value may nest 64.

### The hello

`limits` holds scripting's defaults and bounds: `timeout_ns`, `max_steps`, `max_output_bytes`, `max_print_bytes`, `max_source_bytes` and `max_depth`. `jq_refused` is `jq.Refused` and `starlark_surface` is `scripting.Surface()`.

`build` names the worker's build: the name the link stamps with `-ldflags "-X main.build=<name>"`, or else `go-` and a hash of what Go recorded of the build, its sources' revision and every module's sum. A client that carries its own copy of the worker wants that copy's build, and so tells a stale copy from its own.

### Errors

| `data.code` | `code` | When |
| ----------- | ------ | ---- |
| `parse-error` | -32700 | The line is no JSON. Its id is `null` |
| `bad-request` | -32600 | The message is no JSON-RPC 2.0 message, its id is not a whole number from 0 to 2^53, a request has no id, or `cancel` has one |
| `duplicate-id` | -32600 | A request with the same id is still running. That one runs on |
| `unknown-method` | -32601 | No method has the request's name |
| `bad-params` | -32602 | A member of `params` is missing, unknown or of the wrong kind |
| `panic`, `internal` | -32603 | Serving the request panicked, or the worker could not write its result, which no run of the packages gives |

## The methods

Every method but `cancel` is a request, and answers once.

### `ping`

No params. Its result is `{}`. A client uses it to see that the worker serves.

### `cancel`

`id`, the id of a request. It cancels that request's context, as Go's cancel func does, and has no response. The request then answers as its package answers a cancel. An id that is not running is let be: it may have just ended.

### `jq.compile`

`filter`, a text. It is `jq.Compile`. Its result is `{}`, or `{"error": <jq error>}` when the filter does not compile.

### `jq.run`

`filter` and `input`, texts, and `deadline_ns`. It is `jq.Compile`, then `Filter.Run` on the input. Its result is `{"value": <text>}`, the one value the filter emits as JSON, or `{"error": <jq error>}`.

A jq error is `{"kind", "text", "line", "column", "message", "n"}`. `text` is the error's `Error()`, which every caller of `internal/jq` shows.

| Kind | Holds |
| ---- | ----- |
| `compile` | A `*jq.Error`, with its `line`, `column` and `message`. `line` is 0 when the problem has no place |
| `count` | A `*jq.CountError`, with its `n` |
| `cancelled` | A run its request's cancel ended: `text` is `context canceled` |
| `deadline` | A run its `deadline_ns` ended: `text` is `context deadline exceeded` |
| `error` | Any other failure of the run, such as `error("no")`, whose text is `error: no`, or an input that is not JSON, whose text starts `input: ` |

### `starlark.validate`

`name` and `source`, texts. It is `scripting.Validate`. Its result is `{}`, or `{"error": <Starlark error>}`.

### `starlark.compile`

The params of `starlark.validate`. It is `scripting.Compile`, and answers as `starlark.validate` does.

### `starlark.run`

`name`, `source` and `input`, texts, `limits`, `prints` and `deadline_ns`. It is `scripting.Compile`, then `Script.RunJSON` on the input.

- `limits` may set `timeout_ns`, `max_steps`, `max_output_bytes` and `max_print_bytes`. Each one set is passed to its `scripting.With` option, where 0 or less removes the limit. One left out keeps its default.
- `prints: true` is `WithPrints`: each line the script prints within its print limit comes as a `print`, as it prints it, also for a run that fails.
- A run that passes gives `{"value": <text>, "typed": <text>, "prints": [<text>...], "steps": "<n>"}`. `value` is `Result.JSON()`, and `prints` and `steps` are `Result`'s.
- A run that fails gives `{"error": <Starlark error>, "stage": "compile"}` when `Compile` failed, and `"stage": "run"` when the run did.

A Starlark error is a `*scripting.Error`, each field as Go holds it, beside its texts.

| Field | Holds |
| ----- | ----- |
| `kind` | `Kind.String()`: `validation`, `runtime`, `limit`, `cancelled` or `data` |
| `script`, `msg`, `limit`, `path` | `Script`, `Msg`, `Limit` and `Path` |
| `pos` | `Pos`, as `{"file", "line", "col"}`, all three always there |
| `frames` | `Frames`, outermost first, each `{"func", "pos"}` |
| `diagnostics` | `Diagnostics`, each `{"pos", "code", "msg"}` |
| `cause` | The text of `Err`, or `null` |
| `cause_is` | `canceled` or `deadline` when `Err` holds `context.Canceled` or `context.DeadlineExceeded`, and `""` otherwise |
| `text`, `backtrace` | `Error()` and `Backtrace()` |

### Deadlines

`deadline_ns` ends the request's context that many nanoseconds after the worker reads the line, as a caller's `context.WithTimeout` does. A Starlark run it ends fails as a `limit` of `timeout` with `cause_is` `deadline`, as in Go. The client sends the time its `Ctx` has left.

## Finding and starting the worker

looprail ships as one binary, which will carry the worker inside it. So the client finds the program through one seam, `Options.locate`, a `Locator`. Blood stores no closure, so the provider is a value of that enum, which `scriptworker.locate` runs.

- `FromEnv`, today's default, runs `find()`: `LOOPRAIL_SCRIPTWORKER` when it is set, else `looprail-scriptworker` beside the running program, else `looprail-scriptworker` in `PATH`. It wants any build.
- `Fixed` runs a given command, as the tests run the worker they built. Its `build` may name the build it wants.
- A provider that extracts the carried copy to a cache is a variant more. Its `Located.build` names the build looprail carries. When the hello names another, `start` asks it again with `refresh`, so it can replace a stale copy, and fails `Stale` when the second hello does too.

`new` starts nothing, so `looprail version` and every command that runs no script never touch the worker. `start` starts it, through `internal/procgroup`, so it dies with looprail.

- Blood refuses a fork that starts a process through `procgroup`, so the ops never start the program. They fail `Stopped` while it does not run, and the task that forks the callers calls `start` first.
- `check`, the spec loader's check, starts the program itself, as no fork calls it. It waits `Options.start_ns` and the grace for an answer, then kills the program and gives the failure as the one problem.
- A call not answered within `grace_ns` after its cancel or deadline kills the program, so every call in flight fails `Hung`.
- After a call failed `Died`, `Hung` or `Protocol`, the next `start` starts the program again.

## Changing the protocol

- A change a client of version 1 would misread raises `protocolVersion` in `wire.go` and `PROTOCOL` in `blood/internal/scriptworker`, and this page's version.
- A new method or a new member of a result is no such change: the client ignores a member it does not know.
- The worker's tests hold it to the packages it wraps, and `TestTheOpsAreTheDocs` holds the methods this page names to those it serves.
