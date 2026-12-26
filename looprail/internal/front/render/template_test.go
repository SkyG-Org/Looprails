package render

import (
	"os"
	"path/filepath"
	"testing"
)

// templateText is the template file name of assets/, which tmplgen writes
// the page's renderers from and the binary does not carry.
func templateText(t *testing.T, name string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("assets", name))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}
