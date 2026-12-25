package cli

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"testing"
)

// whenBatch is LRP-0052's child, batch: it records each call in calls, in
// the folder work, and hands back report = "done".
const whenBatch = `[metadata]
spec_version = "1.0.0"
name = "batch"
[[step.record]]
kind = "shell"
description = "Records the call."
run = ["echo call >> %s/calls; printf '{\"report\":\"done\"}' > \"$LOOPRAIL_OUTPUTS\""]
[step.record.outputs]
report = { description = "The report.", schema = { type = "string" } }
[outputs.report]
description = "The report."
from = "{{ steps.record.outputs.report }}"
`

// whenCaller runs batch only when it is approved, reads its status, and
// prints its report only when it passed.
const whenCaller = `[metadata]
spec_version = "1.3.2"
name = "caller"
[inputs.static]
approved = { description = "Whether to run the batch.", schema = { type = "boolean" } }
[[step.batch]]
kind = "looprail"
description = "Runs the approved batch."
looprail = "batch.toml"
when = "{{ inputs.approved }}"
[[step.status]]
kind = "shell"
description = "Reads the batch's status."
needs = ["batch"]
run = ["echo {{ steps.batch.status }}"]
[[step.show]]
kind = "shell"
description = "Prints the report of a batch that ran."
needs = ["batch"]
when = "{{ steps.batch.status == 'passed' }}"
run = ["echo {{ steps.batch.outputs.report }}"]
`

// A looprail step with when (LRP-0052) shows as a step of any kind with
// when does. Over --std, batch is skipped and no step of its child shows
// when it is not approved, and passes with its child's one step and its
// report when it is. runs status says the same, batch run no times when it
// was skipped and once when it passed.
func TestALooprailStepsConditionShowsOverStdAndInStatus(t *testing.T) {
	for _, c := range []struct {
		approved            bool
		batch, child, calls string
		runs                int
	}{
		{false, "skipped", "", "", 0},
		{true, "passed", "passed", "call\n", 1},
	} {
		t.Run(fmt.Sprint("approved ", c.approved), func(t *testing.T) {
			files, work := t.TempDir(), t.TempDir()
			if err := os.WriteFile(filepath.Join(files, "batch.toml"), fmt.Appendf(nil, whenBatch, work), 0o600); err != nil {
				t.Fatal(err)
			}
			caller := filepath.Join(files, "caller.toml")
			if err := os.WriteFile(caller, []byte(whenCaller), 0o600); err != nil {
				t.Fatal(err)
			}
			// A looprail step's file is found from where the run starts.
			t.Chdir(files)
			dir := filepath.Join(t.TempDir(), "run")
			s := start(t, nil, "run", "--std", "--dir", dir, caller, fmt.Sprintf(`{"approved": %v}`, c.approved))
			if code := s.exit(); code != 0 {
				t.Fatalf("exit %d\nstderr: %s", code, s.stderr)
			}
			steps := s.steps()
			if steps["batch"] != c.batch || steps["batch/record"] != c.child || steps["status"] != "passed" {
				t.Errorf("--std says the steps are %v, want batch %s and its record %q", steps, c.batch, c.child)
			}
			for _, ev := range s.seen {
				if ev["event"] == "step" && ev["step"] == "batch" && ev["status"] == c.batch {
					if outputs, _ := ev["outputs"].(map[string]any); c.approved != (outputs["report"] == "done") {
						t.Errorf("--std says batch %s with the outputs %v", c.batch, ev["outputs"])
					}
				}
			}
			if got, _ := os.ReadFile(filepath.Join(work, "calls")); string(got) != c.calls {
				t.Errorf("the child was called %q, want %q", got, c.calls)
			}

			var out, errOut bytes.Buffer
			if code := Run(context.Background(), []string{"status", "--dir", dir}, nil, &out, &errOut); code != 0 {
				t.Fatalf("status exit %d: %s", code, errOut.String())
			}
			row := regexp.MustCompile(`(?m)^batch +looprail +` + c.batch + ` +` + fmt.Sprint(c.runs) + ` `)
			if !row.MatchString(out.String()) {
				t.Errorf("status shows no batch %s run %d times:\n%s", c.batch, c.runs, out.String())
			}
		})
	}
}
