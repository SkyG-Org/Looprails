# Signing in to MCP servers in Blood

This page covers `blood/internal/mcpauth` and `blood/internal/mcpauth/mcpauthtest`, the sign-in to MCP servers with OAuth (LRP-0046) and the fake its tests sign in to. [Porting a Go package to Blood](blood-porting.md) covers the rest of the port, and [Where Blood differs from Go](blood-differences.md) lists each difference in short.

## What it holds

| File | Holds |
| ---- | ----- |
| `mcpauth.blood` | The package's comment, `Server`, `Client`, `Server.key`, `resolve`, `resolve_server`, `is_static` and `kept` |
| `store.blood` | `Grant`, `Token`, `Registration` and `Store`: the grant file, its lock and its folder |
| `session.blood` | The `Context` and `Asker` services, `Options`, `Session`, `open`, `new` and the sign-in |
| `handler.blood` | `Handler`, `Session.token`, `Session.refused`, `Session.secrets` and the renewal |
| `listen.blood` | The listener at the redirect address, and `deliver`, which hands a pasted address to it |
| `oauth.blood` | Custom code: the parts of go-sdk's `auth` and `oauthex` and of `golang.org/x/oauth2` that a sign-in runs |
| `hide.blood`, `errors.blood` | What a failure may show, and the failures |
| `mcpauthtest/` | The fake MCP server and authorization server, the `Desk` where a test's people sit, `Mailbox`, the `Asker` that hands them forms, and `Gone` |

## The simpler design

Go's sign-in blocks in callbacks, runs goroutines and takes a `context.Context`. Blood has no goroutine that outlives its caller and stores no closure, so three things are services or values.

- The `Asker` is a shareable service. `show` puts up a form and `answer` is polled for a retry or a cancel, every 5 ms while the listener runs. `can_ask` stands for Go's nil `Asker`, which the layer `Nobody` gives.
- The `Context` is a shareable service whose `done` says why the work must stop. `Background`, `Cancel` and `Deadline` stand for Go's contexts, and every wait asks it.
- A `Session` is a value its caller owns and passes as `mut`. Go's steps share one behind mutexes. A step asks `Session.token` before each request, and calls `Session.refused` on a 401 or 403, where Go hands go-sdk an `OAuthHandler`.
- A form's id is `authorize-` and a number from the random source, as Blood has no package variable to count forms in.
- The listener is bound when the link is about to be shown, and closed once the browser came back. Go holds the redirect address from before the first look. A flow that registers again binds it again.

## Every request goes through Guard

- `send` in `oauth.blood` is the one place a request leaves. It provides `looprail.httpclient.Guard` over the root's `http.Client` itself, so plain HTTP goes to this machine alone whatever the root provides.
- It follows no redirect and reads at most 1 MiB of an answer. A request gives up after a minute, as Go's client's `Timeout`. The probe of the server reads none of the body.
- A root must not provide `http.Client.Redirects`, which would follow a redirect under `Guard`. The test `a sign-in follows no redirect` holds the root every test uses to that.
- `deliver` asks the redirect address only when the pasted address has its scheme, host, port and path, and holds a query.

## The listener

- It binds a loopback IPv4 address alone, `127.0.0.1` for `localhost`, on the redirect address's port. A redirect address elsewhere, `[::1]` too, fails, where Go listens wherever it names.
- It routes the one path, by `GET` alone, where Go's mux takes any method. Any other path is pkg/http's 404.
- It compares the `state` with `std.crypto.ct_eq`, in constant time. The first answer with the state that waits is kept, and the server stops at its next tick. A later answer gets Go's conflict page meanwhile.
- The watch stops it on the person's retry or cancel, on the Asker's failure and when the `Context` ends. Once it stops, the port is free again.
- Like Go's, it reads no `Host` header. A web page that reaches it, by DNS rebinding too, can neither end nor finish a sign-in without the state, and no page it serves holds the state, the code or the query unescaped. pkg/http's `HtmlBuf` escapes each page's text, writing `"` as `&quot;` where Go's `html.EscapeString` writes `&#34;`.
- The redirect port is fixed, 33418 by default. While another process, looprail or not, listens there, Go and Blood both show the server as waiting, try again every 100 ms, and show no link, so nothing reaches that process. Blood binds it only once a link is about to be shown, so a retry binds it again.

## PKCE and the random source

- The verifier is 32 random bytes in unpadded base64url and the state 16 in base32, as oauth2's `GenerateVerifier` and crypto/rand's `Text` make them. The challenge is always S256, with `std.crypto.sha256` and `std.enc`.
- The bytes are `std.sys.Random.Live`'s, which `os_random` provides itself, XORed with the root's `std.sys.Random`. A root that provides `Random.Fixed` still gets bytes no one can predict.

## go-sdk's checks, each ported

Each check go-sdk v1.8.0 makes of what a server sends is in `oauth.blood`, in go-sdk's order.

| go-sdk | Check |
| ------ | ----- |
| `oauthex.GetProtectedResourceMetadata` | The metadata address is https or on this machine, the answer is 200 with a JSON type, `resource` equals the address asked for exactly (RFC 9728), and each authorization server passes the two address checks |
| `getProtectedResourceMetadata` | The challenge's `resource_metadata` first, then the path of the server's address, then its root, whose resource is the root. Metadata with no authorization server ends the look |
| `GetAuthServerMeta` | The address is https or on this machine, a 4xx tries the next, the issuer equals the one asked for but for a trailing slash, and the server lists a PKCE method |
| `validateAuthServerMetaURLs` | No endpoint has the scheme `javascript`, `data` or `vbscript`, and the authorization, token, registration and introspection endpoints are https or on this machine |
| `checkHTTPSOrLoopback` | https, or a host on this machine, and never a private, link-local, multicast, unspecified or 100.64.0.0/10 address. Go's `CheckRedirect` and `getJSON`'s redirect checks have nothing to do: no redirect is followed |
| `handleRegistration` | A client registered ahead of time with an issuer is sent only to that issuer. Dynamic registration needs a registration endpoint |
| `RegisterClient` | 200 or 201 with a `client_id`, and no redirect or other address of the answer with a refused scheme |
| `getAuthorizationCode`, `validateIssuerResponse` | The state that came back is the one sent, and an `iss` (RFC 9207) is the issuer, and comes only from a server that says it sends one |
| `Authorize`, `exchangeAuthorizationCode` | The link and the token request both carry `resource` (RFC 8707), the protected resource metadata's, and the verifier goes only to the token endpoint |
| looprail's `pin` | `auth.client.issuer` is the server the first look finds and the one the flow uses, compared exactly, before the redirect address is taken and before any secret is sent |

## Where it is stricter than Go

Blood's `std.url` and `http.parse_url` read more loosely or more strictly than Go's `url.Parse`. Where looser, the check here adds the strict condition.

- An address is read by `http.parse_url`, the parser pkg/http dials by, so the host checked is the host reached. A URL with userinfo, or of a scheme other than http and https, fails where Go may take it.
- The loopback exemption holds only for a host on this machine both as dialled and as written. `http://LOCALHOST` fails, as in Go, though `http.parse_url` lowers it.
- `check_url_scheme` and `check_https_or_loopback` refuse what Go's `url.Parse` refuses: a control byte or a bad escape anywhere, a first segment with a colon, and, in `go_authority`, an authority Go's `parseAuthority` refuses. That is an escape of an ASCII byte in a host, such as `10%2e0.0.1`, which `http.parse_url` takes, an IP-literal that is no IPv6 address, a port that is no number, and a second colon in an http host.
- `std.url.parse_view` refuses more, such as a port past 65535, a space or a byte past ASCII in a path, or an IPv6 zone.
- An address is built from an issuer or a server's address only when Go's `url.Parse` takes it too.
- A media type must be `application/json` with parameters that are each a token, `=` and a token or a quoted string, no name twice, as Go's `mime.ParseMediaType` reads it. A quoted value that holds a `;` fails, which Go takes.
- A JSON answer must be one whole UTF-8 document, nesting at most 128 levels, its members matched by case, each once. Go reads a first value, folds case in oauth2's token answer and keeps the last of a repeat.
- A metadata or registration answer past 1 MiB fails. Go reads its first 1 MiB and may decode a value that ends before it.

## A token's expiry

`read_token` reads a token endpoint's answer as oauth2's `doTokenRoundTrip` does. It is a pure function, so a test gives it any answer.

- A JSON `expires_in` above 2^31−1 is held there, then kept to its low 32 bits, as Go's `int32` conversion does: `-9000000000000000000` lasts 494,665,728 seconds.
- A form answer's `expires_in` past the range of an i64 is held to its end, as `strconv.Atoi` gives it. Its seconds wrap as a Go `time.Duration` does, in `expiry_after`.
- No answer traps. A Blood integer that overflows traps, so `expiry_after` wraps, and holds the sum to the range of an i64.
- A token counts as expired 10 seconds before its expiry, as oauth2's `expiryDelta` has it.

## The grant file

Go's `Store` and Blood's write one file per grant, `<key>.json`, in the `auth` folder beside the runs folder. The key is the first 16 bytes of the SHA-256 of the url, a newline and the client id, in hex.

- The file is mode 0600, replaced whole through `looprail.fsx` with a flush, in a folder made and set to 0700. `<key>.lock` beside it is held under an exclusive `flock`.
- Its JSON has Go's members, order and omissions, with two spaces of indent. The expiry is RFC 3339 text: Go writes it in the local zone and Blood keeps it as it read it, or writes UTC with a `Z`. Blood writes `&`, `<` and `>` as they are, which Go escapes.
- So the format did not have to differ. On 2026-12-24 a throwaway Go program read a grant Blood kept after a sign-in, and Blood read and kept again one Go's `Store.Save` wrote. Each found the tokens, the scopes, the registration and the expiry.

## How it was checked against Go

On 2026-12-24 a reviewer's throwaway Go program outside the checkout ran go-sdk's, oauth2's and looprail's code on 19,113 generated inputs, and a copy of the workspace ran Blood's on the same.

- The challenges, the callbacks, the token answers, the media types and the grant keys gave Go's answer in 4,480 of 4,493 cases. Of the 13 others, twelve are a JSON member named in another case, which Go folds, or `null`, and one a media type that names a parameter twice.
- Of 10,048 address and scheme checks, 1,107 differ, and each is one Blood refuses and Go takes. None is one Blood takes and Go refuses.
- Of 4,572 metadata addresses, 2,996 differ, and none names another host than Go's. In 942 Blood builds none, and the rest keep an escaped slash, drop userinfo, an empty port or a fragment, keep a byte past ASCII, or read an opaque address another way.
- A grant Go's `Store.Save` wrote, with `&`, `<`, U+2028 and an expiry in another zone, read in Blood, and Blood's copy read back in Go as the same grant.
- Earlier, Blood's `open` signed in to Go's `mcpauthtest` server, which runs go-sdk's `RequireBearerToken`, and called its tool.

### The escaped slash

Go decodes `%2F` in a metadata address's path, and Blood keeps it, as RFC 8414 writes the path. That cannot mix issuers up. Both ask the same host, and each takes the answer only when its `issuer`, or its `resource`, equals the text asked for, which is the same in both.

## The tests

The 15 tests of Go's `mcpauth_test.go` are one Blood test each, against `mcpauthtest`'s fake on loopback, with no sleep. Eight more hold the checks above, the grant file and the imports, and one holds the fake.

`hostile_tests.blood` holds five that Go has none of. They cover what the listener answers a web page, a fresh verifier and state of the right length, the `Context` layers, token answers that would overflow or nest deeply, and a hostile authorization server.

- The hostile server's token or registration endpoint is off this machine on plain HTTP, at the unspecified address, behind userinfo, behind an escaped host, or a `javascript:` URL. It may send back a wrong `iss`, an `iss` it never said it sends, none it said it sends, or a forged state.
- In each, the fake counts the codes it gave and exchanged, the secrets and verifiers it got, and the clients that registered. Only the forged state and the `iss` cases get a code. None gets an exchange, a secret or a verifier.
- An address such a server names reaches this machine if dialled, so a check that regresses fails the test without leaving the machine.

- A test runs its sign-in in the fake's fork. A person sits at the `Desk`, whose `attend` answers the forms that `Mailbox` hands it, in a fork with an `http.Client.Reactor` of its own, and wakes on a semaphore each form rings.
- Go's second server, the other authorization server, is the fake's issuer `/other`. Go's redirecting server is the fake with `moved`.
- Go's stopped step is cancelled 100 ms in. Blood's `Context` ends on its fourth look, while the step waits for the lock the test holds, and no clock is read.
- No test has a deadline. A pin that should fail before the redirect port is taken is held to it by a person who cancels any form that shows a wait.

## The names it takes from spec

`mcpauth` reads `looprail.spec`'s own `AUTH_OAUTH`, `MCPServer.oauth` and `File.auth_servers`.

The addresses a sign-in checks stay with `http.parse_url`, the parser pkg/http dials by, and `go_authority`. Spec's `strict_url` reads with `std.url`, a WHATWG reader, so the host it checks may not be the host dialled. It is private to spec too. Spec checks `auth.client.issuer` at load, and `pin` compares it as text.

## Traps

- A closure sees the services where it is written, not where it is called. A test's work that needs the `Asker` is a closure written inside `provide { Mailbox(n) }`.
- A service a fork reaches must be `shareable`, and so must every service a closure that runs in a fork needs, such as the `Context`.
- A `std.sync.Mutex` local cannot be a layer's parameter. A layer can own its state in `let` fields, as `Office` does, and a fork reaches it through its shareable service.
- Two routes of `http.RouterBuilder` with the same id fail as `RouteConflict.DuplicateRouteId`. A server whose routes conflict never serves, and a client in its fork waits until the test times out.
- `blood lint` calls a `needs` unused when the function provides the service itself. `os_random` uses the root's `Random` too, which keeps its `needs` honest.
- A layer method returning a `str` from `Mutex.with` with an `if` in the closure was refused as `unsupported closure`. Move the body into a free function.
