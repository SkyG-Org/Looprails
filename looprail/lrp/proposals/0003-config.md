---
lrp: 3
title: Config
author: Ariel Sosnovsky
status: implemented
type: feature
since: 0.1.0
supersedes:
migration:
---

## Motivation

Some settings apply to a whole run rather than to one step, such as running every step inside the project's Nix dev shell so each has the same tools. They need one place in the file, apart from the steps.

## Specification

- A `[config]` table holds the settings for the whole file. A file without it loads with every setting off, and a key the table does not have fails, naming it.
- `enable_nix` is a boolean. When true, the top-level file uses the starting directory's `flake.nix` or, if absent, `shell.nix`. An existing Nix shell (`IN_NIX_SHELL` set) stays in effect. Otherwise the run requires a file. Child files cannot change the selection.

The full text is [Config](#config) and [The Nix dev shell](#the-nix-dev-shell).

## Examples

```toml
[metadata]
spec_version = "0.1.0"
name = "config"

[config]
enable_nix = true

[[step.a]]
kind = "shell"
description = "Runs a."
run = ["true"]
```

## Compatibility

This LRP records a part of the format as it stood in 0.1.0, the first version of the spec, and changes no file.
