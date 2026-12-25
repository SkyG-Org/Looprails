package linemap

import (
	"regexp"
	"strings"
	"testing"
)

var (
	hexColour = regexp.MustCompile(`#[0-9a-fA-F]{3,8}\b`)
	// colourFunc is a colour function but color-mix and light-dark, which
	// mix theme variables.
	colourFunc = regexp.MustCompile(`(?i)\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(`)
	// namedColour is a CSS named colour, as a whole word; transparent and
	// currentColor name none of a palette's.
	namedColour = regexp.MustCompile(`(?i)(^|[^\w-])(aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgray|darkgreen|darkgrey|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategray|darkslategrey|darkturquoise|darkviolet|deeppink|deepskyblue|dimgray|dimgrey|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gray|green|greenyellow|grey|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgoldenrodyellow|lightgray|lightgreen|lightgrey|lightpink|lightsalmon|lightseagreen|lightskyblue|lightslategray|lightslategrey|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumaquamarine|mediumblue|mediumorchid|mediumpurple|mediumseagreen|mediumslateblue|mediumspringgreen|mediumturquoise|mediumvioletred|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegoldenrod|palegreen|paleturquoise|palevioletred|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategray|slategrey|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen)($|[^\w-])`)
	cssValue    = regexp.MustCompile(`:\s*([^;{}]+)`)
	tsString    = regexp.MustCompile(`'[^'\n]*'|"[^"\n]*"|` + "`[^`]*`")
	lineComment = regexp.MustCompile(`(?m)//.*$`)
)

// colours are the colours src writes that are no theme variable: a hex
// colour, a colour function, or a named colour in a value, which for
// TypeScript is any string it writes.
func colours(src string, css bool) []string {
	src = cssComment.ReplaceAllString(src, "")
	var values []string
	if css {
		for _, m := range cssValue.FindAllStringSubmatch(src, -1) {
			values = append(values, m[1])
		}
	} else {
		src = lineComment.ReplaceAllString(src, "")
		values = tsString.FindAllString(src, -1)
	}
	var out []string
	out = append(out, hexColour.FindAllString(src, -1)...)
	out = append(out, colourFunc.FindAllString(src, -1)...)
	for _, v := range values {
		for _, m := range namedColour.FindAllStringSubmatch(v, -1) {
			out = append(out, m[2])
		}
	}
	return out
}

// The page's styles, scripts and template colour only with theme
// variables, so every style, mode and colour-vision correction applies:
// no hex colour, no colour function but color-mix and light-dark, no
// named colour.
func TestTheColoursAreThemeVariables(t *testing.T) {
	for _, path := range sources(t) {
		if strings.HasSuffix(path, ".go") {
			continue
		}
		if found := colours(read(t, path), !strings.HasSuffix(path, ".ts")); len(found) > 0 {
			t.Errorf("%s colours with %v: use a theme variable", path, found)
		}
	}
	for _, c := range []struct {
		src string
		css bool
	}{
		{".a { color: #fff }", true},
		{".a { background: rgb(0 0 0 / .1) }", true},
		{".a { border: 1px solid white }", true},
		{"el.style.color = 'red';", false},
		{"const c = `hsl(1 2% 3%)`;", false},
	} {
		if found := colours(c.src, c.css); len(found) != 1 {
			t.Errorf("the check finds %v in %q", found, c.src)
		}
	}
	for _, src := range []string{".a { color: color-mix(in srgb, var(--fg) 20%, transparent) }", ".a { color: light-dark(var(--fg), var(--bg)) }", "a[href='#map'] { color: var(--accent) }"} {
		if found := colours(src, true); len(found) > 0 {
			t.Errorf("the check finds %v in %q", found, src)
		}
	}
}

var (
	cssRuleBody = regexp.MustCompile(`([^{}]+)\{([^{}]*)\}`)
	kindColour  = regexp.MustCompile(`--[kf]-`)
)

// No rule of the page's sheets colours a token inside .hl with a kind's
// colour, --k-* or --f-*: each token has a --syn-* variable of its own.
func TestNoTokenTakesAKindsColour(t *testing.T) {
	for _, path := range sources(t) {
		if !strings.HasSuffix(path, ".css") {
			continue
		}
		for _, m := range cssRuleBody.FindAllStringSubmatch(cssComment.ReplaceAllString(read(t, path), ""), -1) {
			if strings.Contains(m[1], ".hl") && kindColour.MatchString(m[2]) {
				t.Errorf("%s: %s colours a token with a kind's colour: %s", path, strings.TrimSpace(m[1]), strings.TrimSpace(m[2]))
			}
		}
	}
}
