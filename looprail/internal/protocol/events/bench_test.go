package events

import (
	"bytes"
	"encoding/json"
	"os"
	"testing"
)

// The micro-benchmarks read nix/dev/bench/fixtures/events.jsonl, which
// gen.py writes, so a port of the package decodes the same stream.
func benchLines(b *testing.B) [][]byte {
	b.Helper()
	data, err := os.ReadFile("../../../../nix/dev/bench/fixtures/events.jsonl")
	if err != nil {
		b.Fatal(err)
	}
	return bytes.Split(bytes.TrimSpace(data), []byte("\n"))
}

func BenchmarkDecode(b *testing.B) {
	lines := benchLines(b)
	for b.Loop() {
		for _, l := range lines {
			if _, err := Decode(l); err != nil {
				b.Fatal(err)
			}
		}
	}
}

// BenchmarkEncode marshals each decoded event, as the --std front end
// writes one.
func BenchmarkEncode(b *testing.B) {
	var values []any
	for _, l := range benchLines(b) {
		line, err := Decode(l)
		if err != nil {
			b.Fatal(err)
		}
		values = append(values, line.Value)
	}
	for b.Loop() {
		for _, v := range values {
			if _, err := json.Marshal(v); err != nil {
				b.Fatal(err)
			}
		}
	}
}
