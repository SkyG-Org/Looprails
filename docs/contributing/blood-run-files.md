# The temp folders and the update check in Blood

This page covers `blood/internal/run/tmpdirs` and `blood/internal/update`, the two Blood packages that leave files a later run reads back, maybe a run of the other build. [Porting a Go package to Blood](blood-porting.md) covers the rest of the port, and [Where Blood differs from Go](blood-differences.md) lists each difference in short.

## The files both builds read

A run of the Go build and a run of the Blood build may share one home, so each reads what the other leaves. Both packages keep Go's layout and format, and a test of each holds Blood's bytes to Go's.

| File | Layout | Who reads it back |
| ---- | ------ | ----------------- |
| `$XDG_CACHE_HOME/looprails/r<digits>/` | A run's temp folders, `0`, `1` and on in the sorted order of their names, and an empty `.lock` that the live run holds under an exclusive `flock` | The sweep of any later run, which removes the folder of a run that holds no lock |
| `$XDG_RUNTIME_DIR/lr-<6 of a-z and 2-7>` or `/tmp/lr-…` | A symlink to the run's folder, so the path a step sees is short enough for a Unix socket | The same sweep, which removes a link of the user's whose run folder is gone |
| `~/.looprail/update/latest.json` | Go's `json.MarshalIndent` with two spaces and a newline: `checked`, an RFC 3339 time in UTC with its nanoseconds, `ok`, `asking` only when true, and `latest` only when known | Every later run's notice and `looprail version` |
| `~/.looprail/update/notice` | When the notice last showed: RFC 3339 in UTC to the second, and a newline | The next run's notice, which shows at most once a day |

On 2026-12-24 a throwaway Go program outside the checkout checked each way. Blood's sweep left a live Go run's folder and link and removed a killed one's. Go's sweep left a live Blood run's and removed one whose lock was let go. Each build read the `latest.json` the other wrote and found its `latest`. A review the same day killed a run of each build with `SIGKILL`, and the other build's sweep removed its folder and link and left a live one's. Of 300 generated entries, each build read the other's `latest.json` exactly, and wrote the same bytes.

## What may be removed

`tmpdirs` removes only what is inside a run's own folders. Keep these rules in any change, and the test `no symlink leads the sweep or eviction outside the run's folders`, which tries each.

- The sweep reads each folder of the cache with `lstat`, so a link in place of a run's folder is skipped. `std.os.remove_all` opens each folder with `O_NOFOLLOW` and unlinks a link it meets, so a folder swapped for a link since is unlinked, not followed.
- The sweep unlinks a short link only when it is the user's, names a run's folder right under the cache, and that folder is gone. A link to `/`, the home or the cache's parent stays.
- `measure` walks a temp folder only when it is a folder itself, not a link to one, and never descends a link. Eviction opens the folder with `O_NOFOLLOW`, then each folder below it with `openat` and `O_NOFOLLOW`, and refuses `..`, so a link anywhere stops it.
- No walk recurses, so a folder 10,000 deep is measured and removed, as a test checks.

## The config file until userconfig lands

`userconfig_surface.blood` understands `[update] check` alone. A file with any other table or key, or a check that is no boolean, turns the background check off. Go turns it off only for a file its schema refuses, so Blood can be off where Go is on, but never on where Go is off. A person's opt-out holds even when another line of their file is wrong.

## What is ours, and why

- `tmpdirs` ports Go's `filepath.Clean`, `Dir` and `Join`. The sweep compares the folder a link names with the cache folder, as Go does, and a link Go made must compare the same.
- `tmpdirs` reads a folder with a stack of its own, in Go's `WalkDir` order: depth first, each folder's names in byte order. Eviction removes the oldest files first, and on a tie the one walked first.
- `update` reads a `Location` as Go's `url.Parse` would, by hand. `std.url` resolves dot segments, keeps percent escapes in the path and splits off the port, and each would accept a release Go refuses, or the reverse.
- `update` matches `YYYY.M.D` by hand, as `tmpdirs` matches `max_size`. Each is a fixed pattern of ASCII digits.
- `update`'s `userconfig_surface.blood` and `tmpdirs`'s `spec_surface.blood` hold the few names of packages not yet ported, as each file's header says. Each header says what to swap when the package lands.

The rest is std as it is: `std.json` writes `latest.json` with Go's bytes, `std.time` reads and writes RFC 3339, `looprail.fsx` replaces each file, and `pkg/http`, through `looprail.httpclient`, asks GitHub.

## Traps

- A struct named `Set` hides the prelude's `Set` in its namespace, so `Set.new<T>()` names the struct's own: write `std.Set.new<T>()`.
- `std.sys.Env` is no `shareable` service, so a fork cannot read a variable, and an `Env.Overlay` around a fork's call is refused too. Read the variables before the fork, into an options struct, as `update.vars()` does.
- `pkg/http`'s client writes `User-Agent: blood` into every request, before any `User-Agent` its caller sets. A server's `Request.header` gives the first. Read every value from the request's bytes, as `update`'s test does.
- A struct shared with forks may hold no `std.os.Fd` and no `std.sync.Mutex`. `tmpdirs.Set` keeps its lock's raw descriptor, and evicting a folder takes a `flock` on the folder itself, which also keeps out another process.
- `std.os` binds no `chmod` by path, only `fchmod`, so a folder is opened first. Opening needs leave to read it, and Go's `os.Chmod` does not.
- Slicing a `str` at a byte that is not a character's start traps. A `Location` is the server's text, so `latest_of` compares its scheme byte by byte.

## When this merges onto `blood`

The branch has since gained `fsx` and `text` names that do what local copies here do. A copy stays where the shared name would add an import the Go package does not have, as each package's import test refuses it.

| Local copy | Why it stays |
| ---------- | ------------ |
| `tmpdirs`' `mkdir_all`, `dir_of` and `base_of` | Go's `tmpdirs` imports `spec` alone, not `fsx`. `fsx.dir_of` and `base_of` give the same answers on 42 edge paths, and Go's |
| `update`'s `trim_space` | Go's `update` does not import `text`. Its `is_space` is `std.text.is_whitespace` |

`tmpdirs`' `clean` is `std.path.normalize`. Its `join` and `mkdir_temp` stay: `std.path.join` lets an absolute second path win, and `fsx.create_temp_in` makes a file, not a folder.
