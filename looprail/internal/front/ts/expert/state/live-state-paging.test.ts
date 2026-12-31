// Tests of the read of a run's state records, page by page, run by
// TestPageModulesInNode with node --test, with no page, no fetch and no
// jsdom: the paging of live-state-model.ts (reading and took) at its own
// PAGE, PAGES and WINDOW, on typed records, against the fake search the
// live page's checks answer with, render's testdata/checks/live-search.ts,
// which web's TestTheLivePreludeSearchesAsTheServerDoes holds to the
// server. Its cases are written out by hand. live-state-history.ts holds
// the same reads on a page, with the History it draws from them.
import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { load, withFault } from '../../load.ts';

const M = load('expert/state/live-state-model').stateModel;
type Window = looprail.stateModel.Window;

// Found is one record as the fake search reads it.
interface Found {
  id: string;
  text: string;
  kind?: string;
  step?: string;
  loop_path?: string;
  at?: string;
  [k: string]: unknown;
}
interface Answer {
  status: number;
  body: { error?: string; records?: Found[]; before?: string; after?: string; count?: number; capped?: boolean };
}
type Search = (records: readonly Found[], cap: number, params: URLSearchParams) => Answer;

// The fake lies on globalThis once its script ran; the path is worked out,
// so the type check of the tests does not take the script in.
const here = path.dirname(fileURLToPath(import.meta.url));
await import(withFault(path.join(here, '..', '..', '..', 'render', 'testdata', 'checks', ['live-search', 'ts'].join('.'))));
const fake = globalThis as unknown as { fakeSearch: Search; searchVisited: number; searchCompared: number };
const search = (records: readonly Found[], query: string): Answer => fake.fakeSearch(records, 10000, new URLSearchParams(query));
const ids = (a: Answer): string[] => (a.body.records ?? []).map((r) => r.id);

const at = (n: number): string => new Date(Date.UTC(2026, 10, 25, 10, 0, 0) + n * 10).toISOString();
// record is state record n of the run key, of the entry name.
const record = (n: number, name = 'passes', key = ''): LooprailRecord & Found =>
  ({
    v: 1,
    id: 's' + n,
    seq: n,
    at: at(n),
    session: 1,
    source: 'looprail',
    kind: 'state',
    step: key.replace(/@\d+/g, '') + 'pass',
    loop: 1,
    item: null,
    block: '',
    text: 'set ' + name,
    data: { op: 'set', name, value: n },
    ...(key ? { loop_path: key + 'pass' } : {}),
  }) as LooprailRecord & Found;
const run = (from: number, to: number, name?: string, key?: string): (LooprailRecord & Found)[] => Array.from({ length: to - from + 1 }, (_, i) => record(from + i, name, key));

test('the search pages before, after and around a record, newest first, with the cursors to what is left', () => {
  const r = run(1, 8);
  // [query, ids, before, after], each worked out by hand.
  const cases: [string, string[], string, string][] = [
    ['limit=3', ['s8', 's7', 's6'], 's6', ''],
    ['limit=8', ['s8', 's7', 's6', 's5', 's4', 's3', 's2', 's1'], '', ''],
    ['before=s4&limit=2', ['s3', 's2'], 's2', 's3'],
    ['before=s2&limit=5', ['s1'], '', 's1'],
    ['before=s1', [], '', ''],
    ['after=s4&limit=2', ['s6', 's5'], 's5', 's6'],
    ['after=s7&limit=5', ['s8'], 's8', ''],
    ['after=s8', [], '', ''],
    ['around=s4&limit=3', ['s5', 's4', 's3'], 's3', 's5'],
    ['around=s4&limit=4', ['s6', 's5', 's4', 's3'], 's3', 's6'],
    ['around=s8&limit=3', ['s8', 's7', 's6'], 's6', ''],
    ['around=s1&limit=3', ['s3', 's2', 's1'], '', 's3'],
  ];
  for (const [query, want, before, after] of cases) {
    const a = search(r, query);
    assert.equal(a.status, 200, query);
    assert.deepEqual(ids(a), want, query);
    assert.equal(a.body.before, before, query + ' before');
    assert.equal(a.body.after, after, query + ' after');
  }
});

test('the search filters before it pages, counts what matches, and refuses a cursor that names no record', () => {
  // The odd records are of the nested run ticket@1[0]/.
  const r = run(1, 8).map((x, i) => (i % 2 ? x : record(i + 1, 'passes', 'ticket@1[0]/')));
  assert.deepEqual(ids(search(r, 'step=ticket&limit=2')), ['s7', 's5']);
  assert.deepEqual(ids(search(r, 'step=ticket&before=s5&limit=5')), ['s3', 's1']);
  // A cursor may be a record the filter leaves out.
  assert.deepEqual(ids(search(r, 'step=ticket&after=s4&limit=5')), ['s7', 's5']);
  assert.deepEqual(search(r, 'step=ticket&count=1').body.count, 4);
  assert.deepEqual(search(r, 'step=ticket&count=1').body.capped, false);
  for (const way of ['before', 'after', 'around']) assert.deepEqual(search(r, way + '=s99'), { status: 400, body: { error: way + ' is no record id' } }, way);
});

test('records that share a tick keep their order, and a repeated id is the first', () => {
  const r = run(1, 6);
  r[3].at = r[4].at = r[2].at;
  assert.deepEqual(ids(search(r, 'around=s4&limit=3')), ['s5', 's4', 's3']);
  assert.deepEqual(ids(search(r, 'after=s3&limit=2')), ['s5', 's4']);
  const twice = [record(1), record(2), { ...record(3), id: 's1' }, record(4)];
  assert.deepEqual(ids(search(twice, 'after=s1&limit=5')), ['s4', 's1', 's2']);
});

test('a change to the records is searched anew, wherever it is, and a record the search indexed cannot change in place', () => {
  // s3 is a step record, which kind=state leaves out.
  const r = run(1, 6);
  r[2] = { ...r[2], kind: 'step' };
  assert.deepEqual(ids(search(r, 'kind=state&limit=10')), ['s6', 's5', 's4', 's2', 's1']);
  // A record added is found, by the same filter as before.
  r.push(record(7));
  assert.deepEqual(ids(search(r, 'kind=state&limit=2')), ['s7', 's6']);
  // What the search indexed is frozen: a change in place fails at once.
  assert.throws(() => {
    r[2].kind = 'state';
  }, TypeError);
  // A changed copy in the place of a record it never answered with, which
  // now matches, is found, before and after its place too.
  r[2] = { ...r[2], kind: 'state' };
  assert.deepEqual(ids(search(r, 'kind=state&limit=10')), ['s7', 's6', 's5', 's4', 's3', 's2', 's1']);
  assert.deepEqual(ids(search(r, 'kind=state&before=s4&limit=1')), ['s3']);
  assert.deepEqual(ids(search(r, 'kind=state&after=s2&limit=1')), ['s3']);
  // One that no longer matches is gone, and its id with it.
  r[5] = { ...record(6), id: 'x6', kind: 'step' };
  assert.deepEqual(ids(search(r, 'kind=state&limit=2')), ['s7', 's5']);
  assert.equal(search(r, 'after=s6').status, 400);
  assert.deepEqual(ids(search(r, 'after=x6')), ['s7']);
  // A splice moves the places.
  r.splice(1, 2);
  assert.deepEqual(ids(search(r, 'kind=state&limit=10')), ['s7', 's5', 's4', 's1']);
  // A shorter array, grown back to the length the search indexed.
  r.length = 2;
  r.push(record(10), record(11), record(12));
  assert.equal(r.length, 5);
  assert.deepEqual(ids(search(r, 'kind=state&limit=10')), ['s12', 's11', 's10', 's4', 's1']);
  assert.equal(search(r, 'around=s7').status, 400);
});

// Read is a read of the run's records driven to its end: the pages it
// asked for, the records the search read and the places it compared with
// those it indexed, and the reply it ended on.
interface Read {
  asks: string[];
  visited: number;
  compared: number;
  ms: { search: number; took: number };
  status: number;
}

// read reads the records the window c lacks of the run key, as
// live-state.ts's read does, from records, answered by the fake search.
function read(c: Window, records: readonly Found[], key = ''): Read {
  const out: Read = { asks: [], visited: fake.searchVisited, compared: fake.searchCompared, ms: { search: 0, took: 0 }, status: 200 };
  let { r, ask } = M.reading(c);
  for (let next: looprail.stateModel.Ask | null = ask; next; ) {
    const q = new URLSearchParams({ kind: 'state', limit: String(M.PAGE), ...(key ? { step: key.replace(/\/$/, '') } : {}), ...next });
    out.asks.push(q.toString());
    let t = performance.now();
    const a = fake.fakeSearch(records, 10000, q);
    out.ms.search += performance.now() - t;
    if (a.status !== 200) {
      out.status = a.status;
      break;
    }
    t = performance.now();
    next = M.took(c, r, a.body as looprail.stateModel.Page);
    out.ms.took += performance.now() - t;
  }
  out.visited = fake.searchVisited - out.visited;
  out.compared = fake.searchCompared - out.compared;
  return out;
}

const empty = (): Window => ({ records: [], newest: '', cut: false });

test('a first read reads PAGES pages back from the newest and is cut, and the next reads only the newer pages, forgetting the oldest past the window', (t) => {
  assert.equal(M.PAGE * M.PAGES, M.WINDOW);
  // 4 records older than the window, then 50,000: the cap of the page.
  const records = run(1, 50004);
  const c = empty();
  const first = read(c, records);
  assert.equal(first.status, 200);
  assert.equal(first.asks.length, 50);
  assert.ok(!first.asks[0].includes('before') && first.asks.slice(1).every((q) => q.includes('before=')), first.asks.slice(0, 2).join(' | '));
  assert.equal(c.cut, true);
  assert.equal(c.records.length, 50000);
  assert.equal(c.records[0].id, 's5');
  assert.equal(c.newest, 's50004');
  // Each record is read once for its id and once for the filter: no page
  // filters the array again. Each page only compares each place with the
  // record indexed there, to see that none changed.
  assert.equal(first.visited, 2 * records.length, 'the first read read ' + first.visited + ' records');
  assert.equal(first.compared, 49 * records.length, 'the first read compared ' + first.compared + ' places');
  t.diagnostic(`50,004 records: 50 pages back, ${first.visited} records read, ${first.compared} places compared, search ${first.ms.search.toFixed(1)} ms, took ${first.ms.took.toFixed(1)} ms`);

  // Nothing newer: one page after the newest, which keeps nothing.
  const none = read(c, records);
  assert.deepEqual(none.asks, ['kind=state&limit=1000&after=s50004']);
  assert.equal(c.records.length, 50000);
  assert.equal(none.visited, 0, 'an empty read read ' + none.visited);

  // 50,000 more: 50 pages after, each kept as it comes, the window held
  // at 50,000 by forgetting the oldest every two pages.
  records.push(...run(50005, 100004));
  const later = read(c, records);
  assert.equal(later.asks.length, 50);
  assert.equal(later.asks[0], 'kind=state&limit=1000&after=s50004');
  assert.equal(later.asks[1], 'kind=state&limit=1000&after=s51004');
  assert.equal(c.records.length, 50000);
  assert.equal(c.records[0].id, 's50005');
  assert.equal(c.newest, 's100004');
  assert.equal(c.cut, true);
  assert.equal(later.visited, 2 * 50000, 'the later read read ' + later.visited + ' records');
  t.diagnostic(`100,004 records: 50 pages after, ${later.visited} records read, ${later.compared} places compared, search ${later.ms.search.toFixed(1)} ms, took ${later.ms.took.toFixed(1)} ms`);

  // A first read at 100,004 records reads the newest 50 pages alone.
  const anew = empty();
  const whole = read(anew, records);
  assert.equal(whole.asks.length, 50);
  assert.equal(anew.records[0].id, 's50005');
  assert.equal(anew.records.length, 50000);
  t.diagnostic(`100,004 records, first read: ${whole.visited} records read, ${whole.compared} places compared, search ${whole.ms.search.toFixed(1)} ms, took ${whole.ms.took.toFixed(1)} ms`);

  // Ingestion and eviction apart: a page kept under the window, and one
  // that passes it by a page, at the full window.
  const full: Window = { records: anew.records.slice(), newest: anew.newest, cut: false };
  const page = run(100005, 100004 + M.PAGE).reverse();
  let t0 = performance.now();
  M.keep(full, page, M.WINDOW, M.PAGE);
  const ingest = performance.now() - t0;
  assert.equal(full.records.length, M.WINDOW + M.PAGE);
  t0 = performance.now();
  M.keep(full, run(100005 + M.PAGE, 100004 + 2 * M.PAGE).reverse(), M.WINDOW, M.PAGE);
  const evict = performance.now() - t0;
  assert.equal(full.records.length, M.WINDOW);
  assert.equal(full.records[0].id, 's' + (100004 + 2 * M.PAGE - M.WINDOW + 1));
  t.diagnostic(`a page kept: ${ingest.toFixed(2)} ms; a page kept past the window, with the eviction: ${evict.toFixed(2)} ms`);
});

test("a read of a run's records reads only that run's, and one with fewer than the window is whole", () => {
  const records = [...run(1, 30), ...run(31, 40, 'passes', 'ticket@1[0]/'), ...run(41, 45)];
  const c = empty();
  const got = read(c, records, 'ticket@1[0]/');
  assert.equal(got.asks.length, 1);
  assert.equal(c.cut, false);
  assert.deepEqual(
    c.records.map((r) => r.id),
    run(31, 40).map((r) => r.id),
  );
  const top = empty();
  read(top, records);
  assert.equal(top.records.length, 45);
});

test('a stale page keeps nothing and asks again after the newest kept, and a first read that finds the window filled meanwhile reads on from it', () => {
  const c: Window = { records: run(1, 3), newest: 's3', cut: false };
  const { r } = M.reading(c);
  // Another read kept s4 meanwhile; the page that answered after=s3 is
  // stale.
  M.keep(c, [record(4)], M.WINDOW, M.PAGE);
  assert.deepEqual({ ...M.took(c, r, { records: [record(5), record(4)], after: '' }) }, { after: 's4' });
  assert.deepEqual(
    c.records.map((x) => x.id),
    ['s1', 's2', 's3', 's4'],
  );
  assert.equal(M.took(c, r, { records: [record(5)], after: '' }), null);
  assert.equal(c.newest, 's5');

  const fresh = empty();
  const first = M.reading(fresh);
  assert.deepEqual({ ...first.ask }, {});
  // Another read filled the window, not cut, while this one found a page
  // that has older records past PAGES: it keeps none of its pages, and the
  // window is not cut by them.
  M.keep(fresh, [record(2), record(1)], M.WINDOW, M.PAGE);
  for (let p = 1; p < M.PAGES; p++) assert.ok(M.took(fresh, first.r, { records: [record(2)], before: 's2' }));
  assert.deepEqual({ ...M.took(fresh, first.r, { records: [record(2), record(1)], before: 's1' }) }, { after: 's2' });
  assert.equal(first.r.cut, true);
  assert.equal(fresh.cut, false);
  assert.deepEqual(
    fresh.records.map((x) => x.id),
    ['s1', 's2'],
  );
  assert.equal(M.took(fresh, first.r, { records: [], after: '' }), null);
  assert.equal(fresh.records.length, 2);
});

test('a refused cursor ends the read: a first read keeps nothing, a later one keeps the pages it read before', () => {
  const records = run(1, 2500);
  const c = empty();
  read(c, records);
  assert.equal(c.records.length, 2500);
  // The search no longer holds the newest kept, so after names no record.
  const other = run(1, 2400);
  const refused = read(c, other);
  assert.equal(refused.status, 400);
  assert.equal(c.records.length, 2500);
  assert.equal(c.newest, 's2500');
  // A later read whose second page is refused keeps the first.
  records.push(...run(2501, 4000));
  const { r, ask } = M.reading(c);
  const page = search(records, new URLSearchParams({ kind: 'state', limit: String(M.PAGE), ...ask }).toString());
  assert.deepEqual({ ...M.took(c, r, page.body as looprail.stateModel.Page) }, { after: 's3500' });
  assert.equal(c.newest, 's3500');
  assert.equal(search(other, 'after=s3500').status, 400);
  assert.equal(c.records.length, 3500);
});

test('the changes that share a tick are all counted, and those after the view are not', () => {
  // merged changed at s1, then twice at once at s2 and s3, then s4.
  const mine = [record(1, 'merged'), record(2, 'merged'), record(3, 'merged'), record(4, 'merged')];
  mine[2].at = mine[1].at;
  assert.equal(M.counted({ at: mine[1].at }, mine, mine[0]), 3);
  assert.equal(M.counted({ at: mine[0].at }, mine, mine[0]), 1);
  assert.equal(M.counted({ at: mine[3].at }, mine, mine[0]), 4);
  // A view ahead of the records: unknown.
  assert.equal(M.counted({ at: at(9) }, mine, mine[0]), null);
  // A view older than the oldest read, with no record of the entry: none.
  assert.equal(M.counted({ at: at(0) }, [], mine[0]), 0);
  assert.equal(M.lacking(true, 3, 10), 7);
  assert.equal(M.lacking(true, null, 10), null);
  assert.equal(M.lacking(false, null, 10), 0);
});
