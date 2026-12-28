package optools

import (
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/run/engine"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
)

// The operator's view of a script-gate says whether it accepted, and its
// view of a script step does not.
func TestTheViewOfAScriptGateSaysWhetherItAccepted(t *testing.T) {
	t.Parallel()
	v := viewStep(engine.StepState{Name: "g", Kind: spec.KindScriptGate, Status: engine.Passed, Accepted: true}, nil, time.Now())
	if v.Accepted == nil || !*v.Accepted {
		t.Errorf("the script-gate's accepted %v, want true", v.Accepted)
	}
	if v := viewStep(engine.StepState{Name: "s", Kind: spec.KindScript, Status: engine.Passed}, nil, time.Now()); v.Accepted != nil {
		t.Errorf("the script step's accepted %v, want none", *v.Accepted)
	}
}
