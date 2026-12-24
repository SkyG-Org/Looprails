package main

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/telemetry"
)

// The init budget of the binary's packages, which every command pays before
// it starts, whatever it does: a harness runs statusline and hook on every
// tool call. Before the pages' assets loaded on first use and glamour went,
// init allocated 19.9 MB in 103,000 allocations.
const (
	initBytesBudget  = 4_000_000
	initAllocsBudget = 30_000
)

// Package init allocates little: a package that parses, compiles or reads
// what only some commands use at init, rather than on first use, fails
// this. The counts are the runtime's own (GODEBUG=inittrace=1), the same
// on every machine, where a time is not.
func TestStartupStaysLight(t *testing.T) {
	cmd := looprailCommand(t, "version")
	cmd.Env = append(cmd.Env, "GODEBUG=inittrace=1")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		t.Fatalf("looprail version: %v\n%s", err, stderr.String())
	}
	var bytesAlloc, allocs int
	heaviest, most := "", 0
	for line := range strings.SplitSeq(stderr.String(), "\n") {
		pkg, b, n, ok := initLine(line)
		if !ok {
			continue
		}
		bytesAlloc += b
		allocs += n
		if b > most {
			heaviest, most = pkg, b
		}
	}
	if allocs == 0 {
		t.Fatalf("GODEBUG=inittrace=1 printed no init line:\n%s", stderr.String())
	}
	if bytesAlloc > initBytesBudget || allocs > initAllocsBudget {
		t.Errorf("package init allocates %d bytes in %d allocations, over the budget of %d in %d; the heaviest is %s, with %d bytes: load what it builds on first use", bytesAlloc, allocs, initBytesBudget, initAllocsBudget, heaviest, most)
	}
}

// initLine reads one line of GODEBUG=inittrace=1:
//
//	init <package> @<at> ms, <clock> ms clock, <bytes> bytes, <allocs> allocs
func initLine(line string) (string, int, int, bool) {
	f := strings.Fields(line)
	if len(f) != 11 || f[0] != "init" || f[8] != "bytes," || f[10] != "allocs" {
		return "", 0, 0, false
	}
	b, err1 := strconv.Atoi(f[7])
	n, err2 := strconv.Atoi(f[9])
	return f[1], b, n, err1 == nil && err2 == nil
}

// looprailCommand runs the test binary as looprail with args, in a home of
// its own, telemetry off.
func looprailCommand(t testing.TB, args ...string) *exec.Cmd {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	t.Cleanup(cancel)
	cmd := exec.CommandContext(ctx, self, args...)
	cmd.Env = append(os.Environ(), asLooprailEnv+"=1", "HOME="+t.TempDir(), telemetry.EnvTelemetry+"=off")
	return cmd
}

// BenchmarkStartup times the commands that start most often or load most,
// each a process of its own as a person or a harness runs it: validate and
// render on a synthetic tree of looprails, which runs one shared looprail
// from several, in the folder that holds it, and spec. looprail-dev bench
// gates the same commands on instruction counts and peak RSS.
func BenchmarkStartup(b *testing.B) {
	dir := syntheticLooprails(b, 6)
	for _, args := range [][]string{
		{"version"},
		{"statusline"},
		{"validate", "parent.toml"},
		{"render", "--raw", "."},
		{"spec"},
	} {
		b.Run(strings.Join(args[:1], " "), func(b *testing.B) {
			for b.Loop() {
				cmd := looprailCommand(b, args...)
				cmd.Dir, cmd.Stdin = dir, strings.NewReader("{}")
				if out, err := cmd.CombinedOutput(); err != nil {
					b.Fatalf("looprail %s: %v\n%s", strings.Join(args, " "), err, out)
				}
			}
		})
	}
}

// syntheticLooprails writes a parent that runs n children, each of which
// runs one shared looprail, into a folder of its own.
func syntheticLooprails(b *testing.B, n int) string {
	b.Helper()
	dir := b.TempDir()
	head := func(name string) string {
		return fmt.Sprintf("[metadata]\nspec_version = \"1.0.0\"\nname = %q\ndescription = \"A synthetic looprail.\"\n", name)
	}
	step := func(name, body string) string {
		return fmt.Sprintf("\n[[step.%s]]\ndescription = \"Runs %s.\"\n%s", name, name, body)
	}
	files := map[string]string{
		"shared.toml": head("shared") + step("check", "kind = \"shell\"\nrun = [\"true\"]\n") + step("after", "kind = \"shell\"\nneeds = [\"check\"]\nrun = [\"true\"]\n"),
	}
	parent := head("parent")
	for i := range n {
		child := fmt.Sprintf("child%d", i)
		files[child+".toml"] = head(child) + step("shared", "kind = \"looprail\"\nlooprail = \"shared.toml\"\n")
		parent += step(child, "kind = \"looprail\"\nlooprail = \""+child+".toml\"\n")
	}
	files["parent.toml"] = parent
	for name, text := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
			b.Fatal(err)
		}
	}
	return dir
}
