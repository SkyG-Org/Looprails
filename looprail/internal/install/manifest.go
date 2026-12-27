package install

import (
	"encoding/json"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/fsx"
	"github.com/SkyG-Org/Looprail/looprail/internal/userconfig"
)

// StateDir is the folder in the home directory that holds the manifest and
// when the notice was last shown.
func StateDir(home string) string { return filepath.Join(home, ".looprail", "install") }

// ManifestEntry is one file install wrote, in the manifest.
type ManifestEntry struct {
	// Sum is the checksum of install's part of the file when it was
	// written: the whole file, or its entry in a config.
	Sum  string `json:"sum"`
	Kind string `json:"kind"`
	// Scope is "global", or the project folder the file was written for.
	Scope string `json:"scope"`
	// Harnesses is the harnesses the file was written for. A file of a
	// harness install no longer finds is kept.
	Harnesses []string `json:"harnesses,omitempty"`
}

func sameEntry(a, b ManifestEntry) bool {
	return a.Sum == b.Sum && a.Kind == b.Kind && a.Scope == b.Scope && slices.Equal(a.Harnesses, b.Harnesses)
}

// Manifest lists the files install wrote on this machine by their absolute
// paths. It holds the checksum of a JSON file's entry, which JSON gives no
// comment to hold, and is how install finds a file it wrote that a newer
// build no longer writes.
type Manifest struct {
	Files map[string]ManifestEntry `json:"files"`
}

func manifestPath(home string) string { return filepath.Join(StateDir(home), "manifest.json") }

// readManifest reads the manifest; a missing or corrupt one is empty.
func readManifest(home string) Manifest {
	m := Manifest{Files: map[string]ManifestEntry{}}
	data, err := os.ReadFile(manifestPath(home))
	if err != nil {
		return m
	}
	if json.Unmarshal(data, &m) != nil || m.Files == nil {
		return Manifest{Files: map[string]ManifestEntry{}}
	}
	return m
}

// saveManifest reads the manifest again and applies change to it before it
// writes it, so a change another process made since is kept. It writes
// nothing when change changes nothing.
func saveManifest(home string, change func(Manifest)) error {
	m := readManifest(home)
	before := maps.Clone(m.Files)
	change(m)
	if maps.EqualFunc(before, m.Files, sameEntry) {
		if _, err := os.Stat(manifestPath(home)); err == nil || len(m.Files) == 0 {
			return nil
		}
	}
	data, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	return fsx.Replace(manifestPath(home), append(data, '\n'), fsx.Options{DirMode: 0o700})
}

// Settings is the [install] table in ~/.looprail/config.toml.
type Settings struct {
	// AutoUpdate has any command that finds the install outdated update it
	// instead of saying so.
	AutoUpdate bool `json:"auto_update"`
	// Harnesses is the persisted harness/mode selection ("all" or
	// comma-separated <id> or <id>:<mode> entries).
	Harnesses string `json:"harnesses,omitempty"`
}

// SettingsPath is the file that holds the settings, ~/.looprail/config.toml.
func SettingsPath(home string) string { return userconfig.Path(home) }

// LoadSettings reads the [install] settings from ~/.looprail/config.toml
// (or an unmigrated legacy install/config.json); a missing or unreadable
// file is the default, auto-update off and all harnesses.
func LoadSettings(home string) Settings {
	f, err := userconfig.Load(home)
	if err != nil {
		return Settings{Harnesses: userconfig.DefaultInstallHarnesses}
	}
	return Settings{
		AutoUpdate: f.InstallAutoUpdate(),
		Harnesses:  f.InstallHarnesses(),
	}
}

// SaveSettings writes install.auto_update (and install.harnesses when
// non-empty) to ~/.looprail/config.toml.
func SaveSettings(home string, s Settings) error {
	_, err := userconfig.Update(home, func(e *userconfig.Editor) error {
		if err := e.Set(userconfig.KeyInstallAutoUpdate, s.AutoUpdate); err != nil {
			return err
		}
		if s.Harnesses != "" {
			if err := e.Set(userconfig.KeyInstallHarnesses, s.Harnesses); err != nil {
				return err
			}
		}
		return nil
	})
	return err
}

// SaveHarnesses validates and writes install.harnesses in
// ~/.looprail/config.toml without modifying other settings.
func SaveHarnesses(home, spec string) error {
	norm, err := userconfig.NormalizeInstallHarnesses(spec)
	if err != nil {
		return err
	}
	_, err = userconfig.Update(home, func(e *userconfig.Editor) error {
		return e.Set(userconfig.KeyInstallHarnesses, norm)
	})
	return err
}

// noticeEvery is how often the notice about one install is shown.
const noticeEvery = 24 * time.Hour

func noticePath(home string) string { return filepath.Join(StateDir(home), "notice.json") }

func readNotices(home string) map[string]time.Time {
	out := map[string]time.Time{}
	data, err := os.ReadFile(noticePath(home))
	if err == nil && json.Unmarshal(data, &out) != nil {
		return map[string]time.Time{}
	}
	return out
}

// NoticeDue says whether the notice keyed key was not shown in the last day.
func NoticeDue(home, key string, now time.Time) bool {
	shown, ok := readNotices(home)[key]
	return !ok || now.Sub(shown) < 0 || now.Sub(shown) >= noticeEvery
}

// MarkNotice records that the notice keyed key was shown at now, and drops
// the notices older than a day. It reports false when it could not, so a
// home it cannot write to never shows the notice on every command.
func MarkNotice(home, key string, now time.Time) bool {
	all := readNotices(home)
	for k, t := range all {
		if now.Sub(t) >= noticeEvery || now.Sub(t) < 0 {
			delete(all, k)
		}
	}
	all[key] = now.UTC()
	data, err := json.MarshalIndent(all, "", "  ")
	if err != nil {
		return false
	}
	return fsx.Replace(noticePath(home), append(data, '\n'), fsx.Options{DirMode: 0o700}) == nil
}
