// live-records turns the run's log records, which live.ts hands on, into
// what the live trail draws: rows, each node's newest rows, the joins a
// record lacks, a node's summary and a client for search. It draws nothing,
// and holds only what is bounded by the nodes of the run, never the run.
// It is looprail.records, and the rules it reads records by are
// live-records-model.ts's, looprail.recordsModel.
//
// A node key names a node the way a record does: its step, as checks[1]/probe,
// with [<item>] when it has an item, as preflight[7]. A node's subtree is the
// keys that start with its key and then / or [. A step run is a key and a
// loop.
//
//   id(r), key(r), runOf(r)  A record's identity, node key and step run.
//   parent(k), inside(k, b)  A key's parent, '' for a top step, and whether k
//                            lies in b's subtree.
//   fold(records)            The rows of records given oldest first. A row
//                            is a call with its result, a block of thought,
//                            message or output pieces, or one record; a step
//                            record is no row.
//   rows(k)                  The newest NEWEST rows of node k, oldest first.
//   latest(k)                { row, path } of the newest row in k's subtree,
//                            with its path below k in short crumbs.
//   status(k, loop)          The last step record of the step run.
//   ask(k)                   Fetches the newest rows of a node with none.
//   onChange(fn)             fn(keys), once per animation frame, with the
//                            node keys whose rows, status or count changed.
//   join(k, loop)            What the design and the step views say of a
//                            node: kind, name, view, label, inputs, crumbs.
//   crumbs(k, base)          The steps and item labels of k below base.
//   summary(k, loop)         The one-line summary of a settled node.
//   search                   filter(k, loop), page(f, at), count(f).
//   held()                   How much it holds, by kind.
namespace looprail.records {
  const M = looprail.recordsModel;

  export type Ending = looprail.recordsModel.Ending;
  export type Row = looprail.recordsModel.Row;
  export type Status = looprail.recordsModel.Status;
  export type Filter = looprail.recordsModel.Filter;
  export type At = looprail.recordsModel.At;
  export type Reply = looprail.recordsModel.Reply;
  export type Page = looprail.recordsModel.Page;
  export type Count = looprail.recordsModel.Count;
  type Parsed = looprail.recordsModel.Parsed;
  type Try = looprail.recordsModel.Try;

  // Latest is the newest row in a node's subtree, with its path below the
  // node in short crumbs.
  export interface Latest {
    row: Row;
    path: string;
  }

  // Join is what the design and the step views say of a node in a loop.
  export interface Join {
    key: string;
    loop: number | null | undefined;
    name: string;
    item: number | null;
    kind: string | null | undefined;
    title: string;
    step: LooprailDesignStep | null;
    view: LooprailStepView | null;
    label: string | null;
    inputs: Record<string, unknown>;
    // input is what the node was given, in words, and given the same as a
    // value, which looprail.json.value draws: the record's input text, or
    // its inputs.
    input: string;
    given: unknown;
    crumbs: string;
    path: string;
  }

  // Held is how much it holds, by kind.
  export interface Held {
    records: number;
    nodes: number;
    rows: number;
    latest: number;
    open: number;
    steps: number;
    calls: number;
    counts: number;
  }

  // Tally is a count of calls, capped when a search stopped short.
  interface Tally {
    n: number;
    capped: boolean;
  }

  const newest = new Map<string, Row[]>();
  const up = new Map<string, Row>();
  const steps = new Map<string, Status>();
  const calls = new Map<string, Map<number, number>>();
  const counts = new Map<string, Partial<Tally>>();
  const asked = new Set<string>();
  const changed = new Set<string>();
  const hearers: ((keys: Set<string>) => void)[] = [];
  let queued = false;
  const fed = M.folder();

  function given<T>(x: T | null | undefined): x is T {
    return x !== undefined && x !== null;
  }

  export const id = M.id;
  export const key = M.key;
  export const runOf = M.runOf;
  export const parent = M.parent;
  export const inside = M.inside;
  export const fold = M.fold;

  // ---- each node's newest ----

  function mark(k: string): void {
    changed.add(k);
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const keys = new Set(changed);
      changed.clear();
      hearers.forEach((fn) => {
        try {
          fn(keys);
        } catch (e) {
          setTimeout(() => {
            throw e;
          });
        }
      });
    });
  }

  // place puts a row among its node's newest and rolls it up to each
  // parent: a live row as the newest, a fetched one where its time puts it.
  function place(w: Row, isLive: boolean): void {
    const list = newest.get(w.key) || [];
    if (!M.insert(list, w, isLive)) return;
    newest.set(w.key, list);
    mark(w.key);
    for (let a = parent(w.key); a !== null; a = parent(a)) {
      if (M.rolls(up.get(a), w, isLive)) {
        up.set(a, w);
        mark(a);
      }
    }
  }

  function touched(w: Row): void {
    mark(w.key);
    for (let a = parent(w.key); a !== null; a = parent(a)) if (up.get(a) === w) mark(a);
  }

  function take(r: LooprailRecord): void {
    if (r.source === 'looprail' && r.kind === 'step') {
      steps.set(runOf(r), M.stepStatus(r));
      mark(key(r));
      return;
    }
    const got = fed.add(r);
    if (!got) return;
    if (r.kind === 'call') {
      const k = key(r);
      const by = calls.get(k) || new Map<number, number>();
      by.set(r.loop || 0, (by.get(r.loop || 0) || 0) + 1);
      calls.set(k, by);
    }
    if (got.fresh) place(got.row, true);
    else touched(got.row);
  }

  export function rows(k: string): Row[] {
    return (newest.get(k) || []).slice();
  }

  export function latest(k: string): Latest | null {
    const w = up.get(k);
    return w ? { row: w, path: looprail.kit.short(crumbs(w.key, k)) } : null;
  }

  export function status(k: string, loop: number | null | undefined): Status | null {
    return steps.get(k + '~' + loop) || null;
  }

  // ask fetches the newest rows of a node the page has none of, once.
  export function ask(k: string): Promise<Row[]> {
    if (rows(k).length || asked.has(k)) return Promise.resolve(rows(k));
    asked.add(k);
    return page(Object.assign(filter(k, null), { kind: '!step' }), { limit: 12 }).then((p) => {
      if (p.error) asked.delete(k);
      p.rows.forEach((w) => place(w, false));
      return rows(k);
    });
  }

  export function onChange(fn: (keys: Set<string>) => void): void {
    hearers.push(fn);
  }

  // ---- joins ----

  function design(name: string): LooprailDesignStep | null {
    const v = looprail.live.step(name);
    const line = looprail.pageLine.line;
    const at = v ? v.path : name.replace(/\[\d+\]/g, '');
    return line && given(at) ? line.stepAt(at) : null;
  }

  function kindOf(name: string): string | null | undefined {
    const s = design(name);
    const v = looprail.live.step(name);
    return s ? s.kind : v ? v.kind : null;
  }

  // raw is the value of item i of the step view name, as JSON: in the run
  // loop of the step when it keeps it, else in its current run.
  function raw(name: string, i: number, loop?: number | null): string | null {
    const I = looprail.items;
    const v = looprail.live.step(name);
    const r = given(loop) ? I.runs(v).filter((x) => x.n === loop)[0] : null;
    const src = r ? I.record(v, r.sel) : v;
    if (!src) return null;
    if (src.labels && given(src.labels[i])) return src.labels[i];
    const it = (src.items || []).filter((x) => x.index === i)[0];
    return it && given(it.label) ? it.label : null;
  }

  export function crumbs(k: string, base?: string | null): string[] {
    return M.crumbs(k, base, (at, i) => looprail.items.label(raw(at, i), i));
  }

  export function join(k: string, loop: number | null | undefined): Join {
    const p = M.parse(k);
    const v = looprail.live.step(p.name);
    const s = design(p.name);
    const kind = kindOf(p.name);
    const each = given(p.item) ? raw(p.name, p.item, loop) : null;
    const inputs = M.given(k, p, kind === 'looprail', looprail.live.run().inputs || {}, s ? s.reads : null, each);
    const st = steps.get(k + '~' + loop);
    const parts = crumbs(k, '');
    return {
      key: k,
      loop,
      name: p.name,
      item: p.item,
      kind,
      title: s ? s.name : p.name.slice(p.name.lastIndexOf('/') + 1),
      step: s,
      view: v,
      label: given(p.item) ? looprail.items.label(each, p.item) : null,
      inputs,
      input: st && st.input ? st.input : M.oneLine(inputs, (x, n) => looprail.json.hide(x, n)),
      given: st && st.input ? st.input : Object.keys(inputs).length ? inputs : undefined,
      crumbs: looprail.kit.short(parts),
      path: parts.join('/'),
    };
  }

  // ---- the summary ----

  // tries is how each run of the node up to loop went: its state, how many
  // failed in it, and when it began and ended.
  function tries(p: Parsed, v: LooprailStepView, loop: number, rail: boolean): Try[] {
    const I = looprail.items;
    let rs: { sel: number | null; n?: number }[] = I.runs(v);
    if (!rs.length) rs = [{ sel: null, n: v.loops }];
    const out: Try[] = [];
    // A run with no n is never up to loop, as undefined <= loop is false.
    rs.filter((r) => (r.n ?? NaN) <= loop).forEach((r) => {
      // record answers null only for no view, and v is one.
      const rec = I.record(v, r.sel) as looprail.items.Run;
      if (given(p.item)) {
        const it = I.item(rec, p.item, rail);
        if (!(it.status === 'pending' && !it.from)) out.push({ st: it.status, bad: 1, from: it.from, to: it.to, rec });
        return;
      }
      const bad = rec.items.filter((x) => x.status === 'failed').length;
      out.push({ st: rec.status, bad: bad || 1, from: rec.started, to: rec.finished, rec });
    });
    return out;
  }

  // counted counts the calls of node k up to loop through search, once, and
  // tells the listeners when the count arrives: null until then.
  function counted(k: string, loop: number, latestLoop: number | undefined, rail: boolean): Tally | null {
    const ck = k + '|' + loop;
    const c = counts.get(ck);
    if (c) return c.n === undefined ? null : { n: c.n, capped: !!c.capped };
    counts.set(ck, {});
    const f: Filter = Object.assign(filter(k, null), { kind: 'call' });
    void Promise.all(M.loops(loop, latestLoop, rail).map((l) => count(given(l) ? Object.assign({}, f, { loop: l }) : f))).then((all) => {
      if (all.some((a) => a.error)) {
        counts.delete(ck);
        return;
      }
      counts.set(ck, { n: all.reduce((s, a) => s + a.count, 0), capped: all.some((a) => a.capped) });
      mark(k);
    });
    return null;
  }

  export function summary(k: string, loop: number): string {
    const p = M.parse(k);
    const v = looprail.live.step(p.name);
    if (!v) return '';
    const rail = kindOf(p.name) === 'looprail';
    const ts = tries(p, v, loop, rail);
    const out: string[] = [];
    if (!ts.length) return '';
    const lastRec = ts[ts.length - 1].rec;
    const s = design(p.name);
    if (!given(p.item) && ((s && s.forEach) || lastRec.labels || lastRec.items.length)) {
      const n = lastRec.labels ? lastRec.labels.length : looprail.items.indices(lastRec, rail).length;
      out.push(n + (n === 1 ? ' item' : ' items'));
    }
    const from = ts[0].from;
    const since = looprail.live.since();
    let c: Tally | null;
    if (!since || (from && M.time(from) >= since)) c = { n: M.seen(calls, k, p.name, loop), capped: false };
    else c = counted(k, loop, v.loops, rail);
    if (c) out.push(c.n + (c.capped ? '+' : '') + (c.n === 1 && !c.capped ? ' call' : ' calls'));
    out.push(M.said(ts, (st) => looprail.live.says(st)));
    if (from) out.push(looprail.format.elapsed(from, ts[ts.length - 1].to));
    return out.join(' · ');
  }

  // ---- search ----

  // filter is what search asks for the records of node k in a loop, as
  // looprail.recordsModel.filter says.
  function filter(k: string, loop: number | null | undefined): Filter {
    const p = M.parse(k);
    return M.filter(p, kindOf(p.name) === 'looprail', k, loop);
  }

  function query(f: Filter, extra?: At & { count?: number }): Promise<Reply> {
    return Promise.resolve()
      .then(() => fetch(M.query(f, extra)))
      .then((res) =>
        res.json().then(
          (j: Reply) => (res.ok ? j : { error: j.error || 'status ' + res.status }),
          () => ({ error: 'status ' + res.status }),
        ),
      )
      .catch((e: unknown) => ({ error: 'Could not search: ' + e }));
  }

  // page asks for a page of the records f matches, newest first: the newest,
  // or with at { before | after | around: id, limit }, and with count: 1
  // how many match in the whole run. It answers the records, the before
  // and after cursors, the rows, oldest first, and count and capped when
  // asked. Who asks owns the page.
  function page(f: Filter, at?: At & { count?: number }): Promise<Page> {
    return query(f, at).then(M.pageOf);
  }

  function count(f: Filter): Promise<Count> {
    return query(f, { count: 1, limit: 1 }).then(M.countOf);
  }

  export const search = { filter, page, count };

  export function held(): Held {
    let n = 0;
    newest.forEach((l) => {
      n += l.length;
    });
    return {
      records: looprail.live.records().length,
      nodes: newest.size,
      rows: n,
      latest: up.size,
      open: fed.size(),
      steps: steps.size,
      calls: calls.size,
      counts: counts.size,
    };
  }

  looprail.live.onRecord(take);
  // A step that moved to an earlier loop of its looprail step starts again
  // under its old name: what was held of it is that loop's.
  document.addEventListener('looprail-moved', (e) => {
    const k = e.detail.from;
    [newest, up, steps, calls, counts].forEach((m: Map<string, unknown>) => {
      Array.from(m.keys()).forEach((x) => {
        if (M.mine(k, x)) m.delete(x);
      });
    });
    Array.from(asked).forEach((x) => {
      if (M.mine(k, x)) asked.delete(x);
    });
    mark(k);
  });
}
