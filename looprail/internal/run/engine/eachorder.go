package engine

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/spec"
	"github.com/SkyG-Org/Looprail/looprail/internal/spec/tmpl"
)

// itemPlan is the order of the items of a for_each step that sets each_key
// and each_needs (LRP-0049): each item's key, as the step's failure names
// it, and the indexes of the items it needs.
type itemPlan struct {
	keys  []string
	needs [][]int
}

// planItems resolves the key and the needs of each item of list, once,
// and checks them before any item runs: every key a string or an integer,
// and no two the same; every need a key of another item; and no cycle. A
// key and a need are equal as == compares them in when, so the integer 101
// is not the string "101".
func planItems(s *spec.Step, list []any) (*itemPlan, error) {
	p := &itemPlan{keys: make([]string, len(list)), needs: make([][]int, len(list))}
	byKey := map[any]int{}
	for i, item := range list {
		v, ok := itemValue(item, *s.EachKeyRef)
		key, isKey := keyOf(v, ok)
		if !isKey {
			return nil, fmt.Errorf("for_each: item %d has no key: %s is %s", i, s.EachKeyRef, valueKind(v, ok))
		}
		p.keys[i] = keyText(v)
		if j, seen := byKey[key]; seen {
			return nil, fmt.Errorf("for_each: items %d and %d have the same key %s", j, i, p.keys[i])
		}
		byKey[key] = i
	}
	for i, item := range list {
		v, ok := itemValue(item, *s.EachNeedsRef)
		needs, isList := v.([]any)
		if !isList {
			return nil, fmt.Errorf("for_each: %s: %s is %s, not a list of keys", p.label(i), s.EachNeedsRef, valueKind(v, ok))
		}
		for n, need := range needs {
			key, isKey := keyOf(need, true)
			if !isKey {
				return nil, fmt.Errorf("for_each: %s: %s[%d] is %s, not a key", p.label(i), s.EachNeedsRef, n, valueKind(need, true))
			}
			j, known := byKey[key]
			switch {
			case !known:
				return nil, fmt.Errorf("for_each: %s needs %s, which no item has", p.label(i), keyText(need))
			case j == i:
				return nil, fmt.Errorf("for_each: %s needs itself", p.label(i))
			}
			if !slices.Contains(p.needs[i], j) {
				p.needs[i] = append(p.needs[i], j)
			}
		}
	}
	if cycle := p.cycle(); cycle != nil {
		return nil, fmt.Errorf("for_each: %s need each other in a cycle", p.labels(cycle))
	}
	return p, nil
}

// itemValue is what ref, each or each.<field>, resolves to for item.
func itemValue(item any, ref tmpl.Ref) (any, bool) {
	v, ok, _ := (&scope{}).withEach(item, 0).Resolve(ref)
	return v, ok
}

// keyOf is the value a key or a need is compared by: a string as it is,
// and an integer as a float64, as tmpl.Equal compares numbers. It fails for
// anything else.
func keyOf(v any, ok bool) (any, bool) {
	if !ok {
		return nil, false
	}
	switch v := v.(type) {
	case string:
		return v, true
	case int64:
		return float64(v), true
	case int:
		return float64(v), true
	case float64:
		return v, v == math.Trunc(v) && !math.IsInf(v, 0)
	case json.Number:
		if n, err := v.Int64(); err == nil {
			return float64(n), true
		}
	}
	return nil, false
}

// keyText is a key, a string or an integer, as an error names it: as
// JSON, so 101 and "101" differ.
func keyText(v any) string {
	if s, ok := v.(string); ok {
		b, _ := json.Marshal(s)
		return string(b)
	}
	return fmt.Sprint(v)
}

// valueKind says what a value that is no key, or no list of keys, is.
func valueKind(v any, ok bool) string {
	if !ok {
		return "not set"
	}
	switch v := v.(type) {
	case nil:
		return "null"
	case string:
		return "a string"
	case bool:
		return "a boolean"
	case int64, int, float64, json.Number:
		return "a number"
	case []any:
		return "a list"
	case map[string]any:
		return "an object"
	default:
		return fmt.Sprintf("a %T", v)
	}
}

// label names item i with its key, as in item 2 (103).
func (p *itemPlan) label(i int) string {
	return fmt.Sprintf("item %d (%s)", i, p.keys[i])
}

// labels names the items of is, in item order, as in items 0 (101) and
// 1 (102), or one item alone as label does.
func (p *itemPlan) labels(is []int) string {
	if len(is) == 1 {
		return p.label(is[0])
	}
	named := make([]string, len(is))
	for n, i := range is {
		named[n] = fmt.Sprintf("%d (%s)", i, p.keys[i])
	}
	return "items " + strings.Join(named[:len(named)-1], ", ") + " and " + named[len(named)-1]
}

// cycle finds items that need each other in a cycle, in item order, or nil
// when there are none: the first cycle a walk of the needs from each item,
// in item order, comes back round.
func (p *itemPlan) cycle() []int {
	const (
		unseen = iota
		onPath
		done
	)
	mark := make([]int, len(p.keys))
	var path []int
	var walk func(i int) []int
	walk = func(i int) []int {
		mark[i] = onPath
		path = append(path, i)
		for _, j := range p.needs[i] {
			switch mark[j] {
			case onPath:
				c := slices.Clone(path[slices.Index(path, j):])
				slices.Sort(c)
				return c
			case unseen:
				if c := walk(j); c != nil {
					return c
				}
			}
		}
		path = path[:len(path)-1]
		mark[i] = done
		return nil
	}
	for i := range p.keys {
		if mark[i] == unseen {
			if c := walk(i); c != nil {
				return c
			}
		}
	}
	return nil
}

// ready lists, in item order, the items still pending whose needs have
// each passed or been skipped, by the items' statuses.
func (p *itemPlan) ready(status []string) []int {
	var out []int
	for i, st := range status {
		if st == Pending && !slices.ContainsFunc(p.needs[i], func(j int) bool { return status[j] != Passed && status[j] != Skipped }) {
			out = append(out, i)
		}
	}
	return out
}

// itemEnd is what one item's unit ended with.
type itemEnd struct {
	i   int
	res Result
}

// itemSlot is what asking for item i's slot gave: the item's task and the
// slot's release, or why the item could not start. stopped says it could
// not take its slot because the step stopped, so it did not run.
type itemSlot struct {
	i       int
	t       *Task
	dir     string
	release func()
	err     error
	stopped bool
}

// eachOrdered runs the items of a for_each step that sets each_key and
// each_needs. It checks the list before any item runs, then starts each
// item once the items it needs have passed or been skipped. An item asks
// for its slot only then, one at a time: items that become ready together
// ask in item order. The scheduler keeps reading the items that end while
// an item waits for its slot, so an item that stops the step stops the one
// that waits too. A failed item stops no other: the items that need it do
// not run, and every other item runs to its end. Items a retry kept, or
// that the checkpoint a run continues holds, do not run again.
func (r *run) eachOrdered(ctx context.Context, n *node, sc *scope, list []any, loop int, dir string, retry *Retry, resume bool, wait time.Duration, started func()) outcome {
	plan, err := planItems(n.step, list)
	if err != nil {
		return outcome{res: Result{Err: err}}
	}
	ictx, icancel := context.WithCancel(ctx)
	defer icancel()
	results := make([]*Result, len(list))
	status := make([]string, len(list))
	scopes := make([]*scope, len(list))
	for i, item := range list {
		scopes[i] = sc.withEach(item, i)
		status[i] = Pending
		if n.step.WhenExpr == nil {
			continue
		}
		ok, err := tmpl.Eval(n.step.WhenExpr, scopes[i])
		if err != nil {
			err = fmt.Errorf("%s: when: %w", plan.label(i), err)
			r.msgs <- msg{kind: msgItem, n: n, item: ItemState{Index: i, Status: Failed, Error: err.Error()}}
			return outcome{res: Result{Err: err, Stop: true}}
		}
		if !ok {
			status[i] = Skipped
		}
	}
	for i := range list {
		it := ItemState{Index: i, Status: status[i]}
		if done, ok := r.ck.item(n.step.Name, loop, i); ok && status[i] == Pending {
			started()
			results[i] = kept(n, done)
			status[i], it = Passed, done
		}
		r.msgs <- msg{kind: msgItem, n: n, item: it}
	}
	ended := make(chan itemEnd, len(list))
	slots := make(chan itemSlot, 1)
	queued := make([]bool, len(list))
	var queue []int
	asking, running := false, 0
	stopped := false
	for {
		live := !stopped && ictx.Err() == nil
		if live {
			for _, i := range plan.ready(status) {
				if !queued[i] {
					queued[i] = true
					queue = append(queue, i)
				}
			}
		}
		if live && !asking && len(queue) > 0 {
			i := queue[0]
			queue = queue[1:]
			asking = true
			go func() { slots <- r.itemSlot(ictx, n, scopes[i], i, loop, dir, retry, resume, wait) }()
		}
		if !asking && running == 0 {
			break
		}
		select {
		case sl := <-slots:
			asking = false
			switch {
			case sl.stopped:
			case sl.err != nil:
				results[sl.i] = &Result{Err: sl.err}
				status[sl.i] = Failed
				r.msgs <- msg{kind: msgItem, n: n, item: ItemState{Index: sl.i, Status: Failed, Error: sl.err.Error()}}
			case stopped || ictx.Err() != nil:
				sl.t.Log.Close()
				sl.release()
			default:
				status[sl.i] = Running
				running++
				r.startItem(ictx, icancel, n, sl, loop, started, ended)
			}
		case end := <-ended:
			running--
			results[end.i] = &end.res
			status[end.i] = Passed
			if end.res.Err != nil {
				status[end.i] = Failed
				if end.res.Stop {
					stopped = true
					icancel()
				}
			}
		}
	}
	out := collect(list, results, nil, -1)
	out.res.Summary, out.res.Rejected, out.res.Err = plan.failure(ctx, status, results)
	return out
}

// itemSlot makes item i's task and waits for its slot. An item whose task
// could not be made, or that could not take its slot for any reason but
// the step stopping, fails at once.
func (r *run) itemSlot(ctx context.Context, n *node, isc *scope, i, loop int, dir string, retry *Retry, resume bool, wait time.Duration) itemSlot {
	idir := filepath.Join(dir, "items", strconv.Itoa(i))
	t, err := r.task(n, isc, loop, idir)
	if err != nil {
		return itemSlot{i: i, err: err}
	}
	t.Retry, t.Resume, t.SummaryWait = retry, resume, wait
	l, release, err := r.lease(ctx, n, t)
	if err != nil {
		t.Log.Close()
		return itemSlot{i: i, err: err, stopped: ctx.Err() != nil}
	}
	t.Session = l
	return itemSlot{i: i, t: t, dir: idir, release: release}
}

// startItem starts the unit of the item that took slot sl, which sends
// ended what it ends with once it ends. A unit that stops the step calls
// stop before it frees its slot, so no item that waits for the slot takes
// it.
func (r *run) startItem(ctx context.Context, stop func(), n *node, sl itemSlot, loop int, started func(), ended chan<- itemEnd) {
	i, t := sl.i, sl.t
	u := r.itemUnit(n, loop, i, sl.dir)
	go func() {
		res := r.do(ctx, n, t, started, func() {})
		if res.Stop {
			stop()
		}
		sl.release()
		t.Log.Close()
		r.endItem(n, loop, i, res, u)
		ended <- itemEnd{i: i, res: res}
	}()
}

// failure is the error a step whose items ended with status and results
// fails with, nil when every item passed or was skipped: each failed item
// in item order, then the items that did not run. It comes with the
// summary of the first failed item, and says the step was rejected when
// every failed item was. A step stopped before some of its items ran fails
// with what stopped it.
func (p *itemPlan) failure(ctx context.Context, status []string, results []*Result) (summary string, rejected bool, err error) {
	var parts []string
	var errs []any
	rejected = true
	for i, st := range status {
		if st != Failed {
			continue
		}
		res := results[i]
		if len(errs) == 0 {
			summary = res.Summary
		}
		parts = append(parts, p.label(i)+": %w")
		errs = append(errs, res.Err)
		rejected = rejected && res.Rejected
	}
	var notRun []int
	for i, st := range status {
		if st == Pending {
			notRun = append(notRun, i)
		}
	}
	if len(errs) == 0 {
		if len(notRun) == 0 {
			return "", false, nil
		}
		cause := context.Cause(ctx)
		if cause == nil {
			cause = errors.New("the step stopped")
		}
		parts = append(parts, "%w")
		errs = append(errs, cause)
		rejected = false
	}
	if len(notRun) > 0 {
		parts = append(parts, "did not run: "+p.labels(notRun))
	}
	return summary, rejected, fmt.Errorf(strings.Join(parts, "; "), errs...)
}
