package simple

import (
	"os"
	"regexp"
	"slices"
	"testing"
)

// Every part the page's template holds in a data-part is one of Parts, the
// list tmplgen writes the renderers of, and holds only its own template:
// so an update redraws each part the page shows, and no other.
func TestThePartsAreTheTemplatesParts(t *testing.T) {
	src, err := os.ReadFile("assets/page.html.tmpl")
	if err != nil {
		t.Fatal(err)
	}
	var held []string
	for _, m := range regexp.MustCompile(`data-part="([^"]*)">(\{\{ template "([^"]*)" \. \}\})?`).FindAllStringSubmatch(string(src), -1) {
		if m[1] != m[3] {
			t.Errorf("the part %q holds %q, not only its own template", m[1], m[2])
		}
		held = append(held, m[1])
	}
	slices.Sort(held)
	want := slices.Sorted(slices.Values(Parts))
	if !slices.Equal(held, want) {
		t.Errorf("the template holds the parts %v, and Parts lists %v", held, want)
	}
	if len(parts) != len(Parts) {
		t.Errorf("%d renderers for %d parts", len(parts), len(Parts))
	}
}
