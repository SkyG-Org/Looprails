// Tests of live-records-model.ts, run by TestPageModulesInNode with
// node --test: the rules the trail reads the run's log records by, with no
// page under them.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const M = load('expert/records/live-records-model').recordsModel;

const at = (s: number): string => new Date(Date.UTC(2026, 10, 12, 1, 0, 0) + s * 1000).toISOString();
let seq = 0;
const rec = (step: string, source: string, kind: string, text: string, more?: Partial<LooprailRecord>): LooprailRecord =>
  Object.assign({ v: 1, id: 'r' + ++seq, seq, at: at(seq), session: 1, source, kind, step, loop: 1, item: null, block: '', text, data: null }, more);

test('a record has its id, node key and step run', () => {
  const r = rec('check', 'shell', 'call', 'sh x', { item: 2, loop: 3 });
  assert.equal(M.key(r), 'check[2]');
  assert.equal(M.runOf(r), 'check[2]~3');
  assert.equal(M.id({ ...r, id: '' }), 'check#' + r.seq);
  assert.equal(M.key({ ...r, item: null, step: '' }), '');
});

test('a key has its parent and its subtree', () => {
  assert.equal(M.parent(''), null);
  assert.equal(M.parent('plan'), '');
  assert.equal(M.parent('region[0]'), 'region');
  assert.equal(M.parent('region[0]/zone[1]/canary'), 'region[0]/zone[1]');
  assert.ok(M.inside('region[0]/zone', 'region'));
  assert.ok(M.inside('region[0]', 'region'));
  assert.ok(!M.inside('regional', 'region'));
  assert.ok(!M.inside('region', 'region'));
  assert.ok(M.inside('a', ''));
  assert.ok(!M.inside('', ''));
  assert.deepEqual(M.parse('rollout[7]'), { name: 'rollout', item: 7 });
  assert.deepEqual(M.parse('a/b'), { name: 'a/b', item: null });
});

test('a call ends failed by its source: an exit, a status, an error or the word failed', () => {
  assert.equal(M.ending(rec('s', 'shell', 'result', 'exit 0')).failed, false);
  assert.equal(M.ending(rec('s', 'shell', 'result', 'exit 1')).failed, true);
  assert.equal(M.ending(rec('s', 'shell', 'result', 'done', { data: { exit: 0 } })).failed, false);
  assert.equal(M.ending(rec('s', 'api', 'result', '200', { data: { status: 200 } })).failed, false);
  assert.equal(M.ending(rec('s', 'api', 'result', '503', { data: { status: 503 } })).failed, true);
  assert.equal(M.ending(rec('s', 'api', 'result', '', { data: { not_yet: true } })).failed, false);
  assert.equal(M.ending(rec('s', 'mcp', 'result', 'ok', { data: { is_error: true } })).failed, true);
  assert.equal(M.ending(rec('s', 'agent', 'result', 'failed: no')).failed, true);
  assert.equal(M.ending(rec('s', 'agent', 'result', 'done: Read')).failed, false);
});

test('records fold into rows: pairs, blocks and single records, and no step record', () => {
  const rows = M.fold([
    rec('plan', 'looprail', 'step', 'passed'),
    rec('plan', 'shell', 'call', 'sh plan.sh', { data: { index: 0 } }),
    rec('plan', 'shell', 'result', 'exit 0', { data: { index: 0, exit: 0 } }),
    rec('check', 'agent', 'thought', 'The canary ', { item: 0, block: 'b1' }),
    rec('check', 'agent', 'thought', 'pins two zones.', { item: 0, block: 'b1' }),
    rec('check', 'agent', 'call', 'Read', { item: 1, data: { id: 't1' } }),
    rec('check', 'agent', 'result', 'done: Read', { item: 1, data: { id: 't1' } }),
    rec('check', 'api', 'call', 'POST x', { item: 2 }),
    rec('check', 'api', 'result', '200', { item: 2, data: { status: 200 } }),
    rec('probe', 'shell', 'output', 'GET /health\n503 Service', { block: 'o1', data: { index: 0 } }),
    rec('probe', 'shell', 'output', ' Unavailable\n', { block: 'o1', data: { index: 0 } }),
    rec('probe', 'agent', 'file', 'deploy.yaml'),
  ]);
  assert.deepEqual(
    rows.map((w) => [w.key, w.type, w.text, w.open, w.failed]),
    [
      ['plan', 'shell call', 'sh plan.sh', false, false],
      ['check[0]', 'agent thought', 'The canary pins two zones.', false, false],
      ['check[1]', 'agent call', 'Read', false, false],
      ['check[2]', 'api call', 'POST x', false, false],
      ['probe', 'shell output', 'GET /health\n503 Service Unavailable\n', false, true],
      ['probe', 'agent file', 'deploy.yaml', false, false],
    ],
  );
  assert.deepEqual(rows[4].lines, ['GET /health', '503 Service Unavailable']);
  assert.equal(rows[0].ids.length, 2);
  assert.equal(rows[0].end?.text, 'exit 0');
});

test('a row keeps the first and the newest ids, and the end of a long text', () => {
  const f = M.folder();
  const first = f.add(rec('a', 'agent', 'message', 'x'.repeat(M.TEXT - 1), { block: 'm' }));
  assert.ok(first?.fresh);
  for (let i = 0; i < M.IDS + 5; i++) f.add(rec('a', 'agent', 'message', 'yz', { block: 'm' }));
  const w = first.row;
  assert.equal(w.ids.length, M.IDS);
  assert.equal(w.ids[0], first.row.id);
  assert.equal(w.text.length, M.TEXT);
  assert.ok(w.cut && w.text.endsWith('yz'));
  assert.equal(f.size(), 2);
});

test('a folder holds at most OPEN calls and blocks open', () => {
  const f = M.folder();
  for (let i = 0; i < M.OPEN + 50; i++) f.add(rec('a', 'shell', 'call', 'sh', { data: { index: i } }));
  assert.ok(f.size() <= M.OPEN);
  // The oldest call was forgotten, so its result makes a row of its own.
  assert.equal(f.add(rec('a', 'shell', 'result', 'exit 0', { data: { index: 0, exit: 0 } }))?.fresh, true);
});

test('a row joins a node newest as the latest, a fetched one where its time puts it, three at most', () => {
  const row = (id: string, s: number): looprail.recordsModel.Row => Object.assign(M.make(rec('a', 'shell', 'call', id, { at: at(s) })), { id, ids: [id] });
  const list: looprail.recordsModel.Row[] = [];
  assert.ok(M.insert(list, row('a', 10), true));
  assert.ok(M.insert(list, row('b', 30), true));
  assert.ok(M.insert(list, row('c', 20), false));
  assert.deepEqual(
    list.map((w) => w.id),
    ['a', 'c', 'b'],
  );
  assert.ok(!M.insert(list, row('c', 20), true));
  assert.ok(M.insert(list, row('d', 5), false));
  assert.deepEqual(
    list.map((w) => w.id),
    ['a', 'c', 'b'],
  );
  assert.ok(M.insert(list, row('e', 40), true));
  assert.deepEqual(
    list.map((w) => w.id),
    ['c', 'b', 'e'],
  );
  assert.ok(M.rolls(row('new', 50), row('old', 1), true));
  assert.ok(!M.rolls(row('new', 50), row('old', 1), false));
  assert.ok(M.rolls(row('old', 1), row('new', 50), false));
  assert.ok(M.rolls(undefined, row('x', 1), false));
});

test('a step record says its run’s status, input, error and outcome', () => {
  const r = rec('plan', 'looprail', 'step', 'failed', { data: { status: 'failed', input: 'true', error: 'exit 1' } });
  assert.deepEqual(M.stepStatus(r), { status: 'failed', input: 'true', error: 'exit 1', outcome: '', at: r.at, id: r.id });
});

test('crumbs name the steps and items below a base', () => {
  const label = (step: string, i: number): string => step + '#' + i;
  assert.deepEqual(M.crumbs('region[0]/zone[1]/canary', '', label), ['region region#0', 'zone region[0]/zone#1', 'canary']);
  assert.deepEqual(M.crumbs('region[0]/zone[1]/canary', 'region[0]/zone', label), ['region[0]/zone#1', 'canary']);
});

test('a node was given the inputs its step reads, a looprail item its own, and each', () => {
  const all = { '': { task: 'x', mode: 'deep' }, 'region[0]/': { region: 'eu' }, 'region[0]/zone/': { zone: 'b' } };
  assert.deepEqual(M.given('plan', M.parse('plan'), false, all, null, null), { task: 'x', mode: 'deep' });
  assert.deepEqual(M.given('plan', M.parse('plan'), false, all, ['inputs.mode', 'steps.a.outputs.b'], null), { mode: 'deep' });
  assert.deepEqual(M.given('region[0]', M.parse('region[0]'), true, all, null, '{"region":"eu"}'), { region: 'eu', each: { region: 'eu' } });
  assert.deepEqual(M.given('check[1]', M.parse('check[1]'), false, all, [], 'not json'), { each: 'not json' });
  assert.equal(
    M.oneLine({ b: 'x'.repeat(50), a: 1, token: 's3cret' }, (v, k) => (k === 'token' ? '••••' : v)),
    'a=1, b="' + 'x'.repeat(38) + '…, token="••••"',
  );
});

test('the runs of a node say how they went', () => {
  const t = (st: string, bad = 1): looprail.recordsModel.Try => ({ st, bad, from: null, to: null, rec: { status: st, items: [] } as unknown as looprail.items.Run });
  const says = (st: string): string => 'is ' + st;
  assert.equal(M.said([t('passed')], says), '✓');
  assert.equal(M.said([t('failed', 2)], says), '✗2');
  assert.equal(M.said([t('failed'), t('passed')], says), '✗1 on try 1, then ✓');
  assert.equal(M.said([t('passed'), t('running')], says), '2 runs, is running');
});

test('the calls seen count a node own up to its loop and a nested run all', () => {
  const calls = new Map([
    ['check', new Map([[1, 2], [2, 3]])],
    ['check[1]', new Map([[1, 1]])],
    ['check/inner', new Map([[5, 4]])],
    ['other', new Map([[1, 9]])],
  ]);
  assert.equal(M.seen(calls, 'check', 'check', 1), 2 + 1 + 4);
  assert.equal(M.seen(calls, 'check', 'check', 2), 2 + 3 + 1 + 4);
  assert.deepEqual(M.loops(2, 2, false), [null]);
  assert.deepEqual(M.loops(2, 3, false), [1, 2]);
  assert.deepEqual(M.loops(1, undefined, false), [1]);
  assert.deepEqual(M.loops(1, 3, true), [null]);
});

test('a search asks by step and item, its loop where the records carry it, at its address', () => {
  assert.deepEqual(M.filter(M.parse('check[1]'), false, 'check[1]', 2), { step: 'check', item: 1, loop: 2 });
  assert.deepEqual(M.filter(M.parse('region[0]'), true, 'region[0]', 2), { step: 'region[0]' });
  assert.deepEqual(M.filter(M.parse(''), false, '', null), {});
  assert.equal(M.query({ step: 'a', kind: ['call', 'result'], q: '' }, { limit: 5, before: 'r3', count: 1 }), 'content?of=search&step=a&kind=call%2Cresult&limit=5&before=r3&count=1');
  assert.equal(M.query({ source: '!step' }), 'content?of=search&source=%21step');
});

test('a reply gives its page, its rows oldest first, and its count', () => {
  const a = rec('a', 'shell', 'call', 'one', { data: { index: 0 } });
  const b = rec('a', 'shell', 'result', 'exit 0', { data: { index: 0, exit: 0 } });
  const p = M.pageOf({ records: [b, a], before: 'x', count: 7, capped: true });
  assert.deepEqual([p.rows.length, p.rows[0].text, p.before, p.after, p.count, p.capped], [1, 'one', 'x', '', 7, true]);
  assert.equal(M.pageOf({ records: [a] }).count, undefined);
  assert.deepEqual(M.pageOf({ error: 'bad' }), { error: 'bad', records: [], rows: [], before: '', after: '', count: 0, capped: false });
  assert.deepEqual(M.countOf({ count: 3 }), { count: 3, capped: false });
  assert.deepEqual(M.countOf({ error: 'no' }), { error: 'no', count: 0, capped: false });
});

test('what is held of a step is its own, its runs and its items, never a step it prefixes', () => {
  assert.ok(M.mine('check', 'check'));
  assert.ok(M.mine('check', 'check~2'));
  assert.ok(M.mine('check', 'check[1]'));
  assert.ok(!M.mine('check', 'checks'));
  assert.ok(!M.mine('check', 'check/inner'));
});
