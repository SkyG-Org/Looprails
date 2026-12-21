---
lrp: 37
title: Operator reach, commands and a second fix step
author: Ariel Sosnovsky
status: implemented
type: feature
since: 1.1.1
supersedes:
migration:
---

## Motivation

An operator may need more context or a second fix to resolve a failure.

## Specification

### What it can reach

- The operator can read files and system information available to the user running looprail, excluding environment values.
- Nothing it can call changes a file outside its own place in the run. It has no shell, and it runs no command of its own. A file cannot narrow what it reaches.
- What it reads hides the run's `{{ env.<NAME> }}` values, as `[env.<NAME>]`. What it reads of files, git and the machine also hides text that looks like a secret, such as a known key format or a private key, as far as looprail sees what it reads.

### Asking a person to run a command

- A command request includes the command, working folder and reason. A person chooses `run`, `run edited` or `decline`.
- Nothing runs before a person answers. `run` runs the command as the operator wrote it, and `run edited` runs it as the person edited it. `decline` runs nothing.
- The command runs with the run's environment, in the folder given. The operator gets its exit code and its output, with secrets hidden.
- Neither the run nor the operator waits for the answer. A question still open when the run ends is dropped, and nothing runs.

### A second fix step

- If the first fix fails, the operator may revisit the original failure and propose one more fix. Each requires approval. Neither fix starts its own investigation.

## Examples

When `test` fails, the operator finds that a fixture is missing, proposes the fix step `cp testdata/fixture.json .tmp/`, and the person answers `fix`. The fix step fails: `.tmp/` does not exist. The operator investigates again with the fix step's log and proposes `mkdir -p .tmp && cp testdata/fixture.json .tmp/`. The person answers `fix`, the fix step passes, and they answer `retry`.

To see why a test is flaky, the operator asks a person to run `go test -count=5 -run TestLogin ./auth/` in the working folder, because one run's log does not show the race. The person answers `run edited`, with `-count=3`. The run runs it, and the operator reads its exit code and output.

## Compatibility

Version 1.1.1 shipped as a feature. Its broader read access, command requests and second fix apply to existing operators too. This change in meaning is an exception to the MAJOR rule. Files without `[operator]` are unaffected.
