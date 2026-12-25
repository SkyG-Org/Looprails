package render

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// A looprail step with when (LRP-0052) shows its condition as any step's,
// beside the looprail it runs, from a TOML caller and a JSON one alike.
func TestPagesShowALooprailStepsCondition(t *testing.T) {
	callers := map[string]string{
		"caller.toml": "[metadata]\nspec_version = \"1.3.2\"\nname = \"caller\"\n\n[inputs.static]\napproved = { description = \"Whether to run it.\", schema = { type = \"boolean\" } }\n" +
			"\n[[step.batch]]\nkind = \"looprail\"\ndescription = \"Runs the approved batch.\"\nlooprail = \"batch.toml\"\nwhen = \"{{ inputs.approved }}\"\n",
		"caller.json": `{"metadata": {"spec_version": "1.3.2", "name": "caller"},
"inputs": {"static": {"approved": {"description": "Whether to run it.", "schema": {"type": "boolean"}}}},
"step": {"batch": {"kind": "looprail", "description": "Runs the approved batch.", "looprail": "batch.toml", "when": "{{ inputs.approved }}"}}}`,
	}
	for caller, text := range callers {
		t.Run(caller, func(t *testing.T) {
			dir := t.TempDir()
			for name, text := range map[string]string{
				"batch.toml": "[metadata]\nspec_version = \"1.0.0\"\nname = \"batch\"\n\n[[step.work]]\nkind = \"shell\"\ndescription = \"Works.\"\nrun = [\"true\"]\n",
				caller:       text,
			} {
				if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			f, err := spec.Load(filepath.Join(dir, caller))
			if err != nil {
				t.Fatal(err)
			}
			if err := f.LoadRuns(dir); err != nil {
				t.Fatal(err)
			}
			page, err := HTML(f)
			if err != nil {
				t.Fatal(err)
			}
			for _, want := range []string{`data-name="batch" data-kind="looprail"`, "runs batch, when", "{{ inputs.approved }}"} {
				if !strings.Contains(string(page), want) {
					t.Errorf("the page has no %s", want)
				}
			}
		})
	}
}
