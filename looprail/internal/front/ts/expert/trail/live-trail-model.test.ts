// Tests of live-trail-model.ts, run by TestPageModulesInNode with
// node --test: how the trail folds, orders and shares its episodes, its
// jump index, how a row says itself, where a key moves, the lines of the
// Episodes and flat views and what the search box says, with no page
// under them.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const TM = load('common/format', 'expert/model/live-loopback', 'expert/model/live-model', 'expert/trail/live-trail-names', 'expert/trail/live-trail-model').trailModel;

type Episode = looprail.trailModel.Episode;
type Row = looprail.records.Row;
type Item = looprail.items.Item;

const at = (s: number): string => new Date(Date.UTC(2026, 10, 12, 1, 0, 0) + s * 1000).toISOString();

// ep is an episode of key and loop, settled as passed unless more says
// otherwise.
const ep = (key: string, loop: number, more?: Partial<Episode>): Episode =>
  Object.assign(
    {
      id: key + '~' + loop,
      key,
      loop,
      parent: null,
      depth: 0,
      kind: 'shell',
      title: key.slice(key.lastIndexOf('/') + 1),
      kids: [],
      items: null,
      item: null,
      loops: [],
      forEach: false,
      v: null,
      rec: null,
      design: null,
      run: null,
      state: 'passed',
      started: at(0),
      finished: at(5),
      many: false,
      old: false,
      back: null,
      bad: false,
      quiet: false,
      last: 0,
      live: false,
      open: true,
      rows: [],
      earlier: 0,
      later: false,
      older: false,
      starved: 0,
      loading: false,
      error: '',
      folds: [],
      refold: 0,
      more: 0,
      shown: [],
      input: '',
      given: undefined,
      crumbs: [],
      summary: '',
      record: '',
    },
    more,
  );

// item is an item of a for_each run.
const item = (index: number, label: string, more?: Partial<Item>): Item =>
  Object.assign(
    { index, raw: null, label, title: label, status: 'passed', notRun: false, from: at(1), to: at(2), stopped: false, last: '', error: null, outcome: null, outputs: null, lines: [], retries: 0, until: '' },
    more,
  );

// nest makes kids the children of p, and answers p.
const nest = (p: Episode, ...kids: Episode[]): Episode => {
  kids.forEach((k) => {
    k.parent = p;
  });
  p.kids = kids;
  return p;
};

let seq = 0;
const row = (kind: string, more?: Partial<Row>): Row =>
  Object.assign(
    { id: 'w' + ++seq, ids: [], key: 'plan', step: 'plan', item: null, loop: 1, source: 'shell', kind, type: 'shell ' + kind, began: at(1), ended: at(1), text: 'sh run.sh', end: null, failed: false, open: false, lines: null },
    more,
  );

const rec = (id: string, t: number, s?: number): LooprailRecord => ({ v: 1, id, seq: s ?? 0, at: at(t), session: 1, source: 'shell', kind: 'call', step: 'plan', loop: 1, item: null, block: '', text: id, data: null });

const says = (s: string): string => 'is ' + s;

test('merge keeps the records of an episode once each, oldest first, and its newest up to the cap', () => {
  const h: looprail.trailModel.Held = { recs: [], ids: new Set(), older: null };
  const id = (r: LooprailRecord): string => String(r.id);
  assert.equal(TM.merge(h, [rec('b', 2), rec('a', 1, 2), rec('a0', 1, 1)], id, 3), true);
  assert.deepEqual(
    h.recs.map((r) => r.id),
    ['a0', 'a', 'b'],
    'by time, then by seq',
  );
  assert.equal(TM.merge(h, [rec('a', 1)], id, 3), false, 'a record held already is no news');
  assert.equal(h.older, null);
  assert.equal(TM.merge(h, [rec('c', 3)], id, 3), true);
  assert.deepEqual(
    h.recs.map((r) => r.id),
    ['a', 'b', 'c'],
  );
  assert.equal(h.older, true, 'a record dropped past the cap is older');
  assert.equal(h.ids.has('a0'), false);
});

test('pruned drops what the reader cannot see, the longest quiet first, down to 80% of the cap', () => {
  const activity = (id: string): number => ({ a: 1, b: 3, c: 2, d: 0 })[id] ?? 0;
  assert.deepEqual(TM.pruned([['a', 50, false], ['b', 50, false]], new Set(), activity, 100), [], 'within the cap');
  const held: [string, number, boolean][] = [
    ['a', 40, false],
    ['b', 40, false],
    ['c', 40, false],
    ['d', 40, true],
  ];
  assert.deepEqual(TM.pruned(held, new Set(['a']), activity, 100), ['c', 'b'], 'not seen, not loading, quietest first');
  assert.deepEqual(TM.pruned(held, new Set(['a', 'b', 'c']), activity, 100), [], 'nothing left to drop');
});

test('fresh says a live record starts a row, but a result or the rest of a block', () => {
  const last = new Map<string, string>();
  const r = (kind: string, block = ''): LooprailRecord => Object.assign(rec('x', 1), { kind, block });
  assert.equal(TM.fresh(r('result'), 'a~1', last), false);
  assert.equal(TM.fresh(r('call'), 'a~1', last), true);
  assert.equal(TM.fresh(r('thought', 'b1'), 'a~1', last), true, 'the first of a block');
  assert.equal(TM.fresh(r('thought', 'b1'), 'a~1', last), false, 'the same block again');
  assert.equal(TM.fresh(r('message', 'b2'), 'a~1', last), true, 'a new block');
  assert.equal(TM.fresh(r('output', 'b2'), 'b~1', last), true, 'another run');
  assert.equal(TM.fresh(r('call', 'b2'), 'a~1', last), true, 'a call is never part of a block');
  for (let i = 0; i < 2100; i++) TM.fresh(r('thought', 'k'), 'r' + i + '~1', last);
  assert.equal(last.size, 2000, 'at most 2000 runs are remembered');
});

test('within keeps a child run to its parent run, a second either side', () => {
  const t = (s: number): number => Date.parse(at(s));
  assert.equal(TM.within(NaN, null), false, 'no start');
  assert.equal(TM.within(t(3), null), true, 'a top step');
  const prec = { started: at(10), finished: at(20) };
  assert.equal(TM.within(t(9), prec), true, 'a second before');
  assert.equal(TM.within(t(8.9), prec), false);
  assert.equal(TM.within(t(21), prec), true, 'a second after');
  assert.equal(TM.within(t(21.1), prec), false);
  assert.equal(TM.within(t(99), { started: at(10), finished: at(20), cur: true }), true, 'the current run has no end yet');
  assert.equal(TM.within(t(99), { started: null }), true, 'no times');
});

test('settle folds a quiet episode and keeps a failed or running one open', () => {
  const act = (): number => 0;
  const quiet = nest(ep('check', 1), ep('check[0]', 1), ep('check[1]', 1));
  TM.settle(quiet, act);
  assert.equal(quiet.quiet, true, 'every item passed');
  assert.equal(quiet.bad, false);

  const failed = nest(ep('check', 2, { state: 'failed' }), ep('check[0]', 2), ep('check[1]', 2, { state: 'failed', finished: at(9) }));
  TM.settle(failed, act);
  assert.equal(failed.kids[1].bad, true);
  assert.equal(failed.bad, true, 'a bad item makes its step bad');
  assert.equal(failed.quiet, false);
  assert.equal(failed.last, Date.parse(at(9)), 'last is its newest child');

  const stopped = ep('check[3]', 1, { state: 'failed', item: item(3, 'x', { stopped: true }) });
  TM.settle(stopped, act);
  assert.equal(stopped.bad, false, 'a stopped item is not a failure');

  const running = ep('plan', 3, { state: 'running', finished: null });
  TM.settle(running, (id) => (id === 'plan~3' ? Date.parse(at(30)) : 0));
  assert.equal(running.live, true);
  assert.equal(running.quiet, false, 'a running episode is open');
  assert.equal(running.last, Date.parse(at(30)), 'its newest record counts');

  assert.equal(TM.opens(quiet, '', false), false);
  assert.equal(TM.opens(quiet, 'check', false), true, 'the root of the scope opens');
  assert.equal(TM.opens(quiet, '', true), true, 'an episode that holds the selection opens');
  assert.equal(TM.inside(quiet.kids[0], 'check~1'), true);
  assert.equal(TM.inside(quiet, 'check[0]~1'), false);
});

test('sorted puts siblings by their latest activity, the live ones last, or as the paused trail froze them', () => {
  const a = ep('a', 1, { last: 5 });
  const b = ep('b', 1, { last: 3 });
  const c = ep('c', 1, { live: true, started: at(9) });
  const d = ep('d', 1, { live: true, started: at(2) });
  const e2 = ep('e', 2, { last: 3 });
  const names = (l: Episode[]): string => l.map((x) => x.id).join();
  assert.equal(names(TM.sorted([c, a, d, e2, b], null)), 'b~1,e~2,a~1,d~1,c~1');
  const frozen = new Map([
    ['c~1', 0],
    ['a~1', 1],
  ]);
  assert.equal(names(TM.sorted([a, b, c, d], frozen)), 'c~1,a~1,b~1,d~1', 'new ones after the frozen, by their start');
});

test('share gives the rows out from the focus, one side then the other, within the budget', () => {
  assert.equal(TM.focusOf(['a', 'b', 'c'], 'b', true, null), 1, 'the focus');
  assert.equal(TM.focusOf(['a', 'b', 'c'], 'x', true, null), 2, 'the last while following');
  assert.equal(TM.focusOf(['a', 'b', 'c'], null, false, 'b'), 1, 'the anchor while paused');
  assert.equal(TM.focusOf(['a', 'b', 'c'], null, false, 'x'), 0, 'else the first');
  assert.deepEqual(TM.share([30, 30, 30, 30], 1, 300), [30, 30, 30, 30], 'room for all');
  assert.deepEqual(TM.share([100, 100, 100, 100], 1, 250), [100, 100, 50, 0], 'the focus, then before, then after');
  assert.deepEqual(TM.share([100, 100, 100], 2, 150), [0, 50, 100]);
  assert.deepEqual(TM.share([], 0, 300), []);
});

test('crumbs name each step and item of a key, chain and path an episode', () => {
  const labels: Record<string, string[]> = { region: ['eu', 'us'], 'region[0]/zone': ['a', 'b'] };
  const c = TM.crumbs('region[0]/zone[1]/canary', (s, i) => labels[s][i]);
  assert.deepEqual(c, [
    { key: 'region', label: 'region' },
    { key: 'region[0]', label: 'eu' },
    { key: 'region[0]/zone', label: 'zone' },
    { key: 'region[0]/zone[1]', label: 'b' },
    { key: 'region[0]/zone[1]/canary', label: 'canary' },
  ]);
  const top = ep('region', 1);
  const eu = ep('region[0]', 1, { title: 'eu' });
  const canary = ep('region[0]/canary', 1);
  nest(top, nest(eu, canary));
  assert.deepEqual(
    TM.chain(canary).map((x) => x.label),
    ['region', 'eu', 'canary'],
  );
  assert.equal(TM.path(canary), 'region ▸ eu ▸ canary');
});

test('the jump index groups failures under their step and send-backs under where they went', () => {
  const check1 = ep('check', 1, { many: true, finished: at(5), back: { to: 'plan', n: 1, max: 1 }, bad: true, forEach: true });
  const tls = ep('check[1]', 1, { title: 'tls', bad: true, finished: at(4), item: item(1, 'tls') });
  nest(check1, tls);
  const probe = ep('zone[1]/probe', 1, { title: 'probe', bad: true, finished: at(11.8), back: { to: 'canary', n: 1, max: 2 } });
  const groups = TM.index([check1, tls, probe]);
  assert.deepEqual(
    groups.map((g) => [g.id, g.title, g.tip, g.rows.length]),
    [
      ['f:check', 'check', 'check failed', 1],
      ['b:plan', 'plan', 'sent back to plan', 1],
      ['f:zone/probe', 'probe', 'zone/probe failed', 1],
      ['b:canary', 'canary', 'sent back to canary', 1],
    ],
    'the groups by their first entry, a failure before a send-back of the same moment',
  );
  const [fail, back] = [groups[0].rows[0], groups[1].rows[0]];
  assert.deepEqual([fail.id, fail.ep, fail.back, fail.name, fail.tip], ['check[1]~1', 'check[1]~1', false, 'tls r1', 'check ▸ tls failed']);
  assert.deepEqual([back.id, back.ep, back.back, back.name, back.tip], ['check~1~back', 'check~1', true, 'check r1', 'check sent the run back to plan']);
  assert.deepEqual(TM.tally(groups), { fails: 2, backs: 2 });

  // A group leaves out the path all its items end in.
  const each = ep('wt', 1, { forEach: true, bad: true });
  const a = ep('wt[0]', 1, { title: '338/.worktrees', bad: true, finished: at(1), item: item(0, '338/.worktrees') });
  const b = ep('wt[1]', 1, { title: '350/.worktrees', bad: true, finished: at(2), item: item(1, '350/.worktrees') });
  nest(each, a, b);
  assert.deepEqual(
    TM.index([each, a, b])[0].rows.map((r) => r.name),
    ['338', '350'],
  );
  assert.deepEqual(TM.index([ep('plan', 1)]), [], 'nothing failed');
});

test('controlKey finds a control of the jump bar again, its values escaped', () => {
  assert.equal(TM.controlKey({ act: 'jump', ep: 'a"b\\c~1' }), '[data-act="jump"][data-ep="a\\"b\\\\c~1"]');
  assert.equal(TM.controlKey({ act: 'jgroup', group: 'f:check', other: 'x' }), '[data-act="jgroup"][data-group="f:check"]');
  assert.equal(TM.controlKey({ ep: 'x' }), '', 'no act');
});

test('a row says its tag, its text and how it ended', () => {
  const ok = row('call', { end: { text: 'exit 0', failed: false }, ended: at(3) });
  assert.equal(TM.tag(ok), '$');
  assert.deepEqual(TM.tail(ok), { text: '✓  · 2s', cls: 'ok' }, 'a shell exit 0 says no exit');
  const bad = row('call', { end: { text: 'exit 1', failed: true }, failed: true });
  assert.deepEqual(TM.tail(bad), { text: '✗ exit 1', cls: 'bad' }, 'no time when it ended as it began');
  assert.deepEqual(TM.tail(row('call', { source: 'agent' })), { text: '⋯', cls: '' }, 'a call with no end yet');
  assert.equal(TM.tag(row('call', { source: 'agent' })), 'tool');
  assert.equal(TM.tag(row('call', { source: 'mcp' })), 'mcp');
  assert.equal(TM.tag(row('thought')), 'think');
  assert.equal(TM.tag(row('stderr')), 'err');
  assert.equal(TM.tag(row('weird')), 'weird');
  assert.deepEqual(TM.tail(row('result', { failed: true })), { text: '✗', cls: 'bad' });
  assert.deepEqual(TM.tail(row('message', { ended: at(4) })), { text: '3s', cls: '' });
  assert.deepEqual(TM.tail(row('output')), { text: '✗', cls: 'bad' });
  assert.deepEqual(TM.tail(row('file')), { text: '', cls: '' });
  assert.equal(TM.text(row('output', { lines: ['a', 'b'] })), 'failed output, 2 lines');
  assert.equal(TM.text(row('output', { lines: ['a'] })), 'failed output, 1 line');
  assert.equal(TM.text(row('output')), 'failed output, 0 lines');
  assert.equal(TM.text(row('call')), 'sh run.sh');
  assert.equal(TM.tagClass('$'), 't-sh');
  assert.equal(TM.tagClass('msg'), 't-msg');
});

test('what a row opens of its node, and what the peek bar says', () => {
  assert.deepEqual(TM.what(row('output')), { what: 'failure' });
  assert.deepEqual(TM.what(row('file', { text: 'deploy.yaml' })), { what: 'files', file: 'deploy.yaml' });
  assert.deepEqual(TM.what(row('call')), { what: 'stream' });
  assert.deepEqual(TM.what(null, true), { what: 'failure' }, 'a bad header');
  assert.deepEqual(TM.what(null), { what: 'detail' });
  const names = ['eu/b', 'canary'];
  assert.equal(TM.peekWords(names, 'running', row('call', { text: 'sh canary.sh\nmore' }), says), 'eu/b ▸ canary · sh canary.sh');
  assert.equal(TM.peekWords(names, 'running', row('call', { text: 'x'.repeat(80) }), says), 'eu/b ▸ canary · ' + 'x'.repeat(60));
  assert.equal(TM.peekWords(names, 'running', row('thought'), says), 'eu/b ▸ canary · thinking…');
  assert.equal(TM.peekWords(names, 'running', row('message'), says), 'eu/b ▸ canary · writing…');
  assert.equal(TM.peekWords(names, 'asking', row('call'), says), 'eu/b ▸ canary · is asking');
  assert.equal(TM.peekWords(names, 'running', undefined, says), 'eu/b ▸ canary · is running');
  assert.equal(TM.idleWords(true, true), 'Trail · the run is over');
  assert.equal(TM.idleWords(false, true), 'Trail · nothing runs');
  assert.equal(TM.idleWords(false, false), 'Trail · the run is starting');
});

test('the keys move by a header or row, to the ends, and between episodes', () => {
  assert.equal(TM.stepTo(-1, 1, 10, 4), 4, 'from the first in sight');
  assert.equal(TM.stepTo(3, 1, 10, 0), 4);
  assert.equal(TM.stepTo(0, -1, 10, 0), 0, 'held at the top');
  assert.equal(TM.stepTo(9, 1, 10, 0), 9, 'held at the bottom');
  assert.equal(TM.stepTo(5, Infinity, 10, 0), 9);
  assert.equal(TM.stepTo(-1, -Infinity, 10, 4), 0);
  const m = (ep: boolean, run: string, back = false): looprail.trailModel.Mark => ({ ep, back, run });
  const heads = [m(true, 'a'), m(false, 'a'), m(false, 'a'), m(true, 'b'), m(false, 'b'), m(false, 'b', true), m(true, 'c')];
  assert.deepEqual(TM.starts(heads), [0, 3, 6], 'the headers');
  const flat = [m(false, 'a'), m(false, 'a'), m(false, 'b'), m(false, 'b', true), m(false, 'a')];
  assert.deepEqual(TM.starts(flat), [0, 2, 4], 'with no headers, where the episode changes, but at a divider');
  assert.equal(TM.moveTo([0, 3, 6], -1, 1), 0, 'nothing selected: the first');
  assert.equal(TM.moveTo([0, 3, 6], -1, -1), 6, 'or the last');
  assert.equal(TM.moveTo([0, 3, 6], 1, 1), 3);
  assert.equal(TM.moveTo([0, 3, 6], 4, -1), 3);
  assert.equal(TM.moveTo([0, 3, 6], 6, 1), undefined, 'past the end');
  assert.equal(TM.moveTo([], 0, 1), undefined);
  assert.equal(TM.widen(100, 90, 30), 30, 'in the window');
  assert.equal(TM.widen(100, 20, 30), 85, 'five past the row');
});

test('a header says its state, its tip and its crumbs, and sticks on the top three levels', () => {
  assert.equal(TM.count(1, 'row'), '1 row');
  assert.equal(TM.count(3, 'row'), '3 rows');
  assert.equal(TM.count(2, 'child', 'children'), '2 children');
  assert.equal(TM.stateWord(ep('a', 1, { state: 'failed' }), says), 'is failed');
  assert.equal(TM.stateWord(ep('a', 1, { item: item(0, 'x', { stopped: true }) }), says), 'stopped');
  assert.equal(TM.stateWord(ep('a', 1, { state: 'running', item: item(0, 'x', { retries: 2 }) }), says), 'is running, try 3');
  assert.deepEqual(TM.stick(0), { top: 0, z: 20 });
  assert.deepEqual(TM.stick(2), { top: 62, z: 18 });
  assert.equal(TM.stick(3), null);
  const crumbs = [
    { key: 'region', label: 'region' },
    { key: 'region[0]', label: 'eu' },
    { key: 'region[0]/canary', label: 'canary' },
  ];
  assert.equal(TM.headTitle(ep('a', 2, { crumbs, many: true, old: true })), 'region ▸ eu ▸ canary, run 2: an earlier run, click to show it on the Line');
  assert.equal(TM.headTitle(ep('a', 1, { crumbs })), 'region ▸ eu ▸ canary');
  assert.deepEqual(TM.nameCrumbs(ep('a', 1, { crumbs })), { more: null, crumbs: crumbs.slice(0, 2) }, 'a top episode names every crumb');
  assert.deepEqual(TM.nameCrumbs(ep('a', 1, { crumbs, depth: 2 })), { more: { key: 'region', title: 'Show region' }, crumbs: [crumbs[1]] }, 'below the top, the nearest');
  assert.deepEqual(TM.nameCrumbs(ep('a', 1, { crumbs: crumbs.slice(1), depth: 1 })), { more: null, crumbs: [crumbs[1]] });
  assert.equal(TM.twisty(ep('a', 1)), false, 'open with nothing under it');
  assert.equal(TM.twisty(ep('a', 1, { open: false })), true, 'folded');
  assert.equal(TM.twisty(ep('a', 1, { earlier: 3 })), true);
  assert.equal(TM.twisty(ep('a', 1, { forEach: true })), true);
});

test('an open episode draws its gaps, its rows and what it says with none', () => {
  const said = (e: Episode): string[] => TM.rowLines(e).map((l) => ('row' in l ? 'row ' + l.row.id : l.gap + ' [' + l.cls + '|' + l.act + ']'));
  const w = row('call', { id: 'w1' });
  assert.deepEqual(said(ep('a', 1, { rows: [w], earlier: 3, starved: 2 })), ['3 earlier rows [tr-gap|earlier]', '2 more rows not drawn. [tr-gap|show]', 'row w1']);
  assert.deepEqual(said(ep('a', 1, { older: true, starved: 1 })), ['Earlier rows are in the logs. [tr-gap|earlier]', '1 row not drawn. [tr-gap|show]']);
  assert.deepEqual(said(ep('a', 1, { rows: [w], later: true, loading: true })), ['row w1', 'Later rows are in the logs. [tr-gap|null]'], 'no button while it loads');
  assert.deepEqual(said(ep('a', 1, { loading: true })), ['Fetching its rows… [tr-gap|null]']);
  assert.deepEqual(said(ep('a', 1, { error: 'search failed' })), ['search failed [tr-gap is-bad|null]']);
  assert.deepEqual(said(ep('a', 1, { live: true })), ['No rows yet. [tr-gap|null]']);
  assert.deepEqual(said(ep('a', 1)), ['It wrote no rows. [tr-gap|null]']);
  assert.deepEqual(said(ep('a', 1, { forEach: true })), [], 'a for_each holds only its items');
  assert.deepEqual(said(ep('a', 1, { kind: 'looprail' })), [], 'so does a looprail step');
});

test('a failed output shows twelve lines until asked for all, and the other words of a line', () => {
  const lines = Array.from({ length: 15 }, (_, i) => 'line ' + i);
  const out = row('output', { lines });
  assert.deepEqual(TM.outputLines(out, false), { lines: lines.slice(0, 12), toggle: 'show all 15' });
  assert.deepEqual(TM.outputLines(out, true), { lines, toggle: 'show 12' });
  assert.deepEqual(TM.outputLines(row('output', { lines: ['x'] }), false), { lines: ['x'], toggle: null });
  assert.equal(TM.quote('  The plan\n\n looks right. '), '"The plan looks right."');
  assert.equal(TM.oneLine('a\nb'), 'a ⏎ b');
  assert.deepEqual(TM.foldWords({ group: 'passed', words: 'passed', n: 10, eps: 10, calls: 12 }), { bold: '10 passed', calls: ' (12 calls)' });
  assert.deepEqual(TM.foldWords({ group: 'passed', words: 'passed', n: 10, eps: 0, calls: 12 }), { bold: '10 passed', calls: '' }, 'no episode, no calls');
  assert.deepEqual(TM.foldWords({ group: 'passed', words: 'passed', n: 2, eps: 2, calls: null }), { bold: '2 passed', calls: '' }, 'calls the page did not see');
  assert.equal(TM.foldState('notrun'), 'pending');
  assert.equal(TM.foldState('failed'), 'failed');
  assert.equal(TM.backWords({ to: 'plan', n: 1, max: 2 }), '1 of 2');
  assert.equal(TM.backWords({ to: 'plan', n: 3, max: null }), '3');
  assert.equal(TM.actLabel('earlier'), 'earlier rows');
  assert.equal(TM.actLabel('quiet'), 'show');
});

test('the flat view names an episode by its step and its step id', () => {
  assert.equal(TM.real('0001-01-01T00:00:00Z'), null, "Go's zero time");
  assert.equal(TM.real(at(1)), at(1));
  assert.equal(TM.real(''), null);
  assert.equal(TM.flatTime(null), Infinity);
  assert.equal(TM.nameOf(ep('region[0]/zone[1]', 1)), 'zone');
  const crumbs = [
    { key: 'region', label: 'region' },
    { key: 'region[0]', label: 'eu' },
    { key: 'region[0]/zone', label: 'zone' },
    { key: 'region[0]/zone[1]', label: 'eu/b' },
    { key: 'region[0]/zone[1]/canary', label: 'canary' },
  ];
  const e = ep('region[0]/zone[1]/canary', 2, { crumbs, many: true });
  const said = (p: { lead: string; parts: looprail.trailModel.IdPart[]; run: string }): string => p.lead + p.parts.map((x) => (x.slash ? '/' : '') + x.words).join('') + (p.run ? ' ' + p.run : '');
  assert.equal(said(TM.idParts(e, false)), 'region[eu]/zone[eu/b]/canary r2');
  assert.equal(said(TM.idParts(e, true)), '…/canary r2', 'short: the last step');
  assert.equal(said(TM.idParts(ep('check[1]', 1, { crumbs: [{ key: 'check', label: 'check' }, { key: 'check[1]', label: 'tls' }] }), true)), 'check[tls]', 'short keeps the step of an item');
  assert.equal(said(TM.idParts(ep('plan', 1, { crumbs: [{ key: 'plan', label: 'plan' }] }), true)), 'plan', 'nothing left out');
  assert.equal(TM.flatText(row('call', { text: 'a\n  b' })), 'a ⏎ b');
  assert.equal(TM.flatText(row('thought', { text: ' The plan\nlooks right. ' })), '"The plan ⏎ looks right."');
});

test('the flat view lists every line of the episodes by its time and rank', () => {
  const w1 = row('call', { id: 'w1', began: at(2) });
  const w2 = row('call', { id: 'w2', began: at(3) });
  const plan = ep('plan', 1, { rows: [w1, w2], earlier: 4, later: true, record: 'r9' });
  const check = ep('check', 1, { open: false, started: at(1), finished: at(6), state: 'failed', back: { to: 'plan', n: 1, max: 1 } });
  const items = ep('each', 1, { started: at(2.5), finished: null, live: true, folds: [{ group: 'passed', words: 'passed', n: 10, eps: 10, calls: 3 }], refold: 0, more: 2 });
  const o = (hide: boolean): looprail.trailModel.EntriesOpts => ({ hide, selRow: 'w2', selEp: 'check~1', says, error: (k) => (k === 'check' ? 'exit 1' : '') });
  const said = (l: looprail.trailModel.Entry[]): string[] =>
    l.map((x) => {
      const e = x.e.id;
      switch (x.is) {
        case 'start':
          return e + ' start' + (x.open ? ' open' : '');
        case 'folded':
          return e + ' folded ' + x.words + (x.marked ? ' marked' : '') + (x.open ? ' open' : '');
        case 'fold':
          return e + ' fold ' + x.fold.n;
        case 'refold':
          return e + ' refold ' + x.n;
        case 'gap':
          return e + ' gap ' + x.words + ' ' + x.act;
        case 'row':
          return e + ' row ' + x.row.id + (x.open ? ' open' : '');
        case 'end':
          return e + ' end ' + x.words;
        case 'back':
          return e + ' back ' + x.back.to;
      }
    });
  assert.deepEqual(said(TM.entries([plan, check, items], o(false))), [
    'plan~1 start',
    'check~1 start open',
    'check~1 folded is failed',
    'plan~1 gap 4 earlier rows earlier',
    'plan~1 row w1',
    'each~1 start',
    'each~1 fold 10',
    'each~1 gap 2 more items not drawn. more',
    'plan~1 row w2 open',
    'plan~1 gap Later rows are in the logs. later',
    'plan~1 end is passed',
    'check~1 end is failed: exit 1',
    'check~1 back plan',
  ]);
  assert.deepEqual(said(TM.entries([plan, check], o(true))), [
    'check~1 folded is failed marked open',
    'plan~1 gap 4 earlier rows earlier',
    'plan~1 row w1',
    'plan~1 row w2 open',
    'plan~1 gap Later rows are in the logs. later',
    'check~1 back plan',
  ], 'the step events hide, and the folded line takes the selection of its episode');
  assert.deepEqual(said(TM.entries([ep('a', 1, { loading: true, started: '0001-01-01T00:00:00Z', finished: null })], o(true))), ['a~1 gap Fetching its rows… null'], 'a start that is no time');
  assert.deepEqual(said(TM.entries([ep('a', 1, { starved: 3, error: 'boom' })], o(true))), ['a~1 gap 3 rows not drawn. show', 'a~1 gap boom null']);
});

test('the search box counts its matches', () => {
  const q = (more: Partial<looprail.trailModel.Query>): looprail.trailModel.Query => Object.assign({ q: 'tick', asked: true, busy: false, error: '', count: 120, capped: false, i: 0 }, more);
  assert.deepEqual(TM.counter(q({ q: '' })), { text: '', bad: false, title: '' });
  assert.deepEqual(TM.counter(q({})), { text: '1/120', bad: false, title: 'Match 1 of 120 in the run' });
  assert.deepEqual(TM.counter(q({ i: -1 })), { text: '–/120', bad: false, title: 'Match 0 of 120 in the run' });
  assert.deepEqual(TM.counter(q({ capped: true, count: 100 })), { text: '1/at least 100', bad: false, title: 'Match 1 of at least 100 in the run' });
  assert.equal(TM.counter(q({ asked: false })).text, '…', 'not asked yet');
  assert.equal(TM.counter(q({ busy: true, i: -1 })).text, '…', 'asking for the first match');
  assert.equal(TM.counter(q({ busy: true, i: 3 })).text, '4/120', 'asking for more');
  assert.deepEqual(TM.counter(q({ count: 0, i: -1 })), { text: 'no match', bad: false, title: '' });
  assert.deepEqual(TM.counter(q({ error: 'bad query' })), { text: 'bad query', bad: true, title: 'Match 1 of 120 in the run' });
});

test('gg and za count within 800 ms, and a hit lies under the header of its episode', () => {
  let c: looprail.trailModel.Chord = { key: '', at: 0 };
  let t = TM.twice(c, 'g', 1000);
  assert.equal(t.was, false);
  c = t.chord;
  t = TM.twice(c, 'g', 1799);
  assert.deepEqual(t, { was: true, chord: { key: '', at: 0 } });
  t = TM.twice({ key: 'g', at: 1000 }, 'g', 1800);
  assert.deepEqual(t, { was: false, chord: { key: 'g', at: 1800 } }, 'too late');
  assert.equal(TM.twice({ key: 'z', at: 1000 }, 'g', 1001).was, false, 'another key');
  const inside = (k: string, base: string): boolean => k.length > base.length && k.startsWith(base) && (k[base.length] === '/' || k[base.length] === '[');
  assert.equal(TM.under('check', 2, 'check', 2, inside), true, 'its own');
  assert.equal(TM.under('check', 2, 'check', 1, inside), false, 'another run');
  assert.equal(TM.under('check', 2, 'check[5]', 2, inside), true, 'an item of the run');
  assert.equal(TM.under('check', 2, 'check[5]', 1, inside), false, 'an item of another run');
  assert.equal(TM.under('region', 1, 'region[0]/zones', 3, inside), true, 'a step inside, whatever its loop');
  assert.equal(TM.under('region', 1, 'regions', 1, inside), false);
});

test('pieces cuts a text where the search matches, in any case', () => {
  assert.deepEqual(TM.pieces('Zones eu and zones us', 'zones'), [
    { text: '', hit: false },
    { text: 'Zones', hit: true },
    { text: ' eu and ', hit: false },
    { text: 'zones', hit: true },
    { text: ' us', hit: false },
  ]);
  assert.deepEqual(TM.pieces('nothing', 'x'), [{ text: 'nothing', hit: false }]);
  assert.deepEqual(TM.pieces('aaa', ''), [{ text: 'aaa', hit: false }], 'no search, no match');
});

test('each key of the trail acts by where it was pressed', () => {
  const s = (more?: Partial<looprail.trailModel.Keys>): looprail.trailModel.Keys => Object.assign({ z: false, collapsed: false, searching: false, selected: false, control: false, gg: false }, more);
  const cases: [string, Partial<looprail.trailModel.Keys>, string][] = [
    ['t', { collapsed: true }, 'panel'],
    ['/', { collapsed: true }, 'search'],
    ['j', { collapsed: true }, ''],
    ['a', { z: true }, 'fold'],
    ['a', {}, ''],
    ['z', {}, 'chord'],
    ['n', {}, 'next'],
    ['N', {}, 'prev'],
    ['Escape', { searching: true, selected: true }, 'clear'],
    ['Escape', { selected: true }, 'unselect'],
    ['Escape', {}, ''],
    ['j', {}, 'down'],
    ['k', {}, 'up'],
    ['g', {}, 'wait'],
    ['g', { gg: true }, 'top'],
    ['G', {}, 'bottom'],
    ['o', { control: true }, 'open'],
    ['Enter', {}, 'open'],
    ['Enter', { control: true }, ''],
    ['[', {}, 'back'],
    [']', {}, 'forth'],
    ['x', {}, ''],
  ];
  for (const [k, more, want] of cases) assert.equal(TM.action(k, s(more)), want, k + ' ' + JSON.stringify(more));
});
