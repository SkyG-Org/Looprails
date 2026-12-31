package python

import (
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/SkyG-Org/Looprail/looprail/internal/cli"
)

// OptionsFile is the options module's path from the repo root.
const OptionsFile = "python/src/looprail/options.py"

// flagShape is the Python type an exposed flag takes in options.py, and the
// help entry it must have.
type flagShape string

const (
	// shapeBool is a flag that stands alone: a bool field.
	shapeBool flagShape = "bool"
	// shapeStr takes one value once: a str field, or None for unset.
	shapeStr flagShape = "str"
	// shapePath takes one path once: a Path field, or None for unset.
	shapePath flagShape = "path"
	// shapeList takes one value, and is repeatable: a list of str.
	shapeList flagShape = "list"
	// shapePairs takes two values, and is repeatable: a dict of str to
	// str, one flag per entry.
	shapePairs flagShape = "pairs"
)

type exposedFlag struct {
	name  string
	shape flagShape
}

// optionsClass is one class of options.py: the flags of one command that a
// Python caller sets, and those the client owns, which it either passes
// itself or never passes. A flag is exposed only by a decision to make it
// part of the package's API. Every flag of the command is in one of the two
// lists, so a new flag fails generation until it is put in one. The fields,
// and the flags to_args() gives, follow the order of exposed.
type optionsClass struct {
	command string
	class   string
	doc     string
	exposed []exposedFlag
	owned   []string
}

// clientPasses are the owned flags the client passes on every call. An
// exposed flag that requires one of them needs nothing more, and one that
// conflicts with one of them could never be used.
var clientPasses = []string{"--std", "--stop-with-parent"}

var optionsClasses = []optionsClass{
	{
		command: "run",
		class:   "RunOptions",
		doc:     "The flags of looprail run that a caller sets, one field per flag, for looprail.run(). The client passes --std and --stop-with-parent itself, so no field picks a mode. to_args() is the flags of the fields that are set.",
		exposed: []exposedFlag{
			{"--set", shapePairs},
			{"--yes", shapeBool},
			{"--unattended", shapeBool},
			{"--fresh", shapeBool},
			{"--continue", shapeBool},
			{"--force", shapeBool},
			{"--redo", shapeList},
		},
		// Beyond the modes, the client withholds what the ticket did not ask
		// to expose: --dir moves the run folder, --migrate rewrites the
		// caller's looprail files, and the limits, --set-file and the
		// notices each want their own decision before they become API.
		owned: []string{"--addr", "--detach", "--dir", "--kind-limit", "--limit", "--migrate", "--no-notify", "--no-open", "--notify", "--notify-command", "--offer-migrate", "--set-file", "--std", "--stop-with-parent", "--tui", "--web"},
	},
	{
		command: "runs resume",
		class:   "ResumeOptions",
		doc:     "The flags of looprail runs resume that a caller sets, one field per flag, for looprail.resume(). The client passes --std and --stop-with-parent itself, so no field picks a mode. to_args() is the flags of the fields that are set.",
		exposed: []exposedFlag{
			{"--unattended", shapeBool},
			{"--force", shapeBool},
			{"--redo", shapeList},
			{"--project", shapePath},
		},
		owned: []string{"--addr", "--detach", "--dir", "--json", "--no-open", "--std", "--stop-with-parent", "--tui", "--web"},
	},
}

// Options returns options.py from the commands help --json describes: a
// pydantic model of the exposed flags of each command of optionsClasses,
// with the flag's help as each field's description, the conflicts and
// requirements between exposed flags checked at construction, and
// to_args(). It fails on a flag of the command in neither list, a listed
// flag the command lacks, and an exposed flag whose help entry does not fit
// its shape.
func Options(commands []cli.CommandDoc) ([]byte, error) {
	var b strings.Builder
	b.WriteString(optionsPrelude)
	for _, class := range optionsClasses {
		i := slices.IndexFunc(commands, func(c cli.CommandDoc) bool { return c.Name == class.command })
		if i < 0 {
			return nil, fmt.Errorf("options: help --json has no command %q", class.command)
		}
		fields, rules, err := class.compile(commands[i])
		if err != nil {
			return nil, err
		}
		b.WriteString("\n\n")
		writeOptionsClass(&b, class, fields, rules)
	}
	return []byte(b.String()), nil
}

type optionField struct {
	flag  string
	shape flagShape
	py    string
	doc   string
}

// optionRule is one check across fields: field is set and either conflicts
// with other, or needs one of needs.
type optionRule struct {
	field    optionField
	conflict *optionField
	needs    []optionField
}

func (class optionsClass) compile(cmd cli.CommandDoc) ([]optionField, []optionRule, error) {
	where := "options: " + cmd.Name
	flags := map[string]cli.FlagDoc{}
	for _, f := range cmd.Flags {
		flags[f.Name] = f
	}
	exposed := map[string]flagShape{}
	for _, e := range class.exposed {
		exposed[e.name] = e.shape
	}
	for _, name := range class.owned {
		if _, ok := exposed[name]; ok {
			return nil, nil, fmt.Errorf("%s: %s is both exposed and owned by the client", where, name)
		}
	}
	listed := slices.Clone(class.owned)
	for _, e := range class.exposed {
		listed = append(listed, e.name)
	}
	for _, name := range listed {
		if _, ok := flags[name]; !ok {
			return nil, nil, fmt.Errorf("%s: the table lists %s, which the command does not have: drop it from optionsClasses", where, name)
		}
	}
	for _, name := range clientPasses {
		if !slices.Contains(class.owned, name) {
			return nil, nil, fmt.Errorf("%s: the client passes %s, which is not in its owned flags", where, name)
		}
	}
	var unlisted []string
	for _, f := range cmd.Flags {
		if _, ok := exposed[f.Name]; !ok && !slices.Contains(class.owned, f.Name) {
			unlisted = append(unlisted, f.Name)
		}
	}
	if len(unlisted) > 0 {
		return nil, nil, fmt.Errorf("%s: %s in neither the exposed nor the client-owned flags of optionsClasses: put each in one", where, strings.Join(unlisted, ", "))
	}
	var fields []optionField
	byFlag := map[string]optionField{}
	for _, e := range class.exposed {
		f, shape := flags[e.name], e.shape
		if err := fitsShape(f, shape); err != nil {
			return nil, nil, fmt.Errorf("%s: %s, exposed as %s, %w", where, f.Name, shape, err)
		}
		field := optionField{flag: f.Name, shape: shape, py: pyIdent(strings.ReplaceAll(strings.TrimPrefix(f.Name, "--"), "-", "_")), doc: f.Description}
		fields = append(fields, field)
		byFlag[f.Name] = field
	}
	var rules []optionRule
	// paired holds each conflict once, as help --json lists it on both
	// flags.
	paired := map[[2]string]bool{}
	for _, field := range fields {
		f := flags[field.flag]
		for _, other := range f.ConflictsWith {
			switch {
			case slices.Contains(clientPasses, other):
				return nil, nil, fmt.Errorf("%s: %s conflicts with %s, which the client always passes", where, f.Name, other)
			case exposed[other] == "":
			case !paired[[2]string{other, f.Name}]:
				paired[[2]string{f.Name, other}] = true
				o := byFlag[other]
				rules = append(rules, optionRule{field: field, conflict: &o})
			}
		}
		if len(f.Requires) == 0 || slices.ContainsFunc(f.Requires, func(r string) bool { return slices.Contains(clientPasses, r) }) {
			continue
		}
		var needs []optionField
		for _, r := range f.Requires {
			if exposed[r] != "" {
				needs = append(needs, byFlag[r])
			}
		}
		if len(needs) == 0 {
			return nil, nil, fmt.Errorf("%s: %s requires %s, which the client never passes", where, f.Name, strings.Join(f.Requires, " or "))
		}
		rules = append(rules, optionRule{field: field, needs: needs})
	}
	return fields, rules, nil
}

// fitsShape says why the help entry f does not fit shape, or nil.
func fitsShape(f cli.FlagDoc, shape flagShape) error {
	if f.Deprecated {
		return fmt.Errorf("is deprecated: own it instead")
	}
	if f.ValueOptional {
		return fmt.Errorf("takes its value only after =, which no shape has")
	}
	var value string
	var count int
	repeatable := false
	switch shape {
	case shapeBool:
		value, count = "bool", 0
	case shapeStr, shapePath:
		value, count = "string", 1
	case shapeList:
		value, count, repeatable = "string", 1, true
	case shapePairs:
		value, count, repeatable = "string", 2, true
	default:
		return fmt.Errorf("has no shape %q", shape)
	}
	if f.Value != value || f.ValueCount != count || f.Repeatable != repeatable {
		return fmt.Errorf("has value %s, value_count %d and repeatable %t, but the shape needs value %s, value_count %d and repeatable %t", f.Value, f.ValueCount, f.Repeatable, value, count, repeatable)
	}
	return nil
}

// pyType is the field's type and its default, the value that passes no
// flag.
func (f optionField) pyType() (typ, def string) {
	switch f.shape {
	case shapeBool:
		return "StrictBool", "False"
	case shapeStr:
		return "StrictStr | None", "None"
	case shapePath:
		return "Path | None", "None"
	case shapeList:
		return "list[StrictStr]", "[]"
	default:
		return "dict[StrictStr, StrictStr]", "{}"
	}
}

// isSet is the Python test that the field is set, so its flag goes.
func (f optionField) isSet() string {
	switch f.shape {
	case shapeStr, shapePath:
		return "self." + f.py + " is not None"
	default:
		return "self." + f.py
	}
}

func writeOptionsClass(b *strings.Builder, class optionsClass, fields []optionField, rules []optionRule) {
	fmt.Fprintf(b, "class %s(_Options):\n", class.class)
	writeDocstring(b, "    ", class.doc)
	for _, f := range fields {
		b.WriteString("\n")
		typ, def := f.pyType()
		// A flag named by a Python keyword, as --continue, is the field
		// continue_ with the flag's name as its alias.
		if name := strings.TrimPrefix(f.flag, "--"); pyKeywords[name] {
			def = "Field(default=" + def + ", alias=" + pyString(name) + ")"
		}
		b.WriteString("    " + f.py + ": " + typ + " = " + def + "\n")
		writeDocstring(b, "    ", f.doc)
	}
	if len(rules) > 0 {
		b.WriteString("\n    @model_validator(mode=\"after\")\n    def _check_rules(self) -> Self:\n")
		for _, r := range rules {
			var cond, msg string
			if r.conflict != nil {
				cond = r.field.isSet() + " and " + r.conflict.isSet()
				msg = fmt.Sprintf("%s (%s) conflicts with %s (%s)", r.field.py, r.field.flag, r.conflict.py, r.conflict.flag)
			} else {
				var tests, names []string
				for _, n := range r.needs {
					tests = append(tests, n.isSet())
					names = append(names, fmt.Sprintf("%s (%s)", n.py, n.flag))
				}
				need := strings.Join(tests, " or ")
				if len(tests) > 1 || strings.Contains(need, " ") {
					need = "(" + need + ")"
				}
				cond = r.field.isSet() + " and not " + need
				msg = fmt.Sprintf("%s (%s) needs %s", r.field.py, r.field.flag, strings.Join(names, " or "))
			}
			b.WriteString("        if " + cond + ":\n")
			raise := "            raise ValueError(" + pyString(msg) + ")"
			if utf8.RuneCountInString(raise) > lineLimit {
				raise = "            raise ValueError(\n                " + pyString(msg) + "\n            )"
			}
			b.WriteString(raise + "\n")
		}
		b.WriteString("        return self\n")
	}
	b.WriteString("\n    def to_args(self) -> list[str]:\n")
	writeDocstring(b, "        ", "The flags of the fields that are set, for looprail "+class.command+".")
	b.WriteString("        args: list[str] = []\n")
	for _, f := range fields {
		flag := pyString(f.flag)
		switch f.shape {
		case shapeBool:
			b.WriteString("        if self." + f.py + ":\n            args.append(" + flag + ")\n")
		case shapeStr:
			b.WriteString("        if self." + f.py + " is not None:\n            args += [" + flag + ", self." + f.py + "]\n")
		case shapePath:
			b.WriteString("        if self." + f.py + " is not None:\n            args += [" + flag + ", str(self." + f.py + ")]\n")
		case shapeList:
			b.WriteString("        for value in self." + f.py + ":\n            args += [" + flag + ", value]\n")
		case shapePairs:
			b.WriteString("        for key, value in self." + f.py + ".items():\n            args += [" + flag + ", key, value]\n")
		}
	}
	b.WriteString("        return args\n")
}

// optionsPrelude opens the module. It is already Ruff-clean: the emitter
// never formats options.py after writing it.
const optionsPrelude = `"""Generated by looprail-gen from the flags of looprail run and looprail runs
resume, as looprail help --json describes them, and the table of
looprail/internal/docgen/python/options.go. Do not edit.

RunOptions and ResumeOptions are the flags a caller sets for looprail.run()
and looprail.resume(). A field the command has no flag for fails at
construction, and so do flags the command takes only together or apart.
to_args() gives the flags of the fields that are set.
"""

from pathlib import Path
from typing import Self

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictStr, model_validator


class _Options(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        validate_by_alias=True,
        validate_by_name=True,
        serialize_by_alias=True,
        use_attribute_docstrings=True,
        validate_assignment=True,
    )
`
