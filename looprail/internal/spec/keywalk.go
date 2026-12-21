package spec

import (
	"github.com/BurntSushi/toml"

	"github.com/SkyG-Org/Looprail/looprail/internal/memo"
)

// The walk down a file's keys that fieldUses makes. keyPlaces is the rule,
// and reads the tags of the format's structs on every call, which is slow,
// while a file's keys come again and again: in each table of a list, and in
// every file that sets them. So its answers are kept, by the key's name.

// maxKeyPlaces bounds placesByKey: the names of a map's own keys, such as
// those of env and agents, are the files' own, so a long-lived process,
// such as mcp, would keep each one it ever read.
const maxKeyPlaces = 1 << 14

// placesByKey holds keyPlaces' answers, by fieldName of the key.
var placesByKey = memo.New[string, []placeUse](maxKeyPlaces)

// keyPlacesOf is keyPlaces(k), from placesByKey when an earlier call
// walked the same key. Its caller must not change the list.
func keyPlacesOf(k toml.Key) []placeUse {
	name := fieldName(k)
	if got, ok := placesByKey.Get(name); ok {
		return got
	}
	places := keyPlaces(k)
	placesByKey.Put(name, places)
	return places
}
