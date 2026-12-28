// Tests of live-state-model.ts, run by TestPageModulesInNode with
// node --test: the rules the State scripts read a run's [state] by, with no
// page under them.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const M = load('expert/state/live-state-model').stateModel;
type Node = looprail.stateModel.Node;

const at = (s: number): string => new Date(Date.UTC(2026, 10, 25, 10, 0, 0) + s * 1000).toISOString();

// design is a run that declares errors and mode, whose step ticket runs a
// looprail that declares passes and hands it back as its output count,
// which merge takes, and whose step fix inside it reads errors.
const design: looprail.stateModel.Design = {
  looprail: 'ship',
  path: '/l/ship.toml',
  state: [
    { name: 'errors', schema: { type: 'array' } },
    { name: 'mode', schema: { type: 'string' } },
  ],
  steps: [
    { step: 'plan', state: ['mode'] },
    { step: 'ticket', runs: { looprail: 'single', path: '/l/single.toml', state: [{ name: 'passes', schema: { type: 'integer' } }], state_outputs: { count: 'passes' } } },
    { step: 'ticket/fix', state: ['passes'], state_file: true },
    { step: 'ticket/pass' },
    { step: 'merge', takes: [{ step: 'ticket', output: 'count' }] },
  ],
};

const node = (key: string, path: string, more?: Partial<Node>): Node =>
  Object.assign({ key, prefix: '', path, step: '', item: null, loop: 0, name: key, label: null, looprail: '', file: '', changes: 0, view: null, parent: null, children: [], runs: [], depth: 0 }, more);

test('the helpers take loops, items and the last segment off a name', () => {
  assert.equal(M.noLoops('ticket@1[1]/checks@2'), 'ticket[1]/checks');
  assert.equal(M.pathOf('ticket@1[1]/checks@2/'), 'ticket/checks');
  assert.equal(M.parentPath('ticket/checks/lint'), 'ticket/checks');
  assert.equal(M.parentPath('plan'), '');
  assert.equal(M.local('ticket/checks/lint'), 'lint');
  assert.ok(Number.isNaN(M.time('')));
  assert.equal(M.time(at(1)), Date.UTC(2026, 10, 25, 10, 0, 1));
  const v = { a: [1] };
  const c = M.copy(v) as { a: number[] };
  c.a.push(2);
  assert.deepEqual(v, { a: [1] });
  assert.equal(M.copy(undefined), undefined);
});

test('a key has its segments, its parent run and its prefix', () => {
  assert.deepEqual(M.segments('ticket@1[1]/checks@2/'), [
    { name: 'ticket', loop: 1, item: 1 },
    { name: 'checks', loop: 2, item: null },
  ]);
  assert.deepEqual(M.segments(''), []);
  assert.equal(M.parentKey('ticket@1[1]/checks@2/'), 'ticket@1[1]/');
  assert.equal(M.parentKey('ticket@1[1]/'), '');
  assert.equal(M.parentKey(''), null);
  assert.equal(M.prefixOf('ticket@1[1]/checks@2/'), 'ticket[1]/checks/');
});

test('a state record has its name, op and value, and the key of its run', () => {
  assert.deepEqual(M.stateOf({ name: 'errors', op: 'set', value: [1] }), { name: 'errors', op: 'set', value: [1] });
  assert.deepEqual(M.stateOf({ name: 3 }), { name: undefined, op: undefined, value: undefined });
  assert.deepEqual(M.stateOf(null), {});
  const r = { v: 1, id: 'r1', seq: 1, at: at(1), session: 1, source: 'looprail', kind: 'state', step: 'fix', loop: 1, text: '', loop_path: 'ticket@1[0]/fix' } as LooprailRecord;
  assert.equal(M.recordKey(r), 'ticket@1[0]/');
  assert.equal(M.recordKey({ ...r, loop_path: '' }), '');
});

test('a run declares the state of its looprail, and the run itself its own', () => {
  assert.deepEqual(M.declared(design, ''), { looprail: 'ship', path: '/l/ship.toml', step: '', state: design.state, outputs: {} });
  assert.deepEqual(M.declared(design, 'ticket@1[0]/')?.outputs, { count: 'passes' });
  assert.equal(M.declared(design, 'ticket@1[0]/')?.step, 'ticket');
  assert.equal(M.declared(design, 'plan'), null);
  assert.equal(M.declared({ looprail: '', path: '', steps: [] }, ''), null);
  assert.ok(M.anyState(design));
  assert.ok(!M.anyState({ looprail: '', path: '', steps: [{ step: 'a' }] }));
  assert.deepEqual(
    M.stepsOf(design, 'ticket').map((s) => s.step),
    ['ticket/fix', 'ticket/pass'],
  );
  assert.equal(M.designStep(design, 'merge')?.takes?.[0].output, 'count');
});

test('an item is named from its loop, then the step, then with every its other runs', () => {
  const v = {
    name: 'ticket',
    path: 'ticket',
    kind: 'looprail',
    status: 'running',
    loops: 2,
    labels: ['"now"'],
    attempts: [
      { kind: 'reset', loop: 1, status: 'failed', labels: ['"then"', '"one"'] },
      { kind: 'reset', loop: 3, status: 'failed', items: [{ index: 2, status: 'passed', label: '"far"' }] },
    ],
  } as LooprailStepView;
  assert.equal(M.rawLabel(v, 1, 0, false), '"then"');
  assert.equal(M.rawLabel(v, 2, 0, false), '"now"');
  assert.equal(M.rawLabel(v, 2, 1, false), null);
  assert.equal(M.rawLabel(v, 2, 1, true), '"one"');
  assert.equal(M.rawLabel(v, 2, 2, true), '"far"');
  assert.equal(M.rawLabel(null, 1, 0, true), null);
});

test('the runs nest under the nearest run that keeps state, in the design order, and know their other runs', () => {
  const paths = design.steps.map((s) => s.step);
  const byKey = new Map<string, Node>([
    ['', node('', '')],
    ['ticket@1[1]/', node('ticket@1[1]/', 'ticket', { item: 1, loop: 1 })],
    ['ticket@1[0]/', node('ticket@1[0]/', 'ticket', { item: 0, loop: 1 })],
    ['ticket@2[0]/', node('ticket@2[0]/', 'ticket', { item: 0, loop: 2 })],
    ['ticket@1[0]/inner@1/deep@1/', node('ticket@1[0]/inner@1/deep@1/', 'ticket/inner/deep', { loop: 1 })],
  ]);
  const roots = M.nest(byKey, paths);
  assert.deepEqual(
    roots.map((n) => n.key),
    [''],
  );
  const kids = roots[0].children;
  assert.deepEqual(
    kids.map((n) => [n.key, n.depth, n.runs.length]),
    [
      ['ticket@1[0]/', 1, 2],
      ['ticket@2[0]/', 1, 2],
      ['ticket@1[1]/', 1, 0],
    ],
  );
  assert.deepEqual(
    kids[0].children.map((n) => [n.key, n.depth]),
    [['ticket@1[0]/inner@1/deep@1/', 2]],
  );
  assert.deepEqual(
    M.chain(kids[0].children[0]).map((n) => n.key),
    ['', 'ticket@1[0]/', 'ticket@1[0]/inner@1/deep@1/'],
  );
  const all = M.lines(roots);
  assert.deepEqual(
    all.map((g) => [g.id, g.depth, g.runs.length]),
    [
      ['|', 0, 1],
      ['|>ticket|0', 1, 2],
      ['|>ticket|0>ticket/inner/deep|', 2, 1],
      ['|>ticket|1', 1, 1],
    ],
  );
  assert.equal(M.lineOf(all, kids[1])?.id, '|>ticket|0');
  assert.equal(M.find(roots, 'ticket@1[0]/inner@1/deep@1/')?.path, 'ticket/inner/deep');
  assert.equal(M.find(roots, 'nope'), null);
});

test('a step view runs in the key of its loop path, else the latest run of its prefix', () => {
  const views = [
    { key: 'ticket@1[0]/', prefix: 'ticket[0]/', values: {} },
    { key: 'ticket@3[0]/', prefix: 'ticket[0]/', values: {} },
  ] as LooprailStateView[];
  assert.equal(M.keyFrom('ticket[0]/fix', { loop_path: 'ticket@2[0]/fix' } as LooprailStepView, views), 'ticket@2[0]/');
  assert.equal(M.keyFrom('ticket@1[0]/fix', null, views), 'ticket@1[0]/');
  assert.equal(M.keyFrom('ticket[0]/fix', null, views), 'ticket@3[0]/');
  assert.equal(M.keyFrom('plan', null, views), '');
  assert.equal(M.keyFrom('other[0]/x', null, views), null);
});

test('what each step does with an entry: writes, references, the file, hands back and takes', () => {
  const v = { key: 'ticket@1[0]/', entries: { passes: { writers: ['ticket@1[0]/fix'] }, other: { writers: ['ticket@1[0]/pass'] } } } as unknown as LooprailStateView;
  assert.deepEqual(M.writes('ticket/fix', v), ['passes']);
  assert.deepEqual(M.inFileOrder(['b', 'z', 'a'], ['a', 'b']), ['a', 'b', 'z']);
  assert.deepEqual(M.takesOf(design, design.steps[4]), [{ step: 'ticket', output: 'count', looprail: 'single', entry: 'passes', run: 'ticket' }]);
  assert.deepEqual(M.backOf(design.steps[1]), [{ output: 'count', entry: 'passes' }]);
  const wrote = (path: string): string[] => (path === 'ticket/fix' ? ['passes'] : []);
  assert.deepEqual(M.touches(design, 'ticket@1[0]/', 'passes', wrote), { wrote: ['ticket/fix'], refs: ['ticket/fix'], file: ['ticket/fix'], back: ['count'], takes: ['merge'] });
  assert.deepEqual(M.touches(design, '', 'mode', wrote), { wrote: [], refs: ['plan'], file: [], back: [], takes: [] });
});

test('the changes one run of a step made are its unit of the view', () => {
  const v = {
    key: '',
    units: [
      { step: 'ticket@1[0]/fix', loop: 2, item: null, changes: { passes: 2 } },
      { step: 'scan', loop: 1, item: 3, changes: {} },
    ],
  } as unknown as LooprailStateView;
  assert.deepEqual(M.made(v, 'ticket@2[0]/fix', 2), { passes: 2 });
  assert.equal(M.made(v, 'ticket[0]/fix', 1), null);
  assert.equal(M.made(v, 'scan', 1, 3), null);
});

test('the records of an entry its view counts end with those that share the tick of its last change', () => {
  const r = (s: number): LooprailRecord => ({ v: 1, id: 'r' + s, seq: s, at: at(s), session: 1, source: 'looprail', kind: 'state', step: 'fix', loop: 1, text: '' }) as LooprailRecord;
  const mine = [r(1), r(2), r(5), r(5), r(9)];
  assert.equal(M.counted({ at: at(5) }, mine, mine[0]), 4);
  assert.equal(M.counted({ at: at(3) }, mine, mine[0]), 4);
  assert.equal(M.counted({ at: at(10) }, mine, mine[0]), null);
  assert.equal(M.counted(null, mine, mine[0]), null);
  assert.equal(M.counted({ at: at(0) }, [], r(4)), 0);
  assert.equal(M.lacking(false, null, 9), 0);
  assert.equal(M.lacking(true, 4, 11), 7);
  assert.equal(M.lacking(true, null, 11), null);
  assert.equal(M.lacking(true, 12, 11), null);
});

test('the changes of an entry fold from its start, unknown before the first set of a truncated history', () => {
  const r = (op: string, value: unknown): LooprailRecord => ({ v: 1, id: op, seq: 1, at: at(1), session: 1, source: 'looprail', kind: 'state', step: 'fix', loop: 1, item: 2, text: '', data: { name: 'errors', op, value } }) as LooprailRecord;
  const whole = M.told([r('append', ['a']), r('set', ['b'])], [], true);
  assert.deepEqual(
    whole.map((c) => [c.before, c.after, c.knew, c.known, c.item]),
    [
      [[], ['a'], true, true, 2],
      [['a'], ['b'], true, true, 2],
    ],
  );
  const cut = M.told([r('append', ['a']), r('set', ['b']), r('append', ['c'])], null, false);
  assert.deepEqual(
    cut.map((c) => [c.before, c.after, c.knew, c.known]),
    [
      [null, null, false, false],
      [null, ['b'], false, true],
      [['b'], ['b', 'c'], true, true],
    ],
  );
  const start = { n: 1 };
  M.told([r('set', 2)], start, true);
  assert.deepEqual(start, { n: 1 });
});

test('the records kept grow by a page newest first and forget the oldest past the window and a page', () => {
  const r = (n: number): LooprailRecord => ({ v: 1, id: 'r' + n, seq: n, at: at(n), session: 1, source: 'looprail', kind: 'state', step: 's', loop: 1, text: '' }) as LooprailRecord;
  const c: looprail.stateModel.Window = { records: [], newest: '', cut: false };
  M.keep(c, [r(3), r(2), r(1)], 4, 2);
  assert.deepEqual([c.records.map((x) => x.id), c.newest, c.cut], [['r1', 'r2', 'r3'], 'r3', false]);
  M.keep(c, [r(6), r(5), r(4)], 4, 2);
  assert.deepEqual([c.records.map((x) => x.id), c.newest, c.cut], [['r1', 'r2', 'r3', 'r4', 'r5', 'r6'], 'r6', false]);
  M.keep(c, [r(7)], 4, 2);
  assert.deepEqual([c.records.map((x) => x.id), c.newest, c.cut], [['r4', 'r5', 'r6', 'r7'], 'r7', true]);
  M.keep(c, [], 4, 2);
  assert.equal(c.newest, 'r7');
});

test('words, a base name, the items a list change took out and added, and a step line', () => {
  assert.equal(M.plural(1, 'change'), '1 change');
  assert.equal(M.plural(3, 'change'), '3 changes');
  assert.equal(M.plural(2, 'entry', 'entries'), '2 entries');
  assert.equal(M.base('/a/b/state.toml'), 'state.toml');
  assert.equal(M.base('C:\\x\\y.toml'), 'y.toml');
  assert.equal(M.base(null), '');
  assert.deepEqual(M.diff([{ f: 1 }, 'a', 'b'], ['b', 'c', { f: 1 }]), { gone: ['a'], came: ['c'] });
  assert.equal(M.spark([1]), null);
  assert.deepEqual(M.spark([1, 1]), { d: 'M0 9.0H64.0V9.0', w: 64, h: 18 });
  assert.deepEqual(M.spark([0, 10, 5]), { d: 'M0 16.0H32.0V2.0H64.0V9.0', w: 64, h: 18 });
});
