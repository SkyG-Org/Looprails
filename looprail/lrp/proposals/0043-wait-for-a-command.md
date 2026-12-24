---
lrp: 43
title: Wait for a command
author: Ariel Sosnovsky
status: implemented
type: feature
since: 1.2.3
supersedes:
migration:
---

## Motivation

Many waits already have a command that blocks until the thing has happened: a script that watches CI on a pull request, a client that waits for a deploy, a tool that waits for a lock.

A command can wait for an external event without holding a shell slot.

## Specification

### The field

| Field | Type | Holds |
| ----- | ---- | ----- |
| `until.command` | list of strings | Shell commands, run in order, written as a shell step's `run` is. They block until what the step waits for has happened. Each is a template under the shell quoting rules. |

### Load rules

The file fails to load in these cases.

- `until.command` would fail as a shell step's `run`: it is no list of strings, is empty, or holds a blank entry. A string alone fails too: the field is a list.

### How the commands run

- The commands run once in each attempt, in order, from when the attempt starts. There is no polling: the step waits for them to end.
- Commands use shell-step execution and quoting rules. They are rendered once at step start. Failed substitution fails the step.

- Their exit codes decide the step, as on a shell step:

| The commands | The step |
| ----------- | -------- |
| All exit `0` | Passes, and its outputs are read. |
| One exits with any other code, is killed, or cannot start | The attempt fails at once, naming the command and the code or the cause. The commands after it do not run. |

- Each command gets `$LOOPRAIL_CURRENT_RUN_DIR`, `$LOOPRAIL_OUTPUTS` and `$LOOPRAIL_STATE`. It gets no `$LOOPRAIL_STATE_UPDATES`, as a shell-gate gets none ([LRP-0029](#lrp-0029-run-state)).
- One timeout covers the list. A retry starts at the first command with an empty outputs file.

- The commands take no `[limits.shell]` slot, however long they run, as [LRP-0041](#lrp-0041-wait-steps) says of every wait.

### Outputs

- A step on `until.command` may declare outputs ([LRP-0017](#lrp-0017-outputs)). The commands write them to the file `$LOOPRAIL_OUTPUTS` names, as a shell step does.
- They are read when every command has exited 0, and together they must set exactly the outputs the step declares.
- `state_update` ([LRP-0032](#lrp-0032-state-from-outputs)) may name them.

### Resuming

- A run stopped while a command runs stops the command. Resumed, the step carries on as a shell step does: a command that exited 0 before the stop is not run again, and the one that was under way runs again from its start.

## Examples

CI on a pull request.

```toml
[[step.ci]]
kind = "wait"
description = "CI on the pull request"
needs = ["push"]
timeout = "90m"
on_fail = "code"
max_loops = 3
until = {
  command = ["sh ci-wait.sh {{ steps.push.outputs.pr }}"],
}
```

- `ci-wait.sh` blocks until every check has ended. It exits 0 when all are green, and with another code when one is red.
- Red CI fails the step at once and sends the run back to `code`, three times at most. So does a wait of 90 minutes.

Files that fail to load:

- `until = { command = [] }`, and `until = { command = "sh ci-wait.sh" }`: the field is a list, as `run` is.

## Compatibility

Every file that loads today still loads and means the same. `until` is a field of the `wait` kind alone, which [LRP-0041](#lrp-0041-wait-steps) adds, so no file used `until.command`.
