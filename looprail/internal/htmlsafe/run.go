package htmlsafe

import (
	"fmt"
	"reflect"
)

// Call calls call, and turns its panic into its error, as text/template
// calls a template's methods and functions: every renderer, of HTML or of
// text, calls a template's methods and functions through it.
func Call[T any](call func() (T, error)) (v T, err error) {
	defer func() {
		if r := recover(); r != nil {
			if e, ok := r.(error); ok {
				err = e
			} else {
				err = fmt.Errorf("%v", r)
			}
		}
	}()
	return call()
}

// Truth is text/template's truth of v, a value of no static type.
func Truth(v any) bool {
	val := reflect.ValueOf(v)
	if !val.IsValid() {
		return false
	}
	switch val.Kind() {
	case reflect.Array, reflect.Map, reflect.Slice, reflect.String:
		return val.Len() > 0
	case reflect.Bool:
		return val.Bool()
	case reflect.Complex64, reflect.Complex128:
		return val.Complex() != 0
	case reflect.Chan, reflect.Func, reflect.Pointer, reflect.UnsafePointer, reflect.Interface:
		return !val.IsNil()
	case reflect.Float32, reflect.Float64:
		return val.Float() != 0
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return val.Int() != 0
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		return val.Uint() != 0
	}
	return true
}
