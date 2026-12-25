package spec

import (
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec/schema"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/tmpl"
)

// HasCallInput tells whether a looprail step sets input, the arguments it
// passes to the looprail it runs (LRP-0051), even as {}. Such a step passes
// only those, and nothing by name.
func (s *Step) HasCallInput() bool {
	return s.Kind == KindLooprail && s.CallInput != nil
}

// CallArguments are the arguments a looprail step's input passes, by the
// name of the input of its looprail each gives, as the file writes them:
// each string a template. It is nil when the step sets no input.
func (s *Step) CallArguments() map[string]any {
	m, _ := s.CallInput.(map[string]any)
	if s.HasCallInput() && m == nil {
		return map[string]any{}
	}
	return m
}

// ArgumentRefs lists the references the value a looprail step's input
// gives the input name holds, in the order its strings are written, and
// none when the step sets no input or does not give it.
func (s *Step) ArgumentRefs(name string) []tmpl.Ref {
	return valueRefs(s.CallArguments()[name])
}

func valueRefs(v any) []tmpl.Ref {
	switch v := v.(type) {
	case string:
		t, err := tmpl.Parse(v)
		if err != nil {
			return nil
		}
		return t.Refs()
	case map[string]any:
		var out []tmpl.Ref
		for _, k := range sortedKeys(v) {
			out = append(out, valueRefs(v[k])...)
		}
		return out
	case []any:
		var out []tmpl.Ref
		for _, e := range v {
			out = append(out, valueRefs(e)...)
		}
		return out
	case []map[string]any:
		var out []tmpl.Ref
		for _, e := range v {
			out = append(out, valueRefs(e)...)
		}
		return out
	}
	return nil
}

// callInput checks a looprail step's input: a table whose templates
// reference what the step can see and never env, and, once the looprail it
// runs has loaded, whose keys name that looprail's static inputs, leave out
// none without a default, and hold values its schemas can take.
func (v *validator) callInput(sc scope, s *Step) {
	field := s.Field + ".input"
	args, ok := s.CallInput.(map[string]any)
	if !ok {
		v.add(field, ruleRunInput, "must be a table of the looprail's input names to the values they take, such as { issue = \"{{ inputs.issue }}\" }")
		return
	}
	v.inputRefs(sc, field, args, ruleRunInputRef)
	if s.Child == nil {
		return
	}
	child := s.Child
	for _, name := range sortedKeys(args) {
		at := field + "." + tmpl.QuoteName(name)
		i := slices.IndexFunc(child.Static, func(in Input) bool { return in.Name == name })
		switch {
		case i >= 0:
			v.argument(sc, at, s.Looprail, &child.Static[i], args[name])
		case slices.ContainsFunc(child.Derived, func(d Derived) bool { return d.Name == name }):
			v.add(at, ruleRunInput, fmt.Sprintf("%q is a derived input of %s, which works it out itself; pass the static inputs it is made from", name, s.Looprail))
		default:
			v.add(at, ruleRunInput, fmt.Sprintf("%s has no input %q; %s", s.Looprail, name, describeStatic(child)))
		}
	}
	for _, in := range child.Static {
		if _, given := args[in.Name]; !given && in.Default == nil {
			v.add(field, ruleRunInput, fmt.Sprintf("leaves out %q, which %s requires: it has no default, and an input passes nothing by name", in.Name, s.Looprail))
		}
	}
}

func describeStatic(f *File) string {
	if len(f.Static) == 0 {
		return "it declares no static input"
	}
	names := make([]string, len(f.Static))
	for i, in := range f.Static {
		names[i] = in.Name
	}
	return "its static inputs are " + strings.Join(names, ", ")
}

// argument checks one value of a looprail step's input against the input it
// gives: a value with no reference passes its schema, one reference alone
// is of a type the schema can take, a text with references is a string, and
// a table or list holding references is of the schema's type.
func (v *validator) argument(sc scope, field, looprail string, in *Input, value any) {
	if in.Schema == nil {
		return
	}
	want := in.Schema.Kind()
	takes := fmt.Sprintf("the input %s of %s takes %s", in.Name, looprail, typeWords(in.Schema))
	if !hasRefs(value) {
		// A string with no reference renders as itself.
		if _, err := in.Schema.Check(value); err != nil {
			v.add(field, ruleRunInputType, fmt.Sprintf("the input %s of %s cannot take %s: %v", in.Name, looprail, show(value), err))
		}
		return
	}
	text, isText := value.(string)
	if !isText {
		if got := schemaKindOf(value); want != schema.KindUnknown && got != want {
			v.add(field, ruleRunInputType, fmt.Sprintf("%s holds %s, but %s", show(value), article(string(got)), takes))
		}
		return
	}
	t, err := tmpl.Parse(text)
	if err != nil {
		return
	}
	r, single := t.Single()
	if !single {
		if want != schema.KindUnknown && want != schema.KindString {
			v.add(field, ruleRunInputType, fmt.Sprintf("%q is text with references, which renders as a string, but %s", text, takes))
		}
		return
	}
	d, err := v.resolve(sc, r)
	if err != nil || d == nil || d.Schema == nil {
		return
	}
	if got := d.Schema.Kind(); got != schema.KindUnknown && want != schema.KindUnknown && got != want {
		v.add(field, ruleRunInputType, fmt.Sprintf("{{ %s }} is %s, but %s", r, typeWords(d.Schema), takes))
	}
}

// hasRefs tells whether a string inside value holds a reference, or a
// template that does not parse.
func hasRefs(value any) bool {
	switch value := value.(type) {
	case string:
		t, err := tmpl.Parse(value)
		return err != nil || len(t.Refs()) > 0
	case map[string]any:
		for _, e := range value {
			if hasRefs(e) {
				return true
			}
		}
	case []any:
		return slices.ContainsFunc(value, hasRefs)
	case []map[string]any:
		for _, e := range value {
			if hasRefs(e) {
				return true
			}
		}
	}
	return false
}

func schemaKindOf(value any) schema.Kind {
	switch value.(type) {
	case map[string]any:
		return schema.KindObject
	case []any, []map[string]any:
		return schema.KindArray
	}
	return schema.KindUnknown
}

// CallInputs are the static inputs of the looprail child, which the
// looprail step s runs: when s sets input, the arguments it renders through
// r, each one checked, and the defaults of the rest; otherwise nil and
// false, and the caller passes inputs by name. An argument a reference
// gives as null is a value the schema checks, not one left out.
func (s *Step) CallInputs(child *File, r tmpl.Resolver) (map[string]any, bool, error) {
	if !s.HasCallInput() {
		return nil, false, nil
	}
	args := s.CallArguments()
	given := make(map[string]any, len(args))
	for _, name := range sortedKeys(args) {
		v, err := RenderValue(args[name], r)
		if err != nil {
			return nil, true, fmt.Errorf("input.%s: %w", tmpl.QuoteName(name), err)
		}
		given[name] = v
	}
	values, errs := child.checkInputs(given, true)
	if len(errs) > 0 {
		msgs := make([]string, len(errs))
		for i, e := range errs {
			msgs[i] = "input." + e.Error()
		}
		return nil, true, errors.New(strings.Join(msgs, "; "))
	}
	return values, true, nil
}
