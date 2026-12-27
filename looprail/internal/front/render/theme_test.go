package render

import (
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// themeBlock is one block of theme.css that sets colours, by its selector:
// each token's value in the light and the dark mode.
type themeBlock struct {
	selector string
	light    map[string]string
	dark     map[string]string
	// raw is each token's value as written.
	raw map[string]string
}

var (
	themeBlocks = regexp.MustCompile(`(?s)\n(:root(?:\[data-(?:palette|vision)="[a-z-]+"\])?) \{\n(.*?)\n\}`)
	lightDark   = regexp.MustCompile(`^light-dark\((.*), (.*)\)$`)
)

// readThemeBlocks are tokens.css's :root block, the style autumn, and each
// block of another style or of a colour-vision correction, in order.
func readThemeBlocks(t *testing.T) []themeBlock {
	t.Helper()
	css, err := assetFiles.ReadFile("assets/css/tokens.css")
	if err != nil {
		t.Fatal(err)
	}
	var out []themeBlock
	for _, m := range themeBlocks.FindAllStringSubmatch(string(css), -1) {
		b := themeBlock{selector: m[1], light: map[string]string{}, dark: map[string]string{}, raw: map[string]string{}}
		for _, decl := range strings.Split(m[2], ";") {
			name, value, ok := strings.Cut(strings.TrimSpace(decl), ":")
			if !ok || !strings.HasPrefix(name, "--") {
				continue
			}
			value = strings.TrimSpace(value)
			b.raw[name] = value
			if lm := lightDark.FindStringSubmatch(value); lm != nil {
				b.light[name], b.dark[name] = lm[1], lm[2]
			} else {
				b.light[name], b.dark[name] = value, value
			}
		}
		out = append(out, b)
	}
	return out
}

// The names of the state, end and track colours that every style sets in
// tokens.css, and the palette-independent aliases that only :root sets.
var (
	liveTokens = []string{"--st-pending", "--st-running", "--st-asking", "--st-passed", "--st-failed", "--st-skipped", "--st-waiting",
		"--sat", "--on-sat", "--end-passed", "--end-cancelled", "--on-end", "--track-done"}
	rootOnlyTokens = []string{"--mono", "--sans", "--end-failed", "--end-interrupted", "--track-ahead", "--hatch"}
	jtTokens       = []string{"--jt-bg", "--jt-fg", "--jt-edge", "--jt-mute", "--jt-key", "--jt-str", "--jt-num", "--jt-lit"}
)

// The kinds, as their --k-* and --f-* name them.
var themeKinds = []string{"shell", "shell-gate", "agent", "agent-gate", "decision-model", "human", "api", "mcp", "looprail", "wait", "inputs", "script", "script-gate"}

// The syntax colours, as their --syn-* name them, and those of them that
// colour a word, which are kept apart; a comment and punctuation are meant
// to be quiet.
var (
	themeSyntax      = []string{"key", "string", "number", "type", "comment", "command", "flag", "variable", "placeholder", "ref", "punct"}
	themeSyntaxWords = []string{"key", "string", "number", "type", "command", "flag", "variable", "placeholder", "ref"}
)

// colourTwins are the kinds that take another kind's colours in every
// block, by design: a script-gate is drawn in a script step's colours, in
// a gate's shape. The corrections keep apart the kinds that have colours
// of their own.
var colourTwins = map[string]string{"script-gate": "script"}

// Each style sets every colour autumn has, and the state, end and track
// colours of the live page; each correction sets the kinds' colours, the
// three state colours and the syntax colours, and aliases the rest to
// them.
func TestEachStyleSetsEveryColour(t *testing.T) {
	blocks := readThemeBlocks(t)
	if len(blocks) != 1+10+3 || blocks[0].selector != ":root" {
		t.Fatalf("tokens.css has the blocks %v", selectors(blocks))
	}
	for _, jt := range jtTokens {
		if _, ok := blocks[0].light[jt]; !ok {
			t.Errorf(":root sets no %s", jt)
		}
	}
	for _, lt := range liveTokens {
		if _, ok := blocks[0].light[lt]; !ok {
			t.Errorf(":root sets no %s", lt)
		}
	}
	var want []string
	for name := range blocks[0].light {
		if !slices.Contains(rootOnlyTokens, name) {
			want = append(want, name)
		}
	}
	slices.Sort(want)
	for _, b := range blocks[1:11] {
		if !strings.HasPrefix(b.selector, ":root[data-palette=") {
			t.Fatalf("%s comes among the styles", b.selector)
		}
		var got []string
		for name := range b.light {
			got = append(got, name)
		}
		slices.Sort(got)
		if !slices.Equal(got, want) {
			t.Errorf("%s sets %v, want %v", b.selector, got, want)
		}
	}
	for _, b := range blocks[11:] {
		if !strings.HasPrefix(b.selector, ":root[data-vision=") {
			t.Fatalf("%s comes among the corrections", b.selector)
		}
		for _, k := range themeKinds {
			if _, ok := b.light["--k-"+k]; !ok {
				t.Errorf("%s sets no --k-%s", b.selector, k)
			}
			if _, ok := b.light["--f-"+k]; !ok {
				t.Errorf("%s sets no --f-%s", b.selector, k)
			}
		}
		for _, k := range themeSyntax {
			if !lightDark.MatchString(b.raw["--syn-"+k]) {
				t.Errorf("%s sets no --syn-%s as a light-dark() pair", b.selector, k)
			}
		}
		for name, alias := range map[string]string{"--fail": "var(--st-failed)", "--end-passed": "var(--st-running)", "--st-waiting": "var(--k-wait)", "--f-knob": "var(--f-shell)", "--sat": "var(--st-asking)"} {
			if b.light[name] != alias {
				t.Errorf("%s sets %s to %q, want %s", b.selector, name, b.light[name], alias)
			}
		}
	}
}

// A colour twin sets each of its colours to its kind's, in every block.
func TestColourTwinsTakeTheirKindsColours(t *testing.T) {
	for _, b := range readThemeBlocks(t) {
		for twin, kind := range colourTwins {
			for _, p := range []string{"--k-", "--f-"} {
				for _, mode := range []map[string]string{b.light, b.dark} {
					if got, want := mode[p+twin], mode[p+kind]; got != want {
						t.Errorf("%s sets %s%s to %q, %s%s to %q", b.selector, p, twin, got, p, kind, want)
					}
				}
			}
		}
	}
}

func selectors(blocks []themeBlock) []string {
	out := make([]string, len(blocks))
	for i, b := range blocks {
		out[i] = b.selector
	}
	return out
}

// Every style, in light and in dark, keeps the body text at 4.5:1 or more
// on the page, a panel and a card. With each colour-vision correction on,
// over every style in both modes, the closest pair of the kinds' fills, as
// that vision sees them (Machado 2009, severity 1), is at least 10 apart
// in OKLab (ΔE×100), and the closest pair of their text colours at least 7.
func TestTheStylesReadAndTheCorrectionsKeepTheKindsApart(t *testing.T) {
	blocks := readThemeBlocks(t)
	styles, visions := blocks[:11], blocks[11:]
	for _, s := range styles {
		for _, mode := range []string{"light", "dark"} {
			tokens := s.light
			if mode == "dark" {
				tokens = s.dark
			}
			fg := hexColour(t, s.selector, tokens["--fg"])
			for _, ground := range []string{"--bg", "--panel", "--card"} {
				if r := contrast(fg, hexColour(t, s.selector, tokens[ground])); r < 4.5 {
					t.Errorf("%s in %s: the text reads at %.2f:1 on %s", s.selector, mode, r, ground)
				}
			}
		}
	}
	for _, v := range visions {
		sim := visionMatrix[strings.TrimSuffix(strings.TrimPrefix(v.selector, `:root[data-vision="`), `"]`)]
		if sim == nil {
			t.Fatalf("%s is no colour vision the test simulates", v.selector)
		}
		for _, s := range styles {
			for _, mode := range []string{"light", "dark"} {
				over := func(name string) string {
					if mode == "light" {
						if c, ok := v.light[name]; ok {
							return c
						}
						return s.light[name]
					}
					if c, ok := v.dark[name]; ok {
						return c
					}
					return s.dark[name]
				}
				closest := func(prefix string) (float64, string) {
					best, pair := math.Inf(1), ""
					own := slices.DeleteFunc(slices.Clone(themeKinds), func(k string) bool { return colourTwins[k] != "" })
					for i, a := range own {
						for _, b := range own[i+1:] {
							d := oklabDistance(sim, hexColour(t, v.selector, over(prefix+a)), hexColour(t, v.selector, over(prefix+b)))
							if d < best {
								best, pair = d, a+" and "+b
							}
						}
					}
					return best, pair
				}
				if d, pair := closest("--f-"); d < 10 {
					t.Errorf("%s over %s in %s: the fills of %s are %.1f apart", v.selector, s.selector, mode, pair, d)
				}
				if d, pair := closest("--k-"); d < 7 {
					t.Errorf("%s over %s in %s: the text colours of %s are %.1f apart", v.selector, s.selector, mode, pair, d)
				}
			}
		}
	}
}

// Every syntax colour reads at 4.5:1 or more on a code block, a card and
// a panel, in every style, in light and in dark, with no correction and
// with each of the three. The closest pair of the colours of words stays
// at least 7 apart in OKLab (ΔE×100), as the kinds' text colours do: in
// standard vision over every style, and as each vision sees its
// correction over every style. A comment and punctuation are quiet on
// purpose, so contrast binds them and distance does not.
func TestTheSyntaxColoursReadAndStayApart(t *testing.T) {
	blocks := readThemeBlocks(t)
	styles, visions := blocks[:11], blocks[11:]
	standard := &[3][3]float64{{1, 0, 0}, {0, 1, 0}, {0, 0, 1}}
	looks := []struct {
		name string
		over *themeBlock
		sim  *[3][3]float64
	}{{"standard vision", nil, standard}}
	for i, v := range visions {
		sim := visionMatrix[strings.TrimSuffix(strings.TrimPrefix(v.selector, `:root[data-vision="`), `"]`)]
		if sim == nil {
			t.Fatalf("%s is no colour vision the test simulates", v.selector)
		}
		looks = append(looks, struct {
			name string
			over *themeBlock
			sim  *[3][3]float64
		}{v.selector, &visions[i], sim})
	}
	for _, look := range looks {
		for _, s := range styles {
			for _, mode := range []string{"light", "dark"} {
				where := s.selector + " in " + mode + " with " + look.name
				token := func(name string) [3]float64 {
					style, over := s.light, map[string]string{}
					if mode == "dark" {
						style = s.dark
					}
					if look.over != nil {
						over = look.over.light
						if mode == "dark" {
							over = look.over.dark
						}
					}
					if c, ok := over[name]; ok {
						return hexColour(t, where, c)
					}
					return hexColour(t, where, style[name])
				}
				for _, k := range themeSyntax {
					for _, ground := range []string{"--code", "--card", "--panel"} {
						if r := contrast(token("--syn-"+k), token(ground)); r < 4.5 {
							t.Errorf("%s: --syn-%s reads at %.2f:1 on %s", where, k, r, ground)
						}
					}
				}
				best, pair := math.Inf(1), ""
				for i, a := range themeSyntaxWords {
					for _, b := range themeSyntaxWords[i+1:] {
						if d := oklabDistance(look.sim, token("--syn-"+a), token("--syn-"+b)); d < best {
							best, pair = d, a+" and "+b
						}
					}
				}
				if best < 7 {
					t.Errorf("%s: the syntax colours of %s are %.1f apart", where, pair, best)
				}
			}
		}
	}
}

// hexColour is the sRGB colour #rrggbb, each channel 0 to 1.
func hexColour(t *testing.T, where, hex string) [3]float64 {
	t.Helper()
	if len(hex) != 7 || hex[0] != '#' {
		t.Fatalf("%s: %q is no #rrggbb colour", where, hex)
	}
	var c [3]float64
	for i := range c {
		n, err := strconv.ParseUint(hex[1+2*i:3+2*i], 16, 8)
		if err != nil {
			t.Fatalf("%s: %q: %v", where, hex, err)
		}
		c[i] = float64(n) / 255
	}
	return c
}

// linear is an sRGB channel without its gamma.
func linear(c float64) float64 {
	if c <= 0.04045 {
		return c / 12.92
	}
	return math.Pow((c+0.055)/1.055, 2.4)
}

// contrast is the WCAG contrast ratio of a and b.
func contrast(a, b [3]float64) float64 {
	lum := func(c [3]float64) float64 { return 0.2126*linear(c[0]) + 0.7152*linear(c[1]) + 0.0722*linear(c[2]) }
	x, y := lum(a), lum(b)
	return (max(x, y) + 0.05) / (min(x, y) + 0.05)
}

// visionMatrix is how each colour vision sees linear sRGB: Machado,
// Oliveira and Fernandes 2009, at severity 1.
var visionMatrix = map[string]*[3][3]float64{
	"protanopia":   {{0.152286, 1.052583, -0.204868}, {0.114503, 0.786281, 0.099216}, {-0.003882, -0.048116, 1.051998}},
	"deuteranopia": {{0.367322, 0.860646, -0.227968}, {0.280085, 0.672501, 0.047413}, {-0.01182, 0.04294, 0.968881}},
	"tritanopia":   {{1.255528, -0.076749, -0.178779}, {-0.078411, 0.930809, 0.147602}, {0.004733, 0.691367, 0.3039}},
}

// oklabDistance is how far apart a and b are in OKLab, ×100, as the vision
// m sees them.
func oklabDistance(m *[3][3]float64, a, b [3]float64) float64 {
	x, y := oklab(m, a), oklab(m, b)
	return 100 * math.Sqrt((x[0]-y[0])*(x[0]-y[0])+(x[1]-y[1])*(x[1]-y[1])+(x[2]-y[2])*(x[2]-y[2]))
}

// oklab is c in OKLab, as the vision m sees it.
func oklab(m *[3][3]float64, c [3]float64) [3]float64 {
	var lin, seen [3]float64
	for i := range c {
		lin[i] = linear(c[i])
	}
	for i := range seen {
		seen[i] = min(1, max(0, m[i][0]*lin[0]+m[i][1]*lin[1]+m[i][2]*lin[2]))
	}
	r, g, b := seen[0], seen[1], seen[2]
	l := math.Cbrt(0.4122214708*r + 0.5363325363*g + 0.0514459929*b)
	mm := math.Cbrt(0.2119034982*r + 0.6806995451*g + 0.1073969566*b)
	s := math.Cbrt(0.0883024619*r + 0.2817188376*g + 0.6299787005*b)
	return [3]float64{
		0.2104542553*l + 0.7936177850*mm - 0.0040720468*s,
		1.9779984951*l - 2.4285922050*mm + 0.4505937099*s,
		0.0259040371*l + 0.7827717662*mm - 0.8086757660*s,
	}
}

// cssRule is one block of a sheet that holds declarations: its selector,
// after those of the at-rules it sits in, joined by " / ", and its
// declarations, each a property and its value, in order.
type cssRule struct {
	selector string
	decls    [][2]string
}

var (
	cssComment = regexp.MustCompile(`(?s)/\*.*?\*/`)
	cssSpaces  = regexp.MustCompile(`\s+`)
)

// cssRules are the blocks of css that hold declarations, in order, each
// selector and value with its white space squeezed.
func cssRules(css string) []cssRule {
	css = cssComment.ReplaceAllString(css, "")
	squeeze := func(s string) string { return strings.TrimSpace(cssSpaces.ReplaceAllString(s, " ")) }
	var (
		stack []string
		out   []cssRule
		buf   strings.Builder
	)
	decl := func() {
		text := squeeze(buf.String())
		buf.Reset()
		if text == "" || len(stack) == 0 {
			return
		}
		prop, value, _ := strings.Cut(text, ":")
		sel := strings.Join(stack, " / ")
		if len(out) == 0 || out[len(out)-1].selector != sel {
			out = append(out, cssRule{selector: sel})
		}
		out[len(out)-1].decls = append(out[len(out)-1].decls, [2]string{squeeze(prop), squeeze(value)})
	}
	for _, r := range css {
		switch r {
		case '{':
			stack = append(stack, squeeze(buf.String()))
			buf.Reset()
		case ';':
			decl()
		case '}':
			decl()
			if len(stack) > 0 {
				stack = stack[:len(stack)-1]
			}
		default:
			buf.WriteRune(r)
		}
	}
	return out
}

// Every declaration of theme.css as main had it before the syntax colours,
// --syn-*, and JSON tree colours, --jt-*, were added (mainTheme):
// tokens.css, base.css and theme-dialog.css together keep each one with its
// value, and tokens.css adds only --syn-*, --jt-* and autumn's :root state,
// end and track tokens, so pages look as they did.
func TestThemeKeepsEveryDeclaration(t *testing.T) {
	read := func(name string) string {
		b, err := assetFiles.ReadFile("assets/css/" + name)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	tokensCSS, baseCSS, dialogCSS := read("tokens.css"), read("base.css"), read("theme-dialog.css")
	type decl struct{ selector, prop, value string }
	count := func(rules []cssRule) map[decl]int {
		out := map[decl]int{}
		for _, r := range rules {
			for _, d := range r.decls {
				out[decl{r.selector, d[0], d[1]}]++
			}
		}
		return out
	}
	var kept []cssRule
	for _, line := range strings.Split(strings.TrimSpace(mainTheme), "\n") {
		if prop, value, ok := strings.Cut(strings.TrimPrefix(line, "\t"), ": "); ok && strings.HasPrefix(line, "\t") {
			kept[len(kept)-1].decls = append(kept[len(kept)-1].decls, [2]string{prop, value})
		} else {
			kept = append(kept, cssRule{selector: line})
		}
	}
	want := count(kept)
	gotAll := count(cssRules(tokensCSS + "\n" + baseCSS + "\n" + dialogCSS))
	if len(want) < 500 {
		t.Fatalf("the list holds only %d declarations", len(want))
	}
	for d, n := range want {
		if gotAll[d] < n {
			t.Errorf("tokens.css+base.css+theme-dialog.css lacks %s { %s: %s }, or changed its value", d.selector, d.prop, d.value)
		}
	}
	allowedRootAdd := func(prop string) bool {
		return slices.Contains(liveTokens, prop) || slices.Contains(rootOnlyTokens, prop)
	}
	for d, n := range count(cssRules(tokensCSS + "\n" + dialogCSS)) {
		if n > want[d] &&
			!strings.HasPrefix(d.prop, "--syn-") &&
			!strings.HasPrefix(d.prop, "--jt-") &&
			!(d.selector == ":root" && allowedRootAdd(d.prop)) {
			t.Errorf("tokens.css+theme-dialog.css adds %s { %s: %s }", d.selector, d.prop, d.value)
		}
	}
}

// mainTheme is every selector of theme.css before the syntax colours, each
// with its declarations under it, one to a line, indented.
const mainTheme = `
:root
	color-scheme: light dark
	--bg: light-dark(#fffaf0, #1f1611)
	--panel: light-dark(#fdf1dc, #261b14)
	--fg: light-dark(#2a1a10, #f3e6d2)
	--muted: light-dark(#7a5c44, #b89f86)
	--line: light-dark(#f0dcb8, #3d2c20)
	--card: light-dark(#fffdf7, #2c2018)
	--code: light-dark(#fbeed6, #35271d)
	--edge: light-dark(#8a5a2b, #c9a17e)
	--fail: light-dark(#d42a20, #ff7a66)
	--accent: light-dark(#8f2d56, #f2a0b8)
	--on-accent: light-dark(#ffffff, #33101f)
	--hover: light-dark(rgba(143, 45, 86, .1), rgba(242, 160, 184, .14))
	--ink: #1f130c
	--wheel: light-dark(#4a2c17, #f3e6d2)
	--love: light-dark(#e8384f, #ff6b81)
	--k-shell: light-dark(#9a6700, #f5c34a)
	--k-shell-gate: light-dark(#b3541e, #f7b08a)
	--k-agent: light-dark(#c9400c, #ff9552)
	--k-agent-gate: light-dark(#b83a6b, #f08fb0)
	--k-decision-model: light-dark(#7b4bb0, #cfa8ea)
	--k-human: light-dark(#c4302b, #ff7f7a)
	--k-api: light-dark(#5f6b1e, #c5d16a)
	--k-mcp: light-dark(#6d5a2a, #d9c58a)
	--k-looprail: light-dark(#3b7d2a, #93cf7a)
	--k-wait: light-dark(#2b6f8a, #8ac6dc)
	--k-inputs: light-dark(#8a5a2b, #dba56b)
	--k-script: light-dark(#343e9e, #aeb6ff)
	--k-script-gate: light-dark(#343e9e, #aeb6ff)
	--f-shell: #f5b82e
	--f-shell-gate: #f7a875
	--f-agent: #f2742b
	--f-agent-gate: #ee86a6
	--f-decision-model: #c9a0e6
	--f-human: #ee5f55
	--f-api: #b5c24a
	--f-mcp: #cdb36a
	--f-looprail: #7cc05f
	--f-inputs: #cf9153
	--f-wait: #6fb3cc
	--f-script: #6d78e0
	--f-script-gate: #6d78e0
	--f-cap: #a9a7ab
	--f-knob: #f5b82e
	--f-eye: #fffdf7
	--f-pupil: #14100c
	--mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace
	--sans: "Avenir Next", Avenir, Nunito, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif
:root[data-theme="light"]
	color-scheme: light
:root[data-theme="dark"]
	color-scheme: dark
:root[data-palette="hearth"]
	--bg: light-dark(#fff5e5, #1e130d)
	--panel: light-dark(#fdebcf, #261911)
	--fg: light-dark(#2d180c, #f4e6ce)
	--muted: light-dark(#72533c, #ceb396)
	--line: light-dark(#a08160, #836954)
	--card: light-dark(#fffcf4, #2e1f16)
	--code: light-dark(#f9e4c2, #38271c)
	--edge: light-dark(#72533c, #ceb396)
	--fail: light-dark(#9e0003, #ff755b)
	--accent: light-dark(#913159, #faa4bb)
	--on-accent: light-dark(#fffcf4, #1e130d)
	--hover: light-dark(rgba(145, 49, 89, .09), rgba(250, 164, 187, .13))
	--ink: #1f1007
	--wheel: light-dark(#2d180c, #f4e6ce)
	--love: light-dark(#913159, #faa4bb)
	--k-shell: light-dark(#885c00, #f6b022)
	--k-shell-gate: light-dark(#72641d, #ccbd78)
	--k-agent: light-dark(#a34c00, #ffa86c)
	--k-agent-gate: light-dark(#8a5a29, #e7b280)
	--k-decision-model: light-dark(#6c56ae, #c1b2ff)
	--k-human: light-dark(#8a49a3, #e8a3ff)
	--k-api: light-dark(#546d27, #a9c67e)
	--k-mcp: light-dark(#007076, #6ccbd0)
	--k-looprail: light-dark(#107349, #77ce9e)
	--k-wait: light-dark(#1b6c8d, #7bc6ea)
	--k-inputs: light-dark(#855d23, #e1b57c)
	--k-script: light-dark(#343e9e, #aeb6ff)
	--k-script-gate: light-dark(#343e9e, #aeb6ff)
	--f-shell: #f6b022
	--f-shell-gate: #e8deaf
	--f-agent: #f77b0f
	--f-agent-gate: #e0bfa1
	--f-decision-model: #9581dd
	--f-human: #dc98f8
	--f-api: #9bb770
	--f-mcp: #82d4d9
	--f-looprail: #4fa678
	--f-inputs: #a27942
	--f-wait: #74abc6
	--f-script: #6d78e0
	--f-script-gate: #6d78e0
	--f-cap: #aca6a3
	--f-knob: #f6b022
	--f-eye: #fffcf4
	--f-pupil: #1f1007
	--st-pending: light-dark(#5c5451, #a49d97)
	--st-running: light-dark(#00783c, #7de694)
	--st-asking: light-dark(#a35000, #fac446)
	--st-passed: light-dark(#3d4538, #a5c1b4)
	--st-failed: light-dark(#9e0003, #ff755b)
	--st-skipped: light-dark(#706e6c, #848180)
	--st-waiting: light-dark(#1b6c8d, #7bc6ea)
	--sat: light-dark(#a24f00, #fac446)
	--on-sat: light-dark(#fff5e5, #1e130d)
	--end-passed: light-dark(#00783c, #7de694)
	--end-cancelled: light-dark(#72533c, #ceb396)
	--on-end: light-dark(#fff5e5, #1e130d)
	--track-done: light-dark(#3d4538, #a5c1b4)
:root[data-palette="oat"]
	--bg: light-dark(#f8f5ee, #221d19)
	--panel: light-dark(#f3ece1, #29231f)
	--fg: light-dark(#2f241c, #e5ddd0)
	--muted: light-dark(#68574a, #cdbcab)
	--line: light-dark(#938474, #827265)
	--card: light-dark(#fdfbf7, #302924)
	--code: light-dark(#eee5d8, #37302a)
	--edge: light-dark(#68574a, #cdbcab)
	--fail: light-dark(#9e0300, #ff7c61)
	--accent: light-dark(#90475a, #edaeb8)
	--on-accent: light-dark(#fdfbf7, #221d19)
	--hover: light-dark(rgba(144, 71, 90, .08), rgba(237, 174, 184, .12))
	--ink: #1b110b
	--wheel: light-dark(#2f241c, #e5ddd0)
	--love: light-dark(#90475a, #edaeb8)
	--k-shell: light-dark(#865d00, #ecbf68)
	--k-shell-gate: light-dark(#76631d, #d9c581)
	--k-agent: light-dark(#a14d00, #ffb583)
	--k-agent-gate: light-dark(#885a27, #f0bc88)
	--k-decision-model: light-dark(#576199, #b6c3ff)
	--k-human: light-dark(#805292, #e5b3fa)
	--k-api: light-dark(#5f6a20, #becc82)
	--k-mcp: light-dark(#14715b, #82d5ba)
	--k-looprail: light-dark(#327049, #94d4a8)
	--k-wait: light-dark(#146c8a, #81d0f0)
	--k-inputs: light-dark(#845d22, #eabe84)
	--k-script: light-dark(#343e9e, #aeb6ff)
	--k-script-gate: light-dark(#343e9e, #aeb6ff)
	--f-shell: #eec16a
	--f-shell-gate: #eedc9e
	--f-agent: #d57c40
	--f-agent-gate: #e0c8b1
	--f-decision-model: #b2bbe4
	--f-human: #c190d5
	--f-api: #a7b46b
	--f-mcp: #8cb7a8
	--f-looprail: #70a781
	--f-inputs: #8f7e68
	--f-wait: #6394a9
	--f-script: #6d78e0
	--f-script-gate: #6d78e0
	--f-cap: #aca6a3
	--f-knob: #eec16a
	--f-eye: #fdfbf7
	--f-pupil: #1b110b
	--st-pending: light-dark(#5a564f, #a49f98)
	--st-running: light-dark(#2e773a, #8ae38f)
	--st-asking: light-dark(#a55100, #eab633)
	--st-passed: light-dark(#35483a, #92c7aa)
	--st-failed: light-dark(#9e0300, #ff7c61)
	--st-skipped: light-dark(#706d6c, #8a8786)
	--st-waiting: light-dark(#146c8a, #81d0f0)
	--sat: light-dark(#a24e00, #eab633)
	--on-sat: light-dark(#f8f5ee, #221d19)
	--end-passed: light-dark(#2e773a, #8ae38f)
	--end-cancelled: light-dark(#68574a, #cdbcab)
	--on-end: light-dark(#f8f5ee, #221d19)
	--track-done: light-dark(#35483a, #92c7aa)
:root[data-palette="ink-and-cream"]
	--bg: light-dark(#fdf9ef, #110b08)
	--panel: light-dark(#f9f0de, #1a120d)
	--fg: light-dark(#170d08, #faf3e5)
	--muted: light-dark(#553d2b, #e1c9af)
	--line: light-dark(#836950, #947e6a)
	--card: light-dark(#fffefb, #211813)
	--code: light-dark(#f5e9d3, #2b201a)
	--edge: light-dark(#553d2b, #e1c9af)
	--fail: light-dark(#9d0605, #ff7258)
	--accent: light-dark(#7b1645, #ffbbcf)
	--on-accent: light-dark(#fffefb, #110b08)
	--hover: light-dark(rgba(123, 22, 69, .09), rgba(255, 187, 207, .14))
	--ink: #1b110c
	--wheel: light-dark(#170d08, #faf3e5)
	--love: light-dark(#7b1645, #ffbbcf)
	--k-shell: light-dark(#644800, #dea300)
	--k-shell-gate: light-dark(#594c00, #bdae57)
	--k-agent: light-dark(#7d3900, #ff9146)
	--k-agent-gate: light-dark(#733f16, #dca077)
	--k-decision-model: light-dark(#523c9a, #b1a0ff)
	--k-human: light-dark(#663c77, #cb9dde)
	--k-api: light-dark(#3e5400, #9db76d)
	--k-mcp: light-dark(#00583e, #6ebc9c)
	--k-looprail: light-dark(#005a00, #6dc062)
	--k-wait: light-dark(#154d89, #78b1f4)
	--k-inputs: light-dark(#724013, #daa175)
	--k-script: light-dark(#343e9e, #aeb6ff)
	--k-script-gate: light-dark(#343e9e, #aeb6ff)
	--f-shell: #ffbf1b
	--f-shell-gate: #f0e089
	--f-agent: #f87a03
	--f-agent-gate: #efc7ad
	--f-decision-model: #9280e5
	--f-human: #bd8fd0
	--f-api: #a7c277
	--f-mcp: #85b39f
	--f-looprail: #5db053
	--f-inputs: #9e7b61
	--f-wait: #82bbff
	--f-script: #6d78e0
	--f-script-gate: #6d78e0
	--f-cap: #aca6a3
	--f-knob: #ffbf1b
	--f-eye: #fffefb
	--f-pupil: #1b110c
	--st-pending: light-dark(#5f5953, #a09a94)
	--st-running: light-dark(#008039, #a3dd96)
	--st-asking: light-dark(#ab5800, #f9af3e)
	--st-passed: light-dark(#35473f, #aabba6)
	--st-failed: light-dark(#9d0605, #ff7258)
	--st-skipped: light-dark(#71706e, #827f7e)
	--st-waiting: light-dark(#154d89, #78b1f4)
	--sat: light-dark(#a45100, #f9af3e)
	--on-sat: light-dark(#fdf9ef, #110b08)
	--end-passed: light-dark(#008039, #a3dd96)
	--end-cancelled: light-dark(#553d2b, #e1c9af)
	--on-end: light-dark(#fdf9ef, #110b08)
	--track-done: light-dark(#35473f, #aabba6)
:root[data-palette="clay"]
	--bg: light-dark(#fff4ec, #1f1410)
	--panel: light-dark(#ffe8dc, #271a14)
	--fg: light-dark(#2a1914, #f5e3d2)
	--muted: light-dark(#715142, #d2b1a0)
	--line: light-dark(#a47e6a, #866859)
	--card: light-dark(#fffbf7, #2f2019)
	--code: light-dark(#fde0d1, #39271f)
	--edge: light-dark(#715142, #d2b1a0)
	--fail: light-dark(#a9000f, #fc615a)
	--accent: light-dark(#873322, #f7a27b)
	--on-accent: light-dark(#fffbf7, #1f1410)
	--hover: light-dark(rgba(135, 51, 34, .09), rgba(247, 162, 123, .13))
	--ink: #1f0f0a
	--wheel: light-dark(#2a1914, #f5e3d2)
	--love: light-dark(#873322, #f7a27b)
	--k-shell: light-dark(#7a6100, #e1b914)
	--k-shell-gate: light-dark(#6b6613, #c4c073)
	--k-agent: light-dark(#9a5100, #ffaa54)
	--k-agent-gate: light-dark(#845c22, #e2b67d)
	--k-decision-model: light-dark(#665b9c, #beb4fd)
	--k-human: light-dark(#a53d77, #ff9ed8)
	--k-api: light-dark(#6a6700, #c3c262)
	--k-mcp: light-dark(#05715e, #76cdb7)
	--k-looprail: light-dark(#3e702c, #95cb84)
	--k-wait: light-dark(#006c8e, #6ec8ed)
	--k-inputs: light-dark(#7b601d, #d7ba79)
	--k-script: light-dark(#343e9e, #aeb6ff)
	--k-script-gate: light-dark(#343e9e, #aeb6ff)
	--f-shell: #ecc42b
	--f-shell-gate: #e3df91
	--f-agent: #db8020
	--f-agent-gate: #d5ba98
	--f-decision-model: #9187cc
	--f-human: #fc8cc5
	--f-api: #b7b656
	--f-mcp: #57ae99
	--f-looprail: #71a560
	--f-inputs: #8b7f65
	--f-wait: #64bee3
	--f-script: #6d78e0
	--f-script-gate: #6d78e0
	--f-cap: #aca6a4
	--f-knob: #ecc42b
	--f-eye: #fffbf7
	--f-pupil: #1f0f0a
	--st-pending: light-dark(#635b59, #a39c96)
	--st-running: light-dark(#007f3c, #6eca7e)
	--st-asking: light-dark(#a15900, #f6cf67)
	--st-passed: light-dark(#3f4f34, #a0c9b6)
	--st-failed: light-dark(#a9000f, #fc615a)
	--st-skipped: light-dark(#716d6d, #8b8887)
	--st-waiting: light-dark(#006c8e, #6ec8ed)
	--sat: light-dark(#9b5300, #f6cf67)
	--on-sat: light-dark(#fff4ec, #1f1410)
	--end-passed: light-dark(#007f3c, #6eca7e)
	--end-cancelled: light-dark(#715142, #d2b1a0)
	--on-end: light-dark(#fff4ec, #1f1410)
	--track-done: light-dark(#3f4f34, #a0c9b6)
:root[data-palette="moss"]
	--bg: light-dark(#f8f8ea, #16180f)
	--panel: light-dark(#f0f0d9, #1c1f14)
	--fg: light-dark(#211e0d, #eae9d3)
	--muted: light-dark(#5e5c3e, #b8ba9d)
	--line: light-dark(#898a67, #6e7257)
	--card: light-dark(#fcfdf6, #222519)
	--code: light-dark(#e9eacf, #2a2d20)
	--edge: light-dark(#5e5c3e, #b8ba9d)
	--fail: light-dark(#a31b02, #fb6c52)
	--accent: light-dark(#435d18, #b1ce7d)
	--on-accent: light-dark(#fcfdf6, #16180f)
	--hover: light-dark(rgba(67, 93, 24, .09), rgba(177, 206, 125, .12))
	--ink: #151505
	--wheel: light-dark(#211e0d, #eae9d3)
	--love: light-dark(#435d18, #b1ce7d)
	--k-shell: light-dark(#895c00, #f8b126)
	--k-shell-gate: light-dark(#7f611f, #daba7a)
	--k-agent: light-dark(#a94900, #ffaa72)
	--k-agent-gate: light-dark(#94553f, #f3ad94)
	--k-decision-model: light-dark(#7754a9, #d2afff)
	--k-human: light-dark(#984e6c, #f9a6c6)
	--k-api: light-dark(#786400, #dbbc33)
	--k-mcp: light-dark(#007177, #6eccd2)
	--k-looprail: light-dark(#007454, #4bd4a8)
	--k-wait: light-dark(#38679f, #8ec1ff)
	--k-inputs: light-dark(#8f5832, #eeb189)
	--k-script: light-dark(#343e9e, #aeb6ff)
	--k-script-gate: light-dark(#343e9e, #aeb6ff)
	--f-shell: #efa810
	--f-shell-gate: #f1dbb1
	--f-agent: #e47f38
	--f-agent-gate: #edb39f
	--f-decision-model: #bd9af5
	--f-human: #dc8cab
	--f-api: #edce4a
	--f-mcp: #80d1d6
	--f-looprail: #00ae84
	--f-inputs: #ad744e
	--f-wait: #5f90cb
	--f-script: #6d78e0
	--f-script-gate: #6d78e0
	--f-cap: #a8a8a2
	--f-knob: #efa810
	--f-eye: #fcfdf6
	--f-pupil: #151505
	--st-pending: light-dark(#55564f, #adada5)
	--st-running: light-dark(#007647, #65ddc9)
	--st-asking: light-dark(#985d00, #ffcc6f)
	--st-passed: light-dark(#39463c, #8aa176)
	--st-failed: light-dark(#a31b02, #fb6c52)
	--st-skipped: light-dark(#6f6f6c, #848381)
	--st-waiting: light-dark(#38679f, #8ec1ff)
	--sat: light-dark(#945900, #ffcc6f)
	--on-sat: light-dark(#f8f8ea, #16180f)
	--end-passed: light-dark(#007647, #65ddc9)
	--end-cancelled: light-dark(#5e5c3e, #b8ba9d)
	--on-end: light-dark(#f8f8ea, #16180f)
	--track-done: light-dark(#39463c, #8aa176)
:root[data-palette="plum"]
	--bg: light-dark(#fef2f2, #1e131c)
	--panel: light-dark(#fbe8ea, #261823)
	--fg: light-dark(#2d1724, #f5e3e2)
	--muted: light-dark(#6c515d, #cbb1bf)
	--line: light-dark(#9c7e89, #7f6877)
	--card: light-dark(#fffbfa, #2d1f2a)
	--code: light-dark(#f8e0e4, #362632)
	--edge: light-dark(#6c515d, #cbb1bf)
	--fail: light-dark(#980000, #f97458)
	--accent: light-dark(#7e3c71, #e6abd8)
	--on-accent: light-dark(#fffbfa, #1e131c)
	--hover: light-dark(rgba(126, 60, 113, .09), rgba(230, 171, 216, .13))
	--ink: #1f0d17
	--wheel: light-dark(#2d1724, #f5e3e2)
	--love: light-dark(#7e3c71, #e6abd8)
	--k-shell: light-dark(#825e00, #ecb418)
	--k-shell-gate: light-dark(#7c601d, #d8ba79)
	--k-agent: light-dark(#a34b00, #ffa970)
	--k-agent-gate: light-dark(#92543e, #f2ac94)
	--k-decision-model: light-dark(#535fa6, #a9baff)
	--k-human: light-dark(#af3c45, #ffa4a5)
	--k-api: light-dark(#586c0e, #aec670)
	--k-mcp: light-dark(#006f74, #6dccd0)
	--k-looprail: light-dark(#007426, #70d17f)
	--k-wait: light-dark(#2b6991, #86c4f1)
	--k-inputs: light-dark(#905635, #efae8c)
	--k-script: light-dark(#343e9e, #aeb6ff)
	--k-script-gate: light-dark(#343e9e, #aeb6ff)
	--f-shell: #e6ae02
	--f-shell-gate: #f8da99
	--f-agent: #ea6f00
	--f-agent-gate: #f0c1b1
	--f-decision-model: #a0b1ff
	--f-human: #f97f83
	--f-api: #b3cb75
	--f-mcp: #81b0b2
	--f-looprail: #4dae5e
	--f-inputs: #9b7967
	--f-wait: #5693bd
	--f-script: #6d78e0
	--f-script-gate: #6d78e0
	--f-cap: #aca6a9
	--f-knob: #e6ae02
	--f-eye: #fffbfa
	--f-pupil: #1f0d17
	--st-pending: light-dark(#585154, #a5999a)
	--st-running: light-dark(#00783e, #7fe595)
	--st-asking: light-dark(#a25000, #f3c03f)
	--st-passed: light-dark(#3a4b28, #9cc2af)
	--st-failed: light-dark(#980000, #f97458)
	--st-skipped: light-dark(#796973, #907d89)
	--st-waiting: light-dark(#2b6991, #86c4f1)
	--sat: light-dark(#a14f00, #f3c03f)
	--on-sat: light-dark(#fef2f2, #1e131c)
	--end-passed: light-dark(#00783e, #7fe595)
	--end-cancelled: light-dark(#6c515d, #cbb1bf)
	--on-end: light-dark(#fef2f2, #1e131c)
	--track-done: light-dark(#3a4b28, #9cc2af)
:root[data-palette="harbour"]
	--bg: light-dark(#f1f6fb, #141a23)
	--panel: light-dark(#e6eff7, #19202a)
	--fg: light-dark(#1a2230, #e2e9f0)
	--muted: light-dark(#4d5b6e, #b0bed0)
	--line: light-dark(#78899c, #657283)
	--card: light-dark(#fafdff, #1f2632)
	--code: light-dark(#dee8f3, #252e3a)
	--edge: light-dark(#4d5b6e, #b0bed0)
	--fail: light-dark(#9b1015, #ff785e)
	--accent: light-dark(#355c8f, #95c4f5)
	--on-accent: light-dark(#fafdff, #141a23)
	--hover: light-dark(rgba(53, 92, 143, .09), rgba(149, 196, 245, .13))
	--ink: #0c1421
	--wheel: light-dark(#1a2230, #e2e9f0)
	--love: light-dark(#355c8f, #95c4f5)
	--k-shell: light-dark(#895c00, #f1b73f)
	--k-shell-gate: light-dark(#7f6006, #ddbc71)
	--k-agent: light-dark(#ad4300, #ffad76)
	--k-agent-gate: light-dark(#895a28, #ebb684)
	--k-decision-model: light-dark(#78549e, #d5b0ff)
	--k-human: light-dark(#9b477b, #ffa3d8)
	--k-api: light-dark(#556c2c, #aec986)
	--k-mcp: light-dark(#007266, #76d0c2)
	--k-looprail: light-dark(#347140, #90cf99)
	--k-wait: light-dark(#007074, #70cfd3)
	--k-inputs: light-dark(#855d23, #e5b87f)
	--k-script: light-dark(#343e9e, #aeb6ff)
	--k-script-gate: light-dark(#343e9e, #aeb6ff)
	--f-shell: #e6ac30
	--f-shell-gate: #fcda8e
	--f-agent: #e77427
	--f-agent-gate: #f1c092
	--f-decision-model: #ad88d6
	--f-human: #c870a4
	--f-api: #9db775
	--f-mcp: #80cfc2
	--f-looprail: #68a672
	--f-inputs: #977c5a
	--f-wait: #6eb9bc
	--f-script: #6d78e0
	--f-script-gate: #6d78e0
	--f-cap: #a5a8ad
	--f-knob: #e6ac30
	--f-eye: #fafdff
	--f-pupil: #0c1421
	--st-pending: light-dark(#474e53, #8d9bb4)
	--st-running: light-dark(#147e41, #74dd8e)
	--st-asking: light-dark(#a35a0b, #e6bf39)
	--st-passed: light-dark(#556053, #84b797)
	--st-failed: light-dark(#9b1015, #ff785e)
	--st-skipped: light-dark(#6a6e74, #828587)
	--st-waiting: light-dark(#007074, #70cfd3)
	--sat: light-dark(#9c5400, #e6bf39)
	--on-sat: light-dark(#f1f6fb, #141a23)
	--end-passed: light-dark(#147e41, #74dd8e)
	--end-cancelled: light-dark(#4d5b6e, #b0bed0)
	--on-end: light-dark(#f1f6fb, #141a23)
	--track-done: light-dark(#556053, #84b797)
:root[data-palette="tidewater"]
	--bg: light-dark(#eef8f5, #0c1a1b)
	--panel: light-dark(#e1f2ee, #102022)
	--fg: light-dark(#0b2326, #deebe8)
	--muted: light-dark(#415f5f, #a2bebb)
	--line: light-dark(#6e8d8b, #5a7473)
	--card: light-dark(#f9fefc, #152729)
	--code: light-dark(#d7ece8, #1b2f31)
	--edge: light-dark(#415f5f, #a2bebb)
	--fail: light-dark(#9c0e00, #fc6e58)
	--accent: light-dark(#00605a, #7ad4c5)
	--on-accent: light-dark(#f9fefc, #0c1a1b)
	--hover: light-dark(rgba(0, 96, 90, .09), rgba(122, 212, 197, .12))
	--ink: #02181a
	--wheel: light-dark(#0b2326, #deebe8)
	--love: light-dark(#00605a, #7ad4c5)
	--k-shell: light-dark(#7d6200, #e4b92e)
	--k-shell-gate: light-dark(#746516, #cebe74)
	--k-agent: light-dark(#a34d00, #ffab6e)
	--k-agent-gate: light-dark(#93543f, #f4ad96)
	--k-decision-model: light-dark(#7f51a4, #dbabff)
	--k-human: light-dark(#a1485c, #ffa4b6)
	--k-api: light-dark(#5f6b26, #b6c57f)
	--k-mcp: light-dark(#3b6897, #91c2f5)
	--k-looprail: light-dark(#29741c, #84d078)
	--k-wait: light-dark(#4d639c, #a3bdfc)
	--k-inputs: light-dark(#915736, #f1b08d)
	--k-script: light-dark(#343e9e, #aeb6ff)
	--k-script-gate: light-dark(#343e9e, #aeb6ff)
	--f-shell: #ddb222
	--f-shell-gate: #eede93
	--f-agent: #ef7b1e
	--f-agent-gate: #edc3b5
	--f-decision-model: #d4a4fe
	--f-human: #e58597
	--f-api: #b2c17b
	--f-mcp: #90aac6
	--f-looprail: #61ac55
	--f-inputs: #9b7b6a
	--f-wait: #728ac6
	--f-script: #6d78e0
	--f-script-gate: #6d78e0
	--f-cap: #a2a9aa
	--f-knob: #ddb222
	--f-eye: #f9fefc
	--f-pupil: #02181a
	--st-pending: light-dark(#5d6061, #7a9da2)
	--st-running: light-dark(#007c2f, #82e499)
	--st-asking: light-dark(#9b5b00, #edb85a)
	--st-passed: light-dark(#3e4533, #91a077)
	--st-failed: light-dark(#9c0e00, #fc6e58)
	--st-skipped: light-dark(#67706f, #718883)
	--st-waiting: light-dark(#4d639c, #a3bdfc)
	--sat: light-dark(#975700, #edb85a)
	--on-sat: light-dark(#eef8f5, #0c1a1b)
	--end-passed: light-dark(#007c2f, #82e499)
	--end-cancelled: light-dark(#415f5f, #a2bebb)
	--on-end: light-dark(#eef8f5, #0c1a1b)
	--track-done: light-dark(#3e4533, #91a077)
:root[data-palette="kingfisher"]
	--bg: light-dark(#fdf6e8, #1f1611)
	--panel: light-dark(#faeed7, #271b15)
	--fg: light-dark(#2a1a10, #f3e6d2)
	--muted: light-dark(#70543e, #ceb59c)
	--line: light-dark(#9e8364, #826b59)
	--card: light-dark(#fffdf7, #2e2119)
	--code: light-dark(#f5e6cb, #37291f)
	--edge: light-dark(#70543e, #ceb59c)
	--fail: light-dark(#9e0005, #f6694f)
	--accent: light-dark(#005b83, #81cef0)
	--on-accent: light-dark(#fffdf7, #1f1611)
	--hover: light-dark(rgba(0, 91, 131, .09), rgba(129, 206, 240, .13))
	--ink: #1e1007
	--wheel: light-dark(#2a1a10, #f3e6d2)
	--love: light-dark(#005b83, #81cef0)
	--k-shell: light-dark(#895c00, #f8b126)
	--k-shell-gate: light-dark(#78631e, #d4bd7a)
	--k-agent: light-dark(#a34d00, #ffab6f)
	--k-agent-gate: light-dark(#94553f, #f4ad95)
	--k-decision-model: light-dark(#855290, #e2abef)
	--k-human: light-dark(#974e68, #f9a7c1)
	--k-api: light-dark(#566e00, #acc968)
	--k-mcp: light-dark(#17725a, #7cceb2)
	--k-looprail: light-dark(#007629, #6fd381)
	--k-wait: light-dark(#615da3, #b8b7ff)
	--k-inputs: light-dark(#8f5832, #efb189)
	--k-script: light-dark(#343e9e, #aeb6ff)
	--k-script-gate: light-dark(#343e9e, #aeb6ff)
	--f-shell: #efa810
	--f-shell-gate: #f2dda0
	--f-agent: #e57929
	--f-agent-gate: #eec2b3
	--f-decision-model: #b47fc0
	--f-human: #c47791
	--f-api: #b5d271
	--f-mcp: #8bb4a5
	--f-looprail: #5fc372
	--f-inputs: #a4775a
	--f-wait: #afaefb
	--f-script: #6d78e0
	--f-script-gate: #6d78e0
	--f-cap: #aca6a3
	--f-knob: #efa810
	--f-eye: #fffdf7
	--f-pupil: #1e1007
	--st-pending: light-dark(#5e5551, #a49c97)
	--st-running: light-dark(#087a39, #9ddf93)
	--st-asking: light-dark(#a45200, #f9c044)
	--st-passed: light-dark(#404638, #a7ba89)
	--st-failed: light-dark(#9e0005, #f6694f)
	--st-skipped: light-dark(#716e6d, #878483)
	--st-waiting: light-dark(#615da3, #b8b7ff)
	--sat: light-dark(#a25000, #f9c044)
	--on-sat: light-dark(#fdf6e8, #1f1611)
	--end-passed: light-dark(#087a39, #9ddf93)
	--end-cancelled: light-dark(#70543e, #ceb59c)
	--on-end: light-dark(#fdf6e8, #1f1611)
	--track-done: light-dark(#404638, #a7ba89)
:root[data-palette="letterpress"]
	--bg: light-dark(#f6f5f2, #141517)
	--panel: light-dark(#efede9, #1b1c1e)
	--fg: light-dark(#191512, #ecebe8)
	--muted: light-dark(#5c5751, #c0bcb6)
	--line: light-dark(#8b867f, #6c6e74)
	--card: light-dark(#fefdfc, #212225)
	--code: light-dark(#e8e6e1, #292a2d)
	--edge: light-dark(#5c5751, #c0bcb6)
	--fail: light-dark(#9e0007, #ff775d)
	--accent: light-dark(#233675, #c7d8ff)
	--on-accent: light-dark(#fefdfc, #141517)
	--hover: light-dark(rgba(35, 54, 117, .09), rgba(199, 216, 255, .13))
	--ink: #17130f
	--wheel: light-dark(#191512, #ecebe8)
	--love: light-dark(#233675, #c7d8ff)
	--k-shell: light-dark(#7d6100, #e4b611)
	--k-shell-gate: light-dark(#70651e, #c9bd78)
	--k-agent: light-dark(#a24b00, #ffa76d)
	--k-agent-gate: light-dark(#96513a, #f6a98f)
	--k-decision-model: light-dark(#7c50a4, #d6a9ff)
	--k-human: light-dark(#944d72, #f3a4cb)
	--k-api: light-dark(#6f6500, #cbbf47)
	--k-mcp: light-dark(#00706e, #6ccbc8)
	--k-looprail: light-dark(#3c702d, #92ca83)
	--k-wait: light-dark(#006e86, #56cbe4)
	--k-inputs: light-dark(#8c582c, #eab083)
	--k-script: light-dark(#343e9e, #aeb6ff)
	--k-script-gate: light-dark(#343e9e, #aeb6ff)
	--f-shell: #f3c530
	--f-shell-gate: #e5dca4
	--f-agent: #e66e00
	--f-agent-gate: #f6a98f
	--f-decision-model: #a77bd2
	--f-human: #c4799f
	--f-api: #beb237
	--f-mcp: #78d6d3
	--f-looprail: #72a863
	--f-inputs: #997b64
	--f-wait: #43bbd4
	--f-script: #6d78e0
	--f-script-gate: #6d78e0
	--f-cap: #aba7a2
	--f-knob: #f3c530
	--f-eye: #fefdfc
	--f-pupil: #17130f
	--st-pending: light-dark(#5d5852, #a39e97)
	--st-running: light-dark(#007d39, #87e492)
	--st-asking: light-dark(#a95500, #f4b13a)
	--st-passed: light-dark(#3a473c, #8fc8af)
	--st-failed: light-dark(#9e0007, #ff775d)
	--st-skipped: light-dark(#706d6c, #83817f)
	--st-waiting: light-dark(#006e86, #56cbe4)
	--sat: light-dark(#a24f00, #f4b13a)
	--on-sat: light-dark(#f6f5f2, #141517)
	--end-passed: light-dark(#007d39, #87e492)
	--end-cancelled: light-dark(#5c5751, #c0bcb6)
	--on-end: light-dark(#f6f5f2, #141517)
	--track-done: light-dark(#3a473c, #8fc8af)
:root[data-vision="protanopia"]
	--k-shell: light-dark(#28361a, #a8ae00)
	--k-shell-gate: light-dark(#951950, #ffdbdd)
	--k-agent: light-dark(#5d0000, #f06607)
	--k-agent-gate: light-dark(#4c0452, #ad75f8)
	--k-decision-model: light-dark(#7554d2, #a09acf)
	--k-human: light-dark(#b7348c, #ee5b9c)
	--k-api: light-dark(#387a07, #b2ff98)
	--k-mcp: light-dark(#915242, #bf937e)
	--k-looprail: light-dark(#00796e, #14cd97)
	--k-wait: light-dark(#002d8a, #00caff)
	--k-inputs: light-dark(#784000, #ffcd35)
	--k-script: light-dark(#2211ff, #6644ff)
	--k-script-gate: light-dark(#2211ff, #6644ff)
	--f-shell: #b2cd00
	--f-shell-gate: #ff768b
	--f-agent: #d15b00
	--f-agent-gate: #d194f1
	--f-decision-model: #9968ea
	--f-human: #d34c93
	--f-api: #bdff70
	--f-mcp: #e3b59f
	--f-looprail: #a7fce3
	--f-wait: #7ed4ff
	--f-inputs: #ff8900
	--f-script: #0000e8
	--f-script-gate: #0000e8
	--st-running: light-dark(#0f61eb, #8482ff)
	--st-asking: light-dark(#6f6f00, #f1f200)
	--st-failed: light-dark(#5a011d, #ff5713)
	--fail: var(--st-failed)
	--end-passed: var(--st-running)
	--st-waiting: var(--k-wait)
	--f-knob: var(--f-shell)
	--sat: var(--st-asking)
:root[data-vision="deuteranopia"]
	--k-shell: light-dark(#6b3400, #ffb965)
	--k-shell-gate: light-dark(#662949, #e068a6)
	--k-agent: light-dark(#8c4000, #f58800)
	--k-agent-gate: light-dark(#4e1531, #ffa1e3)
	--k-decision-model: light-dark(#0051b0, #6abbff)
	--k-human: light-dark(#8a457c, #ffdaff)
	--k-api: light-dark(#435c44, #d0f7ae)
	--k-mcp: light-dark(#a35800, #bfb18e)
	--k-looprail: light-dark(#686d4c, #ffec22)
	--k-wait: light-dark(#004774, #009fda)
	--k-inputs: light-dark(#620000, #b88752)
	--k-script: light-dark(#f800f8, #0000f8)
	--k-script-gate: light-dark(#f800f8, #0000f8)
	--f-shell: #ffb45b
	--f-shell-gate: #9c747e
	--f-agent: #af7200
	--f-agent-gate: #ffa3b6
	--f-decision-model: #5b8cff
	--f-human: #f476d7
	--f-api: #91a981
	--f-mcp: #f8e7b5
	--f-looprail: #ffec22
	--f-wait: #b4ecff
	--f-inputs: #f27e00
	--f-script: #0000f8
	--f-script-gate: #0000f8
	--st-running: light-dark(#375ded, #0093ff)
	--st-asking: light-dark(#402a00, #fdef00)
	--st-failed: light-dark(#d22000, #cc7d58)
	--fail: var(--st-failed)
	--end-passed: var(--st-running)
	--st-waiting: var(--k-wait)
	--f-knob: var(--f-shell)
	--sat: var(--st-asking)
:root[data-vision="tritanopia"]
	--k-shell: light-dark(#736e00, #93af00)
	--k-shell-gate: light-dark(#79463c, #f5603b)
	--k-agent: light-dark(#6b004d, #ffc9ff)
	--k-agent-gate: light-dark(#c83321, #d7aea4)
	--k-decision-model: light-dark(#2466d7, #72b3ff)
	--k-human: light-dark(#ab3da7, #f876d2)
	--k-api: light-dark(#495123, #a7d394)
	--k-mcp: light-dark(#9a0400, #b7866a)
	--k-looprail: light-dark(#006e1e, #3da274)
	--k-wait: light-dark(#004400, #42ffed)
	--k-inputs: light-dark(#3d2c00, #c8fe62)
	--k-script: light-dark(#f800f8, #0000f8)
	--k-script-gate: light-dark(#f800f8, #0000f8)
	--f-shell: #ada800
	--f-shell-gate: #ffb494
	--f-agent: #ffdbe9
	--f-agent-gate: #e14844
	--f-decision-model: #6b81fe
	--f-human: #b95fa4
	--f-api: #afd28d
	--f-mcp: #ff8c00
	--f-looprail: #a2fedc
	--f-wait: #00c69d
	--f-inputs: #7f8460
	--f-script: #0000f8
	--f-script-gate: #0000f8
	--st-running: light-dark(#007d0f, #27a700)
	--st-asking: light-dark(#531600, #ffe4a0)
	--st-failed: light-dark(#d10c67, #ff4b88)
	--fail: var(--st-failed)
	--end-passed: var(--st-running)
	--st-waiting: var(--k-wait)
	--f-knob: var(--f-shell)
	--sat: var(--st-asking)
.k-shell
	--k: var(--k-shell)
	--kf: var(--f-shell)
.k-shell-gate
	--k: var(--k-shell-gate)
	--kf: var(--f-shell-gate)
.k-agent
	--k: var(--k-agent)
	--kf: var(--f-agent)
.k-agent-gate
	--k: var(--k-agent-gate)
	--kf: var(--f-agent-gate)
.k-decision-model
	--k: var(--k-decision-model)
	--kf: var(--f-decision-model)
.k-human
	--k: var(--k-human)
	--kf: var(--f-human)
.k-api
	--k: var(--k-api)
	--kf: var(--f-api)
.k-mcp
	--k: var(--k-mcp)
	--kf: var(--f-mcp)
.k-looprail
	--k: var(--k-looprail)
	--kf: var(--f-looprail)
.k-wait
	--k: var(--k-wait)
	--kf: var(--f-wait)
.k-inputs
	--k: var(--k-inputs)
	--kf: var(--f-inputs)
.k-script
	--k: var(--k-script)
	--kf: var(--f-script)
.k-script-gate
	--k: var(--k-script-gate)
	--kf: var(--f-script-gate)
.theme-open
	flex: none
	display: inline-flex
	align-items: center
	justify-content: center
	min-width: 44px
	min-height: 40px
	padding: .5rem .65rem
.theme-open svg
	width: 1.2rem
	height: 1.2rem
	fill: none
	stroke: currentColor
	stroke-width: 1.8
	stroke-linecap: round
	stroke-linejoin: round
.theme-open svg .half
	fill: currentColor
	stroke: none
.theme-open[aria-expanded="true"]
	border-color: var(--edge)
	background: var(--hover)
dialog.thm
	position: fixed
	inset: auto
	top: var(--thm-top, 4rem)
	right: var(--thm-right, 1rem)
	margin: 0
	width: min(21.5rem, calc(100vw - 1.5rem))
	max-height: calc(100dvh - var(--thm-top, 4rem) - .75rem)
	overflow: auto
	padding: 0
	color: var(--fg)
	background: var(--card)
	border: 1px solid var(--edge)
	border-radius: 6px
	box-shadow: 0 10px 30px rgb(0 0 0 / .22)
	font: .9rem/1.4 var(--sans)
	text-align: left
dialog.thm::backdrop
	background: rgb(0 0 0 / .12)
.thm button, .thm select
	font: inherit
	color: var(--fg)
	background: var(--card)
	border: 1px solid var(--line)
	border-radius: 4px
	cursor: pointer
.thm button:hover
	border-color: var(--edge)
.thm :is(select, button):focus-visible, .theme-open:focus-visible
	outline: 2px solid var(--accent)
	outline-offset: 2px
.thm-head
	display: flex
	align-items: center
	justify-content: space-between
	gap: .5rem
	padding: .6rem .6rem .5rem .9rem
	border-bottom: 1px solid var(--line)
.thm-head h2
	margin: 0
	font-size: 1rem
	font-weight: 700
.thm .thm-x
	min-width: 36px
	min-height: 36px
	padding: 0
	border-color: transparent
	background: none
	font-size: 1.15rem
	line-height: 1
.thm-body
	display: grid
	gap: .8rem
	padding: .8rem .9rem .3rem
.thm-row
	display: grid
	gap: .25rem
.thm-row label
	font-size: .8rem
	font-weight: 650
.thm-row select
	width: 100%
	min-height: 40px
	padding: .3rem .5rem
	border-color: var(--edge)
.thm-hint
	margin: 0
	font-size: .76rem
	color: var(--muted)
.thm-sw
	display: flex
	align-items: center
	gap: 3px
	margin-top: .15rem
.thm-sw i
	flex: 1 1 0
	height: 16px
	border-radius: 2px
	box-shadow: 0 0 0 1px rgb(128 128 128 / .4) inset
.thm-sw i.k
	flex: 0 0 13px
	height: 13px
	border-radius: 50%
.thm-sw .gap
	flex: 0 0 5px
.thm-foot
	display: flex
	align-items: center
	gap: .6rem
	padding: .55rem .9rem .75rem
.thm-status
	flex: 1 1 auto
	min-width: 0
	margin: 0
	font-size: .76rem
	color: var(--muted)
.thm-status[data-state="saved"]::before
	content: "\2713\00a0"
	color: var(--st-running, var(--fg))
	font-weight: 700
.thm-status[data-state="error"]
	color: var(--fail)
.thm-status[data-state="error"]::before
	content: "!\00a0"
	font-weight: 700
.thm .thm-foot button
	flex: none
	min-height: 36px
	padding: .3rem .7rem
	font-size: .82rem
@media (max-width: 30rem) / dialog.thm
	top: auto
	right: 0
	bottom: 0
	left: 0
	width: 100%
	max-width: 100%
	max-height: 85dvh
	border-radius: 10px 10px 0 0
	border-width: 1px 0 0
@media (max-width: 30rem) / .thm .thm-row select, .thm .thm-foot button, .thm .thm-head .thm-x
	min-height: 44px
	min-width: 44px
@media (prefers-reduced-motion: no-preference) / dialog.thm[open]
	animation: thm-in .12s ease-out
@media (prefers-reduced-motion: no-preference) / @keyframes thm-in / from
	opacity: 0
	transform: translateY(-4px)
`
