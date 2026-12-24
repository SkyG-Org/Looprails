package logs

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/redact"
)

// The micro-benchmarks read nix/dev/bench/fixtures/output.txt, which
// gen.py writes, so a port of the package logs the same text.
func benchOutput(b *testing.B) []byte {
	b.Helper()
	data, err := os.ReadFile("../../../../nix/dev/bench/fixtures/output.txt")
	if err != nil {
		b.Fatal(err)
	}
	return data
}

// BenchmarkWrite opens a run folder's logs and writes each line of the
// output as a message of one step.
func BenchmarkWrite(b *testing.B) {
	lines := bytes.Split(bytes.TrimSpace(benchOutput(b)), []byte("\n"))
	dir := b.TempDir()
	n := 0
	for b.Loop() {
		n++
		l, err := Open(filepath.Join(dir, fmt.Sprint(n)), nil)
		if err != nil {
			b.Fatal(err)
		}
		w := l.Step("spew", 1, nil, nil)
		for _, line := range lines {
			w.Write(Entry{Source: SourceShell, Kind: KindMessage, Text: string(line)})
		}
		w.Close()
		if err := l.Close(); err != nil {
			b.Fatal(err)
		}
	}
}

// BenchmarkOutput writes the whole output as one failed call's output.
func BenchmarkOutput(b *testing.B) {
	out := benchOutput(b)
	l, err := Open(b.TempDir(), nil)
	if err != nil {
		b.Fatal(err)
	}
	defer l.Close()
	w := l.Step("spew", 1, nil, nil)
	for b.Loop() {
		if err := w.Output(Entry{Source: SourceShell, Data: ShellOutputData{}}, bytes.NewReader(out)); err != nil {
			b.Fatal(err)
		}
	}
}

// BenchmarkRedact hides a run's secrets in the output, as every record is.
func BenchmarkRedact(b *testing.B) {
	text := string(benchOutput(b))
	exact, _ := redact.Exact(map[string]string{"TOKEN": "token-1234", "KEY": "warning: unused"}, map[string]string{"secret-value-42": "secret"})
	for b.Loop() {
		redact.Text(text, exact.Replace)
	}
}
