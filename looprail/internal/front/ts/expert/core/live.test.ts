// Tests of live.ts's Store: how the run's messages make its run, step and
// request views, with no page under them.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const { Store, waitWords, waitLine, waitFacts, waitEnd, until } = load('common/format', 'expert/core/live-format', 'expert/core/live').live;

type Heard = {
  touched: Set<string>;
  repaints: number;
  moved: [string, string][];
  designs: LooprailDesignEvent[];
  overs: number;
  records: string[];
  states: [string, boolean][];
};

// store is a Store whose hooks note what they hear.
function store(): { s: looprail.live.Store; heard: Heard } {
  const heard: Heard = { touched: new Set(), repaints: 0, moved: [], designs: [], overs: 0, records: [], states: [] };
  const s = new Store({
    touch: (path) => {
      if (path) heard.touched.add(path);
    },
    repaint: () => {
      heard.repaints++;
    },
    opTouch: () => {},
    moved: (from, to) => {
      heard.moved.push([from, to]);
    },
    record: (r) => {
      heard.records.push(r.id);
    },
    state: (v, fresh) => {
      heard.states.push([v.key, fresh]);
    },
    design: (d) => {
      heard.designs.push(d);
    },
    over: () => {
      heard.overs++;
    },
  });
  return { s, heard };
}

const design: LooprailDesignEvent = { event: 'design', looprail: 'ship', path: '/w/ship.toml', steps: [{ step: 'plan', kind: 'agent' }, { step: 'checks', kind: 'looprail' }] };
const step = (name: string, path: string, status: string, more?: Partial<LooprailStepView>): LooprailStepView => Object.assign({ name, path, status, kind: 'agent' }, more);
const rec = (id: string, seq: number, at: string, stepName: string): LooprailRecord => ({
  v: 1,
  seq,
  at,
  session: 1,
  source: 'looprail',
  kind: 'step',
  step: stepName,
  loop: 1,
  item: null,
  block: '',
  text: '',
  data: null,
  id,
});

test('the design is kept and handed on once', () => {
  const { s, heard } = store();
  s.receive({ type: 'design', design });
  s.receive({ type: 'design', design: { ...design, looprail: 'other' } });
  s.receive({ type: 'snapshot', design: { ...design, looprail: 'third' }, run: { state: 'running' } });
  assert.equal(s.drawn, design);
  assert.deepEqual(heard.designs, [design]);
});

test('steps are kept by name and drawn at their path', () => {
  const { s, heard } = store();
  s.receive({ type: 'run', run: { state: 'running' } });
  s.receive({ type: 'step', step: step('plan', 'plan', 'passed') });
  s.receive({ type: 'step', step: step('checks[0]/probe', 'checks/probe', 'passed') });
  s.receive({ type: 'step', step: step('checks[1]/probe', 'checks/probe', 'running') });
  assert.deepEqual([...s.steps.keys()], ['plan', 'checks[0]/probe', 'checks[1]/probe']);
  assert.deepEqual(s.executions('checks/probe').map((v) => v.name), ['checks[0]/probe', 'checks[1]/probe']);
  assert.equal(s.status('checks/probe'), 'running');
  assert.equal(s.status('plan'), 'passed');
  assert.equal(s.status('nowhere'), null);
  assert.deepEqual([...heard.touched], ['plan', 'checks/probe']);

  // A step sent again keeps the lines it had when it comes with none.
  s.receive({ type: 'live', name: 'plan', line: { kind: 'message', text: 'Hel', item: null } });
  s.receive({ type: 'live', name: 'plan', line: { kind: 'message', text: 'lo', item: null } });
  s.receive({ type: 'step', step: step('plan', 'plan', 'passed', { outputs: { done: true } }) });
  assert.deepEqual(s.steps.get('plan')?.recent, [{ item: null, kind: 'message', text: 'Hello' }]);
});

test('an open request puts its path asking until it closes', () => {
  const { s } = store();
  s.receive({ type: 'run', run: { state: 'running' } });
  s.receive({ type: 'step', step: step('plan', 'plan', 'running') });
  s.receive({ type: 'request', request: { id: 'r1', kind: 'input', path: 'plan' } });
  assert.equal(s.status('plan'), 'asking');
  assert.deepEqual([...s.open.keys()], ['r1']);
  s.receive({ type: 'closed', id: 'r1' });
  assert.equal(s.status('plan'), 'running');
  assert.equal(s.open.size, 0);
});

test('a wait step that waits puts its path waiting, neither running nor asking, until it is at work', () => {
  const { s } = store();
  s.receive({ type: 'run', run: { state: 'running', idle: true } });
  const wait: LooprailWaitView = { description: 'the build is out', until: 'file', since: '2026-12-09T10:00:00Z' };
  s.receive({ type: 'step', step: step('ready', 'ready', 'running', { kind: 'wait', wait }) });
  assert.equal(s.status('ready'), 'waiting');
  assert.equal(s.says('waiting'), 'waiting for its condition');
  assert.match(waitWords(wait), /^waiting for: the build is out, since \d+ \w+ \d\d:\d\d:\d\d$/);
  s.receive({ type: 'step', step: step('ready', 'ready', 'running', { kind: 'wait' }) });
  assert.equal(s.status('ready'), 'running');
  const items: LooprailItemView[] = [{ index: 0, status: 'running', wait }, { index: 1, status: 'passed' }];
  s.receive({ type: 'step', step: step('each', 'each', 'running', { kind: 'wait', items }) });
  assert.equal(s.status('each'), 'waiting');
  s.receive({ type: 'step', step: step('each', 'each', 'running', { kind: 'wait', items: [...items, { index: 2, status: 'running' }] }) });
  assert.equal(s.status('each'), 'running', 'an item at work puts the step running');
});

test('a waiting wait step says the condition it waits on, its facts, and how it ended', () => {
  const { s } = store();
  s.receive({ type: 'run', run: { state: 'running' } });
  const wait: LooprailWaitView = { description: 'the CI build', until: 'api', since: '2026-12-09T10:00:00Z', waited: '3m', facts: ['attempt 2 of 3', 'last status 503', '2 of 5 unanswered in a row'] };
  const v = step('ci', 'ci', 'running', { kind: 'wait', wait });
  assert.equal(until(v), 'api');
  assert.equal(s.says('waiting', until(v)), 'waits on api');
  assert.equal(s.says('pending', until(v)), 'waiting', 'only a waiting step names its condition');
  assert.match(waitLine(wait), /^waiting for: the CI build, since .+ · waited 3m · attempt 2 of 3 · last status 503 · 2 of 5 unanswered in a row$/);
  assert.deepEqual(waitFacts(wait), ['until.api', 'waited 3m', 'attempt 2 of 3', 'last status 503', '2 of 5 unanswered in a row']);
  assert.equal(until(step('ci', 'ci', 'passed', { kind: 'wait' })), '');
  assert.deepEqual(
    [
      waitEnd('wait', 'passed', undefined, undefined),
      waitEnd('wait', 'failed', 'timed_out', 'x'),
      waitEnd('wait', 'failed', undefined, 'status 401\nmore'),
      waitEnd('shell', 'passed', undefined, undefined),
      waitEnd('wait', 'running', undefined, undefined),
    ],
    ['its condition held', 'it timed out', 'its condition failed: status 401', '', ''],
  );
});

test('a view moved under its loop path leaves its page path', () => {
  const { s, heard } = store();
  s.receive({ type: 'run', run: { state: 'running' } });
  s.receive({ type: 'step', step: step('checks[1]/probe', 'checks/probe', 'passed') });
  s.receive({ type: 'record', record: rec('a', 1, '2026-01-01T00:00:00Z', 'checks[1]/probe') });
  s.receive({ type: 'moved', name: 'checks[1]/probe', to: 'checks@1[1]/probe' });
  s.receive({ type: 'step', step: step('checks@1[1]/probe', 'checks/probe', 'passed', { earlier: true }) });
  s.receive({ type: 'step', step: step('checks[1]/probe', 'checks/probe', 'running') });
  assert.deepEqual(heard.moved, [['checks[1]/probe', 'checks@1[1]/probe']]);
  assert.equal(s.steps.get('checks@1[1]/probe')?.status, 'passed');
  assert.deepEqual(s.executions('checks/probe').map((v) => v.name), ['checks[1]/probe']);
  assert.equal(s.status('checks/probe'), 'running');
  assert.equal(s.tail[0]?.step, 'checks@1[1]/probe', 'the record was not moved with its view');
});

test('the end of the run closes its requests and names how it ended', () => {
  const { s, heard } = store();
  s.receive({ type: 'run', run: { state: 'running' } });
  s.receive({ type: 'step', step: step('plan', 'plan', 'pending') });
  s.receive({ type: 'request', request: { id: 'r1', kind: 'input', path: 'plan' } });
  assert.equal(s.end(), '');
  assert.equal(s.says('pending'), 'waiting');
  s.receive({ type: 'run', run: { state: 'done', exit: 1 } });
  assert.equal(s.over, true);
  assert.equal(s.watched, true);
  assert.equal(heard.overs, 1);
  assert.equal(s.open.size, 0);
  assert.equal(s.end(), 'failed');
  assert.equal(s.says('pending'), 'not run');
  assert.equal(s.says('running'), 'stopped');
  s.receive({ type: 'run', run: { state: 'done', exit: 130, end: 'cancelled' } });
  assert.equal(s.end(), 'cancelled');
});

test('a run looprail stopped following with no exit has no end', () => {
  const { s } = store();
  s.receive({ type: 'run', run: { state: 'done', exit: null } });
  assert.equal(s.over, true);
  assert.equal(s.end(), '');
  assert.equal(s.says('pending'), 'waiting');
});

test('a snapshot replaces the views and hands on only the records it had not', () => {
  const { s, heard } = store();
  s.receive({ type: 'step', step: step('old', 'old', 'running') });
  s.receive({ type: 'record', record: rec('a', 1, '2026-01-01T00:00:00Z', 'old') });
  s.receive({
    type: 'snapshot',
    design,
    run: { state: 'running', inputs: { '': { goal: 'ship it' } } },
    steps: [step('plan', 'plan', 'passed', { outputs: { plan: 'p', n: 2 } }), step('code', 'code', 'running')],
    requests: [{ id: 'r2', kind: 'input', path: 'code' }],
    records: [
      rec('a', 1, '2026-01-01T00:00:00Z', 'old'),
      rec('b', 2, '2026-01-01T00:00:01Z', 'plan'),
    ],
    states: [{ key: '', prefix: '', values: {}, changes: 0, entries: {}, units: [] }],
  });
  assert.deepEqual([...s.steps.keys()], ['plan', 'code']);
  assert.equal(s.status('code'), 'asking');
  assert.equal(s.status('old'), null);
  assert.ok(heard.touched.has('old'));
  assert.deepEqual(heard.records, ['a', 'b']);
  assert.deepEqual(heard.states, [['', true]]);
  assert.equal(s.ran, true);

  const refs = s.refs('code');
  assert.ok(refs);
  assert.equal(refs('inputs.goal'), 'ship it');
  assert.equal(refs('steps.plan.outputs.plan'), 'p');
  assert.equal(refs('steps.plan.outputs.n'), '2');
  assert.equal(refs('steps.plan.outputs.missing'), undefined);
  // A step with no outputs yet, and a reference the run has no value of,
  // give nothing, which the brief marks.
  assert.equal(refs('steps.code.outputs.x'), undefined);
  assert.equal(refs('each.x'), undefined);
});

// recs are n records from the (from)th on, a second apart.
const recs = (from: number, n: number): LooprailRecord[] =>
  Array.from({ length: n }, (_, i) => rec('r' + (from + i), from + i, new Date(Date.UTC(2026, 0, 1, 0, 0, from + i)).toISOString(), 'plan'));

test('the page holds the newest records, hands each on once in the order it came, and repaints nothing for one', () => {
  const { s, heard } = store();
  recs(1, 60).forEach((r) => s.receive({ type: 'record', record: r }));
  // A record heard again, as a slow stream sends it, is no new record.
  s.receive({ type: 'record', record: recs(59, 1)[0] });
  s.receive({ type: 'record', record: recs(3, 1)[0] });
  assert.equal(heard.records.length, 60, 'a record heard twice was handed on twice');
  assert.deepEqual(heard.records.slice(0, 3), ['r1', 'r2', 'r3'], 'the records were not handed on in the order they came');
  assert.equal(s.tail.length, 50, 'the page holds more records, or fewer, than RECORDS');
  assert.equal(s.tail[0].id, 'r11');
  assert.equal(s.tail[49].id, 'r60');
  assert.equal(heard.repaints, 0);
  assert.equal(heard.touched.size, 0);
});

test("a reconnect's snapshot hands on only what it had not, and a full one that shares no record begins the page's records again", () => {
  const { s, heard } = store();
  const first = recs(1, 10);
  s.receive({ type: 'snapshot', run: { state: 'running' }, records: first });
  // The first snapshot was as full as the server keeps: the page holds
  // every record only from its oldest.
  assert.equal(s.begun, Date.parse(first[0].at));
  // A reconnect that shares records with what the page held lost none.
  s.receive({ type: 'snapshot', run: { state: 'running' }, records: recs(5, 10) });
  assert.deepEqual(heard.records, recs(1, 14).map((r) => r.id));
  assert.equal(s.begun, Date.parse(first[0].at), 'a reconnect with no gap moved since');
  // One that shares none may follow a gap.
  const later = recs(40, 10);
  s.receive({ type: 'snapshot', run: { state: 'running' }, records: later });
  assert.equal(s.begun, Date.parse(later[0].at), 'a reconnect after a gap kept since');
  // A short one that shares none held every record the server kept.
  s.receive({ type: 'snapshot', run: { state: 'running' }, records: recs(80, 3) });
  assert.equal(s.begun, Date.parse(later[0].at));
  // A page that saw the run from its start holds every record.
  const fresh = store();
  fresh.s.receive({ type: 'snapshot', run: { state: 'running' }, records: recs(1, 3) });
  assert.equal(fresh.s.begun, 0);
});

test('the page sees the run end only once a message said it was not done, in the same batch too', () => {
  const opened = store();
  opened.s.receive({ type: 'snapshot', run: { state: 'done', exit: 0 } });
  assert.equal(opened.s.watched, false, 'a page opened on a run already over watched it');
  const quick = store();
  quick.s.receive({ type: 'snapshot', run: { state: 'running' } });
  quick.s.receive({ type: 'run', run: { state: 'done', exit: 0 } });
  assert.equal(quick.s.watched, true, 'a run with no steps that started and ended at once was not watched');
  const none = store();
  none.s.receive({ type: 'snapshot' });
  assert.equal(none.s.watched, false, 'a snapshot with no run watched it');
});

test('a state view the page already held, again or in a snapshot, is no change', () => {
  const { s, heard } = store();
  const view: LooprailStateView = { key: '', prefix: '', values: { n: 1 }, changes: 1, entries: { n: { changes: 1, writers: ['plan'], last: { step: 'plan', loop: 1, op: 'set', at: '2026-01-01T00:00:01Z' } } }, units: [] };
  s.receive({ type: 'state', state: view });
  s.receive({ type: 'state', state: JSON.parse(JSON.stringify(view)) as LooprailStateView });
  s.receive({ type: 'snapshot', run: { state: 'running' }, states: [JSON.parse(JSON.stringify(view)) as LooprailStateView] });
  assert.deepEqual(heard.states, [['', true]], 'a state view the page held was handed on again');
  s.receive({ type: 'state', state: { ...view, values: { n: 2 }, changes: 2 } });
  assert.deepEqual(heard.states, [
    ['', true],
    ['', false],
  ]);
  assert.ok(heard.touched.has('plan'), 'a state view touched no step that wrote it');
});

test("the rows' changes and draws reach their listeners in the order they registered, with no document event", () => {
  const L = load('common/format', 'expert/core/live-format', 'expert/core/live').live;
  const heard: string[] = [];
  L.onRows(() => heard.push('rows'));
  L.onRows(() => {
    heard.push('runs');
    // One registered while the rows change hears only the next change.
    L.onRows(() => heard.push('late'));
  });
  L.onRowsDrawn(() => heard.push('drawn'));
  L.rowsChanged();
  assert.deepEqual(heard, ['rows', 'runs'], 'a change reached the wrong listeners, or out of order');
  L.rowsDrawn();
  assert.deepEqual(heard, ['rows', 'runs', 'drawn'], 'a draw reached the wrong listeners');
  L.rowsChanged();
  assert.deepEqual(heard.slice(3), ['rows', 'runs', 'late']);
});
