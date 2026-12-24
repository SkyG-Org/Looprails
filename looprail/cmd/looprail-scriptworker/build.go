package main

import (
	"crypto/sha256"
	"encoding/hex"
	"runtime/debug"
	"strings"
)

// build is the build's name when the link sets it, with
// -ldflags "-X main.build=<name>", as a packager that carries the worker
// inside looprail stamps both with one name.
var build = ""

// buildID names this build of the worker: build when the link set it, and
// otherwise a hash of what Go recorded of the build, its Go version, its
// module's version, its source revision and the sums of every module it
// holds, so two builds of other sources name themselves apart. The worker
// assumes nothing of where it lives.
func buildID() string {
	if build != "" {
		return build
	}
	info, ok := debug.ReadBuildInfo()
	if !ok {
		return "unknown"
	}
	var b strings.Builder
	b.WriteString(info.GoVersion + "\n" + info.Main.Path + " " + info.Main.Version + " " + info.Main.Sum + "\n")
	for _, s := range info.Settings {
		b.WriteString(s.Key + "=" + s.Value + "\n")
	}
	for _, d := range info.Deps {
		b.WriteString(d.Path + " " + d.Version + " " + d.Sum + "\n")
	}
	sum := sha256.Sum256([]byte(b.String()))
	return "go-" + hex.EncodeToString(sum[:8])
}
