package progress

import (
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/model"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// The steps of the child of a looprail step that was skipped, by its when
// (LRP-0052), never run, so they show as skipped, not as waiting, and so
// do those of a child run while it is still to start.
func TestTheStepsOfASkippedLooprailStepAreSkipped(t *testing.T) {
	for _, status := range []string{model.Skipped, model.Pending} {
		run := model.New()
		run.Apply(&events.Design{Event: "design", Looprail: "caller", Steps: []events.DesignStep{
			{Step: "batch", Kind: spec.KindLooprail},
			{Step: "batch/record", Kind: spec.KindShell},
		}})
		run.Apply(&events.Run{Event: "run", State: events.RunRunning})
		run.Apply(&events.Step{Event: "step", Step: "batch", Status: status})
		want := map[string]string{model.Skipped: Skipped, model.Pending: Pending}[status]
		batch := New(run, NewWaits(*at(0)), *at(1), Options{}).Root.Nodes[0]
		if batch.St != want || batch.Frame == nil || len(batch.Frame.Nodes) != 1 {
			t.Fatalf("batch %s: %s with frame %+v", status, batch.St, batch.Frame)
		}
		if got := batch.Frame.Nodes[0].St; got != want {
			t.Errorf("batch %s: record shows %s, want %s", status, got, want)
		}
		wantModel := map[string]string{model.Skipped: model.Skipped, model.Pending: ""}[status]
		if got := run.Status("batch/record"); got != wantModel {
			t.Errorf("batch %s: the model's record is %q, want %q", status, got, wantModel)
		}
	}
}
