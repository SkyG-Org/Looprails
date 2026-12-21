package spec

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"

	"github.com/BurntSushi/toml"
)

// Files keeps the looprail files one command reads, by absolute path, so a
// file that several looprails run is read once. A command makes one for the
// files it loads together, and drops it once they are loaded: a file
// changed after it was read is not read again through it.
type Files struct {
	mu   sync.Mutex
	data map[string][]byte
	read func(string) ([]byte, error)
}

// NewFiles makes an empty Files.
func NewFiles() *Files {
	return &Files{data: map[string][]byte{}, read: os.ReadFile}
}

// Load is spec.Load, reading the file through fs.
func (fs *Files) Load(path string) (*File, error) {
	return fs.loadWith(path, inheritedNames{})
}

// LoadRuns is File.LoadRuns, reading the looprails f runs through fs.
func (fs *Files) LoadRuns(f *File, base string) error {
	return f.loadRunsIn(fs, base)
}

func (fs *Files) readFile(path string) ([]byte, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return os.ReadFile(path)
	}
	fs.mu.Lock()
	defer fs.mu.Unlock()
	if data, ok := fs.data[abs]; ok {
		return data, nil
	}
	data, err := fs.read(abs)
	if err != nil {
		return nil, err
	}
	fs.data[abs] = data
	return data, nil
}

func (fs *Files) loadWith(path string, inherited inheritedNames) (*File, error) {
	data, err := fs.readFile(path)
	if err != nil {
		return nil, Errors{at("", ruleFileRead, err)}
	}
	return parseWith(data, Source{Path: path, Dir: filepath.Dir(path), JSON: strings.EqualFold(filepath.Ext(path), ".json")}, inherited)
}

// decoded is what a file's text decodes to, before anything that depends
// on where it loads from or which looprail runs it. parseWith builds a File
// from a copy of raw, and reads the rest as it is.
type decoded struct {
	raw rawFile
	ord order
	// metadata says the file defines [metadata].
	metadata  bool
	undecoded []toml.Key
	fields    []placeUse
}

func decode(data []byte, fromJSONFile bool) (*decoded, error) {
	text := string(data)
	d := &decoded{}
	if fromJSONFile {
		var err error
		if text, d.ord, err = fromJSON(data); err != nil {
			return nil, err
		}
	}
	md, err := toml.Decode(text, &d.raw)
	if err != nil {
		if errs := unreadable(text); errs != nil {
			return nil, errs
		}
		return nil, decodeError(err, fromJSONFile)
	}
	if !fromJSONFile {
		d.ord = tomlOrder(md)
	}
	if err := decodeInputs(md, &d.raw); err != nil {
		if errs := unreadable(text); errs != nil {
			return nil, errs
		}
		return nil, decodeError(err, fromJSONFile)
	}
	d.metadata = md.IsDefined("metadata")
	d.undecoded = md.Undecoded()
	d.fields = fieldUses(md.Keys())
	return d, nil
}

// decodedKept bounds the decodings decodeOnce keeps.
const decodedKept = 64

type decodeKey struct {
	sum  [32]byte
	json bool
}

var decodings = struct {
	sync.Mutex
	by map[decodeKey]*decoded
}{by: map[decodeKey]*decoded{}}

// decodeOnce is decode of data, kept by its content, so a file several
// looprails run, or one loaded again unchanged, decodes once. Each caller
// gets its own copy of the raw file, since a File keeps and changes the
// parts build takes from it.
func decodeOnce(data []byte, sum [32]byte, fromJSONFile bool) (rawFile, *decoded, error) {
	key := decodeKey{sum: sum, json: fromJSONFile}
	decodings.Lock()
	d, ok := decodings.by[key]
	decodings.Unlock()
	if !ok {
		var err error
		if d, err = decode(data, fromJSONFile); err != nil {
			return rawFile{}, nil, err
		}
		decodings.Lock()
		if len(decodings.by) >= decodedKept {
			clear(decodings.by)
		}
		decodings.by[key] = d
		decodings.Unlock()
	}
	return deepCopy(reflect.ValueOf(d.raw)).Interface().(rawFile), d, nil
}

// deepCopy copies v and all it holds: its pointers, slices, maps and
// interfaces, and the exported fields of its structs. An unexported field is
// copied as it is: decoding sets none but to a plain value.
func deepCopy(v reflect.Value) reflect.Value {
	switch v.Kind() {
	case reflect.Pointer:
		if v.IsNil() {
			return v
		}
		p := reflect.New(v.Type().Elem())
		p.Elem().Set(deepCopy(v.Elem()))
		return p
	case reflect.Struct:
		out := reflect.New(v.Type()).Elem()
		out.Set(v)
		for i := range v.NumField() {
			if v.Type().Field(i).IsExported() {
				out.Field(i).Set(deepCopy(v.Field(i)))
			}
		}
		return out
	case reflect.Slice:
		if v.IsNil() {
			return v
		}
		out := reflect.MakeSlice(v.Type(), v.Len(), v.Len())
		for i := range v.Len() {
			out.Index(i).Set(deepCopy(v.Index(i)))
		}
		return out
	case reflect.Array:
		out := reflect.New(v.Type()).Elem()
		for i := range v.Len() {
			out.Index(i).Set(deepCopy(v.Index(i)))
		}
		return out
	case reflect.Map:
		if v.IsNil() {
			return v
		}
		out := reflect.MakeMapWithSize(v.Type(), v.Len())
		for it := v.MapRange(); it.Next(); {
			out.SetMapIndex(it.Key(), deepCopy(it.Value()))
		}
		return out
	case reflect.Interface:
		if v.IsNil() {
			return v
		}
		out := reflect.New(v.Type()).Elem()
		out.Set(deepCopy(v.Elem()))
		return out
	}
	return v
}
