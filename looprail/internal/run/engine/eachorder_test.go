package engine

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/tmpl"
)

// orderItem is an item of an ordered list: its id and the ids it needs.
func orderItem(id any, needs any) any {
	return map[string]any{"id": id, "needs": needs}
}

// fiveItems is LRP-0049's list: 101 and 102 need nothing, 103 needs 101,
// 104 needs 101 and 102, and 105 needs 103 and 104.
func fiveItems() []any {
	return []any{
		orderItem(int64(101), []any{}),
		orderItem(int64(102), []any{}),
		orderItem(int64(103), []any{int64(101)}),
		orderItem(int64(104), []any{int64(101), int64(102)}),
		orderItem(int64(105), []any{int64(103), int64(104)}),
	}
}

// orderStep is a step whose key is each.id and whose needs are each.needs.
func orderStep() *spec.Step {
	return &spec.Step{EachKeyRef: &tmpl.Ref{Parts: []string{"each", "id"}}, EachNeedsRef: &tmpl.Ref{Parts: []string{"each", "needs"}}}
}

func TestPlanItemsChecksTheList(t *testing.T) {
	none := []any{}
	for _, c := range []struct {
		name string
		list []any
		err  string
	}{
		{"a duplicate key", []any{orderItem(int64(101), none), orderItem(int64(102), none), orderItem(int64(103), none), orderItem(int64(101), none)}, "for_each: items 0 and 3 have the same key 101"},
		{"an unknown need", []any{orderItem(int64(101), []any{int64(999)})}, "for_each: item 0 (101) needs 999, which no item has"},
		{"a self need", []any{orderItem(int64(101), none), orderItem(int64(102), none), orderItem(int64(103), []any{int64(103)})}, "for_each: item 2 (103) needs itself"},
		{"a cycle of two", []any{orderItem(int64(101), []any{int64(102)}), orderItem(int64(102), []any{int64(101)})}, "for_each: items 0 (101) and 1 (102) need each other in a cycle"},
		{"a cycle of three", []any{orderItem(int64(101), []any{int64(103)}), orderItem(int64(102), []any{int64(101)}), orderItem(int64(103), []any{int64(102)}), orderItem(int64(104), none)}, "for_each: items 0 (101), 1 (102) and 2 (103) need each other in a cycle"},
		{"a null key", []any{orderItem(int64(101), none), orderItem(nil, none)}, "for_each: item 1 has no key: each.id is null"},
		{"needs that are no list", []any{orderItem(int64(101), none), orderItem(int64(102), "101")}, "for_each: item 1 (102): each.needs is a string, not a list of keys"},
		{"an integer is no string", []any{orderItem(int64(101), none), orderItem("102", []any{"101"})}, `for_each: item 1 ("102") needs "101", which no item has`},
		{"the five items", fiveItems(), ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, err := planItems(orderStep(), c.list)
			if got := fmt.Sprint(err); c.err == "" && err != nil || c.err != "" && got != c.err {
				t.Errorf("the check gave %v, want %q", err, c.err)
			}
		})
	}
}

func TestReadyItemsFollowTheirNeeds(t *testing.T) {
	p, err := planItems(orderStep(), fiveItems())
	if err != nil {
		t.Fatal(err)
	}
	status := slices.Repeat([]string{Pending}, 5)
	// Each step passes one item, as LRP-0049's example has them pass, and
	// lists the items that start then.
	for _, step := range []struct {
		passes int
		starts []int
	}{{-1, []int{0, 1}}, {0, []int{2}}, {1, []int{3}}, {2, nil}, {3, []int{4}}, {4, nil}} {
		if step.passes >= 0 {
			status[step.passes] = Passed
		}
		got := p.ready(status)
		if !slices.Equal(got, step.starts) {
			t.Fatalf("after item %d passed, %v start, want %v", step.passes, got, step.starts)
		}
		for _, i := range got {
			status[i] = Running
		}
	}
}

// orderedFile is a looprail whose step plan lists the items, work, of kind
// shell or looprail, runs one unit per item, with body after its own
// fields, and after needs work. rest adds steps. plain leaves each_key and
// each_needs out.
func orderedFile(t *testing.T, kind, body, rest string, plain bool) *spec.File {
	t.Helper()
	pair := "each_key = \"{{ each.id }}\"\neach_needs = \"{{ each.needs }}\"\n"
	if plain {
		pair = ""
	}
	each := "needs = [\"plan\"]\nfor_each = \"{{ steps.plan.outputs.items }}\"\n" + pair + body
	work := shell("work", each+"\n[step.work.outputs]\ndone = { description = \"What it did.\", schema = { type = \"string\" } }\nfound = "+fileList)
	if kind == spec.KindLooprail {
		work = "\n[[step.work]]\nkind = \"looprail\"\ndescription = \"Runs the child.\"\nlooprail = \"child.toml\"\n" + each + "\n"
	}
	text := "[metadata]\nspec_version = \"" + spec.Version + "\"\nname = \"t\"\n" + stateDecls +
		shell("plan", "[step.plan.outputs]\nitems = { description = \"The items.\", schema = { type = \"array\", items = { type = \"object\", required = [\"id\", \"needs\"], properties = { id = { type = \"integer\" }, needs = { type = \"array\", items = { type = \"integer\" } } } } } }") +
		work + shell("after", "needs = [\"work\"]") + rest
	f, err := spec.Parse([]byte(text), spec.Source{Dir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	return f
}

// orderedRun runs an orderedFile and keeps what its items did.
type orderedRun struct {
	t      *testing.T
	f      *spec.File
	list   []any
	limits map[string]int
	// held are the items that wait to end until the test releases them.
	held map[int64]chan struct{}
	// item ends item id's call, or nil to pass with its outputs.
	item    func(ctx context.Context, id int64, call int) *Result
	answers []string
	resume  *Checkpoint
	ctx     context.Context
	starts  chan int64
	// onEvent sees each event as the run sends it.
	onEvent func(Event)

	mu     sync.Mutex
	log    []string
	calls  map[int64]int
	loops  map[int][]int64
	events []Event
	states []StepState
	saved  *saves
	seen   *stateSeen
}

func newOrderedRun(t *testing.T, f *spec.File) *orderedRun {
	return &orderedRun{t: t, f: f, list: fiveItems(), held: map[int64]chan struct{}{}, ctx: context.Background(),
		starts: make(chan int64, 64), calls: map[int64]int{}, loops: map[int][]int64{}, saved: &saves{}, seen: &stateSeen{}}
}

func (o *orderedRun) hold(ids ...int64) {
	for _, id := range ids {
		o.held[id] = make(chan struct{})
	}
}

func (o *orderedRun) Changed(ev Event, st []StepState) {
	o.mu.Lock()
	o.events, o.states = append(o.events, ev), st
	o.mu.Unlock()
	o.seen.Changed(ev, st)
	if o.onEvent != nil {
		o.onEvent(ev)
	}
}

func (o *orderedRun) StateChanged(st map[string]any, by *StateChange) { o.seen.StateChanged(st, by) }

func (o *orderedRun) note(s string) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.log = append(o.log, s)
}

func (o *orderedRun) runner() *fake {
	fk := newFake()
	fk.fn["plan"] = func(context.Context, *Task, int) Result {
		return Result{Outputs: map[string]any{"items": o.list}}
	}
	fk.fn["after"] = func(context.Context, *Task, int) Result {
		o.note("start after")
		return Result{}
	}
	fk.fn["work"] = func(ctx context.Context, task *Task, _ int) Result {
		id := task.Item.(map[string]any)["id"].(int64)
		o.mu.Lock()
		o.calls[id]++
		call := o.calls[id]
		o.log = append(o.log, fmt.Sprint("start ", id))
		o.loops[task.Loop] = append(o.loops[task.Loop], id)
		held := o.held[id]
		o.mu.Unlock()
		o.starts <- id
		if held != nil {
			select {
			case <-held:
			case <-ctx.Done():
				return Result{Err: ctx.Err()}
			}
		}
		res := Result{Outputs: map[string]any{"done": fmt.Sprint(id)}}
		if o.item != nil {
			if r := o.item(ctx, id, call); r != nil {
				res = *r
			}
		}
		o.note(fmt.Sprint("end ", id))
		return res
	}
	return fk
}

// run runs the looprail while drive, when not nil, steers it, and returns
// the exit code.
func (o *orderedRun) run(drive func()) int {
	answers := slices.Clone(o.answers)
	ask := askFunc(func(context.Context, Question) (string, error) {
		if len(answers) == 0 {
			return ActionStop, nil
		}
		a := answers[0]
		answers = answers[1:]
		return a, nil
	})
	fk := o.runner()
	e := &Engine{
		File: o.f, Inputs: map[string]any{}, Runners: map[string]Runner{spec.KindShell: fk, spec.KindLooprail: fk}, Limits: o.limits,
		Observer: o, RunDir: o.t.TempDir(), Resume: o.resume, Checkpoints: o.saved, Attention: ask, Output: &strings.Builder{},
	}
	done := make(chan int, 1)
	go func() { done <- e.Run(o.ctx) }()
	if drive != nil {
		drive()
	}
	select {
	case code := <-done:
		return code
	case <-time.After(20 * time.Second):
		o.t.Fatal("the run did not end")
		return -1
	}
}

// next is the id of the next item to start.
func (o *orderedRun) next() int64 {
	o.t.Helper()
	select {
	case id := <-o.starts:
		return id
	case <-time.After(10 * time.Second):
		o.t.Fatal("no item started")
		return 0
	}
}

// at is where s is in the log, or -1.
func (o *orderedRun) at(s string) int {
	o.mu.Lock()
	defer o.mu.Unlock()
	return slices.Index(o.log, s)
}

func (o *orderedRun) step(name string) StepState {
	o.mu.Lock()
	defer o.mu.Unlock()
	for _, s := range o.states {
		if s.Name == name {
			return s
		}
	}
	o.t.Fatalf("no state for %s", name)
	return StepState{}
}

// itemEvents are the statuses of the events of item i of work.
func (o *orderedRun) itemEvents(i int) []string {
	o.mu.Lock()
	defer o.mu.Unlock()
	var out []string
	for _, ev := range o.events {
		if ev.Step == "work" && ev.Item != nil && *ev.Item == i {
			out = append(out, ev.Status)
		}
	}
	return out
}

// failFirst fails item 101 on its first call.
func failFirst(_ context.Context, id int64, call int) *Result {
	if id == 101 && call == 1 {
		return &Result{Err: errors.New("exit status 1")}
	}
	return nil
}

const failedWork = "item 0 (101): exit status 1; did not run: items 2 (103), 3 (104) and 4 (105)"

func TestOrderedItemsRun(t *testing.T) {
	for _, c := range []struct {
		name       string
		body, rest string
		plain      bool
		setup      func(o *orderedRun)
		drive      func(o *orderedRun)
		code       int
		check      func(t *testing.T, o *orderedRun)
	}{{
		name:  "items start as their needs pass",
		setup: func(o *orderedRun) { o.hold(101, 102, 103, 104, 105) },
		drive: func(o *orderedRun) {
			if got := []int64{o.next(), o.next()}; !slices.Contains(got, 101) || !slices.Contains(got, 102) {
				o.t.Errorf("%v started first, want 101 and 102", got)
			}
			close(o.held[101])
			if got := o.next(); got != 103 {
				o.t.Errorf("%d started as 101 passed, want 103", got)
			}
			close(o.held[102])
			if got := o.next(); got != 104 {
				o.t.Errorf("%d started as 102 passed, want 104", got)
			}
			close(o.held[103])
			close(o.held[104])
			if got := o.next(); got != 105 {
				o.t.Errorf("%d started last, want 105", got)
			}
			close(o.held[105])
		},
		check: func(t *testing.T, o *orderedRun) {
			if o.at("start 103") > o.at("end 102") {
				t.Errorf("103 started after 102 ended: %v", o.log)
			}
			if s := o.at("start 105"); s < o.at("end 103") || s < o.at("end 104") {
				t.Errorf("105 started before 103 and 104 ended: %v", o.log)
			}
			for _, id := range []int{101, 102, 103, 104, 105} {
				if o.at("start after") < o.at(fmt.Sprint("end ", id)) {
					t.Errorf("after started before item %d ended: %v", id, o.log)
				}
			}
		},
	}, {
		name: "a list that fails its check runs no item",
		setup: func(o *orderedRun) {
			o.list = []any{orderItem(int64(101), []any{int64(102)}), orderItem(int64(102), []any{int64(101)})}
		},
		code: 1,
		check: func(t *testing.T, o *orderedRun) {
			if s := o.step("work"); s.Status != Failed || !strings.HasSuffix(s.Error, "for_each: items 0 (101) and 1 (102) need each other in a cycle") || len(o.calls) != 0 {
				t.Errorf("work %s with %q after %v units, want it failed by its check with none run", s.Status, s.Error, o.calls)
			}
		},
	}, {
		name: "an item whose when is false is skipped and counts as done",
		body: "when = \"{{ each.id != 101 }}\"\n",
		check: func(t *testing.T, o *orderedRun) {
			if items := o.step("work").Items; items[0].Status != Skipped || o.calls[101] != 0 || o.calls[103] != 1 || o.calls[104] != 1 || o.calls[105] != 1 {
				t.Errorf("items %+v after %v units, want 101 skipped and every other run", items, o.calls)
			}
		},
	}, {
		name:  "one slot runs the items in order",
		setup: func(o *orderedRun) { o.limits = map[string]int{"shell": 1} },
		check: func(t *testing.T, o *orderedRun) {
			var order []string
			for _, l := range o.log {
				if strings.HasPrefix(l, "start 1") {
					order = append(order, l)
				}
			}
			if want := []string{"start 101", "start 102", "start 103", "start 104", "start 105"}; !slices.Equal(order, want) {
				t.Errorf("the items started %v, want %v", order, want)
			}
		},
	}, {
		name: "an item that stops the step stops the item that waits for its slot",
		code: 1,
		setup: func(o *orderedRun) {
			o.limits = map[string]int{"shell": 1}
			o.item = func(_ context.Context, id int64, _ int) *Result {
				if id == 101 {
					return &Result{Err: errors.New("stopped"), Stop: true}
				}
				return nil
			}
		},
		check: func(t *testing.T, o *orderedRun) {
			if s := o.step("work"); s.Status != Failed || o.calls[102] != 0 {
				t.Errorf("work %s with %q after %v units, want it failed with 102 not run", s.Status, s.Error, o.calls)
			}
		},
	}, {
		name: "an item that waits holds no slot",
		rest: shell("other", "needs = [\"plan\"]"),
		setup: func(o *orderedRun) {
			o.limits = map[string]int{"shell": 2}
			other := make(chan struct{})
			o.onEvent = func(ev Event) {
				if ev.Step == "other" && ev.Item == nil && ev.Status == Passed {
					close(other)
				}
			}
			o.item = func(_ context.Context, id int64, _ int) *Result {
				if id != 101 {
					return nil
				}
				select {
				case <-other:
					return nil
				case <-time.After(5 * time.Second):
					return &Result{Err: errors.New("other never ran while 103, 104 and 105 waited")}
				}
			}
		},
		check: func(t *testing.T, o *orderedRun) {
			if s := o.step("work"); s.Status != Passed {
				t.Errorf("work %s: %s", s.Status, s.Error)
			}
		},
	}, {
		name: "a failed item stops only the items that need it",
		code: 1,
		setup: func(o *orderedRun) {
			failed := make(chan struct{})
			o.onEvent = func(ev Event) {
				if ev.Step == "work" && ev.Item != nil && *ev.Item == 0 && ev.Status == Failed {
					close(failed)
				}
			}
			o.item = func(ctx context.Context, id int64, call int) *Result {
				switch id {
				case 101:
					return failFirst(ctx, id, call)
				case 102:
					<-failed
					if ctx.Err() != nil {
						return &Result{Err: fmt.Errorf("102 was stopped: %w", ctx.Err())}
					}
				}
				return nil
			}
		},
		check: func(t *testing.T, o *orderedRun) {
			s := o.step("work")
			if s.Status != Failed || !strings.HasSuffix(s.Error, failedWork) {
				t.Errorf("work %s with %q, want failed with %q", s.Status, s.Error, failedWork)
			}
			if o.calls[102] != 1 || o.at("end 102") < 0 || o.calls[103]+o.calls[104]+o.calls[105] != 0 {
				t.Errorf("the items ran %v, want 102 to its end and none that needs 101", o.calls)
			}
			want := []any{
				orderItem(int64(101), []any{}),
				map[string]any{"id": int64(102), "needs": []any{}, "done": "102"},
				orderItem(int64(103), []any{int64(101)}),
				orderItem(int64(104), []any{int64(101), int64(102)}),
				orderItem(int64(105), []any{int64(103), int64(104)}),
			}
			if !reflect.DeepEqual(s.Entries, want) {
				t.Errorf("entries %v, want %v", s.Entries, want)
			}
			count := map[string]int{}
			for _, it := range s.Items {
				count[it.Status]++
				if strings.Contains(it.Error, "context canceled") {
					t.Errorf("item %d was stopped: %s", it.Index, it.Error)
				}
			}
			if want := map[string]int{Pending: 3, Passed: 1, Failed: 1}; !reflect.DeepEqual(count, want) {
				t.Errorf("items %+v, want 3 pending, 1 passed and 1 failed", s.Items)
			}
			for i := range 5 {
				evs := o.itemEvents(i)
				for _, st := range evs {
					if !slices.Contains(spec.Statuses, st) {
						t.Errorf("item %d has the status %q", i, st)
					}
				}
				if i >= 2 && (!slices.Contains(evs, Pending) || slices.Contains(evs, Failed)) {
					t.Errorf("item %d went %v, want pending and never failed", i, evs)
				}
			}
		},
	}, {
		name:  "a retry runs only the items that did not pass",
		setup: func(o *orderedRun) { o.item, o.answers = failFirst, []string{ActionRetry} },
		check: func(t *testing.T, o *orderedRun) {
			if want := map[int64]int{101: 2, 102: 1, 103: 1, 104: 1, 105: 1}; !reflect.DeepEqual(o.calls, want) {
				t.Errorf("the items ran %v, want %v", o.calls, want)
			}
			// The retry runs 101 first: 103, 104 and 105 need it.
			retried := -1
			for i, l := range o.log {
				if l == "end 101" {
					retried = i
				}
			}
			for _, id := range []int64{103, 104, 105} {
				if s := o.at(fmt.Sprint("start ", id)); s < retried {
					t.Errorf("%d started before the retry of 101 ended: %v", id, o.log)
				}
			}
			s := o.step("work")
			if done := s.Entries[1].(map[string]any)["done"]; s.Status != Passed || done != "102" {
				t.Errorf("work %s, 102's entry done %v, want passed with 102's outputs kept", s.Status, done)
			}
		},
	}, {
		name:  "a skip skips the step",
		rest:  shell("later", "needs = [\"work\"]\nwhen = \"{{ steps.work.status == 'skipped' }}\""),
		setup: func(o *orderedRun) { o.item, o.answers = failFirst, []string{ActionSkip} },
		check: func(t *testing.T, o *orderedRun) {
			s := o.step("work")
			if s.Status != Skipped || s.Error != failedWork || len(s.Entries) != 5 {
				t.Errorf("work %s with %q and %d entries, want skipped keeping its error and entries", s.Status, s.Error, len(s.Entries))
			}
			if later := o.step("later"); later.Status != Passed {
				t.Errorf("later %s, want it run as work reads skipped", later.Status)
			}
		},
	}, {
		name:  "a skip passes a step without the fields",
		plain: true,
		setup: func(o *orderedRun) { o.item, o.answers = failFirst, []string{ActionSkip} },
		check: func(t *testing.T, o *orderedRun) {
			if s := o.step("work"); s.Status != Passed {
				t.Errorf("work %s, want passed", s.Status)
			}
		},
	}, {
		name:  "on_fail runs every item in the new loop",
		body:  "on_fail = \"plan\"\nmax_loops = 1\n",
		setup: func(o *orderedRun) { o.item = failFirst },
		check: func(t *testing.T, o *orderedRun) {
			got := slices.Sorted(slices.Values(o.loops[2]))
			if want := []int64{101, 102, 103, 104, 105}; !slices.Equal(got, want) {
				t.Errorf("loop 2 ran %v, want %v", got, want)
			}
		},
	}} {
		t.Run(c.name, func(t *testing.T) {
			o := newOrderedRun(t, orderedFile(t, spec.KindShell, c.body, c.rest, c.plain))
			if c.setup != nil {
				c.setup(o)
			}
			var drive func()
			if c.drive != nil {
				drive = func() { c.drive(o) }
			}
			if code := o.run(drive); code != c.code {
				t.Fatalf("exit %d, want %d: %+v", code, c.code, o.step("work"))
			}
			c.check(t, o)
		})
	}
}

// A looprail step's when (LRP-0052) skips its ordered items as any step's
// does: a skipped item counts as done, a step with every item skipped is
// skipped, and a false when hides no broken list.
func TestALooprailStepsWhenSkipsOrderedItems(t *testing.T) {
	none := []any{}
	allFalse := "when = \"{{ each.id == 0 }}\"\n"
	for _, c := range []struct {
		name, body string
		list       []any
		code       int
		check      func(t *testing.T, o *orderedRun)
	}{{
		name: "a skipped item lets the items that need it run",
		body: "when = \"{{ each.id != 101 }}\"\n",
		check: func(t *testing.T, o *orderedRun) {
			s := o.step("work")
			if s.Status != Passed || s.Items[0].Status != Skipped || !reflect.DeepEqual(o.calls, map[int64]int{102: 1, 103: 1, 104: 1, 105: 1}) {
				t.Errorf("work %s, items %+v after %v units, want 101 skipped and every other run", s.Status, s.Items, o.calls)
			}
			if _, ok := s.Entries[0].(map[string]any)["done"]; ok {
				t.Errorf("the skipped item's entry %v has an output", s.Entries[0])
			}
		},
	}, {
		name: "every item skipped skips the step",
		body: allFalse,
		check: func(t *testing.T, o *orderedRun) {
			if s := o.step("work"); s.Status != Skipped || len(o.calls) != 0 {
				t.Errorf("work %s after %v units, want skipped with none run", s.Status, o.calls)
			}
			if s := o.step("after"); s.Status != Passed {
				t.Errorf("after %s, want it run as work was skipped", s.Status)
			}
		},
	}, {
		name: "an empty list skips the step",
		body: "when = \"{{ each.id != 101 }}\"\n",
		list: none,
		check: func(t *testing.T, o *orderedRun) {
			if s := o.step("work"); s.Status != Skipped || len(o.calls) != 0 {
				t.Errorf("work %s after %v units, want skipped", s.Status, o.calls)
			}
		},
	}} {
		t.Run(c.name, func(t *testing.T) {
			o := newOrderedRun(t, orderedFile(t, spec.KindLooprail, c.body, "", false))
			if c.list != nil {
				o.list = c.list
			}
			if code := o.run(nil); code != c.code {
				t.Fatalf("exit %d, want %d: %+v", code, c.code, o.step("work"))
			}
			c.check(t, o)
		})
	}
	for name, c := range map[string]struct {
		list []any
		err  string
	}{
		"a duplicate key":     {[]any{orderItem(int64(101), none), orderItem(int64(101), none)}, "for_each: items 0 and 1 have the same key 101"},
		"an unknown need":     {[]any{orderItem(int64(101), []any{int64(999)})}, "for_each: item 0 (101) needs 999, which no item has"},
		"a cycle":             {[]any{orderItem(int64(101), []any{int64(102)}), orderItem(int64(102), []any{int64(101)})}, "for_each: items 0 (101) and 1 (102) need each other in a cycle"},
		"a skipped self need": {[]any{orderItem(int64(101), []any{int64(101)})}, "for_each: item 0 (101) needs itself"},
	} {
		t.Run("a false when hides no "+name, func(t *testing.T) {
			o := newOrderedRun(t, orderedFile(t, spec.KindLooprail, allFalse, "", false))
			o.list = c.list
			if code := o.run(nil); code != 1 {
				t.Fatalf("exit %d, want 1: %+v", code, o.step("work"))
			}
			if s := o.step("work"); s.Status != Failed || !strings.HasSuffix(s.Error, c.err) || len(o.calls) != 0 {
				t.Errorf("work %s with %q after %v units, want failed with %q and none run", s.Status, s.Error, o.calls, c.err)
			}
		})
	}
}

// A run of a looprail step's ordered items A → B → C, B skipped by its
// when, stopped while C runs, continues with A kept and B still skipped,
// and C runs without waiting for B. Only A and C put their outputs into
// the state, in item order.
func TestAContinuedLooprailStepKeepsItsSkippedItems(t *testing.T) {
	body := "when = \"{{ each.id != 102 }}\"\nstate_update = { append = [{ errors = \"{{ outputs.found }}\" }] }\n"
	f := orderedFile(t, spec.KindLooprail, body, "", false)
	list := []any{orderItem(int64(101), []any{}), orderItem(int64(102), []any{int64(101)}), orderItem(int64(103), []any{int64(102)})}
	found := func(_ context.Context, id int64, _ int) *Result {
		return &Result{Outputs: map[string]any{"found": files(fmt.Sprint(id))}}
	}
	first := newOrderedRun(t, f)
	first.list, first.item = list, found
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	first.ctx = ctx
	first.hold(103)
	passed, once := make(chan struct{}), sync.Once{}
	first.onEvent = func(ev Event) {
		if ev.Step == "work" && ev.Item != nil && *ev.Item == 0 && ev.Status == Passed {
			once.Do(func() { close(passed) })
		}
	}
	code := first.run(func() {
		first.next()
		first.next()
		select {
		case <-passed:
		case <-time.After(10 * time.Second):
			t.Error("101 never passed")
		}
		cancel()
	})
	if code != 1 {
		t.Fatalf("the first run: exit %d, want it stopped", code)
	}
	if !reflect.DeepEqual(first.calls, map[int64]int{101: 1, 103: 1}) {
		t.Errorf("the first run ran %v, want 101 and 103 and never 102", first.calls)
	}
	again := newOrderedRun(t, f)
	again.list, again.item, again.resume = list, found, &first.saved.last
	if code := again.run(nil); code != 0 {
		t.Fatalf("the continued run: exit %d: %+v", code, again.step("work"))
	}
	if !reflect.DeepEqual(again.calls, map[int64]int{103: 1}) {
		t.Errorf("the continued run ran %v, want only 103", again.calls)
	}
	s := again.step("work")
	var statuses []string
	for _, it := range s.Items {
		statuses = append(statuses, it.Status)
	}
	if s.Status != Passed || !slices.Equal(statuses, []string{Passed, Skipped, Passed}) {
		t.Errorf("work %s with items %v, want passed with 101 kept, 102 skipped and 103 passed", s.Status, statuses)
	}
	if got := again.seen.last()["errors"]; !reflect.DeepEqual(got, files("101", "103")) {
		t.Errorf("errors %v, want 101's and 103's, in order", got)
	}
}
