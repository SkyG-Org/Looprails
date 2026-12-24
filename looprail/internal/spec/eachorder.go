package spec

import (
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/rules"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/schema"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/tmpl"
)

// OrdersItems tells whether the step's for_each items name the items they
// need with each_key and each_needs (LRP-0049), so each starts once those
// have passed, rather than all at once.
func (s *Step) OrdersItems() bool {
	return s.EachKeyRef != nil && s.EachNeedsRef != nil
}

// eachOrder checks each_key and each_needs, with sc the item scope for_each
// set: both or neither, only with for_each, each one reference of its form,
// and, where the items' shape says, a key that is a string or an integer
// and needs that are a list of the key's type.
func (v *validator) eachOrder(s *Step, sc scope) {
	keyField, needsField := s.Field+".each_key", s.Field+".each_needs"
	switch {
	case s.EachKey == "" && s.EachNeeds == "":
		return
	case s.ForEach == "":
		if s.EachKey != "" {
			v.add(keyField, ruleEachKeyAlone)
		}
		if s.EachNeeds != "" {
			v.add(needsField, ruleEachKeyAlone)
		}
		return
	case s.EachNeeds == "":
		v.add(keyField, ruleEachKeyPair, "each_needs")
		return
	case s.EachKey == "":
		v.add(needsField, ruleEachKeyPair, "each_key")
		return
	}
	key, keyOK := v.eachRef(keyField, s.EachKey, 1, ruleEachKeyForm)
	needs, needsOK := v.eachRef(needsField, s.EachNeeds, 2, ruleEachNeedsForm)
	if !keyOK || !needsOK || !sc.each {
		return
	}
	keyDecl, keyOK := v.ref(sc, keyField, key)
	needsDecl, needsOK := v.ref(sc, needsField, needs)
	if !keyOK || !needsOK {
		return
	}
	s.EachKeyRef, s.EachNeedsRef = &key, &needs
	keyT := ""
	if keyDecl != nil {
		keyT = itemValueType(keyDecl.Schema)
	}
	if keyT != "" && !isKeyType(keyT) {
		v.add(keyField, ruleEachKeyType, key, article(keyT))
		return
	}
	if needsDecl == nil {
		return
	}
	want := "strings or integers"
	if keyT != "" {
		want = keyT + "s"
	}
	switch t := itemValueType(needsDecl.Schema); {
	case t == "":
	case t != string(schema.KindArray):
		v.add(needsField, ruleEachNeedsType, needs, article(t), want)
	default:
		it := itemValueType(needsDecl.Schema.Items())
		if it != "" && (keyT != "" && it != keyT || keyT == "" && !isKeyType(it)) {
			v.add(needsField, ruleEachNeedsType, needs, "a list of "+it+"s", want)
		}
	}
}

// eachRef parses text, the value of field, as one reference to the item
// of at least least parts and at most two: {{ each }} or {{ each.<field> }}
// for least 1, and only {{ each.<field> }} for least 2. It breaks form
// otherwise.
func (v *validator) eachRef(field, text string, least int, form *rules.Rule) (tmpl.Ref, bool) {
	t, err := tmpl.Parse(text)
	if err != nil {
		v.errs = append(v.errs, atErr(field, "", err))
		return tmpl.Ref{}, false
	}
	r, ok := t.Single()
	if !ok || r.Parts[0] != "each" || len(r.Parts) < least || len(r.Parts) > 2 {
		v.add(field, form)
		return tmpl.Ref{}, false
	}
	return r, true
}

// itemValueType is the one type a schema gives its values, as a key or a need
// is checked by: string, integer, number, boolean, array or object, or ""
// when it is not known.
func itemValueType(s *schema.Schema) string {
	if s == nil {
		return ""
	}
	if t := s.Types(); len(t) == 1 {
		return t[0]
	}
	if k := s.Kind(); k != schema.KindNumber {
		return string(k)
	}
	return ""
}

func isKeyType(t string) bool {
	return t == "string" || t == "integer"
}
