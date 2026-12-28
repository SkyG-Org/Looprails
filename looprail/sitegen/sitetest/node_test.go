package sitetest

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/telemetry"
	"github.com/SkyG-Org/Looprail/looprail/sitegen/build"
)

// nodeTests are the node tests of the built site, testdata/node/*.test.ts.
func nodeTests(t *testing.T) []string {
	t.Helper()
	tests, err := filepath.Glob(filepath.Join("testdata", "node", "*.test.ts"))
	if err != nil || len(tests) == 0 {
		t.Fatalf("no node test in testdata/node: %v", err)
	}
	return tests
}

// nodeFixtures is what the node tests hold the pages to, as
// testdata/node/site.ts's Fixtures reads it.
func nodeFixtures(t *testing.T) string {
	t.Helper()
	events := map[string]map[string][]string{}
	for _, e := range telemetry.SiteEvents() {
		if e.Name == "" {
			continue
		}
		events[e.Name] = map[string][]string{}
		if e.Key != "" {
			events[e.Name][e.Key] = e.Values
		}
	}
	labels := []string{"Home", "Docs", "Cheatsheet", "Spec"}
	var pages []map[string]string
	for i, p := range Pages {
		pages = append(pages, map[string]string{"file": p, "label": labels[i]})
	}
	b, err := json.Marshal(map[string]any{
		"version": testVersion,
		"release": build.Repo + "/releases/tag/looprail-" + testVersion,
		"latest":  build.Latest,
		"repo":    build.Repo,
		"telemetry": map[string]any{
			"website": telemetry.SiteWebsite,
			"host":    telemetry.SiteHostname,
			"path":    telemetry.SitePath,
			"events":  events,
		},
		"pages": pages,
	})
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "fixtures.json")
	if err := os.WriteFile(file, b, 0o600); err != nil {
		t.Fatal(err)
	}
	return file
}

// The pages' scripts do what they do in jsdom, under node --test: each of
// testdata/node/*.test.ts opens pages of a release build with
// testdata/node/site.ts, which stubs what the visitor's browser says and
// answers, and fakes the clock. They hold the telemetry, the release label,
// the nav, the Theme dialog, Home's mock and callouts, and the Spec page's
// contents, search and copy buttons; Chromium keeps what needs a layout.
func TestThePagesInNode(t *testing.T) {
	node, err := exec.LookPath("node")
	modules := os.Getenv("LOOPRAIL_PAGE_MODULES")
	if err != nil || modules == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("node and LOOPRAIL_PAGE_MODULES required; enter nix develop")
		}
		t.Skip("enter nix develop for node and jsdom")
	}
	t.Parallel()
	tests := nodeTests(t)
	// The Go test cache sees the globbed folder but not what node opens.
	if _, err := os.Stat(filepath.Join("testdata", "node", "site.ts")); err != nil {
		t.Fatal(err)
	}
	out, fixtures := Build(t, testVersion), nodeFixtures(t)
	for _, test := range tests {
		t.Run(strings.TrimSuffix(filepath.Base(test), ".test.ts"), func(t *testing.T) {
			t.Parallel()
			cmd := exec.CommandContext(t.Context(), node, "--no-global-search-paths", "--test", test)
			cmd.Env = append(os.Environ(), "LOOPRAIL_SITE="+out, "LOOPRAIL_FIXTURES="+fixtures)
			if b, err := cmd.CombinedOutput(); err != nil {
				t.Fatalf("node --test %s: %v\n%s", test, err, b)
			}
		})
	}
}

func mustJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}
