// live-records-model.js holds the rules live-records.js reads the run's log
// records by, with no page, no fetch and nothing kept between calls: each
// answers from what it is given, so the unit tests read it alone. It is
// looprail.recordsModel. The live page carries it before live-records.js,
// which reads it as it loads.
//
// A node key names a node the way a record does: its step, as
// checks[1]/probe, with [<item>] when it has an item, as preflight[7]. A
// node's subtree is the keys that start with its key and then / or [. A
// step run is a key and a loop.
//
//   id(r), key(r), runOf(r)  A record's identity, node key and step run.
//   parent(k), inside(k, b)  A key's parent, '' for a top step, and whether
//                            k lies in b's subtree.
//   parse(k)                 The step a key names, and its item.
//   make, also, grow, close  A row made of a record, and a record added to
//                            it, its text grown or its call closed.
//   folder(), fold(records)  What folds records, given oldest first, into
//                            rows: a call with its result, a block of
//                            thought, message or output pieces, or one
//                            record; a step record is no row.
//   same(a, b), insert(list, w, live), rolls(was, w, live)
//                            Whether two rows are one, a row put among a
//                            node's newest, and whether it takes a parent's
//                            newest from was.
//   stepStatus(r)            The status a step record says.
//   crumbs(k, base, label)   The steps and item labels of k below base.
//   given(...)               What a node was given: its inputs and each.
//   said(tries, says)        How the runs of a node went, in a few marks.
//   seen(calls, k, name, loop), loops(loop, latest, rail)
//                            The calls of a node the page saw, and the loops
//                            a count of them asks for.
//   filter(name, item, rail, k, loop), query(f, at), pageOf(reply),
//   countOf(reply)           What a search asks, as its address, and what
//                            its answer gives.
//   mine(k, x)               Whether a key of what is held is k's, or of a
//                            run or item of it.
namespace looprail.recordsModel {
  // NEWEST is the rows kept per node, OPEN the calls and blocks a record may
  // still join, TEXT the characters of a row's text, IDS the ids of a row.
  export const NEWEST = 3;
  export const OPEN = 200;
  export const TEXT = 16000;
  export const IDS = 64;

  // Ending is how a call ended: its result's text, and whether it failed.
  export interface Ending {
    text: string;
    failed: boolean;
  }

  // Row is a row of the trail: a call with its result, a block of thought,
  // message or output pieces, or one record. id is its first record's, ids
  // the first and the newest IDS - 1 of its records, began and ended the
  // times of its first and last record. end is how a call ended, open
  // whether it waits for its result, lines an output's lines, and cut
  // whether its text lost its start.
  export interface Row {
    id: string;
    ids: string[];
    key: string;
    step: string;
    item: number | null;
    loop: number;
    source: string;
    kind: string;
    type: string;
    began: string;
    ended: string;
    text: string;
    end: Ending | null;
    failed: boolean;
    open: boolean;
    lines: string[] | null;
    cut?: boolean;
  }

  // Status is the last step record of a step run.
  export interface Status {
    status?: string;
    input: string;
    error: string;
    outcome: string;
    at: string;
    id: string;
  }

  // Filter is what a search asks for, each as the server reads it: source
  // and kind one value or several, all but them after a leading !.
  export interface Filter {
    q?: string;
    step?: string;
    item?: number;
    loop?: number;
    source?: string | string[];
    kind?: string | string[];
  }

  // At is where a page of a search lies: the newest limit records, or those
  // before, after or around a record's id.
  export interface At {
    limit?: number;
    before?: string;
    after?: string;
    around?: string;
  }

  // Reply is what the server answers a search, its searchPage, or an error.
  export interface Reply {
    records?: LooprailRecord[];
    before?: string;
    after?: string;
    count?: number;
    capped?: boolean;
    error?: string;
  }

  // Page is a page of a search: its records newest first, its rows oldest
  // first, the cursors of the pages before and after it, '' for none, and
  // how many match in the whole run when asked, capped when the count
  // stopped short.
  export interface Page {
    records: LooprailRecord[];
    rows: Row[];
    before: string;
    after: string;
    count?: number;
    capped?: boolean;
    error?: string;
  }

  // Count is how many records a search matches, capped when it stopped short.
  export interface Count {
    count: number;
    capped: boolean;
    error?: string;
  }

  // Got is a row a record made or grew, fresh when it is new.
  export interface Got {
    row: Row;
    fresh: boolean;
  }

  // Folder folds records, one by one, into rows.
  export interface Folder {
    add(r: LooprailRecord): Got | null;
    size(): number;
  }

  // Parsed is the step view a key names, and its item.
  export interface Parsed {
    name: string;
    item: number | null;
  }

  // Try is how one run of a node went: its state, how many failed in it,
  // when it began and ended, and the run.
  export interface Try {
    st: string | undefined;
    bad: number;
    from: string | null | undefined;
    to: string | null | undefined;
    rec: looprail.items.Run;
  }

  // Data is what the rows read of a record's data: a shell call's exit and
  // index, an API call's status, an MCP call's is_error and an agent call's
  // id.
  interface Data {
    exit?: number | null;
    status?: number;
    // not_yet marks an answer a wait on until.api keeps waiting on.
    not_yet?: boolean;
    is_error?: boolean;
    index?: number | null;
    id?: string;
  }

  // StepData is the data of a step record.
  interface StepData {
    status?: string;
    input?: string;
    error?: string;
    outcome?: string;
  }

  function isGiven<T>(x: T | null | undefined): x is T {
    return x !== undefined && x !== null;
  }
  // time is the milliseconds of a timestamp, NaN for none.
  export function time(t: string | null | undefined): number {
    return t ? Date.parse(t) : NaN;
  }
  function dataOf<T>(r: LooprailRecord): T {
    return (r.data || {}) as T;
  }

  export function id(r: LooprailRecord): string {
    return r.id ? String(r.id) : r.step + '#' + r.seq;
  }
  export function key(r: LooprailRecord): string {
    return (r.step || '') + (isGiven(r.item) ? '[' + r.item + ']' : '');
  }
  export function runOf(r: LooprailRecord): string {
    return key(r) + '~' + (r.loop || 0);
  }

  export function parent(k: string): string | null {
    if (!k) return null;
    if (/\]$/.test(k)) return k.replace(/\[\d+\]$/, '');
    const i = k.lastIndexOf('/');
    return i < 0 ? '' : k.slice(0, i);
  }

  export function inside(k: string, base: string): boolean {
    if (base === '') return k !== '';
    return k.length > base.length && k.indexOf(base) === 0 && (k.charAt(base.length) === '/' || k.charAt(base.length) === '[');
  }

  // parse is the step view a key names and its item: rollout and 0 for
  // rollout[0], the key itself for a step.
  export function parse(k: string): Parsed {
    const m = /^(.*)\[(\d+)\]$/.exec(k);
    return m ? { name: m[1], item: +m[2] } : { name: k, item: null };
  }

  // ---- rows ----

  export function ending(r: LooprailRecord): Ending {
    const d = dataOf<Data>(r);
    const text = r.text || '';
    let bad: boolean;
    if (r.source === 'shell') bad = isGiven(d.exit) ? d.exit !== 0 : !/^exit 0$/.test(text);
    else if (r.source === 'api') bad = !d.not_yet && (!d.status || d.status >= 400);
    else if (r.source === 'mcp') bad = !!d.is_error;
    else bad = /^failed\b/.test(text);
    return { text, failed: bad };
  }

  export function lines(t: string): string[] {
    return t.replace(/\n$/, '').split('\n');
  }

  export function make(r: LooprailRecord): Row {
    const w: Row = {
      id: id(r),
      ids: [id(r)],
      key: key(r),
      step: r.step || '',
      item: isGiven(r.item) ? r.item : null,
      loop: r.loop || 0,
      source: r.source,
      kind: r.kind,
      type: r.source + ' ' + r.kind,
      began: r.at,
      ended: r.at,
      text: r.text || '',
      end: null,
      failed: false,
      open: r.kind === 'call',
      lines: null,
    };
    if (r.kind === 'result') {
      w.end = ending(r);
      w.failed = w.end.failed;
    }
    if (r.kind === 'output') {
      w.failed = true;
      w.lines = lines(w.text);
    }
    return w;
  }

  export function also(w: Row, r: LooprailRecord): void {
    w.ids.push(id(r));
    if (w.ids.length > IDS) w.ids.splice(1, 1);
    w.ended = r.at;
  }

  export function grow(w: Row, r: LooprailRecord): void {
    also(w, r);
    w.text += r.text || '';
    if (w.text.length > TEXT) {
      w.text = w.text.slice(-TEXT);
      w.cut = true;
    }
    if (w.lines) w.lines = lines(w.text);
  }

  export function close(w: Row, r: LooprailRecord): void {
    also(w, r);
    w.end = ending(r);
    w.failed = w.end.failed;
    w.open = false;
  }

  // folder folds records, in the order written, into rows. add answers
  // { row, fresh } for a row made or grown, fresh when it is new, or null
  // for a step record. It keeps at most OPEN calls and blocks open.
  export function folder(): Folder {
    const open = new Map<string, Row>();
    function hold(k: string, w: Row): void {
      open.delete(k);
      open.set(k, w);
      if (open.size > OPEN) {
        const first = open.keys().next();
        if (!first.done) open.delete(first.value);
      }
    }
    function pairOf(r: LooprailRecord, run: string): string | null {
      const d = dataOf<Data>(r);
      if (r.source === 'shell' && isGiven(d.index)) return run + '|shell|' + d.index;
      if (r.source === 'agent' && d.id) return run + '|agent|' + d.id;
      return null;
    }
    function add(r: LooprailRecord): Got | null {
      if (r.source === 'looprail' && r.kind === 'step') return null;
      const run = runOf(r);
      const last = open.get(run + '|last');
      let w: Row | undefined;
      let pk: string | null = null;
      if (r.kind === 'result') {
        pk = pairOf(r, run);
        // An API or MCP call pairs with the result that comes next in its
        // step run.
        const mate = pk ? open.get(pk) : last && last.kind === 'call' && last.source === r.source && (r.source === 'api' || r.source === 'mcp') ? last : null;
        if (mate && mate.open) {
          close(mate, r);
          if (pk) open.delete(pk);
          hold(run + '|last', mate);
          return { row: mate, fresh: false };
        }
      } else if ((r.kind === 'thought' || r.kind === 'message' || r.kind === 'output') && r.block) {
        pk = run + '|block|' + r.block;
        w = open.get(pk);
        if (w && w.kind === r.kind) {
          grow(w, r);
          hold(run + '|last', w);
          return { row: w, fresh: false };
        }
      } else if (r.kind === 'call') pk = pairOf(r, run);
      w = make(r);
      if (pk && r.kind !== 'result') hold(pk, w);
      hold(run + '|last', w);
      return { row: w, fresh: true };
    }
    return { add, size: () => open.size };
  }

  export function fold(records: LooprailRecord[] | null | undefined): Row[] {
    const f = folder();
    const out: Row[] = [];
    (records || []).forEach((r) => {
      const got = f.add(r);
      if (got && got.fresh) out.push(got.row);
    });
    return out;
  }

  // ---- each node's newest ----

  // same says a and b are one row: one holds the other's first record.
  export function same(a: Row, b: Row): boolean {
    return a.id === b.id || a.ids.indexOf(b.id) >= 0 || b.ids.indexOf(a.id) >= 0;
  }

  // insert puts w among list, a node's newest rows, oldest first: a live
  // row as the newest, a fetched one where its time puts it, keeping the
  // NEWEST. It answers false, and changes nothing, when list holds it.
  export function insert(list: Row[], w: Row, live: boolean): boolean {
    if (list.some((x) => same(x, w))) return false;
    if (live) list.push(w);
    else {
      let i = list.length;
      while (i > 0 && time(list[i - 1].began) > time(w.began)) i--;
      list.splice(i, 0, w);
    }
    if (list.length > NEWEST) list.splice(0, list.length - NEWEST);
    return true;
  }

  // rolls says w becomes a parent's newest row in place of was: a live row
  // always, a fetched one unless was began after it.
  export function rolls(was: Row | undefined, w: Row, live: boolean): boolean {
    return live || !was || !(time(was.began) > time(w.began));
  }

  // stepStatus is the status the step record r says of its step run.
  export function stepStatus(r: LooprailRecord): Status {
    const d = dataOf<StepData>(r);
    return { status: d.status, input: d.input || '', error: d.error || '', outcome: d.outcome || '', at: r.at, id: id(r) };
  }

  // ---- joins ----

  // crumbs are the steps and item labels of k below base: label names item
  // i of the step view at.
  export function crumbs(k: string, base: string | null | undefined, label: (at: string, i: number) => string): string[] {
    let at = base || '';
    const rest = k.slice(at.length);
    const parts: string[] = [];
    const re = /(?:^|\/)([^/[]+)|\[(\d+)\]/g;
    let mine = false;
    let m: RegExpExecArray | null;
    while ((m = re.exec(rest))) {
      if (m[1] !== undefined) {
        at = at ? at + '/' + m[1] : m[1];
        parts.push(m[1]);
        mine = true;
        continue;
      }
      const named = label(at, +m[2]);
      if (mine) parts[parts.length - 1] += ' ' + named;
      else parts.push(named);
      at += '[' + m[2] + ']';
    }
    return parts;
  }

  // prefixOf is the prefix of the run a step name runs in, '' for the run
  // itself.
  export function prefixOf(name: string): string {
    const i = name.lastIndexOf('/');
    return i < 0 ? '' : name.slice(0, i + 1);
  }

  // oneLine is an object in one line, key=value sorted by key, each value
  // as JSON cut to 40 characters; hide masks what a secret holds.
  export function oneLine(obj: Record<string, unknown>, hide: (v: unknown, k: string) => unknown): string {
    return Object.keys(obj)
      .sort()
      .map((k) => {
        // JSON.stringify answers undefined for a value it cannot say.
        const v: string | undefined = JSON.stringify(hide(obj[k], k));
        return k + '=' + (v && v.length > 40 ? v.slice(0, 39) + '…' : v);
      })
      .join(', ');
  }

  // given is what node k, of the step p names, was given: a looprail item
  // the inputs of its own run, else those of the run it is in that the
  // step reads, all of them when reads is not known, and each, the item's
  // value, when each is its JSON.
  export function given(
    k: string,
    p: Parsed,
    rail: boolean,
    all: Record<string, Record<string, unknown>>,
    reads: string[] | null | undefined,
    each: string | null,
  ): Record<string, unknown> {
    let inputs: Record<string, unknown> = {};
    if (isGiven(p.item) && rail) inputs = Object.assign({}, all[k + '/'] || {});
    else {
      const run: Record<string, unknown> = all[prefixOf(p.name)] || {};
      // A step whose reads the design does not say shows its run's inputs.
      if (!reads) inputs = Object.assign({}, run);
      else
        reads.forEach((r) => {
          const m = /^inputs\.([\w-]+)/.exec(r);
          if (m && Object.prototype.hasOwnProperty.call(run, m[1])) inputs[m[1]] = run[m[1]];
        });
    }
    if (isGiven(each)) {
      try {
        inputs.each = JSON.parse(each);
      } catch {
        inputs.each = each;
      }
    }
    return inputs;
  }

  // ---- the summary ----

  // said is how the runs of a node went, oldest first: each failed one by
  // its count and try, then how the last ended, which says puts in words
  // unless it passed.
  export function said(ts: Try[], says: (status: string) => string): string {
    const fails: string[] = [];
    const last = ts[ts.length - 1];
    ts.forEach((t, i) => {
      if (t.st === 'failed') fails.push('✗' + t.bad + (ts.length > 1 ? ' on try ' + (i + 1) : ''));
    });
    if (last.st === 'failed') return fails.join(', ');
    const end = last.st === 'passed' ? '✓' : says(last.st || '');
    if (fails.length) return fails.join(', ') + ', then ' + end;
    return ts.length > 1 ? ts.length + ' runs, ' + end : end;
  }

  // seen counts the calls of node k up to loop from calls, the calls the
  // page saw by key and loop: the node's own by their loop, those of a
  // nested run all.
  export function seen(calls: Map<string, Map<number, number>>, k: string, name: string, loop: number): number {
    let n = 0;
    calls.forEach((by, at) => {
      if (at !== k && !inside(at, k)) return;
      const level = parse(at).name === name;
      by.forEach((c, l) => {
        if (!level || l <= loop) n += c;
      });
    });
    return n;
  }

  // loops are the loops a count of a node's calls up to loop asks for, one
  // count each: null, every loop, for a looprail step or at the latest
  // loop, else each loop from the first.
  export function loops(loop: number, latest: number | undefined, rail: boolean): (number | null)[] {
    const out: (number | null)[] = [];
    // A step with no loops is never at its latest, as loop >= undefined is false.
    if (rail || loop >= (latest ?? NaN)) out.push(null);
    else for (let l = 1; l <= loop; l++) out.push(l);
    return out;
  }

  // ---- search ----

  // filter is what search asks for the records of node k in a loop: a
  // plain item by its step and item, a step or a looprail item's own run by
  // its step, and the loop only where the records carry the node's own.
  export function filter(p: Parsed, rail: boolean, k: string, loop: number | null | undefined): Filter {
    const f: Filter = {};
    if (isGiven(p.item) && !rail) {
      f.step = p.name;
      f.item = p.item;
    } else if (k) f.step = k;
    if (isGiven(loop) && !rail) f.loop = loop;
    return f;
  }

  const PARAMS = ['q', 'step', 'item', 'loop', 'source', 'kind', 'limit', 'before', 'after', 'around', 'count'];

  // query is the address of the content search for f at extra: each field
  // the server reads, in its order, a list joined by commas.
  export function query(f: Filter, extra?: At & { count?: number }): string {
    const q = new URLSearchParams({ of: 'search' });
    const all: Record<string, unknown> = { ...f, ...extra };
    PARAMS.forEach((k) => {
      const v = all[k];
      if (isGiven(v) && v !== '') q.set(k, Array.isArray(v) ? v.join(',') : String(v));
    });
    return 'content?' + q.toString();
  }

  // pageOf is the page a search's reply j gives.
  export function pageOf(j: Reply): Page {
    if (j.error) return { error: j.error, records: [], rows: [], before: '', after: '', count: 0, capped: false };
    const recs = j.records || [];
    const p: Page = { records: recs, rows: fold(recs.slice().reverse()), before: j.before || '', after: j.after || '' };
    if (isGiven(j.count)) {
      p.count = j.count;
      p.capped = !!j.capped;
    }
    return p;
  }

  // countOf is the count a search's reply j gives.
  export function countOf(j: Reply): Count {
    return j.error ? { error: j.error, count: 0, capped: false } : { count: j.count || 0, capped: !!j.capped };
  }

  // mine says x, a key of what is held by node, step run or count, is
  // node k's, or of a step run or an item of it.
  export function mine(k: string, x: string): boolean {
    return x === k || x.indexOf(k + '~') === 0 || x.indexOf(k + '[') === 0;
  }
}
