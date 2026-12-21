package spec

import (
	"sync"
	"sync/atomic"

	"github.com/BurntSushi/toml"
)

// The walk down a file's keys that fieldUses makes. keyPlaces is the rule,
// and reads the tags of the format's structs on every call, which is slow,
// while a file's keys come again and again: in each table of a list, and in
// every file that sets them. So its answers are kept, by the key's name.

// maxKeyPlaces bounds placesByKey: the names of a map's own keys, such as
// those of env and agents, are the files' own, so a long-lived process,
// such as mcp, would keep each one it ever read.
const maxKeyPlaces = 1 << 14

var (
	// placesByKey holds keyPlaces' answers, by fieldName of the key.
	placesByKey sync.Map
	keyPlacesN  atomic.Int64
)

// keyPlacesOf is keyPlaces(k), from placesByKey when an earlier call
// walked the same key. Its caller must not change the list.
func keyPlacesOf(k toml.Key) []placeUse {
	name := fieldName(k)
	if got, ok := placesByKey.Load(name); ok {
		return got.([]placeUse)
	}
	places := keyPlaces(k)
	if keyPlacesN.Load() < maxKeyPlaces {
		if _, had := placesByKey.LoadOrStore(name, places); !had {
			keyPlacesN.Add(1)
		}
	}
	return places
}
