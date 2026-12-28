package userconfig

import (
	"fmt"
	"slices"
	"strings"
)

// The keys of install's settings.
const (
	KeyInstallAutoUpdate    = "install.auto_update"
	KeyInstallHarnesses     = "install.harnesses"
	DefaultInstallHarnesses = "all"
)

// InstallHarnessSpec is one harness ID and its valid integration modes, with
// the default mode first.
type InstallHarnessSpec struct {
	ID    string
	Modes []string
}

// InstallHarnessSpecs lists every harness ID install accepts and its modes,
// with each harness's default mode first.
var InstallHarnessSpecs = []InstallHarnessSpec{
	{ID: "claude", Modes: []string{"full", "mcp"}},
	{ID: "codex", Modes: []string{"mcp"}},
	{ID: "grok", Modes: []string{"mcp"}},
	{ID: "goose", Modes: []string{"mcp"}},
	{ID: "pi", Modes: []string{"full", "mcp"}},
	{ID: "opencode", Modes: []string{"mcp", "native", "embedded"}},
}

// ParseInstallHarnesses validates spec (either "all" or a comma-separated
// list of <id> or <id>:<mode> entries) and returns whether all detected
// harnesses are selected, or the per-harness mode map.
func ParseInstallHarnesses(spec string) (all bool, modes map[string]string, err error) {
	trimmed := strings.TrimSpace(spec)
	if trimmed == "" {
		return false, nil, fmt.Errorf("harness selection is empty; valid harnesses and modes: %s, or %s", validInstallHarnesses(), DefaultInstallHarnesses)
	}
	if trimmed == DefaultInstallHarnesses {
		return true, nil, nil
	}
	modes = map[string]string{}
	for raw := range strings.SplitSeq(trimmed, ",") {
		entry := strings.TrimSpace(raw)
		if entry == "" {
			return false, nil, fmt.Errorf("empty entry in %q; valid harnesses and modes: %s, or %s", spec, validInstallHarnesses(), DefaultInstallHarnesses)
		}
		if entry == DefaultInstallHarnesses {
			return false, nil, fmt.Errorf("%q cannot be combined with other harnesses; valid harnesses and modes: %s, or %s", DefaultInstallHarnesses, validInstallHarnesses(), DefaultInstallHarnesses)
		}
		id, mode, hasColon := strings.Cut(entry, ":")
		id = strings.TrimSpace(id)
		i := slices.IndexFunc(InstallHarnessSpecs, func(h InstallHarnessSpec) bool { return h.ID == id })
		if i < 0 {
			return false, nil, fmt.Errorf("unknown harness %q; valid harnesses and modes: %s, or %s", id, validInstallHarnesses(), DefaultInstallHarnesses)
		}
		h := InstallHarnessSpecs[i]
		if hasColon {
			mode = strings.TrimSpace(mode)
			if mode == "" || strings.Contains(mode, ":") {
				return false, nil, fmt.Errorf("invalid harness mode %q; use <id> or <id>:<mode> (valid harnesses and modes: %s)", entry, validInstallHarnesses())
			}
			if !slices.Contains(h.Modes, mode) {
				return false, nil, fmt.Errorf("unknown mode %q for harness %q; valid modes for %s: %s (all valid harnesses and modes: %s)", mode, id, id, strings.Join(h.Modes, ", "), validInstallHarnesses())
			}
		} else {
			mode = h.Modes[0]
		}
		if _, dup := modes[id]; dup {
			return false, nil, fmt.Errorf("duplicate harness %q in %q", id, spec)
		}
		modes[id] = mode
	}
	return false, modes, nil
}

// NormalizeInstallHarnesses validates spec and trims whitespace around its
// comma-separated entries while preserving each entry's form.
func NormalizeInstallHarnesses(spec string) (string, error) {
	all, _, err := ParseInstallHarnesses(spec)
	if err != nil {
		return "", err
	}
	if all {
		return DefaultInstallHarnesses, nil
	}
	var parts []string
	for raw := range strings.SplitSeq(strings.TrimSpace(spec), ",") {
		entry := strings.TrimSpace(raw)
		if id, mode, ok := strings.Cut(entry, ":"); ok {
			parts = append(parts, strings.TrimSpace(id)+":"+strings.TrimSpace(mode))
		} else {
			parts = append(parts, entry)
		}
	}
	return strings.Join(parts, ","), nil
}

func validInstallHarnesses() string {
	parts := make([]string, len(InstallHarnessSpecs))
	for i, h := range InstallHarnessSpecs {
		parts[i] = fmt.Sprintf("%s (%s)", h.ID, strings.Join(h.Modes, ", "))
	}
	return strings.Join(parts, ", ")
}

func checkInstallHarnesses(v any) error {
	_, _, err := ParseInstallHarnesses(v.(string))
	return err
}
