---
lrp: 26
title: Step timeouts and retries
author: Ariel Sosnovsky
status: implemented
type: feature
since: 0.4.0
supersedes:
migration:
---

## Motivation

A step can bound each attempt and retry transient failures without repeating earlier steps.

## Specification

### Fields

| Field         | Type     | Default                | Range                                        | Kinds                          |
| ------------- | -------- | ---------------------- | -------------------------------------------- | ------------------------------ |
| `timeout`     | duration | unset: no timeout      | more than `0s`                               | `shell`, `shell-gate`, `api`   |
| `retries`     | integer  | `0`: one attempt       | `0` to `100`                                 | `shell`, `shell-gate`, `api`   |
| `retry_delay` | duration | unset: no pause        | more than `0s`; needs `retries` of 1 or more | `shell`, `shell-gate`, `api`   |

A duration is written as `idle_limit` is ([LRP-0007](#lrp-0007-agent-steps)): a number and a unit, or several, as `30s`, `5m` or `1h30m`, with the units `ns`, `us`, `ms`, `s`, `m` and `h`. Unlike `idle_limit`, these fields do not take `unlimited`: a field left unset already means no limit.

### Load rules

- `timeout` that is not a duration fails, naming the value. One that is zero, as `0s` or `0m`, fails too: a step with no timeout leaves the field unset.
- `retries` below 0 or above 100 fails, naming the value.
- `retry_delay` that is not a duration, or is zero, fails, naming the value. `retry_delay` with `retries` unset or 0 fails: there is no retry to pause before.
- Any of the three fields on a step of another kind fails, naming the field, by the rule that a step may not set a field its kind does not have ([LRP-0006](#lrp-0006-steps)).

### Timeouts

- `timeout` caps one attempt of the step, measured from when the attempt starts, after the step took its slot. For a `shell` or `shell-gate` step it covers every entry of `run` together, not each entry on its own. For an `api` step it covers the whole request: connecting, sending the request and reading the answer.
- An attempt that runs past its timeout fails as timed out. A timeout is not an exit code, so `accept_exit` cannot accept it on a gate, and a timed-out gate is a failed attempt, not a rejection.
- `retry_delay` is not under the timeout. Each attempt gets the whole `timeout` of its own.
- A command that times out is stopped together with the processes it started. It is first asked to exit and given a short grace period to clean up, then killed if it has not exited. The grace period is not a field.
- The commands after it in `run` do not run.
- Manual cancellation does not trigger a retry.

### Retries

- A step makes up to `retries + 1` attempts, each one full run of the step: all of `run` from its first entry, or one request. An attempt that fails is followed by another, after `retry_delay` when set, until one passes or the attempts run out. The last attempt's result is the step's.
- What counts as a failed attempt, by kind:

| Kind         | A failed attempt                                                                                   |
| ------------ | -------------------------------------------------------------------------------------------------- |
| `shell`      | A command exits non-zero, is killed, cannot start, or the attempt times out.                      |
| `shell-gate` | A command exits with a code outside `accept_exit`, is killed, cannot start, or the attempt times out. A rejection is retried, and the gate's `accepted` is the last attempt's. |
| `api`        | The request cannot be sent, the connection drops, the attempt times out, or the status is outside 2xx, a redirect included. |

- An attempt that fails after the retries run out fails the step as the attempt failed: a shell-gate whose last attempt was rejected rejects, and one whose last attempt timed out fails. Only then do `on_fail`, `failover` and the rest of [LRP-0022](#lrp-0022-failure) apply, as to any step.
- Retries happen inside one run of the step. `steps.<name>.loops` does not count them, they count toward neither `max_loops` nor `max_retries`, and each time `on_fail` sends the run back to the step, or a person answers `retry`, the step gets its attempts afresh.
- A `for_each` step retries each item on its own, with its own count.
- Each attempt starts clean: a fresh `$LOOPRAIL_OUTPUTS` file for a shell or shell-gate step, and a new request for an api step. Only the last attempt's outputs are read.
- A step holds its `[limits.shell]` slot ([LRP-0023](#lrp-0023-limits)) through all its attempts and the pauses between them. The delay is a fixed pause, with no backoff, and a run that stops during the pause stops at once.

## Examples

A build whose tests are known to be flaky, and whose linter must not hang:

```toml
[[step.code]]
kind = "shell"
description = "Prepares the source."
run = ["make prepare"]

[[step.lint]]
needs = ["code"]
kind = "shell"
description = "Lints the tree, with a cap on how long it may take."
run = ["make lint"]
timeout = "10m"

[[step.test]]
kind = "shell-gate"
description = "Passes when the tests pass, with two more tries for a flaky one."
needs = ["lint"]
run = ["make test"]
accept_exit = [0]
timeout = "30m"
retries = 2
retry_delay = "15s"
on_fail = "code"
max_loops = 3
```

`test` runs `make test` up to three times inside one run of the step, each with its own 30 minutes, with 15 seconds between them. Only when all three fail or are rejected does `on_fail` send the run back to `code`, which counts one loop toward `max_loops`. Over the whole run `make test` may run nine times, and `steps.test.loops` goes to 3 at most.

A rate-limited call, retried on any failure:

```toml
[[step.notify]]
needs = ["code"]
kind = "api"
description = "Posts the summary, trying again when the service is busy."
method = "POST"
url = "https://slack.com/api/chat.postMessage"
headers = { Authorization = "Bearer {{ env.SLACK_TOKEN }}" }
body = { channel = "#dev", text = "{{ steps.code.outputs.summary }}" }
timeout = "20s"
retries = 5
retry_delay = "2s"
```

Files that fail to load, and why:

```toml
[[step.bad-timeout]]
kind = "shell"
description = "Sets a timeout of zero."
run = ["true"]
timeout = "0s"        # zero is not a timeout; leave it unset

[[step.bad-retries]]
kind = "agent"
description = "Retries an agent step."
agent = { name = "coder" }
brief = "briefs/fix.md"
retries = 1           # agent steps do not have retries

[[step.bad-delay]]
kind = "api"
description = "Pauses before a retry it does not make."
url = "https://example.com"
retry_delay = "1s"    # retry_delay needs retries of 1 or more
```

The JSON form is the same: `timeout` and `retry_delay` are strings, `retries` a number.

## Compatibility

Files without these fields retain one attempt with no timeout.
