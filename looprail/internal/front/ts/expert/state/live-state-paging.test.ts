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
import { after, test } from 'node:test';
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
// They are the only globals a test puts on the process's globalThis, which
// the pure batch's other files share, so the file takes them off as its
// tests end, as batch.ts asks.
after(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  for (const k of ['fakeSearch', 'searchVisited', 'searchCompared']) delete g[k];
});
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

// flush lets every reply already given run on.
const flush = (): Promise<void> => new Promise<void>((ok) => setImmediate(ok));

// reads is the run's reads on the window c as live-state.ts's caught and
// read drive them, through inTurn and took, with each search waiting until
// the test answers it from records: asked are the queries asked, oldest
// first, and answer gives the oldest one that waits its page.
function reads(c: Window, records: readonly Found[]) {
  const asked: string[] = [];
  const waiting: { q: URLSearchParams; give: (a: Answer) => void }[] = [];
  const turn: looprail.stateModel.Turn<number> = { busy: null, next: null };
  const search = (ask: looprail.stateModel.Ask): Promise<Answer> =>
    new Promise<Answer>((give) => {
      const q = new URLSearchParams({ kind: 'state', limit: String(M.PAGE), ...ask });
      asked.push(q.toString());
      waiting.push({ q, give });
    });
  const one = (): Promise<number> => {
    const { r, ask } = M.reading(c);
    const page = (at: looprail.stateModel.Ask): Promise<number> =>
      search(at).then((a) => {
        if (a.status !== 200) return a.status;
        const next = M.took(c, r, a.body as looprail.stateModel.Page);
        return next ? page(next) : 200;
      });
    return page(ask);
  };
  const answer = async (): Promise<void> => {
    await flush();
    const w = waiting.shift();
    assert.ok(w, 'no search waits; asked ' + asked.join(' | '));
    w.give(fake.fakeSearch(records, 10000, w.q));
    await flush();
  };
  return { asked, waiting, read: () => M.inTurn(turn, one), answer };
}

test('a read asked for while one of the run is under way waits for it, and those asked meanwhile share one read after it, so no page answers an older window', async () => {
  const records = run(1, 1500);
  const c = empty();
  const h = reads(c, records);
  const first = h.read();
  const second = h.read();
  const third = h.read();
  assert.equal(second, third, 'the reads asked for meanwhile share one');
  await flush();
  assert.deepEqual(h.asked, ['kind=state&limit=1000']);
  assert.equal(h.waiting.length, 1);
  // Records come while the first read is under way.
  records.push(...run(1501, 1600));
  await h.answer();
  assert.deepEqual(h.asked.slice(1), ['kind=state&limit=1000&before=s601']);
  assert.equal(h.waiting.length, 1, 'only the read under way asks');
  await h.answer();
  assert.equal(await first, 200);
  assert.equal(c.records.length, 1600);
  // Then the shared read, after the newest the first kept.
  await flush();
  assert.deepEqual(h.asked.slice(2), ['kind=state&limit=1000&after=s1600']);
  await h.answer();
  assert.equal(await second, 200);
  assert.equal(h.waiting.length, 0);
  assert.equal(new Set(c.records.map((x) => x.id)).size, 1600, 'a record kept twice');
  assert.equal(c.cut, false);
  // Once none is under way, a read starts at once.
  const fourth = h.read();
  await flush();
  assert.deepEqual(h.asked.slice(3), ['kind=state&limit=1000&after=s1600']);
  await h.answer();
  assert.equal(await fourth, 200);
  assert.equal(c.records.length, 1600);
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
