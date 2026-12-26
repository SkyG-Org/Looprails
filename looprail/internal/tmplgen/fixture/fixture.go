// Package fixture is a page tmplgen writes the renderer of, which its tests
// run beside html/template on the same data: the constructs the binary's
// templates use, missing data and a helper that fails. Nothing links it.
package fixture

import (
	"bytes"
	"errors"
	"fmt"
	"strings"

	"github.com/SkyG-Org/Looprail/looprail/internal/htmlsafe"
)

// Page is what the template draws.
type Page struct {
	Title   string
	Link    string
	Items   []Item
	Counts  map[string]int
	Owner   *Item
	Note    any
	Mark    fmt.Stringer
	Safe    htmlsafe.HTML
	Script  htmlsafe.JS
	Style   htmlsafe.CSS
	Address htmlsafe.URL
	Fail    bool
	Boom    bool
}

// Item is one row of the page.
type Item struct {
	Name  string
	N     int
	Tags  []string
	Child *Item
}

// Label is the item's name and count, a method the template calls.
func (i Item) Label() string { return i.Name + "=" + strings.Repeat("|", max(i.N, 0)) }

// Loud is a method of the pointer, which the template calls on a value.
func (i *Item) Loud() string { return strings.ToUpper(i.Name) }

// funcs are the template's functions.
type funcs struct{}

func (funcs) upper(s string) string { return strings.ToUpper(s) }

func (funcs) join(sep string, parts ...string) string { return strings.Join(parts, sep) }

func (funcs) check(fail bool) (string, error) {
	if fail {
		return "", errors.New("the check fails")
	}
	return "checked", nil
}

func (funcs) boom(fail bool) string {
	if fail {
		panic("boom")
	}
	return "no boom"
}

// Render draws p.
func Render(p Page) ([]byte, error) {
	var b bytes.Buffer
	err := renderPage(&b, funcs{}, p)
	return b.Bytes(), err
}

// Row draws the row template of one item on its own.
func Row(i *Item) ([]byte, error) {
	var b bytes.Buffer
	err := renderRow(&b, funcs{}, i)
	return b.Bytes(), err
}
