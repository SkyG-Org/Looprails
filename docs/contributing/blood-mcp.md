# The MCP layer in Blood

This page covers `blood/internal/agent/rpc` and `blood/internal/agent/mcp`: the Model Context Protocol that looprail speaks as a server and as a client, which Go takes from github.com/modelcontextprotocol/go-sdk v1.8.0. Blood v0.0.20 has no MCP package, so these two hold the protocol layer. [Porting a Go package to Blood](blood-porting.md) links here from "Where Blood differs from Go".

The layer carries no tool of looprail's: `front/mcpserver`, `run/kinds`' `mcp` steps and the operator's tools are later batches on top of it.

## The two packages

| Package | Holds |
| ------- | ----- |
| `looprail.agent.rpc` | The JSON-RPC connection that ACP and MCP share: `Transport` on a pair of pipes or a simulated peer, `read_message` on the vendored `jsonrpc`, and the lines `jsonrpc` writes. It came out of `internal/agent/acp`, which keeps its own Go-format lines |
| `looprail.agent.mcp` | The MCP messages with `@derive(std.Json)`, the server side of a session, the client side, the cursors and URI templates the server reads, and the parts of streamable HTTP that need no socket |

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
| Client links | `CommandTransport` over stdio; `StreamableClientTransport` with `DisableStandaloneSSE`, `MaxRetries: -1` and an OAuth handler | `Link.stdio`; the HTTP link waits for `pkg/http`, as below |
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

`Link` is the one way to a server, so the client does not change when HTTP comes. On stdio it holds the child's pipes. The streamable HTTP link needs from `pkg/http`:

- A POST of each message with `post_headers`, and a response body read as it comes: `read_answer` says whether it is one JSON message, an SSE stream for the `SseParser` of the vendored `http`, which branch `blood` holds, or nothing.
- `Mcp-Session-Id` kept from the first answer, `Mcp-Protocol-Version` from `Link.negotiated`, and a DELETE with the session id at `close`.
- No GET stream, as `DisableStandaloneSSE` asks, and no retry, as `MaxRetries: -1` asks.
- A 401 handed to the sign-in of `internal/mcpauth`, and no redirect followed, as `run/kinds` sets `httpx.NoRedirects`.
- From 2026-07-28, the `Mcp-Method` and `Mcp-Name` headers, and the tools whose `x-mcp-header` annotations go-sdk refuses left out of `tools/list`.

## How it was checked against go-sdk

A throwaway Go program on go-sdk v1.8.0, in the port's scratch folder, served a probe server and ran a probe client of every method above. Each side was run against the other side's Blood copy over stdio, at 2025-11-25 and at 2026-07-28.

- The Go client got the same 33 answers from the Blood server as from the Go server, compared as JSON values, in both protocols.
- The Blood client sent the same requests as the Go client, and printed the same results.
- 5 recorded sessions of edge cases, 121 lines of go-sdk's answers, are in `testdata/replay`, and a test replays them against the Blood probe server. Another 41 single lines were compared in the scratch folder.
- The client sessions are in `testdata/client`. One test replays them, and another runs the Blood client against the Blood server over pipes.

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
