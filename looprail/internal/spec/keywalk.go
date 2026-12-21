package spec

import (
	"reflect"
	"strings"
	"sync"

	"github.com/BurntSushi/toml"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec/tmpl"
)

// The walk down a file's keys that fieldUses makes, as keyPlaces walks one
// key, but faster: a file's every key looks up its fields, and many keys
// share a prefix. keyPlaces stays the rule, which TestWalkKeyFollowsKeyPlaces
// holds this walk to.

// fieldsByType holds tomlFields' answers, by struct type: reading the tags
// of a struct's fields is slow.
var fieldsByType sync.Map

// tomlFields is the fields of the struct type t, by their TOML key: the
// first field of each key, as fieldOf finds it.
func tomlFields(t reflect.Type) map[string]reflect.StructField {
	if m, ok := fieldsByType.Load(t); ok {
		return m.(map[string]reflect.StructField)
	}
	m := map[string]reflect.StructField{}
	for i := range t.NumField() {
		sf := t.Field(i)
		if key := tomlTag(sf); key != "" {
			if _, dup := m[key]; !dup {
				m[key] = sf
			}
		}
	}
	got, _ := fieldsByType.LoadOrStore(t, m)
	return got.(map[string]reflect.StructField)
}

// cachedFieldOf is fieldOf, from tomlFields.
func cachedFieldOf(t reflect.Type, key string) (reflect.StructField, bool) {
	t = structOf(t)
	if t.Kind() != reflect.Struct {
		return reflect.StructField{}, false
	}
	sf, ok := tomlFields(t)[key]
	return sf, ok
}

// keyWalk is where a walk down a key of the file stands: the type and the
// table the key's part at next is a field of, and whether the walk ended.
type keyWalk struct {
	t     reflect.Type
	table string
	next  int
	end   bool
}

// step walks down the field k[w.next], named field, giving its use and
// where the walk stands after it; ok is false when k[w.next] is no field.
func (w keyWalk) step(k toml.Key, field string) (placeUse, keyWalk, bool) {
	sf, ok := cachedFieldOf(w.t, k[w.next])
	if !ok {
		return placeUse{}, w, false
	}
	place := placeIn(w.table, k[w.next])
	t := FieldType(sf)
	for t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	next := w.next + 1
	if t.Kind() == reflect.Map {
		t, next = t.Elem(), next+1
	}
	table := subTable(w.table, place)
	return placeUse{field: field, place: place}, keyWalk{t: t, table: table, next: next, end: table == ""}, true
}

// walkKey calls use for each field the key k passes through, as keyPlaces
// lists them. after holds where earlier walks stood after each field, by
// the field's name: a walk that reaches one goes on from there, and calls
// use only for the fields no earlier walk passed.
func walkKey(k toml.Key, after map[string]keyWalk, use func(placeUse)) {
	w := keyWalk{t: Schema()}
	var name strings.Builder
	named := 0
	for !w.end && w.next < len(k) {
		for ; named <= w.next; named++ {
			if named > 0 {
				name.WriteByte('.')
			}
			name.WriteString(tmpl.QuoteName(k[named]))
		}
		field := name.String()
		if s, ok := after[field]; ok {
			w = s
			continue
		}
		u, s, ok := w.step(k, field)
		if !ok {
			return
		}
		after[field] = s
		use(u)
		w = s
	}
}
