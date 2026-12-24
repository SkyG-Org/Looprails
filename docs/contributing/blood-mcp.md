# The MCP layer in Blood

This page covers `blood/internal/agent/rpc` and `blood/internal/agent/mcp`: the Model Context Protocol that looprail speaks as a server and as a client, which Go takes from github.com/modelcontextprotocol/go-sdk v1.8.0. Blood v0.0.20 has no MCP package, so these two hold the protocol layer. [Porting a Go package to Blood](blood-porting.md) links here from "Where Blood differs from Go".

The layer carries no tool of looprail's: `front/mcpserver`, `run/kinds`' `mcp` steps and the operator's tools are later batches on top of it.

## The two packages

| Package | Holds |
| ------- | ----- |
| `looprail.agent.rpc` | The JSON-RPC connection that ACP and MCP share: `Transport` on a pair of pipes or a simulated peer, `read_message` on the vendored `jsonrpc`, and the lines `jsonrpc` writes. It came out of `internal/agent/acp`, which keeps its own Go-format lines |
| `looprail.agent.mcp` | The MCP messages with `@derive(std.Json)`, the server side of a session, the client side, the cursors and URI templates the server reads, and the streamable HTTP link |

## The surface looprail uses

Each row is what a Go package of `looprail/` calls on go-sdk, and what stands for it here.

| Area | Go | Blood |
| ---- | -- | ----- |
| Server | `NewServer` with `Implementation`, `Instructions`, `Capabilities`, `PageSize`, `InitializedHandler`, `SubscribeHandler` and `UnsubscribeHandler`; `Run` on an `IOTransport` | `Server.new` with `ServerOptions`, on `Transport.pipe(0, 1)`; `Event.Initialized`, `Event.Subscribe` and `Event.Unsubscribe` |
| Middleware | `AddReceivingMiddleware`, and `extConn`, which wraps the connection for the Tasks and UI layers | None: `Server.next` hands each call to the caller, and `ServerOptions.methods` names the calls the caller answers itself, such as `tasks/get` |
| Tools | `AddTool`, `RemoveTools`, `CallToolRequest`, `CallToolResult`, `TextContent`, structured content, `tools/list_changed` | `add_tool`, `remove_tools`, `Event.CallTool`, `reply_tool`, `CallToolResult`, `Content` |
| Resources | `AddResource`, `AddResourceTemplate`, `ResourceNotFoundError`, paged `resources/list`, `resources/templates/list` | `add_resource`, `add_resource_template`, `Event.ReadResource`, `reply_resource`, `resource_not_found`, `encode_cursor` |
| Subscriptions | `resources/subscribe`, `ResourceUpdated`, and from 2026-07-28 `subscriptions/listen` with a subscription id in `_meta` | `accept_subscribe`, `accept_unsubscribe`, `Event.Listen`, `accept_listen`, `resource_updated` |
| Progress, logging | `NotifyProgress` with the caller's token, `ServerSession.Log`, `logging/setLevel` | `progress`, `log` |
| Cancellation | `notifications/cancelled`, which `extConn` reads too | `Event.Cancelled`; the caller answers or calls `abandon` |
| Tasks, UI | `tasks/get`, `list`, `cancel`, `result` and `notifications/tasks/status`, answered by `mcpserver` on the raw connection | `Task`, `TaskParams`, `ListTasksResult`, `TASKS_EXTENSION`, `UI_EXTENSION`, and `Event.Request` for the methods |
| Raw JSON-RPC | `jsonrpc.Request`, `Response`, `ID`, `Error`, `EncodeMessage` | The vendored `jsonrpc`'s `Id`, `RpcError` and `Message`, and `rpc`'s lines |
| Client | `NewClient`, `Connect`, `CallTool`, `Close` | `Client.new`, `connect`, `call_tool`, `close`, and the other calls a session makes: `ping`, the lists, `read_resource`, `subscribe`, `set_logging_level` |
| Client links | `CommandTransport` over stdio; `StreamableClientTransport` with `DisableStandaloneSSE`, `MaxRetries: -1` and an OAuth handler | `Link.stdio`; `HttpPump.new` with `HttpOptions`, `Link.http` and `HttpPump.run`, as below; `Client.sign_in` in place of the handler |
| Tests | `NewInMemoryTransports` | `Transport.sim`, and pipes between two tasks |

The plan for this port missed three things go-sdk v1.8.0 does and looprail's server relies on. A client of protocol 2026-07-28 sends `server/discover` and carries its version, name and capabilities in each request's `_meta`. List results carry `ttlMs` and `cacheScope`. A resource that is not found answers code -32602, not -32002.

## Running a session

A server is a loop the caller runs, as `internal/agent/acp` is: Blood has no task that outlives the function that starts it.

1. `Server.new`, then the tools, resources and templates.
2. `next(deadline)` reads until a message the caller acts on, and answers the rest as go-sdk does: `initialize`, `ping`, `server/discover`, the lists, `logging/setLevel` and `subscriptions/listen`.
3. Each `CallTool`, `ReadResource`, `Subscribe` and `Request` is answered with `reply_tool`, `reply_resource`, `accept_subscribe`, `reply_raw` or `reply_error`, at any later time, in any order.
4. A task that works on a long call writes to a pipe whose read end `set_wake` names, and `next` returns `Woken`.

A client is `Client.new` on a `Link`, then `connect`. Each call waits for its answer by a deadline on the link's clock, and what the server sends meanwhile waits for `next`. `start` sends a call without waiting, and `next` gives its answer.

## The HTTP link

`Link` is the one way to a server, so the client does not change for HTTP. A read of an `http.Client` body cannot end at a deadline without cancelling its request, so HTTP runs in a pump of its own task, and the link reads and writes the pump's two pipes as it does a child's.

```blood
let pump = HttpPump.new(HttpOptions { url, headers })?
let link = Link.http(mut pump)
scope {
    let task = fork { pump.run() }
    let c = Client.new(move link, opts)
    // connect, call, ...
    c.close()
    std.tasks.Task.join_ok(move task)
}
```

- The pump reads the link's lines in order and hands each to one of `HTTP_MAX_REQUESTS` workers. It waits for the head of each notification and response, and of each call before the version is agreed, as go-sdk's `Write` returns once the head is in.
- Each worker sends through an `http.Client.Reactor` of its own under `looprail.httpclient.Guard`, so plain HTTP goes to this machine alone. No `Redirects` layer is provided, so no redirect is followed, as `run/kinds` sets `httpx.NoRedirects`.
- A POST carries `post_headers`, then `HttpOptions.headers` in place of any of the same name, as `run/kinds`' `headerTransport` sets them. From 2026-07-28 it carries `Mcp-Method` and `Mcp-Name` too.
- A header that `pkg/http` refuses fails its request before a byte goes, naming the header and not its value. A call fails as rejected, and the session goes on.
- A `notifications/cancelled` waits for the head of the call it cancels, as go-sdk's `Write` returns once that head is in. The call's worker sends it, so it never reaches the server first.
- `Mcp-Protocol-Version` is the version in a request's `_meta`, else the one `Link.negotiated` told the pump on a line of its own. `Mcp-Session-Id` is the first one an answer set: another ends the session.
- A JSON answer, or each `message` event of an SSE answer, goes to the link as one line, so a notification or a request mid-call reaches the client as on stdio. A call's stream ends with its answer.
- A 404 to a request with a session ends the session with go-sdk's `session not found`, and no DELETE follows. Otherwise `close` sends a DELETE with the session id.
- A 401 or 403 ends the session, as go-sdk's does with no OAuth handler, and `Client.sign_in` gives its status and `WWW-Authenticate` header for `internal/mcpauth`.
- 429 and 5xx, a JSON-RPC error body and a refused request fail the call alone, with go-sdk's `rejected by transport` text and code -32005.
- `standalone_sse` opens go-sdk's GET stream below 2026-07-28. A stream that breaks after an event id is resumed with `Last-Event-ID`, `max_retries` times without progress, after go-sdk's backoff. looprail sets neither, as `DisableStandaloneSSE` and `MaxRetries: -1` ask.
- The pump's last line, `#end` and JSON, says why the session ended. The client reads it as its `Closed` reason. No error and no reason names the session id or a header's value.

Each bound on what a server controls:

| Bound | Past it |
| ----- | ------- |
| An answer's head, `MAX_HEAD_BYTES`, 64 KiB | The request fails, as rejected |
| The wait for the head the pump waits for, `ACK_HEAD_MS`, 30 seconds | The request fails, as rejected |
| A session id, `MAX_SESSION_ID`, 1 KiB of visible ASCII | The session ends |
| A JSON answer, `MAX_JSON_ANSWER`, a line of `rpc.MAX_LINE` | The session ends |
| An SSE line, `http.SSE_LINE_MAX`, 1 MiB, and an event's data, `http.SSE_DATA_MAX`, 4 MiB | The session ends, as go-sdk's malformed event |
| Time a line drips without its line break, `HttpOptions.stall_ns`, 5 minutes on `HttpOptions.clock`; a pause between lines is not bound | The stream is dropped as broken |
| Requests open, `HTTP_MAX_REQUESTS`, 8 | A call fails at once, and a notification is dropped |
| Messages waiting | None in the pump: a worker blocks on the link's pipe, so the client's `MAX_WAITING_EVENTS` bounds them |
| Redirects | None followed: a 3xx ends the session, as go-sdk's does with `httpx.NoRedirects` |

`LinkClock.Steps` moves each stream's clock a step at every read and never waits, so a test of a stall or a resume sleeps not at all.

## How it was checked against go-sdk

A throwaway Go program on go-sdk v1.8.0, in the port's scratch folder, served a probe server and ran a probe client of every method above. Each side was run against the other side's Blood copy over stdio, at 2025-11-25 and at 2026-07-28.

- The Go client got the same 33 answers from the Blood server as from the Go server, compared as JSON values, in both protocols.
- The Blood client sent the same requests as the Go client, and printed the same results.
- 5 recorded sessions of edge cases, 121 lines of go-sdk's answers, are in `testdata/replay`, and a test replays them against the Blood probe server. Another 41 single lines were compared in the scratch folder.
- The client sessions are in `testdata/client`. One test replays them, and another runs the Blood client against the Blood server over pipes.

For HTTP, the scratch program served go-sdk's streamable server behind a recorder, in SSE and JSON modes, stateless, with a session that expires, with 401, 403, 307, 503 and an HTML answer. It also served nine scripts of answers go-sdk's server never gives.

- 19 recorded sessions are in `testdata/http`: each request go-sdk's client sent, each answer and the part of it written after each request, and what the client printed. A test replays each on a fake server on `internal/httpd`, and holds the Blood client to the same requests and the same lines.
- A Blood binary in the scratch workspace ran the same ten cases against the live go-sdk server three times, and printed what go-sdk's client printed each time.
- The other tests hold what go-sdk never meets: a fake server past each bound, a stalled stream, a stream of endless comments, a resumed GET stream that carries a server's request, and calls past `HTTP_MAX_REQUESTS`.
- One test sends headers with a line break, a NUL, `Host`, `Content-Length` and `Transfer-Encoding`, and a tool name with a line break. Each request fails before it is sent, and no line shows the bearer token or the session id.
- A review ran four more cases against a live go-sdk server with an event store: calls answered out of order, a server's request during a call, ten calls cancelled mid-stream and ten at once, and a stream cut after its first event, resumed with `Last-Event-ID`. The Blood client printed what go-sdk's did.

## Where Blood differs from go-sdk

None of these breaks a client of Claude Code, Codex or Cursor: none sends a batch, an id past an `i64`, a message over several lines, or arguments 128 levels deep.

- Params that do not decode answer `handling '<method>': invalid params:` with std.json's words, where Go writes encoding/json's. A member that repeats is refused, where Go keeps the last, and a member matches by case, where Go folds it.
- A line the vendored jsonrpc refuses is read as go-sdk's jsonrpc2 reads it, or ends the session where go-sdk's ends. A batch, a JSON list, ends it too, where go-sdk on stdio answers it at every version. MCP dropped batches in 2025-06-18.
- A message is one line. go-sdk reads a stream of JSON values, so it also reads one written over several lines, which MCP's stdio rule forbids.
- An id past the range of an `i64` ends the session, where go-sdk cuts it to the lowest `i64`. A response to no call of the server's is dropped, where go-sdk ends the session.
- A call that came before the client closed its end is still answered, where go-sdk answers none of them.
- A lone surrogate escape reads as U+FFFD. go-sdk hands a tool its arguments as the bytes that came, escape and all.
- A tool's `arguments` of `null` read as none, where go-sdk hands the tool `null`.
- A message nests at most 128 levels, as jsonrpc reads, where go-sdk reads 10,000. A deeper one ends the session.
- A list's `list_changed` goes out before `next` reads on, once for all the changes since. go-sdk sends it 10 ms after the last change. A change before the first `next` sends none, as go-sdk sends none with no session.
- A resource template may use only `{name}` and `{+name}`, which match as go-sdk matches them. `add_resource_template` refuses the other forms of RFC 6570.
- A float is written `1.0` where Go writes `1`, and `_meta` gets `serverInfo` last where Go sorts its keys. Data and blobs are kept as their base64 text.
- A cursor is the same gob go-sdk writes, and only that form decodes, where go-sdk decodes any gob of its type.
- The client keeps no cache of 2026-07-28 list results. go-sdk's keeps them for `ttlMs`, which its servers set to 0.
- A line the client cannot read ends the session with jsonrpc's words, where go-sdk gives encoding/json's.
- What a server sends during a call waits for the client's `next`, up to `MAX_WAITING_EVENTS`. Past that it is dropped, but for one `list_changed` of each list. go-sdk hands each to a handler as it comes.
- A write reads what the peer sends meanwhile, up to `rpc.READ_AHEAD`, four of the longest lines. A peer that sends more and never reads then blocks the write, as it blocks go-sdk's, where go-sdk keeps all it was sent.

Over HTTP:

- An SSE stream is read by the vendored `SseParser`, which follows WHATWG. A line with no colon is a field with no value, where go-sdk ends the session, and one space after a colon is dropped, where go-sdk trims all of them.
- An error that go-sdk words with the session id, such as `session not found` or `mismatching session IDs`, leaves it out: a session id lets anyone who holds it act in the session.
- `Host`, `Content-Length` and `Transfer-Encoding` in `HttpOptions.headers` fail every request, as `pkg/http` refuses them. Go's `net/http` drops them and sends the request. A value that holds a control byte fails the request on both.
- A reason phrase is `http.reason`'s, as `Content Too Large` for 413, where Go's says `Request Entity Too Large`. A refused request reads `pkg/http`'s cause, as `POST <url>: http is not allowed`.
- A request that sets no `Accept`, as the DELETE, carries `pkg/http`'s `Accept: */*`.
- Each worker pools connections of its own, where go-sdk's client shares one pool across its requests.
- A connect is bound by 30 seconds and the DELETE by 5, as go-sdk's are by Go's dialer and `closeDeleteTimeout`. The head of an answer the pump waits for is bound by `ACK_HEAD_MS`, where go-sdk waits for as long as the caller's context lets it. A line that drips for 5 minutes without its line break is dropped, where go-sdk waits for as long as the call's context lets it.
- A resume waits go-sdk's backoff without its jitter.
- A stream is not ended when its call is cancelled or its deadline passes. go-sdk ends the request with the call's context; here the server ends it once it reads `notifications/cancelled`, or `close` does. A server that never ends it holds one of the `HTTP_MAX_REQUESTS` workers until `close`.
- A notification whose POST fails ends the session or is dropped as go-sdk's does, but `connect` does not fail on it, where go-sdk's `Connect` fails on its `notifications/initialized`.
- A 401 or 403 to `server/discover` fails that call, so the client goes on to `initialize`, as go-sdk's does. The sign-in comes from the answer that ends the session.
- The `Mcp-Param` headers of tools whose schemas name `x-mcp-header` are not sent: the client keeps no tool list to read them from, as above.

## Traps

- A fork may borrow plain data and may take no linear value, `worker_violation`. A value a fork runs is plain data it borrows, as `HttpPump` is, and holds raw descriptors.
- An `http.Client` read that a deadline or a cancel ends cancels its request in the Reactor: its socket closes. Run the reads in a task of their own, as the pump does, and wait on a pipe.
- `if !m.with { … } {` does not parse: write `if !(m.with { … }) {`. `std.sync.Channel.send` gives a `Result` and fails nothing, so `try` on it is refused.
- Tasks that share one `http.Client.Reactor` report a race under `--tsan`, as `systemone`'s tests found. Give each task its own: a body opened under one Reactor is read and closed under the same one.
