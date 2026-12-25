package specdoc

import (
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/lrp"
)

var tomlBlockRe = regexp.MustCompile("(?s)```toml\n(.*?)```")

var specVersionRe = regexp.MustCompile(`spec_version = "[0-9.]+"`)

// atCurrentSpec moves a file of an LRP, whose text never changes, to the spec
// this looprail reads.
func atCurrentSpec(text string) string {
	return specVersionRe.ReplaceAllString(text, `spec_version = "`+spec.Version+`"`)
}

// lrpFiles returns the TOML blocks of an LRP's examples, in order, each moved
// to the spec this looprail reads, its inline agents named.
func lrpFiles(t *testing.T, number int) []string {
	t.Helper()
	out := lrpBlocks(t, number)
	for i, text := range out {
		out[i] = withNamedAgents(text)
	}
	return out
}

var inlineAgentRe = regexp.MustCompile(`agent = \{ command = \["claude-agent-acp"\](?:, model = "([a-z]+)")? \}`)

// withNamedAgents gives each inline claude agent of a file a named agent with
// one llm row, as the migration guide to 1.0.0 says.
func withNamedAgents(text string) string {
	var tables string
	seen := map[string]bool{}
	text = inlineAgentRe.ReplaceAllStringFunc(text, func(m string) string {
		name, model := "claude", inlineAgentRe.FindStringSubmatch(m)[1]
		row := "provider = \"claude\"\n"
		if model != "" {
			name += "-" + model
			row += "model = \"" + model + "\"\n"
		}
		if !seen[name] {
			seen[name] = true
			tables += "\n[agents." + name + "]\nlifetime = \"step\"\n\n[[agents." + name + ".llm]]\n" + row
		}
		return "agent = { name = \"" + name + "\" }"
	})
	return text + tables
}

// lrpBlocks returns the TOML blocks of an LRP's examples, in order, each moved
// to the spec this looprail reads.
func lrpBlocks(t *testing.T, number int) []string {
	t.Helper()
	for _, p := range embeddedLRPs(t).Proposals() {
		if p.Number != number {
			continue
		}
		var out []string
		for _, m := range tomlBlockRe.FindAllStringSubmatch(p.Body, -1) {
			out = append(out, withSchemas(atCurrentSpec(m[1])))
		}
		return out
	}
	t.Fatalf("no %s", lrp.ID(number))
	return nil
}

// LRP-0024's two files load as written, and fail at load as its text says.
func TestLRP0024ExamplesLoad(t *testing.T) {
	files := lrpFiles(t, 24)
	if len(files) != 2 {
		t.Fatalf("LRP-0024 has %d TOML examples, want build.toml and release.toml", len(files))
	}
	build, release := files[0], files[1]
	withBuild := map[string]string{"build.toml": build}
	swap := func(text, from, to string) string {
		t.Helper()
		if !strings.Contains(text, from) {
			t.Fatalf("the example has no %q", from)
		}
		return strings.Replace(text, from, to, 1)
	}
	got, err := checkExamples([]example{
		{Name: "build", TOML: "\n" + build},
		{Name: "release", TOML: "\n" + release, Files: withBuild},
		{
			Name: "no output", TOML: "\n" + swap(release, "outputs.archive }}", "outputs.nope }}"), Files: withBuild,
			Rule: "no-such-output", Err: `step "child" has no output "nope"`,
		},
		{
			Name: "not a value", TOML: "\n" + swap(release, "== 'full'", "== 'slow'"), Files: withBuild,
			Rule: "when-enum-value", Err: `"slow" is not one of the values of steps.child.outputs.mode (fast, full)`,
		},
		{
			Name: "from no step", TOML: "\n" + swap(build, "{{ steps.build.outputs.path }}", "{{ steps.gone.outputs.path }}"),
			Rule: "no-such-step", Err: `no step is named "gone"`,
		},
		{
			Name: "from no output", TOML: "\n" + swap(build, "{{ steps.build.outputs.path }}", "{{ steps.build.outputs.nope }}"),
			Rule: "no-such-output", Err: `step "build" has no output "nope"`,
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 4 {
		t.Errorf("failures %v, want the four invalid examples", got)
	}
}

var markdownBlockRe = regexp.MustCompile("(?s)```markdown\n(.*?)```")

// LRP-0025's file loads as written, with the brief its text gives, and so
// does the spec's change example with the same [operator] table added.
func TestLRP0025ExamplesLoad(t *testing.T) {
	files := lrpFiles(t, 25)
	if len(files) != 1 {
		t.Fatalf("LRP-0025 has %d TOML examples, want the change example", len(files))
	}
	change := files[0]
	var body string
	for _, p := range embeddedLRPs(t).Proposals() {
		if p.Number == 25 {
			body = p.Body
		}
	}
	m := markdownBlockRe.FindStringSubmatch(body)
	if m == nil {
		t.Fatal("LRP-0025 has no briefs/operator.md")
	}
	briefs := map[string]string{"briefs/operator.md": m[1], "briefs/code.md": "Fix the issue.\n"}
	start, end := strings.Index(change, "[operator]"), strings.Index(change, "[[step.code]]")
	if start < 0 || end < start {
		t.Fatal("the LRP's example has no [operator] table before its steps")
	}
	operator := change[start:end]

	var spec example
	for _, e := range sectionExamples {
		if e.Name == "change" {
			spec = e
		}
	}
	if spec.TOML == "" {
		t.Fatal("no change example in sectionExamples")
	}
	specFiles := map[string]string{"briefs/operator.md": m[1]}
	for k, v := range spec.Files {
		specFiles[k] = v
	}
	withOperator := spec.TOML + "\n" + operator

	got, err := checkExamples([]example{
		{Name: "lrp change", TOML: "\n" + change, Files: briefs},
		{Name: "spec change", TOML: withOperator, Files: specFiles},
		{
			Name: "no brief", TOML: "\n" + change, Files: map[string]string{"briefs/code.md": "Fix the issue.\n"},
			Rule: "brief-read", Err: "operator.brief: open briefs/operator.md",
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 {
		t.Errorf("failures %v, want the one invalid example", got)
	}
}

// LRP-0029's two files load as written, and fail at load as its text says.
func TestLRP0029ExamplesLoad(t *testing.T) {
	files := lrpFiles(t, 29)
	if len(files) != 2 {
		t.Fatalf("LRP-0029 has %d TOML examples, want check-fix.toml and release.toml", len(files))
	}
	checkFix, release := files[0], files[1]
	brief := map[string]string{"fix.md": "Fix the open errors.\n"}
	withChild := map[string]string{"check-fix.toml": checkFix, "fix.md": "Fix the open errors.\n"}
	swap := func(text, from, to string) string {
		t.Helper()
		if !strings.Contains(text, from) {
			t.Fatalf("the example has no %q", from)
		}
		return strings.Replace(text, from, to, 1)
	}
	got, err := checkExamples([]example{
		{Name: "check-fix", TOML: "\n" + checkFix, Files: brief},
		{Name: "release", TOML: "\n" + release, Files: withChild},
		{
			Name: "no description", TOML: "\n" + swap(checkFix, "description = \"The check failures not yet fixed.\"\n", ""), Files: brief,
			Rule: "description-required", Err: "state.errors.description: is required",
		},
		{
			Name: "no such state", TOML: "\n" + swap(checkFix, "{{ state.passes }}", "{{ state.nope }}"), Files: brief,
			Rule: "no-such-state", Err: `{{ state.nope }}: no state is named "nope"`,
		},
		{
			Name: "enum with no default", TOML: "\n" + checkFix + "\n[state.mode]\ndescription = \"How hard to check.\"\nschema = { type = \"string\", enum = [\"fast\", \"full\"] }\n", Files: brief,
			Rule: "state-default-required", Err: "state.mode.default: is required",
		},
		{
			Name: "env sets the state", TOML: "\n" + swap(checkFix, "brief = \"fix.md\"\n", "brief = \"fix.md\"\nenv = { LOOPRAIL_STATE_UPDATES = \"x\" }\n"), Files: brief,
			Rule: "env-reserved", Err: "LOOPRAIL_STATE_UPDATES is reserved",
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 4 {
		t.Errorf("failures %v, want the four invalid examples", got)
	}
}

// LRP-0026's examples load under a [metadata] of this spec, with the steps they
// name added, and each bad step fails as its comment says.
func TestLRP0026ExamplesLoad(t *testing.T) {
	files := lrpFiles(t, 26)
	if len(files) != 3 {
		t.Fatalf("LRP-0026 has %d TOML examples, want the build, the call and the bad steps", len(files))
	}
	const top = "\n[metadata]\nspec_version = \"1.0.0\"\nname = \"x\"\n"
	const code = "\n[[step.code]]\nkind = \"shell\"\ndescription = \"Codes.\"\nrun = [\"true\"]\n\n[step.code.outputs]\nsummary = { description = \"What changed.\", schema = { type = \"string\" } }\n"
	bad := strings.Split(files[2], "\n[[step.")
	if len(bad) != 3 {
		t.Fatalf("the bad example has %d steps, want 3", len(bad))
	}
	const coder = "\n[agents.coder]\nlifetime = \"step\"\n\n[[agents.coder.llm]]\nprovider = \"claude\"\n"
	got, err := checkExamples([]example{
		{Name: "build", TOML: top + "\n" + files[0]},
		{Name: "notify", TOML: top + code + "\n" + files[1]},
		{Name: "bad timeout", TOML: top + "\n" + bad[0], Rule: "timeout", Err: `step.bad-timeout.timeout: "0s" is not a duration above zero`},
		{Name: "bad retries", TOML: top + "\n[[step." + bad[1] + coder, Files: map[string]string{"briefs/fix.md": "Fix the build.\n"}, Rule: "kind-has-no", Err: "step.bad-retries.retries: an agent step has no retries"},
		{Name: "bad delay", TOML: top + "\n[[step." + bad[2], Rule: "retry-delay-alone", Err: "step.bad-delay.retry_delay: there is no retry to pause before"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 3 {
		t.Errorf("failures %v, want the three invalid examples", got)
	}
}

// LRP-0032's examples load under a [metadata] of this spec, with the
// agents, steps and child looprail they name added, and each file its text
// says fails to load fails with the rule it breaks.
func TestLRP0032ExamplesLoad(t *testing.T) {
	files := lrpFiles(t, 32)
	if len(files) != 4 {
		t.Fatalf("LRP-0032 has %d TOML examples, want the parent, its checks step, the review and the lint", len(files))
	}
	parent, twoOutputs, review, lint := files[0], files[1], files[2], files[3]
	const top = "\n[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"x\"\n"
	const agents = "\n[agents.coder]\nlifetime = \"step\"\n\n[[agents.coder.llm]]\nprovider = \"claude\"\n"
	const reviewer = "\n[agents.reviewer]\nlifetime = \"step\"\n\n[[agents.reviewer.llm]]\nprovider = \"claude\"\n"
	const code = "\n[[step.code]]\nkind = \"agent\"\ndescription = \"Codes.\"\nagent = { name = \"coder\" }\nbrief = \"code.md\"\n"
	const list = "\n[[step.list]]\nkind = \"shell\"\ndescription = \"Lists the packages.\"\nrun = [\"true\"]\n\n[step.list.outputs]\npackages = {\n  description = \"The packages.\",\n  schema = {\n    type = \"array\",\n    items = { type = \"object\", required = [\"path\"], properties = { path = { type = \"string\" } } }\n  }\n}\n"
	const failed = "{ description = \"What failed.\", schema = { type = \"array\", items = { type = \"object\", required = [\"name\", \"report\"], properties = { name = { type = \"string\" }, report = { type = \"string\" } } } } }"
	child := "[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"checks\"\n\n[[step.run]]\nkind = \"shell\"\ndescription = \"Runs the checks.\"\nrun = [\"true\"]\n\n[step.run.outputs]\nfailures = " + failed + "\nchecks = " + failed + "\ntests = " + failed + "\n"
	for _, name := range []string{"failures", "checks", "tests"} {
		child += "\n[outputs." + name + "]\ndescription = \"What failed.\"\nfrom = \"{{ steps.run.outputs." + name + " }}\"\n"
	}
	withChild := map[string]string{"checks.toml": child, "code.md": "Fix the failures.\n", "review.md": "Review the change.\n"}
	stateDecl := parent[:strings.Index(parent, "[[step.code]]")]
	swap := func(text, from, to string) string {
		t.Helper()
		if !strings.Contains(text, from) {
			t.Fatalf("the example has no %q", from)
		}
		return strings.Replace(text, from, to, 1)
	}
	for _, tt := range []struct {
		name, text, rule, err string
	}{
		{name: "parent", text: top + parent + agents},
		{name: "two outputs", text: top + stateDecl + code + twoOutputs + agents},
		{name: "review", text: top + code + review + agents + reviewer},
		{name: "lint", text: top + list + lint},
		{name: "no such state", text: top + swap(parent, "set = { failures =", "set = { nope =") + agents, rule: "state-update-state", err: `no state is named "nope"; the looprail declares failures`},
		{name: "another step's output", text: top + swap(parent, "{{ outputs.failures }}", "{{ steps.checks.outputs.failures }}") + agents, rule: "state-update-value", err: "must be one reference to an output of this step"},
		{name: "text around it", text: top + swap(parent, `"{{ outputs.failures }}"`, `"found: {{ outputs.failures }}"`) + agents, rule: "state-update-value", err: "must be one reference to an output of this step"},
		{name: "a list into a string", text: top + list + swap(lint, "append = [\n    { problems = \"{{ outputs.errors }}\" },", "set = { direction = \"{{ outputs.errors }}\" },\n  append = ["), rule: "state-update-type", err: "outputs.errors is an array, and state direction is a string"},
		{name: "append to a string", text: top + list + swap(lint, `set = { direction = "{{ outputs.answer }}" }`, `append = [{ direction = "{{ outputs.answer }}" }]`), rule: "state-update-append", err: "state direction is a string, and only a list takes append"},
		{name: "append a table", text: top + list + swap(lint, `set = { direction = "{{ outputs.answer }}" }`, `append = { problems = "{{ outputs.errors }}" }`), rule: "toml-type", err: "is a table, but must be a list"},
		{name: "set with for_each", text: top + list + swap(lint, "append = [\n    { problems = \"{{ outputs.errors }}\" },", "set = { problems = \"{{ outputs.errors }}\" },\n  append = ["), rule: "state-update-for-each", err: "use append"},
		{name: "outputs in run", text: top + list + swap(lint, "./lint.sh {{ each.path }}", "echo {{ outputs.errors }}"), rule: "outputs-ref-place", err: "outputs may only be referenced in a step's state_update"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			_, err := example{Name: tt.name, TOML: tt.text, Files: withChild}.load()
			if tt.rule == "" {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.err) || !slices.Contains(brokenRules(err), tt.rule) {
				t.Errorf("err = %v (rules %v), want %q from %s", err, brokenRules(err), tt.err, tt.rule)
			}
		})
	}
}

// LRP-0030 and LRP-0035 deprecated what 1.0.0 removes, and their texts never
// change: the examples that used the deprecated form fail with the removal's
// error, and the ones that moved to the named agent and the ACP harness load.
func TestLRP0030And0035ExamplesFailAsTheyAreRemoved(t *testing.T) {
	const top = "\n[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"x\"\n"
	briefs := map[string]string{"briefs/code.md": "Fix it.\n", "briefs/hello.md": "Say hello.\n"}
	inline, named := lrpBlocks(t, 30), lrpBlocks(t, 35)
	if len(inline) != 2 || len(named) != 4 {
		t.Fatalf("LRP-0030 has %d TOML examples and LRP-0035 has %d, want 2 and 4", len(inline), len(named))
	}
	ggufRow := top + "\n[agents.local]\nlifetime = \"step\"\n\n" + named[3] + "\n[[step.hello]]\nkind = \"agent\"\ndescription = \"Says hello.\"\nagent = { name = \"local\" }\nbrief = \"briefs/hello.md\"\n"
	for _, tt := range []struct {
		name, text string
		rules      []string
		err        string
	}{
		{"an inline agent", top + inline[0], []string{"agent-field-removed"}, "step.code.agent.provider: provider is no longer a field; spec 1.0.0 removed inline agents (LRP-0031)"},
		{"the same step on a named agent", top + inline[1], nil, ""},
		{"a row on ollama with an endpoint", top + named[0], []string{"llm-field-removed", "llm-provider-removed"}, `agents.local.llm[0].provider: "ollama" is no longer a provider; spec 1.0.0 runs ACP harnesses only (LRP-0031)`},
		{"the same agent on pi", top + named[1], nil, ""},
		{"a harness of the file's own", top + named[2] + "\n[[step.hello]]\nkind = \"agent\"\ndescription = \"Says hello.\"\nagent = { name = \"local\" }\nbrief = \"briefs/hello.md\"\n", nil, ""},
		{"a .gguf row", ggufRow, []string{"llm-provider-removed"}, `"goinfer" is no longer a provider`},
	} {
		t.Run(tt.name, func(t *testing.T) {
			_, err := example{Name: tt.name, TOML: tt.text, Files: briefs}.load()
			if tt.rules == nil {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.err) {
				t.Fatalf("err = %v, want %q", err, tt.err)
			}
			if got := brokenRules(err); !slices.Equal(slices.Sorted(slices.Values(got)), tt.rules) {
				t.Errorf("rules %v, want %v", got, tt.rules)
			}
		})
	}
}

// LRP-0040's files load as written, with the steps, agent, brief and child
// looprail they name added, and each file its text says fails to load fails
// with the rule it breaks.
func TestLRP0040ExamplesLoad(t *testing.T) {
	var files []string
	for _, p := range embeddedLRPs(t).Proposals() {
		if p.Number == 40 {
			for _, m := range tomlBlockRe.FindAllStringSubmatch(p.Body, -1) {
				files = append(files, m[1])
			}
		}
	}
	if len(files) != 3 {
		t.Fatalf("LRP-0040 has %d TOML examples, want the tickets, the channel and the form", len(files))
	}
	tickets, channel, form := files[0], files[1], files[2]
	const top = "\n[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"x\"\n"
	const fetch = "\n[[step.fetch]]\nkind = \"shell\"\ndescription = \"Fetches the tickets.\"\nrun = [\"true\"]\n"
	const curator = "\n[agents.curator]\nlifetime = \"step\"\n\n[[agents.curator.llm]]\nprovider = \"claude\"\n"
	child := "[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"ticket\"\n\n[inputs.static]\n" +
		"number = { description = \"The ticket's number.\", schema = { type = \"integer\" } }\n" +
		"title = { description = \"The ticket's title.\", schema = { type = \"string\" } }\n\n" +
		"[[step.work]]\nkind = \"shell\"\ndescription = \"Works on the ticket.\"\nrun = [\"echo {{ inputs.number }} {{ inputs.title }}\"]\n"
	withChild := map[string]string{"looprails/ticket.toml": child, "briefs/curate.md": "Sort the tickets.\n"}
	swap := func(text, from, to string) string {
		t.Helper()
		if !strings.Contains(text, from) {
			t.Fatalf("the example has no %q", from)
		}
		return strings.Replace(text, from, to, 1)
	}
	const options = `options = ["stable", "beta", "internal"]`
	for _, tt := range []struct {
		name, text, rule, err string
	}{
		{name: "tickets", text: top + fetch + tickets + curator},
		{name: "channel", text: top + channel},
		{name: "form", text: top + form},
		{name: "choices beside input", text: top + swap(channel, "ask = ", "choices = [\"yes\", \"no\"]\nask = "), rule: "human-input", err: "choices or input, not both"},
		{name: "no kind", text: top + swap(channel, "kind = \"choice\",\n", ""), rule: "human-input", err: "step.channel.input.kind: is required"},
		{name: "not a kind", text: top + swap(channel, `kind = "choice"`, `kind = "multiple"`), rule: "human-input", err: `"multiple" is not a kind of input`},
		{name: "mixed options", text: top + swap(channel, options, `options = ["stable", { id = "beta" }]`), rule: "human-options-shape", err: "all strings or all objects"},
		{name: "an id twice", text: top + swap(channel, options, `options = ["beta", "beta"]`), rule: "human-option", err: `"beta", which is listed twice`},
		{name: "stop", text: top + swap(channel, options, `options = ["Stop", "go"]`), rule: "human-option", err: `"Stop", which ends the run`},
		{name: "no id", text: top + swap(channel, options, `options = [{ label = "Stable" }]`), rule: "human-option", err: "options[0]: has no id"},
		{name: "two selected", text: top + swap(channel, options, `options = [{ id = "a", selected = true }, { id = "b", selected = true }]`), rule: "human-option", err: "a choice has at most one option selected"},
		{name: "a choice's default", text: top + swap(channel, options, options+`, default = "beta"`), rule: "human-default", err: "a choice question takes no default"},
		{name: "not a value", text: top + swap(channel, "!= 'internal'", "== 'nightly'"), rule: "when-enum-value", err: `"nightly" is not one of the values of steps.channel.outputs.answer (stable, beta, internal)`},
		{name: "a field named answer", text: top + swap(form, "notify = { type", "answer = { type = \"string\" },\n      notify = { type"), rule: "human-form", err: "answer is an output every human step sets"},
		{name: "an object field", text: top + swap(form, `notify = { type = "boolean"`, `notify = { type = "object"`), rule: "human-form", err: `may not be "object": a form is flat`},
		{name: "a format", text: top + swap(form, `title = "Version",`, `title = "Version", format = "semver",`), rule: "human-form", err: `keyword "format" is outside the form subset`},
	} {
		t.Run(tt.name, func(t *testing.T) {
			_, err := example{Name: tt.name, TOML: tt.text, Files: withChild}.load()
			if tt.rule == "" {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.err) || !slices.Equal(brokenRules(err), []string{tt.rule}) {
				t.Errorf("err = %v (rules %v), want %q from %s alone", err, brokenRules(err), tt.err, tt.rule)
			}
		})
	}
}

// LRP-0041's and LRP-0042's files load as written, with the step they need
// and the step header of a snippet added, and each file their text says
// fails to load fails with the rule it breaks and names the field.
func TestLRP0041And0042ExamplesLoad(t *testing.T) {
	waits, files := lrpBlocks(t, 41), lrpBlocks(t, 42)
	if len(waits) != 1 || len(files) != 2 {
		t.Fatalf("LRP-0041 has %d TOML examples and LRP-0042 %d, want the device queue, and the queue and its path alone", len(waits), len(files))
	}
	const top = "\n[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"x\"\n"
	const build = "\n[[step.build]]\nkind = \"shell\"\ndescription = \"Builds the app.\"\nrun = [\"true\"]\n"
	const head = "\n[[step.devqueue]]\nkind = \"wait\"\ndescription = \"Waiting for the next batch device test\"\n"
	wait, queue, path := top+build+waits[0], top+files[0], top+head+files[1]
	swap := func(text, from, to string) string {
		t.Helper()
		if !strings.Contains(text, from) {
			t.Fatalf("the example has no %q", from)
		}
		return strings.Replace(text, from, to, 1)
	}
	const until = "until = {\n  file = \".looprail/device_result.json\",\n}\n"
	const outputs = "\n[step.devqueue.outputs]\nresult = { description = \"The result.\", schema = { type = \"string\" } }\n"
	for _, tt := range []struct {
		name, text, rule, err string
	}{
		{name: "the shared fields", text: wait},
		{name: "a file to remove", text: queue},
		{name: "the path alone", text: path},
		{name: "no until", text: swap(wait, until, ""), rule: "wait-until", err: "step.devqueue.until: is required"},
		{name: "an empty until", text: swap(wait, until, "until = {}\n"), rule: "wait-until", err: "step.devqueue.until: holds no condition"},
		{name: "two conditions", text: swap(wait, until, "until = { file = \"done\", signal = true }\n"), rule: "wait-until", err: "step.devqueue.until: holds 2 conditions; a wait has exactly one"},
		{name: "no condition", text: swap(wait, until, "until = { socket = \"/tmp/s\" }\n"), rule: "wait-until", err: `step.devqueue.until.socket: "socket" is not a condition`},
		{name: "a zero timeout", text: swap(wait, `timeout = "12h"`, `timeout = "0s"`), rule: "wait-timeout", err: `step.devqueue.timeout: "0s" is not a duration above zero`},
		{name: "a delay with no retries", text: swap(wait, `timeout = "12h"`, `retry_delay = "1m"`), rule: "wait-timeout", err: "step.devqueue.retry_delay: there is no retry to pause before"},
		{name: "a blank path", text: swap(path, until, "until = { file = \"\" }\n"), rule: "wait-until-file", err: "step.devqueue.until.file: is blank"},
		{name: "no path", text: swap(path, until, "until = { file = { delete_file = [\"on_success\"] } }\n"), rule: "wait-until-file", err: "step.devqueue.until.file.path: is required"},
		{name: "no such value", text: swap(queue, `delete_file = ["on_success"]`, `delete_file = ["on_fail"]`), rule: "wait-delete-file", err: `step.devqueue.until.file.delete_file[0]: "on_fail" is not on_wait_start, on_retry or on_success`},
		{name: "outputs", text: queue + outputs, rule: "wait-outputs", err: "step.devqueue.outputs: a wait on until.file sets no outputs"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			_, err := example{Name: tt.name, TOML: tt.text}.load()
			if tt.rule == "" {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.err) || !slices.Equal(brokenRules(err), []string{tt.rule}) {
				t.Errorf("err = %v (rules %v), want %q from %s alone", err, brokenRules(err), tt.err, tt.rule)
			}
		})
	}
}

// LRP-0045's files load as written, with the step they need and the step
// header of a snippet added, and each file its text says fails to load
// fails with the rule it breaks and names the field.
func TestLRP0045ExamplesLoad(t *testing.T) {
	blocks := lrpBlocks(t, 45)
	if len(blocks) != 2 {
		t.Fatalf("LRP-0045 has %d TOML examples, want the CI build and the health check", len(blocks))
	}
	const top = "\n[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"x\"\n"
	const push = "\n[[step.code]]\nkind = \"shell\"\ndescription = \"Codes.\"\nrun = [\"true\"]\n\n[[step.push]]\nkind = \"shell\"\ndescription = \"Pushes.\"\nneeds = [\"code\"]\nrun = [\"true\"]\n\n[step.push.outputs]\nbuild = { description = \"The build.\", schema = { type = \"string\" } }\n"
	const head = "\n[[step.health]]\nkind = \"wait\"\ndescription = \"The deploy to be up\"\n"
	ci, health := top+push+blocks[0], top+head+blocks[1]
	swap := func(text, from, to string) string {
		t.Helper()
		if !strings.Contains(text, from) {
			t.Fatalf("the example has no %q", from)
		}
		return strings.Replace(text, from, to, 1)
	}
	const done = "    done = {\n      status = [200],\n      json = \"state\",\n      in = [\"passed\"],\n    },\n"
	for _, tt := range []struct {
		name, text, rule, err string
	}{
		{name: "the CI build", text: ci},
		{name: "the health check", text: health},
		{name: "a string", text: top + head + "until = { api = \"https://example.com\" }\n", rule: "wait-until-api", err: "step.health.until.api: is a string, not a table"},
		{name: "poll on the step", text: top + head + "poll = \"30s\"\n" + blocks[1], rule: "unknown-field", err: "step.health.poll: unknown field"},
		{name: "an empty test", text: swap(ci, done, "    done = {},\n"), rule: "wait-api-test", err: "step.ci.until.api.done: sets neither status nor json"},
		{name: "json with no in", text: swap(ci, done, "    done = { json = \"state\" },\n"), rule: "wait-api-test-json", err: "step.ci.until.api.done.in: is required with json"},
		{name: "a status under 100", text: swap(ci, done, "    done = { status = [99] },\n"), rule: "wait-api-test-status", err: "step.ci.until.api.done.status[0]: is 99"},
		{name: "a poll under 1s", text: swap(ci, `poll = "30s"`, `poll = "500ms"`), rule: "wait-api-poll", err: `step.ci.until.api.poll: "500ms" is under 1s`},
		{name: "no unanswered", text: swap(health, `poll = "10s",`, `poll = "10s", max_unanswered = 0,`), rule: "wait-api-unanswered", err: "step.health.until.api.max_unanswered: is 0"},
		{name: "no wait_status", text: swap(health, "wait_status = [502, 503],", ""), rule: "wait-until-api", err: "step.health.until.api.wait_status: is required"},
		{name: "no fail_status", text: swap(health, "fail_status = [],", ""), rule: "wait-until-api", err: "step.health.until.api.fail_status: is required"},
		{name: "503 in both", text: swap(health, "fail_status = [],", "fail_status = [503],"), rule: "wait-api-status", err: "step.health.until.api.fail_status: names 503, which wait_status names too"},
		{name: "poll beside another condition", text: swap(health, "until = {\n", "until = {\n  poll = \"30s\",\n"), rule: "wait-until", err: `step.health.until.poll: "poll" is not a condition`},
	} {
		t.Run(tt.name, func(t *testing.T) {
			_, err := example{Name: tt.name, TOML: tt.text}.load()
			if tt.rule == "" {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.err) || !slices.Equal(brokenRules(err), []string{tt.rule}) {
				t.Errorf("err = %v (rules %v), want %q from %s alone", err, brokenRules(err), tt.err, tt.rule)
			}
		})
	}
}

// LRP-0043's file loads as written, with the steps it needs added, and the
// files its text says fail to load fail with wait-until-command, naming
// the field.
func TestLRP0043ExamplesLoad(t *testing.T) {
	blocks := lrpBlocks(t, 43)
	if len(blocks) != 1 {
		t.Fatalf("LRP-0043 has %d TOML examples, want CI on a pull request", len(blocks))
	}
	const top = "\n[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"x\"\n"
	const needs = "\n[[step.code]]\nkind = \"shell\"\ndescription = \"Makes the change.\"\nrun = [\"true\"]\n" +
		"\n[[step.push]]\nkind = \"shell\"\ndescription = \"Pushes it.\"\nneeds = [\"code\"]\nrun = [\"true\"]\n" +
		"\n[step.push.outputs]\npr = { description = \"The pull request.\", schema = { type = \"integer\" } }\n"
	ci := top + needs + blocks[0]
	const until = "until = {\n  command = [\"sh ci-wait.sh {{ steps.push.outputs.pr }}\"],\n}\n"
	if !strings.Contains(ci, until) {
		t.Fatalf("the example has no %q", until)
	}
	for _, tt := range []struct {
		name, text, err string
	}{
		{name: "CI on a pull request", text: ci},
		{name: "no command", text: strings.Replace(ci, until, "until = { command = [] }\n", 1), err: "step.ci.until.command: is empty"},
		{name: "a string alone", text: strings.Replace(ci, until, "until = { command = \"sh ci-wait.sh\" }\n", 1), err: "step.ci.until.command: is a string, not a list"},
		{name: "a blank entry", text: strings.Replace(ci, until, "until = { command = [\"true\", \"\"] }\n", 1), err: "step.ci.until.command[1]: is blank"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			_, err := example{Name: tt.name, TOML: tt.text}.load()
			if tt.err == "" {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.err) || !slices.Equal(brokenRules(err), []string{"wait-until-command"}) {
				t.Errorf("err = %v (rules %v), want %q from wait-until-command alone", err, brokenRules(err), tt.err)
			}
		})
	}
}

// LRP-0044's files load as written, with the steps the CI one needs, and
// each file its text says fails to load fails with the rule it breaks and
// names the field.
func TestLRP0044ExamplesLoad(t *testing.T) {
	blocks := lrpBlocks(t, 44)
	if len(blocks) != 2 {
		t.Fatalf("LRP-0044 has %d TOML examples, want the device queue and CI", len(blocks))
	}
	const top = "\n[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"x\"\n"
	const steps = "\n[[step.code]]\nkind = \"shell\"\ndescription = \"Changes the code.\"\nrun = [\"true\"]\n" +
		"\n[[step.push]]\nkind = \"shell\"\ndescription = \"Pushes the change.\"\nneeds = [\"code\"]\nrun = [\"true\"]\n"
	queue, ci := top+blocks[0], top+steps+blocks[1]
	const until = "until = {\n  signal = true,\n}\n"
	swap := func(text, from, to string) string {
		t.Helper()
		if !strings.Contains(text, from) {
			t.Fatalf("the example has no %q", from)
		}
		return strings.Replace(text, from, to, 1)
	}
	for _, tt := range []struct {
		name, text, rule, err string
	}{
		{name: "the device queue", text: queue},
		{name: "CI", text: ci},
		{name: "false", text: swap(queue, until, "until = { signal = false }\n"), rule: "wait-until-signal", err: "step.devqueue.until.signal: is false"},
		{name: "a string", text: swap(queue, until, "until = { signal = \"yes\" }\n"), rule: "wait-until-signal", err: "step.devqueue.until.signal: is a string, not true"},
		{name: "outputs", text: ci + "\n[step.ci.outputs]\nresult = { description = \"The result.\", schema = { type = \"string\" } }\n", rule: "wait-outputs", err: "step.ci.outputs: a wait on until.signal sets no outputs"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			_, err := example{Name: tt.name, TOML: tt.text}.load()
			if tt.rule == "" {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.err) || !slices.Equal(brokenRules(err), []string{tt.rule}) {
				t.Errorf("err = %v (rules %v), want %q from %s alone", err, brokenRules(err), tt.err, tt.rule)
			}
		})
	}
}

// LRP-0050's file loads as written, and so do its JSON step and its step
// pair put in place of its step, while the step that sets both fails.
func TestLRP0050ExamplesLoad(t *testing.T) {
	var files []string
	var jsonStep string
	for _, p := range embeddedLRPs(t).Proposals() {
		if p.Number != 50 {
			continue
		}
		// Its files declare their values as spec 1.0.0 does, so they are
		// read as written, moved only to the spec this looprail reads.
		for _, m := range tomlBlockRe.FindAllStringSubmatch(p.Body, -1) {
			files = append(files, atCurrentSpec(m[1]))
		}
		if m := regexp.MustCompile("(?s)```json\n(.*?)```").FindStringSubmatch(p.Body); m != nil {
			jsonStep = m[1]
		}
	}
	if len(files) != 3 || jsonStep == "" {
		t.Fatalf("LRP-0050 has %d TOML examples and JSON %q, want the file, the pair, the step that sets both and the JSON step", len(files), jsonStep)
	}
	file, pair, both := files[0], files[1], files[2]
	head, step, ok := strings.Cut(file, "[[step.code]]")
	if !ok {
		t.Fatal("the file has no step code")
	}
	_, outputs, _ := strings.Cut(step, "[step.code.outputs]")
	asJSON := `{
  "metadata": { "name": "Fix", "description": "Fixes one issue.", "spec_version": "` + spec.Version + `" },
  "inputs": { "static": { "issue": { "description": "The issue to fix.", "schema": { "type": "integer", "minimum": 1 } } } },
  "agents": { "coder": { "lifetime": "step", "llm": [{ "provider": "claude" }] } },
  "step": { "code": ` + jsonStep + ` }
}
`
	code := map[string]string{"briefs/code.md": "Fix issue {{ inputs.issue }}.\n"}
	got, err := checkExamples([]example{
		{Name: "file", TOML: "\n" + file},
		{Name: "json", TOML: "\n" + asJSON, JSON: true},
		{Name: "pair", TOML: "\n" + head + strings.TrimPrefix(pair, "\n"), Files: code},
		{
			Name: "both", TOML: "\n" + head + strings.TrimPrefix(both, "\n") + "\n[step.code.outputs]" + outputs, Files: code,
			Rule: "brief-source", Err: "step.code.brief_text: an agent step sets brief or brief_text, not both",
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 {
		t.Errorf("failures %v, want the step that sets both", got)
	}
}

// LRP-0049's two steps load: the planner and the looprail step that runs
// each ticket once the tickets it needs have passed, and the shell step
// whose fields have other names, after a for_each step that builds the
// packages.
func TestLRP0049ExamplesLoad(t *testing.T) {
	files := lrpBlocks(t, 49)
	if len(files) != 2 {
		t.Fatalf("LRP-0049 has %d TOML examples, want the planner and ticket steps, and publish", len(files))
	}
	head := "\n[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"x\"\n"
	planner := "\n[agents.planner]\nlifetime = \"step\"\n\n[[agents.planner.llm]]\nprovider = \"claude\"\n"
	// build is a for_each step, whose entries publish goes over.
	build := "\n[[step.list]]\nkind = \"shell\"\ndescription = \"Lists the packages.\"\nrun = [\"true\"]\n\n[step.list.outputs]\npackages = { description = \"The packages.\", schema = { type = \"array\" } }\n" +
		"\n[[step.build]]\nkind = \"shell\"\ndescription = \"Builds each package.\"\nneeds = [\"list\"]\nfor_each = \"{{ steps.list.outputs.packages }}\"\nrun = [\"true\"]\n"
	child := "[metadata]\nspec_version = \"1.0.0\"\nname = \"ticket\"\n\n[[step.a]]\nkind = \"shell\"\ndescription = \"Runs a.\"\nrun = [\"true\"]\n"
	got, err := checkExamples([]example{
		{Name: "tickets", TOML: head + files[0] + planner, Files: map[string]string{"briefs/plan.md": "Plan the tickets.\n", "looprails/ticket.toml": child}},
		{Name: "publish", TOML: head + build + files[1]},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 0 {
		t.Errorf("failures %v, want both to load", got)
	}
}

// LRP-0052's files load: the list of zero or one batch it replaces, the
// conditional call with the step that reads its report, and the JSON step
// that runs each approved ticket.
func TestLRP0052ExamplesLoad(t *testing.T) {
	files := lrpBlocks(t, 52)
	var jsonStep string
	for _, p := range embeddedLRPs(t).Proposals() {
		if m := regexp.MustCompile("(?s)```json\n(.*?)```").FindStringSubmatch(p.Body); p.Number == 52 && m != nil {
			jsonStep = m[1]
		}
	}
	if len(files) != 2 || jsonStep == "" {
		t.Fatalf("LRP-0052 has %d TOML examples and JSON %q, want the list, the call and the JSON step", len(files), jsonStep)
	}
	head := "\n[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"x\"\n" +
		"\n[inputs.static]\napproved = { description = \"Whether the batch is approved.\", schema = { type = \"boolean\" } }\ntickets = { description = \"The tickets.\", schema = { type = \"array\" } }\n"
	batch := map[string]string{"batch.toml": "[metadata]\nspec_version = \"1.0.0\"\nname = \"batch\"\n\n[inputs.static]\ntickets = { description = \"The tickets.\", schema = { type = \"array\" } }\n" +
		"\n[[step.run]]\nkind = \"shell\"\ndescription = \"Runs the tickets.\"\nrun = [\"echo report=done >> $LOOPRAIL_OUTPUTS\"]\n\n[step.run.outputs]\nreport = { description = \"The report.\", schema = { type = \"string\" } }\n" +
		"\n[outputs.report]\ndescription = \"The batch's report.\"\nfrom = \"{{ steps.run.outputs.report }}\"\n"}
	asJSON := `{
  "metadata": { "name": "x", "spec_version": "` + spec.Version + `" },
  "state": { "tickets": { "description": "The tickets.", "schema": { "type": "array", "items": { "type": "object", "required": ["issue", "approved"], "properties": { "issue": { "type": "integer" }, "approved": { "type": "boolean" } } } } } },
  "step": { "ticket": ` + jsonStep + ` }
}
`
	ticket := map[string]string{"ticket.toml": "[metadata]\nspec_version = \"1.0.0\"\nname = \"ticket\"\n\n[inputs.static]\nissue = { description = \"The issue.\", schema = { type = \"integer\" } }\n" +
		"\n[[step.a]]\nkind = \"shell\"\ndescription = \"Runs a.\"\nrun = [\"true\"]\n"}
	got, err := checkExamples([]example{
		{Name: "list", TOML: head + files[0], Files: batch},
		{Name: "call", TOML: head + files[1], Files: batch},
		{Name: "json", TOML: "\n" + asJSON, JSON: true, Files: ticket},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 0 {
		t.Errorf("failures %v, want every file to load", got)
	}
}

// LRP-0051's calls load: the direct call, the one-item loop it replaces and
// the call once per ticket in JSON, which receives each ticket's number.
func TestLRP0051ExamplesLoad(t *testing.T) {
	var files []string
	var jsonStep string
	for _, p := range embeddedLRPs(t).Proposals() {
		if p.Number != 51 {
			continue
		}
		for _, m := range tomlBlockRe.FindAllStringSubmatch(p.Body, -1) {
			files = append(files, m[1])
		}
		if m := regexp.MustCompile("(?s)```json\n(.*?)```").FindStringSubmatch(p.Body); m != nil {
			jsonStep = m[1]
		}
	}
	if len(files) != 2 || jsonStep == "" {
		t.Fatalf("LRP-0051 has %d TOML examples and JSON %q, want the call, the loop it replaces and the JSON step", len(files), jsonStep)
	}
	head := "\n[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"x\"\n\n[inputs.static]\nissue = { description = \"The issue.\", schema = { type = \"integer\" } }\n\n"
	planWaves := map[string]string{".agents/looprails/plan-waves.toml": "[metadata]\nspec_version = \"1.0.0\"\nname = \"plan-waves\"\n\n[inputs.static]\n" +
		"issue = { description = \"The issue.\", schema = { type = \"integer\" } }\n" +
		"parent = { description = \"The parent.\", schema = { type = \"integer\" }, default = 0 }\n" +
		"create_issue = { description = \"Files issues.\", schema = { type = \"boolean\" }, default = false }\n" +
		"\n[[step.a]]\nkind = \"shell\"\ndescription = \"Runs a.\"\nrun = [\"true\"]\n"}
	ticket := map[string]string{"ticket.toml": "[metadata]\nspec_version = \"1.0.0\"\nname = \"ticket\"\n\n[inputs.static]\n" +
		"issue = { description = \"The issue.\", schema = { type = \"integer\" } }\n" +
		"base = { description = \"The base.\", schema = { type = \"string\" }, default = \"main\" }\n" +
		"close = { description = \"Closes it.\", schema = { type = \"boolean\" }, default = true }\n" +
		"\n[[step.a]]\nkind = \"shell\"\ndescription = \"Runs a.\"\nrun = [\"true\"]\n"}
	asJSON := `{
  "metadata": { "name": "x", "spec_version": "` + spec.Version + `" },
  "inputs": { "static": { "base": { "description": "The base.", "schema": { "type": "string" } } } },
  "state": { "tickets": { "description": "The tickets.", "schema": { "type": "array", "items": { "type": "object", "properties": { "number": { "type": "integer" } } } } } },
  "step": { "land": ` + jsonStep + ` }
}
`
	got, err := checkExamples([]example{
		{Name: "call", TOML: head + files[0], Files: planWaves},
		{Name: "loop", TOML: head + files[1], Files: planWaves},
		{Name: "json", TOML: "\n" + asJSON, JSON: true, Files: ticket},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 0 {
		t.Errorf("failures %v, want none", got)
	}
}
