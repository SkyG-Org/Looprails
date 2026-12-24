---
lrp: 33
title: Version bump by type
author: Ariel Sosnovsky
status: implemented
type: change
since: 0.8.0
supersedes:
migration:
---

## Motivation

Versions should distinguish additions from changes to existing features.

## Specification

### The type picks the bump

An LRP's type says what it does to the files that already load. Implementing it bumps the part of the spec version, `MAJOR.MINOR.PATCH`, that its type names:

| Type            | What it does                                                                                                                                              | Bumps |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `feature`       | Adds to the format something no file used before, such as a field, a kind, a type or a table. Every file that loaded still loads and means the same.     | PATCH |
| `change`        | Changes a part the format already has and keeps the old way working: a second way to write it beside the first, or a deprecation. Every file that loaded still loads and means the same. | MINOR |
| `breaking`      | Removes or changes a part of the format, so a file that loaded may fail or mean something else.                                                          | MAJOR |
| `clarification` | Says what the format already does.                                                                                                                        | PATCH |

- An LRP that does more than one of these takes the type with the largest bump.
- A MINOR bump sets PATCH to 0, and a MAJOR bump sets MINOR and PATCH to 0.
- A deprecation warns and removes nothing, so it is a `change`. Removing the part is a `breaking` LRP of its own.
- Adding a field to a step is a `feature`. A second schema for types that loads beside the first is a `change`, and dropping the first is `breaking`.

### Where it applies from

The table applies from 0.8.0, subject to the historical exceptions in [LRP-0000](#lrp-0000-spec-proposals). Through 0.7.0, features and changes both bumped MINOR. Earlier versions retain their meaning.

## Examples

The front matter of a feature, once implemented on top of spec 0.8.0, the version that implements LRP-0033:

```markdown
---
lrp: 7
title: Step timeouts
author: A. Writer
status: implemented
type: feature
since: 0.8.1
supersedes:
migration:
---
```

A `change` implemented next would be `since: 0.9.0`, and a `breaking` LRP after it `since: 1.0.0`.

## Compatibility

Changes no file. A file written to any version loads and means what it did, and a file keeps declaring the `spec_version` it needs. Only the number a later LRP takes changes: after 0.8.0, a feature that would have made 0.9.0 makes 0.8.1, and a `change` makes 0.9.0.
