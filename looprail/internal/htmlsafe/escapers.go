package htmlsafe

import "fmt"

// The escapers html/template adds to an action for the context it is in,
// by the name it gives each in the escaped template, which the generated
// renderers call in its place.
var (
	AttrEscaper      = attrEscaper
	CommentEscaper   = commentEscaper
	CSSEscaper       = cssEscaper
	CSSValueFilter   = cssValueFilter
	HTMLNameFilter   = htmlNameFilter
	HTMLEscaper      = htmlEscaper
	JSRegexpEscaper  = jsRegexpEscaper
	JSStrEscaper     = jsStrEscaper
	JSTmplLitEscaper = jsTmplLitEscaper
	JSValEscaper     = jsValEscaper
	NospaceEscaper   = htmlNospaceEscaper
	RCDATAEscaper    = rcdataEscaper
	SrcsetEscaper    = srcsetFilterAndEscaper
	URLEscaper       = urlEscaper
	URLFilter        = urlFilter
	URLNormalizer    = urlNormalizer
	EvalArgs         = evalArgs
)

// Escapers maps the name html/template gives each escaper in an escaped
// template to the name of the function of this package that does its work.
var Escapers = map[string]string{
	"_html_template_attrescaper":      "AttrEscaper",
	"_html_template_commentescaper":   "CommentEscaper",
	"_html_template_cssescaper":       "CSSEscaper",
	"_html_template_cssvaluefilter":   "CSSValueFilter",
	"_html_template_htmlnamefilter":   "HTMLNameFilter",
	"_html_template_htmlescaper":      "HTMLEscaper",
	"_html_template_jsregexpescaper":  "JSRegexpEscaper",
	"_html_template_jsstrescaper":     "JSStrEscaper",
	"_html_template_jstmpllitescaper": "JSTmplLitEscaper",
	"_html_template_jsvalescaper":     "JSValEscaper",
	"_html_template_nospaceescaper":   "NospaceEscaper",
	"_html_template_rcdataescaper":    "RCDATAEscaper",
	"_html_template_srcsetescaper":    "SrcsetEscaper",
	"_html_template_urlescaper":       "URLEscaper",
	"_html_template_urlfilter":        "URLFilter",
	"_html_template_urlnormalizer":    "URLNormalizer",
	"_eval_args_":                     "EvalArgs",
	"html":                            "TextHTML",
}

// evalArgs formats the arguments of an escaper as one string, as
// html/template does.
func evalArgs(args ...any) string {
	if len(args) == 1 {
		if s, ok := args[0].(string); ok {
			return s
		}
	}
	for i, arg := range args {
		args[i] = indirectToStringerOrError(arg)
	}
	return fmt.Sprint(args...)
}

// TextHTML is the template builtin html, which escapes the text of its
// arguments whatever their content type, as text/template's HTMLEscaper:
// HTMLEscapeString is text/template's, in escape_gen.go.
func TextHTML(args ...any) string {
	return HTMLEscapeString(evalArgs(args...))
}
