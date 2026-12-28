package browsertest

import (
	"regexp"
)

// scriptEnd is what would end an inline script element early.
var scriptEnd = regexp.MustCompile(`(?i)</(script)`)

// Script is js, as CompileChecks gives it, as an inline script element a
// test puts in a page's head: each </script in it is written <\/script,
// which reads the same in a string, so the element ends where js does.
func Script(js string) string {
	return "<script>" + scriptEnd.ReplaceAllString(js, `<\/$1`) + "</script>"
}
