package python

import (
	"bytes"
	"context"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/cli"
)

// realCommands is what help --json describes, from the CLI's own flag
// tables.
func realCommands(t *testing.T) []cli.CommandDoc {
	t.Helper()
	doc, err := cli.HelpDocument(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	return doc.Commands
}

// Generation fails when run or runs resume gains a flag in neither list of
// optionsClasses, or an exposed flag's help entry stops fitting its shape,
// so the committed options.py also matches the CLI.
func TestTheCommittedOptionsMatchTheCLI(t *testing.T) {
	got, err := Options(realCommands(t))
	if err != nil {
		t.Fatal(err)
	}
	want, err := os.ReadFile("../../../../python/src/looprail/options.py")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("options.py differs from the CLI's flags:\n%s", firstDiff(got, want))
	}
}

// commandWith is the real command name with f changed by change.
func commandWith(t *testing.T, name string, change func(flags []cli.FlagDoc) []cli.FlagDoc) []cli.CommandDoc {
	t.Helper()
	commands := slices.Clone(realCommands(t))
	for i, c := range commands {
		if c.Name == name {
			commands[i].Flags = change(slices.Clone(c.Flags))
			return commands
		}
	}
	t.Fatalf("no command %q", name)
	return nil
}

func changeFlag(name string, change func(*cli.FlagDoc)) func([]cli.FlagDoc) []cli.FlagDoc {
	return func(flags []cli.FlagDoc) []cli.FlagDoc {
		for i := range flags {
			if flags[i].Name == name {
				change(&flags[i])
			}
		}
		return flags
	}
}

func TestOptionsFailOnAFlagTheTableDoesNotPlace(t *testing.T) {
	for _, c := range []struct {
		name    string
		command string
		change  func([]cli.FlagDoc) []cli.FlagDoc
		want    string
	}{
		{
			name:    "a new flag of run",
			command: "run",
			change: func(flags []cli.FlagDoc) []cli.FlagDoc {
				return append(flags, cli.FlagDoc{Name: "--shiny", Value: "bool"})
			},
			want: "options: run: --shiny in neither the exposed nor the client-owned flags",
		},
		{
			name:    "a new flag of runs resume",
			command: "runs resume",
			change: func(flags []cli.FlagDoc) []cli.FlagDoc {
				return append(flags, cli.FlagDoc{Name: "--shiny", Value: "string", ValueCount: 1})
			},
			want: "options: runs resume: --shiny in neither",
		},
		{
			name:    "a listed flag the command dropped",
			command: "runs resume",
			change: func(flags []cli.FlagDoc) []cli.FlagDoc {
				return slices.DeleteFunc(flags, func(f cli.FlagDoc) bool { return f.Name == "--project" })
			},
			want: "the table lists --project, which the command does not have",
		},
		{
			name:    "pairs that take one value",
			command: "run",
			change:  changeFlag("--set", func(f *cli.FlagDoc) { f.ValueCount = 1 }),
			want:    "--set, exposed as pairs, has value string, value_count 1",
		},
		{
			name:    "pairs that are not repeatable",
			command: "run",
			change:  changeFlag("--set", func(f *cli.FlagDoc) { f.Repeatable = false }),
			want:    "--set, exposed as pairs",
		},
		{
			name:    "a bool that takes a value",
			command: "run",
			change:  changeFlag("--fresh", func(f *cli.FlagDoc) { f.Value, f.ValueCount = "string", 1 }),
			want:    "--fresh, exposed as bool",
		},
		{
			name:    "a list that is not repeatable",
			command: "runs resume",
			change:  changeFlag("--redo", func(f *cli.FlagDoc) { f.Repeatable = false }),
			want:    "--redo, exposed as list",
		},
		{
			name:    "a deprecated exposed flag",
			command: "runs resume",
			change:  changeFlag("--project", func(f *cli.FlagDoc) { f.Deprecated = true }),
			want:    "--project, exposed as path, is deprecated",
		},
		{
			name:    "a flag that conflicts with one the client passes",
			command: "run",
			change:  changeFlag("--yes", func(f *cli.FlagDoc) { f.ConflictsWith = []string{"--std"} }),
			want:    "--yes conflicts with --std, which the client always passes",
		},
		{
			name:    "a flag that needs one the client never passes",
			command: "run",
			change:  changeFlag("--yes", func(f *cli.FlagDoc) { f.Requires = []string{"--web"} }),
			want:    "--yes requires --web, which the client never passes",
		},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, err := Options(commandWith(t, c.command, c.change))
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("Options = %v; want an error holding %q", err, c.want)
			}
		})
	}
}

// A changed help entry of an exposed flag changes options.py, so
// looprail-dev gen --check fails on it: its name, its description and its
// rules each reach the module.
func TestOptionsCarryEachExposedFlagsHelp(t *testing.T) {
	base, err := Options(realCommands(t))
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name   string
		change func(*cli.FlagDoc)
		want   string
	}{
		{"its description", func(f *cli.FlagDoc) { f.Description = "a new description" }, `"""a new description"""`},
		{"a rule", func(f *cli.FlagDoc) { f.ConflictsWith = append(f.ConflictsWith, "--unattended") }, `raise ValueError("fresh (--fresh) conflicts with unattended (--unattended)")`},
		{"a requirement", func(f *cli.FlagDoc) { f.Requires = []string{"--continue"} }, `if self.fresh and not self.continue_:`},
	} {
		t.Run(c.name, func(t *testing.T) {
			got, err := Options(commandWith(t, "run", changeFlag("--fresh", c.change)))
			if err != nil {
				t.Fatal(err)
			}
			if bytes.Equal(got, base) || !strings.Contains(string(got), c.want) {
				t.Fatalf("options.py lacks %q:\n%s", c.want, got)
			}
		})
	}
	renamed := commandWith(t, "run", changeFlag("--fresh", func(f *cli.FlagDoc) { f.Name = "--anew" }))
	if _, err := Options(renamed); err == nil || !strings.Contains(err.Error(), "--fresh, which the command does not have") {
		t.Fatalf("a renamed flag gives %v; want the table's stale entry named", err)
	}
}

// No field is a flag the client owns, and a rule on one is dropped: a
// requirement the client always meets, as --offer-migrate's --std, or a
// conflict with a flag it never passes, as --yes with --offer-migrate.
func TestOptionsHoldNoClientOwnedFlag(t *testing.T) {
	got, err := Options(realCommands(t))
	if err != nil {
		t.Fatal(err)
	}
	field := regexp.MustCompile(`(?m)^    (\w+): `)
	fields := map[string][]string{}
	for _, part := range strings.Split(string(got), "\nclass ")[1:] {
		name, _, _ := strings.Cut(part, "(")
		for _, m := range field.FindAllStringSubmatch(part, -1) {
			fields[name] = append(fields[name], m[1])
		}
	}
	for _, class := range optionsClasses {
		for _, owned := range class.owned {
			name := strings.ReplaceAll(strings.TrimPrefix(owned, "--"), "-", "_")
			if slices.Contains(fields[class.class], name) {
				t.Errorf("%s has a field for %s, which the client owns", class.class, owned)
			}
		}
	}
	if strings.Contains(string(got), "(--std)") || strings.Contains(string(got), "(--offer-migrate)") {
		t.Error("options.py holds a rule on a flag the client owns")
	}
	want := map[string][]string{
		"RunOptions":    {"set", "yes", "unattended", "fresh", "continue_", "force", "redo"},
		"ResumeOptions": {"unattended", "force", "redo", "project"},
	}
	for class, names := range want {
		for _, name := range names {
			if !slices.Contains(fields[class], name) {
				t.Errorf("%s has no field %s; it has %v", class, name, fields[class])
			}
		}
	}
}
