---
name: looprail-blood
description: Use when writing, porting or reviewing Blood code under `blood/` in the Looprail repo, the rewrite of the Go code. It points to the docs that say how to port a Go package, what Blood does differently from Go, and which commands check it.
---

# Writing Blood in this repo

Blood is pre-alpha and you have never seen it in training. Read its own guide before you write any: `blood guide`, `blood guide std` and `blood guide list`, inside `nix develop`.

| Question | Read |
| -------- | ---- |
| How do I port one Go package, step by step? | "The steps" in `docs/contributing/blood-porting.md` |
| What stays in Go? | "What stays in Go" in the same doc |
| Which Go habit breaks in Blood? | "Ownership and resources", "Processes, signals and terminals" and "Formats" in the same doc |
| What does this compiler error really mean? | "When the compiler misleads" in the same doc |
| Where does the package go, and how is it named? | "The layout" in `docs/contributing/blood.md` |
| Which commands check and test it? | "The commands" in `docs/contributing/blood.md` |

Never change the Go package you port: it stays the shipped code until the cutover.
