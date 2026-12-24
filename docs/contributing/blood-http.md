# HTTP in Blood

This page covers looprail's HTTP server and client in Blood. Both are Blood's own `pkg/http`, vendored under `blood/vendor/http` as [The Blood rewrite](blood.md#vendored-packages) says, with a thin layer of looprail's over it. [Porting a Go package to Blood](blood-porting.md) covers the rest of the port.

## TLS

HTTPS runs on Blood's `pkg/tls`, vendored under `blood/vendor/tls` from Blood v0.0.20, commit `aca318dd3399`. Blood's own documentation calls it early pre-alpha and unaudited, and says not to use it in production. The owner chose on 2026-12-24 to use it all the same.

- `pkg/http` has no setting that skips the certificate or host name checks, and looprail adds none. A test may hand the client its own roots through `std.sys.TlsRoots.Test`, which still verifies. A test of `internal/httpclient` fails if code outside a test names `TlsRoots` anywhere but in a `needs` row, which asks for the roots and chooses none, as the MCP link's pump does. It fails too on a trust store, `RootSource`, `pkg/tls` or `http.Tls` used directly, a socket dialled by hand, or an `http.Client.Reactor` provided without `Guard` after it.
- The client verifies the chain to the system's roots, each certificate's dates, the CA flag and path length of each intermediate, serverAuth in an extended key usage, and the name in subjectAltName, never the common name. Each fault has a test of its own against Go's `net/http`.
- `std.sys.TlsRoots.Live` reads the macOS Keychain, and on Linux the first readable of seven bundle paths in `std/sys/tls_roots.blood`, `/etc/ssl/certs/ca-certificates.crt` first, which NixOS has.
- With no bundle at any path, every HTTPS request fails closed, as a TLS handshake error. A bundle that is there but holds no certificate it can read fails each as `UnknownCa`, and no later path is tried. A test of `internal/httpclient` checks both.

## What looprail adds

| Package | What it holds |
| ------- | ------------- |
| `internal/httpd` | `base_url` of a bound server, and `with_server` and `with_unix_server`, the stand-ins for Go's `httptest.Server`: the server runs on the test's task and the client in a fork, and `StopWhen`, their `Ticker`, stops it gracefully when the client is done |
| `internal/httpclient` | `Guard`, which refuses plain HTTP to any host but `localhost` and loopback addresses before a byte goes, and `reactor_config`, the settings of `http.Client.Reactor` under it |

`Guard` reads a URL with `http.parse_url`, the parser `pkg/http` dials by, so the host it checks is the host the request reaches. A URL that parser refuses goes on, and `pkg/http` refuses it before it dials. An IP literal counts as loopback only in the canonical form `pkg/http` dials without DNS, so `http://127.1` and `http://0x7f.0.0.1` are refused.

`reactor_config` lets `http.Client.Reactor` speak plain HTTP to any host, so a root that provides it without `Guard` has no such check.

A root provides `http.DnsLookup`, `http.Client.Reactor(looprail.httpclient.reactor_config())` and `looprail.httpclient.Guard`, in that order. `http.Client.Redirects` after them follows redirects, each hop through `Guard`. Without it a redirect comes back as it is, as with Go's `http.ErrUseLastResponse`.

`systemone`'s `HttpClient` must have no `Redirects` under it. Go's decision-model client follows no redirect, and `Redirects` strips only `Authorization`, `Proxy-Authorization` and `Cookie` on a cross-origin hop, so a key in `x-goog-api-key` would go to the new host.

An error from `pkg/http` or `Guard` names the request's method and URL, with its query, as Go's `*url.Error` does, and never a header's value. A caller that puts a secret in a URL hides it, as `systemone` hides its key.

`ClientRequest.max_response_bytes` bounds a buffered `execute_all`, and not a body read through `open`, which the caller bounds by what it reads, as `systemone`'s `HttpClient` does.

Everything else is `pkg/http` as it is: `BoundServer.bind` and `bind_unix`, port 0 and `ServerHandle.port`, routing, `Config`'s body limit and timeouts, `Outcome.Pull` for a chunked body, `Outcome.Sse` with `SseConfig`'s heartbeat and queue bound, `SseHub`, and `ServerHandle.shutdown`.

## One Reactor for each task

Every task that sends gets an `http.Client.Reactor` of its own, with `Guard` after it. `agent/mcp`'s pump workers, `systemone`'s `held_calls` and the person of `mcpauthtest.attended` each have one, and a body opened under a Reactor is read and closed under it.

- Sharing one is correct. `pkg/http` documents `Client` as shareable across tasks, and the Reactor as a hub that many callers share, one leading while the rest wait.
- A waiting task frees its `std.sync.Shared<WaitFlag>` after the leader releases it, behind std's Release decrement and Acquire fence. ThreadSanitizer's fence does nothing it can see, so `--tsan` reports a race in `free` and fails the test.
- A closure sees the services where it is written, not where it is called. So no helper can run a body under a new Reactor: the `provide` goes inside the `fork`, around a named function.
- A source scan cannot see a fork that a called function starts, so no test checks this rule. No code outside a test shares a Reactor.

## What `pkg/http` lacks beside Go

The owner decided on 2026-12-24 that looprail adopts `pkg/http` as it is, and builds none of these unless looprail cannot work without them.

| Gap | Go behaviour lost | Who is affected |
| --- | ----------------- | --------------- |
| No proxy: `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY` are not read, and `pkg/http` reads no environment | Go's default transport, which `telemetry`, `update` and the decision-model client use, honours them and tunnels with `CONNECT` | A user whose network reaches the internet only through a proxy, as many company networks do. Their decision models fail to connect, and so will telemetry and update checks once ported |
| The dialer connects over IPv4 alone: it drops each IPv6 address a name resolves to | Go dials IPv6 too | A user on an IPv6-only network, or of an endpoint with no IPv4 address: the request fails to connect. `http://[::1]` passes `Guard` and fails the same way |
| TLS 1.3 alone | Go speaks TLS 1.2 too | A user whose endpoint offers TLS 1.2 at most, such as an old company gateway or a self-hosted model server: the handshake fails |
| Stricter certificates than Go: a leaf whose extended key usage is critical or names anyExtendedKeyUsage, and an RSA key whose exponent is below 65537, are refused, by `tls/x509/verify.blood:510` and `tls/rsa.blood:17` | Go accepts each | A user of a server whose certificate or TLS stack does one of these, which public providers do not: the handshake fails |
| `SSL_CERT_FILE` and `SSL_CERT_DIR` are not read, by `std/sys/tls_roots.blood:208` | Go reads them first | A user whose roots are only at a path they name there, such as a company that inspects TLS with its own CA, a Nix build sandbox or a slim container: every HTTPS request fails |
| No revocation check | Go does none either | No one |
| The server binds IPv4 or a Unix socket | Go can listen on `[::1]` | No one: looprail listens on `127.0.0.1` |
| A request head holds at most 8 KiB and 32 fields, and `ServerConfig` sets neither | Go's server takes 1 MiB and any number | A user whose browser sends the web page more, such as many cookies set on `localhost` by other local apps: the page gets a 431. A test of `internal/httpd` pins both bounds |
| A streamed or SSE response closes its connection at its end | Go keeps the connection | No one: browsers open another |
| A graceful stop ticks no more, so a pulled stream that returns `PullStep.Wait` goes on only after `ServerHandle.wake` | Go's handler goroutine goes on by itself | A port of a handler that waits inside a stream: wake the server, or drain without waiting |
| An SSE field writes a line break as a space | Go's code writes its own `data:` lines | No one while each event's data is one line of JSON |

## What vendoring costs

Measured on 2026-12-24 on linux amd64, with empty blood caches, on a machine under load.

| | Lines | Cold build | Warm build | Binary |
| - | ----: | ---------: | ---------: | -----: |
| `http`, with `http.tls` | 62,669 | | | |
| `tls`, with `tls.io` | 14,328 | | | |
| `schedule` | 3,630 | | | |
| A program that prints a line | | 1.3 s | 1.2 s | 108 KiB |
| A server that answers one route | | 2.8 s | 1.7 s | 730 KiB |
| An HTTPS client that sends one GET | | 8.2 s | 0.4 s | 1.8 MiB |
