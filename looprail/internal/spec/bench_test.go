package spec

import (
	"os"
	"testing"
)

// The micro-benchmarks read their inputs from nix/dev/bench/fixtures, which
// gen.py writes, so a port of the package parses the same bytes. looprail-dev
// bench micro runs them and gates their allocs/op and B/op.
const benchFixtures = "../../../nix/dev/bench/fixtures/"

func BenchmarkParse(b *testing.B) {
	data, err := os.ReadFile(benchFixtures + "medium.toml")
	if err != nil {
		b.Fatal(err)
	}
	src := Source{Path: "medium.toml", Dir: "."}
	for b.Loop() {
		if _, err := Parse(data, src); err != nil {
			b.Fatal(err)
		}
	}
}
