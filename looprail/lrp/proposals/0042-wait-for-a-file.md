---
lrp: 42
title: Wait for a file
author: Ariel Sosnovsky
status: implemented
type: feature
since: 1.2.2
supersedes:
migration:
---

## Motivation

The simplest thing a run can wait for is a file that something outside it writes: a scheduler that drops a result once a shared device has tested a build, or a deploy tool that leaves a marker.

A loop adds a catch. When `on_fail` sends the run back and it reaches the wait again, the file of the last pass is still there, and the wait would end at once. The step needs a way to say when the file is removed.

## Specification

### The fields

| Field | Type | Default | Holds |
| ----- | ---- | ------- | ----- |
| `until.file` | string or table | | A path, or a table with `path` and `delete_file`. A string is the same as `{ path = <string> }`. |
| `until.file.path` | string | Required in the table | The path. A template rendered as plain text. |
| `until.file.delete_file` | list of strings | `[]` | When the step removes the file: any of `on_wait_start`, `on_retry` and `on_success`. |

### Load rules

The file fails to load in these cases.

- `until.file` is neither a string nor a table, or its path is blank; or the table holds a key other than `path` and `delete_file`.
- `delete_file` is no list, holds a value other than `on_wait_start`, `on_retry` and `on_success`, or names one twice.

A step on `until.file` declares no outputs.

### When the wait ends

- The condition holds when a file or a folder exists at the path, once symlinks are followed. Nothing is read from it.
- A relative path is from the step's `cwd`.
- The path is rendered once at step start. Failed substitution fails the step.
- After any initial deletion, existence alone satisfies the condition, even for a partially written file. No check interval is guaranteed.
- Absence keeps the attempt waiting until timeout or cancellation. A required deletion can fail independently.

### Removing the file

By default the file remains in place. `delete_file` lists when to remove it.

| Value | Removes the file |
| ----- | ---------------- |
| `on_wait_start` | Before the first check of every wait. |
| `on_retry` | Before subsequent attempts, including loops and manual retries. |
| `on_success` | When the condition holds, before the step passes, so the file is used up. |

- Timeout alone triggers no deletion.
- A file that is already gone is not an error.
- A file that cannot be removed fails the step, naming the path and the cause.
- Only a file is removed. A folder at the path is left, and fails the step when `delete_file` asks to remove it.

### Resuming

- On resume the path is looked at at once, so a file written while the run was stopped ends the wait.
- A resume is not a start: a step that goes back to waiting when its run is resumed removes nothing, whatever `delete_file` holds.

## Examples

A shared emulator queue. A scheduler outside the run tests each batch of builds on one device:

```toml
[[step.devqueue]]
kind = "wait"
description = "Waiting for the next batch device test"
timeout = "12h"
until = {
  file = {
    path = ".looprail/device_result.json",
    delete_file = ["on_success"],
  },
}
```

- When the scheduler delivers the result, the step removes it before passing. A later loop waits for a new result.

With nothing to remove, the path alone is enough:

```toml
until = {
  file = ".looprail/device_result.json",
}
```

Files that fail to load:

- `until = { file = "" }`, and `until = { file = { delete_file = ["on_success"] } }`, which has no path.
- `until = { file = { path = "done", delete_file = ["on_fail"] } }`: `on_fail` is no such value.
- `[step.devqueue.outputs]` on the step: a file wait declares no outputs.

## Compatibility

Existing files are unchanged. `until.file` is available from 1.2.2.
