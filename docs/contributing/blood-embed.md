# Embedded files in Blood

Go's `go:embed` puts files into the binary. Blood 0.0.20 has no such form, so `looprail-dev gen` writes each file into Blood source, as `embed_gen.blood` in the Blood package at the Go package's path.

- `@include_bytes("f")` is a `syntax_error`, and an unknown attribute such as `@embed` is `not_built_yet`.
- A `const` cannot read a file: a call that needs `std.sys.Fs` is `service_wiring`. No field of `package.blood` names a resource.
- A C source of `Ffi`'s `c_sources` can `.incbin` a file, but `blood build` does not build again when that file changes, so the binary keeps the old bytes. Reading them back also needs `std.Unsafe`. [The Blood rewrite](blood.md) covers the layout, and [Porting a Go package to Blood](blood-porting.md) the rest of a port.

## How it is generated

`looprail-dev gen` runs `go generate`, which compiles the pages' TypeScript, then builds `looprail.packfs.pack.main` and runs it with `LOOPRAIL_BLOOD_EMBED=1`. It reads the files from `looprail/` and writes each `embed_gen.blood` only when it changes. Pass Go package paths, such as `internal/front/icons`, to write only theirs.

- A small text file becomes a `pub const` named after its base name in upper case, such as `RUNNING_SVG`. `embedded_names()` lists the paths, and `embedded(name)` reads one as `embed.FS` does. A file over 64 KiB, or not UTF-8, fails: embed its folder as a pack.
- A folder becomes one pack, as `looprail.packfs.pack` makes it with `std.compress.gzip`: `packed_roots()`, `packed()` and `packed_keeps(name)`. As `go:embed` does, a pack leaves out each file or folder whose name starts with `.` or `_` (`looprail.packfs.go_embeds`). `lrp`'s pack keeps every file, as Go's pack command does.
- A page's scripts become `BUILT_DIR`, `BUILT_SOURCES`, `BUILT_FROM`, `BUILT_PACKAGE`, `built_packed()` and `built_pack()`, the values Go's `ts_gen.go` holds. The pack is built from the files as stamp lists them.
- A pack is held as base64 text in `str` consts of at most 64 KiB, which its function joins and decodes on each call. Base64 is about a third the size of a byte array's source, and a byte array over about 128 KiB fails `blood build`.
- Decoding `render`'s pack, the largest at 285 KiB, takes about 1.3 ms in a test build, and its first read gunzips it in about 1.5 ms more. Call `packed()` or `built_pack()` once and keep the `looprail.packfs.open` result, as Go keeps its `sync.OnceValues`.

[`nix/dev/generated-files.toml`](../../nix/dev/generated-files.toml) lists each output under `[[blood]]`, so `looprail-dev scope` refuses a plan that names one. The outputs are tracked, so `blood build` needs no step first, and CI's auto-fixes fail when one is stale.

## The table

`sites()` in `blood/internal/packfs/pack/embed.blood` is the table. A site is a package, its output file, its files, its folders and its scripts.

| Go package | Go's `go:embed` | Blood holds |
| ---------- | --------------- | ----------- |
| `lrp` | `docs.pack`, which `go generate` packs from `proposals` and `migrations` | a pack of both folders |
| `internal/docgen/specdoc` | `pages` | a pack of `pages` |
| `sitegen/guide` | `pages` | a pack of `pages` |
| `internal/front/icons` | the six `.svg` files | a const each |
| `internal/front/mcpserver` | `guide.md`, `guide-answering.md`, `guide-writing.md`, `app.html` | a const each |
| `internal/front/render` | `assets/*.*`, `assets/favicon.svg` and its `scripts.pack` | a const for each of `assets/favicon.svg`, `assets/page.html.tmpl` and `assets/selector.html.tmpl`, and the scripts of `../ts/expert` with `assets/css` and `assets/vendor` |
| `internal/front/web/simple` | its `scripts.pack` | the scripts of `../../ts/simple`, less `common`, with `assets/page.css` and `assets/page.html.tmpl` |
| `internal/install/pi` | `package.json`, `index.ts` | a const each |
| `internal/run/operator/oprun` | `brief.md` | a const |

- `render`'s `assets/*.*` is its three files by name. A new file there needs its entry.
- The test `the table holds every go:embed site of the Go code`, in `internal/packfs/pack`, reads every `go:embed` line under `looprail/`, with the files a glob matches. It fails on a package with no site, or a site of files that names others.

## Before a package is ported

`lrp`, `internal/install/pi` and `internal/front/icons` are ported, and `internal/front/render` in part. Each other package of the table holds only `package.blood`, the generated `embed_gen.blood` and `embed_tests.blood`, the test that holds it fresh. `looprail-dev blood parity` does not count such a package as ported.

A port of one of them:

- keeps `embed_gen.blood`, its site and its `[[blood]]` entry, and calls the functions and consts it declares;
- keeps `embed_tests.blood` as it is, and puts its own tests in other files, such as `<package>_tests.blood`;
- replaces `package.blood` with its own, keeping its `name`.

## Holding a package to its files

Blood cannot tell a test binary, so each package's tests hold its generated file to the files, as `lrp` does:

- Consts: `looprail.packfs.fresh_files(<package>, embedded_names()) { n => embedded(n) ?? "" }?`.
- A pack: `looprail.packfs.fresh(<package>, packed(), packed_roots()) { n => packed_keeps(n) }?`.
- Scripts: `looprail.front.ts.tsbuild.fresh(BUILT_SOURCES, BUILT_FROM)?`, then `looprail.packfs.fresh` of `built_pack()` with `tsbuild.written(BUILT_DIR, built_packed())` and `tsbuild.packs`.

Each fails with what to run, `looprail-dev gen`, when a file changed since the last generation.

## Adding a site

1. Add the `go:embed` line to the Go package, and its site to `sites()`.
2. Add a `[[blood]]` entry to `nix/dev/generated-files.toml`.
3. Make the Blood package's folder with a `package.blood`, then run `looprail-dev gen`.
4. Add the freshness test above as the package's `embed_tests.blood`.
