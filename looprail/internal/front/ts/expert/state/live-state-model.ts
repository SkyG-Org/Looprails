// live-state-model.js holds the rules the State scripts read the run's
// [state] by, with no page, no fetch and nothing kept between calls: each
// answers from the design, the views and the records it is given, so the
// unit tests read it alone. It is looprail.stateModel. Both pages carry it
// before live-state-view.js and live-state.js, which live-state.js reads as
// it loads.
//
// A run that keeps a state is named by its key, the loop path of the run
// as the state views name it: '' for the run itself, ticket@1[1]/ for the
// run of item 1 of the looprail step ticket in its first loop. Its prefix
// is what its steps show under, as ticket[1]/, and its page path the
// looprail step's, as ticket.
//
//   given, noLoops, pathOf, parentPath, local, time, copy
//                         The small helpers of looprail.state.
//   segments(key), parentKey(key), prefixOf(key)
//                         A key's looprail steps, its parent run's key, and
//                         its prefix.
//   stateOf(d), recordKey(r)
//                         A state record's data, and the key of its run.
//   designStep(d, path), stepsOf(d, run), declared(d, run), anyState(d)
//                         What the design d says of a step, of a run's
//                         steps, of what a run declares and whether any.
//   rawLabel(v, loop, i, every)
//                         The value, as JSON, of item i of a step's loop.
//   before(paths, a, b), nest(nodes, paths)
//                         The order of the runs, and the tree of them.
//   writes(path, v), inFileOrder(names, all)
//                         The entries a step wrote in a view, and entries
//                         in the order a run declares them.
//   takesOf(d, s), backOf(s), touches(d, run, name, wrote)
//                         The outputs a step takes from a state, those a
//                         looprail step hands back, and the steps that
//                         touch an entry.
//   made(v, name, loop, item), keyFrom(name, v, views)
//                         The changes a run of a step made, and the key of
//                         the run a step view runs in.
//   counted(last, mine, oldest), lacking(cut, n, all), told(mine, start, sure)
//                         How many records of an entry its view counts, how
//                         many changes a cut read lacks, and the changes.
//   keep(c, page, window, size)
//                         A page of records added to those kept.
//   PAGE, PAGES, WINDOW, reading(c), took(c, r, page), inTurn(t, start)
//                         The read of a run's records, page by page: what
//                         it asks for first, what each page keeps and asks
//                         for next, and one read of a run at a time.
//   lines(nodes), find(tree, key), lineOf(all, node), chain(node)
//                         The lines of the State view's list.
//   plural(n, one, many), base(file), diff(before, after), spark(nums)
//                         Words, a file's base name, what a list change
//                         added and took out, and a step line.
namespace looprail.stateModel {
  // DesignStep is a step of the design as the State scripts read it: the
  // fields of the design event's step that hold its state.
  export type DesignStep = Pick<LooprailDesignEventStep, 'step' | 'state' | 'state_file' | 'takes' | 'runs'>;

  // Design is the state part of the design event, which the live page
  // gets whole.
  export interface Design {
    looprail: string;
    path: string;
    state?: LooprailDesignState[];
    steps: DesignStep[];
  }

  // Declared is what a run declares, as declared gives it.
  export interface Declared {
    looprail: string;
    path: string;
    step: string;
    state: LooprailDesignState[];
    outputs: Record<string, string>;
  }

  // Node is a run with state in the tree, as tree gives it.
  export interface Node {
    key: string;
    prefix: string;
    path: string;
    step: string;
    item: number | null;
    loop: number;
    name: string;
    label: string | null;
    looprail: string;
    file: string;
    changes: number;
    view: LooprailStateView | null;
    parent: Node | null;
    children: Node[];
    runs: Node[];
    depth: number;
  }

  // Take is an output of a looprail step a step takes that is handed back
  // from a state.
  export interface Take {
    step: string;
    output: string;
    looprail: string;
    entry: string;
    run: string;
  }

  // Back is an output a looprail step hands back from its state.
  export interface Back {
    output: string;
    entry: string;
  }

  // StepUse is what a step of the design does with state, as step gives it.
  export interface StepUse {
    run: string;
    refs: string[];
    file: boolean;
    takes: Take[];
    back: Back[];
    wrote: string[];
  }

  // Touches are the steps of a run that touch an entry, as touches gives
  // them.
  export interface Touches {
    wrote: string[];
    refs: string[];
    file: string[];
    back: string[];
    takes: string[];
  }

  // Change is one change of an entry in its history: knew says whether
  // before is known and known whether after is, which they are not before
  // the first set of a truncated history.
  export interface Change {
    id: string;
    at: string;
    step: string;
    loop: number;
    item: number | null;
    op: string;
    value: unknown;
    before: unknown;
    after: unknown;
    knew: boolean;
    known: boolean;
  }

  // History is what history resolves to: truncated when it lacks the
  // missing oldest changes of the entry, or may lack some it cannot count
  // (missing null), and then start is unknown.
  export interface History {
    status: number;
    error: string;
    start: unknown;
    changes: Change[];
    truncated: boolean;
    missing: number | null;
  }

  // A Segment is a looprail step of a key.
  export interface Segment {
    name: string;
    loop: number;
    item: number | null;
  }

  // StateRecord is the data of a record of the kind state.
  export interface StateRecord {
    name?: string;
    op?: string;
    value?: unknown;
  }

  // Window is what is kept of the state records of one run: records
  // oldest first, newest the id of the newest ('' while none was read), and
  // cut whether the run has older records than those kept.
  export interface Window {
    records: LooprailRecord[];
    newest: string;
    cut: boolean;
  }

  // A Line is a line of the State view's list: the runs of one looprail
  // step, of one item, under the same run.
  export interface Line {
    id: string;
    runs: Node[];
    depth: number;
    changes: number;
  }

  // ---- the helpers ----

  export function given<T>(x: T | null | undefined): x is T {
    return x !== undefined && x !== null;
  }
  export function noLoops(name: string | null | undefined): string {
    return String(name || '').replace(/@\d+/g, '');
  }
  export function pathOf(name: string | null | undefined): string {
    return noLoops(name)
      .replace(/\[\d+\]/g, '')
      .replace(/\/$/, '');
  }
  export function parentPath(path: string): string {
    const i = path.lastIndexOf('/');
    return i < 0 ? '' : path.slice(0, i);
  }
  export function local(name: string | null | undefined): string {
    const s = String(name || '');
    return s.slice(s.lastIndexOf('/') + 1);
  }
  export function time(t: string | null | undefined): number {
    return t ? new Date(t).getTime() : NaN;
  }
  // copy is a value copied through JSON, so a change to it leaves v.
  export function copy(v: unknown): unknown {
    return given(v) ? JSON.parse(JSON.stringify(v)) : v;
  }

  // stateOf is the data d of a state record, each field of the type it
  // should be, else absent.
  export function stateOf(d: unknown): StateRecord {
    if (typeof d !== 'object' || d === null) return {};
    const name: unknown = Reflect.get(d, 'name');
    const op: unknown = Reflect.get(d, 'op');
    return { name: typeof name === 'string' ? name : undefined, op: typeof op === 'string' ? op : undefined, value: Reflect.get(d, 'value') };
  }

  // recordKey is the key of the run a record of a step is of.
  export function recordKey(r: LooprailRecord): string {
    const lp = r.loop_path || '';
    return lp ? lp.slice(0, lp.lastIndexOf('/') + 1) : '';
  }

  // ---- keys ----

  // segments are the looprail steps of a key, from the top.
  export function segments(key: string | null | undefined): Segment[] {
    return String(key || '')
      .split('/')
      .filter(Boolean)
      .map((s) => {
        const m = /^(.*?)(?:@(\d+))?(?:\[(\d+)\])?$/.exec(s);
        if (!m) return { name: s, loop: 0, item: null };
        return { name: m[1], loop: given(m[2]) ? +m[2] : 0, item: given(m[3]) ? +m[3] : null };
      });
  }
  // parentKey is the key of the run a run's looprail step ran in, null for
  // the run itself.
  export function parentKey(key: string | null | undefined): string | null {
    const segs = String(key || '')
      .split('/')
      .filter(Boolean);
    return segs.length
      ? segs
          .slice(0, -1)
          .map((s) => s + '/')
          .join('')
      : null;
  }
  export function prefixOf(key: string): string {
    return segments(key)
      .map((s) => s.name + (given(s.item) ? '[' + s.item + ']' : '') + '/')
      .join('');
  }

  // ---- what the design declares ----

  export function designStep(d: Design, path: string): DesignStep | null {
    return (d.steps || []).filter((s) => s.step === path)[0] || null;
  }

  // stepsOf are the steps of the design that are steps of the run at the
  // page path run.
  export function stepsOf(d: Design, run: string): DesignStep[] {
    return (d.steps || []).filter((s) => parentPath(s.step) === run);
  }

  export function declared(d: Design, run: string | null | undefined): Declared | null {
    const path = pathOf(run);
    if (!path) return d.state && d.state.length ? { looprail: d.looprail || '', path: d.path || '', step: '', state: d.state, outputs: {} } : null;
    const s = designStep(d, path);
    if (!s || !s.runs || !s.runs.state || !s.runs.state.length) return null;
    return { looprail: s.runs.looprail || '', path: s.runs.path || '', step: path, state: s.runs.state, outputs: s.runs.state_outputs || {} };
  }

  export function anyState(d: Design): boolean {
    return !!(d.state && d.state.length) || (d.steps || []).some((s) => !!(s.runs && s.runs.state && s.runs.state.length));
  }

  // ---- the runs ----

  // rawLabel is the value, as JSON, of item i of the step view v, in its
  // loop: the run of that loop goes first, then the step's current one,
  // and with every each of its other runs, for an item keeps its value
  // across the loops of its step. Null when none names it.
  export function rawLabel(v: LooprailStepView | null, loop: number, i: number, every: boolean): string | null {
    if (!v) return null;
    let raw: string | null = null;
    let runs: (LooprailStepView | LooprailAttemptView)[] = (v.attempts || []).filter((a) => a.loop === loop);
    if (!v.loops || v.loops === loop) runs.unshift(v);
    runs = runs.concat([v], every ? v.attempts || [] : []);
    for (const r of runs) {
      if (r.labels && given(r.labels[i])) raw = r.labels[i];
      else
        (r.items || []).forEach((it) => {
          if (it.index === i && it.label) raw = it.label;
        });
      if (raw !== null) break;
    }
    return raw;
  }

  // order is where a node sorts among its siblings: its step's place in
  // the design, of paths, then its item, then its loop.
  function order(paths: string[], n: Node): number[] {
    return [paths.indexOf(n.path), given(n.item) ? n.item : -1, n.loop];
  }
  export function before(paths: string[], a: Node, b: Node): number {
    const x = order(paths, a);
    const y = order(paths, b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  }

  // nest hangs the nodes, by key, each under the nearest run above it that
  // keeps a state, sorts each level by before and sets each node's depth
  // and the other runs of its step under the same run and item. It answers
  // the top ones.
  export function nest(byKey: Map<string, Node>, paths: string[]): Node[] {
    const roots: Node[] = [];
    byKey.forEach((n) => {
      let up = n.key ? parentKey(n.key) : null;
      while (up !== null && !byKey.has(up)) up = up ? parentKey(up) : null;
      n.parent = up !== null ? byKey.get(up) || null : null;
      (n.parent ? n.parent.children : roots).push(n);
    });
    function settle(list: Node[], depth: number): void {
      list.sort((a, b) => before(paths, a, b));
      list.forEach((n) => {
        n.depth = depth;
        const same = list.filter((o) => o.path === n.path && o.item === n.item && parentKey(o.key) === parentKey(n.key));
        n.runs = same.length > 1 ? same : [];
        settle(n.children, depth + 1);
      });
    }
    settle(roots, 0);
    return roots;
  }

  // keyFrom is the key of the run the step view v, named name, runs in:
  // from its loop path, else from its name, which names the run's latest
  // loop among views.
  export function keyFrom(name: string, v: LooprailStepView | null, views: LooprailStateView[]): string | null {
    const lp = v && v.loop_path ? v.loop_path : name.indexOf('@') >= 0 ? name : '';
    if (lp) return lp.slice(0, lp.lastIndexOf('/') + 1);
    const i = name.lastIndexOf('/');
    if (i < 0) return '';
    const prefix = name.slice(0, i + 1);
    let best: { key: string; at: number } | null = null;
    for (const x of views) {
      if (x.prefix !== prefix) continue;
      const segs = segments(x.key);
      const at = segs.length ? segs[segs.length - 1].loop : 0;
      if (!best || at > best.at) best = { key: x.key, at: at };
    }
    return best ? best.key : null;
  }

  // ---- what each step does with state ----

  // writes are the entries the step at page path wrote, as the view v says.
  export function writes(path: string, v: LooprailStateView): string[] {
    const out: string[] = [];
    const entries = v.entries || {};
    Object.keys(entries).forEach((e) => {
      if ((entries[e].writers || []).some((w) => pathOf(w) === path)) out.push(e);
    });
    return out;
  }

  // inFileOrder sorts names as all, the entries a run declares, has them,
  // the ones it does not declare last.
  export function inFileOrder(names: string[], all: string[]): string[] {
    return all.filter((n) => names.indexOf(n) >= 0).concat(names.filter((n) => all.indexOf(n) < 0));
  }

  export function takesOf(d: Design, s: DesignStep): Take[] {
    const out: Take[] = [];
    (s.takes || []).forEach((t) => {
      const src = designStep(d, t.step);
      const runs = src && src.runs;
      const outs = runs && runs.state_outputs;
      if (runs && outs && outs[t.output]) out.push({ step: t.step, output: t.output, looprail: runs.looprail || '', entry: outs[t.output], run: t.step });
    });
    return out;
  }

  export function backOf(s: DesignStep): Back[] {
    const outs = (s.runs && s.runs.state_outputs) || {};
    return Object.keys(outs).map((o) => ({ output: o, entry: outs[o] }));
  }

  // touches are the steps of the run, by page path, that touch the entry
  // name: wrote says the entries a step was seen to write.
  export function touches(d: Design, run: string, name: string, wrote: (path: string) => string[]): Touches {
    const path = pathOf(run);
    const out: Touches = { wrote: [], refs: [], file: [], back: [], takes: [] };
    stepsOf(d, path).forEach((s) => {
      if (wrote(s.step).indexOf(name) >= 0) out.wrote.push(s.step);
      if ((s.state || []).indexOf(name) >= 0) out.refs.push(s.step);
      if (s.state_file) out.file.push(s.step);
    });
    const dc = declared(d, path);
    if (dc && path) {
      out.back = Object.keys(dc.outputs).filter((o) => dc.outputs[o] === name);
      stepsOf(d, parentPath(path)).forEach((s) => {
        if (takesOf(d, s).some((t) => t.step === path && t.entry === name)) out.takes.push(s.step);
      });
    }
    return out;
  }

  // made is the changes one run of a step, or of an item, made, by entry,
  // as the view v of its run says: name a step view's name, loop its loop
  // and item its item. Null when it made none.
  export function made(v: LooprailStateView, name: string, loop?: number | null, item?: number | null): Record<string, number> | null {
    const me = noLoops(name);
    const it = given(item) ? item : null;
    const u = (v.units || []).filter((x) => noLoops(x.step) === me && (x.loop || 0) === (loop || 0) && (given(x.item) ? x.item : null) === it)[0];
    return u && u.changes && Object.keys(u.changes).length ? u.changes : null;
  }

  // ---- what the records say ----

  // counted is how many of mine, the records of an entry oldest first, the
  // view counts, as last, the view's last change of the entry, says: those
  // up to the record of last. A change's record is written after the
  // change is told, and the changes a step makes at once are all told
  // before the first of their records is written, so their records share
  // a tick no older than last: the record of last is the newest of those
  // that share the tick of the first record of the entry no older than
  // last, and the records after it are of changes the view has not counted
  // yet. With none of mine that new, the records lag the view, and it is
  // null, unless last is older than oldest, the oldest record read, and the
  // view counts none of mine.
  export function counted(last: { at: string } | null | undefined, mine: LooprailRecord[], oldest: LooprailRecord | undefined): number | null {
    const at = time(last && last.at);
    if (isNaN(at)) return null;
    let i = mine.length;
    while (i > 0 && time(mine[i - 1].at) >= at) i--;
    if (i < mine.length) {
      const tick = time(mine[i].at);
      while (i + 1 < mine.length && time(mine[i + 1].at) === tick) i++;
      return i + 1;
    }
    return !mine.length && oldest && at < time(oldest.at) ? 0 : null;
  }

  // lacking is how many changes of an entry a read lacks: none when it was
  // not cut, else those the view counts, all, past the n it holds of them,
  // or null when n is not known.
  export function lacking(cut: boolean, n: number | null, all: number): number | null {
    return !cut ? 0 : n !== null && all >= n ? all - n : null;
  }

  // told are the changes mine, the records of an entry oldest first, made
  // from start, each with its value before and after: unknown, unless
  // sure, up to the first set, which carries the whole value.
  export function told(mine: LooprailRecord[], start: unknown, sure: boolean): Change[] {
    let now = sure ? copy(start) : null;
    return mine.map((r): Change => {
      const d = stateOf(r.data);
      const was = now;
      const knew = sure;
      if (d.op === 'append') now = sure ? (Array.isArray(was) ? was : []).concat(d.value || []) : null;
      else {
        now = copy(d.value);
        sure = true;
      }
      return { id: r.id, at: r.at, step: r.step, loop: r.loop, item: given(r.item) ? r.item : null, op: d.op || '', value: d.value, before: was, after: now, knew: knew, known: sure };
    });
  }

  // keep adds page, the records of one page newest first, to those c keeps,
  // and forgets the oldest down to window once they pass it by size.
  export function keep(c: Window, page: LooprailRecord[], window: number, size: number): void {
    for (let i = page.length - 1; i >= 0; i--) c.records.push(page[i]);
    if (c.records.length) c.newest = c.records[c.records.length - 1].id;
    if (c.records.length > window + size) {
      c.records.splice(0, c.records.length - window);
      c.cut = true;
    }
  }

  // PAGE is how many records one page of the search reads, and PAGES the
  // most pages a first read reads back from the newest. WINDOW is the most
  // records kept of one run.
  export const PAGE = 1000;
  export const PAGES = 50;
  export const WINDOW = PAGE * PAGES;

  // Ask is what the next page of a read asks the search for: the page
  // before a record, the newest with no cursor, or the page after one.
  export type Ask = { before?: string } | { after: string };

  // Page is a page of the search's answer: its records, newest first, and
  // the cursors to the older and to the newer records left, '' for none.
  export interface Page {
    records?: LooprailRecord[];
    before?: string;
    after?: string;
  }

  // Reading is a read of the records of one run under way: fresh while the
  // window holds none, which reads back from the newest and keeps what it
  // found only once it is done, pages newest first, and cut once it stops
  // with older records left; else a read of the pages newer than the
  // newest kept, which keeps each as it comes.
  export interface Reading {
    fresh: boolean;
    pages: LooprailRecord[][];
    cut: boolean;
  }

  // reading starts a read of the records c lacks: at most PAGES pages back
  // from the newest while c holds none, else each page newer than its
  // newest.
  export function reading(c: Window): { r: Reading; ask: Ask } {
    return { r: { fresh: !c.newest, pages: [], cut: false }, ask: c.newest ? { after: c.newest } : {} };
  }

  // took takes page, the search's answer to what r asked last, into c, and
  // is what r asks next, or null once it is done. A first read stops at
  // PAGES pages, cut when older records are left, and then keeps its
  // pages, oldest first, and says c is cut as it is. A read of newer pages
  // keeps each page as it comes, so it never holds more than the window
  // and a page. It keeps whatever it is given: two reads of one window at
  // once would keep the same records twice, which inTurn rules out.
  export function took(c: Window, r: Reading, page: Page): Ask | null {
    if (r.fresh) {
      r.pages.push(page.records || []);
      if (page.before && r.pages.length >= PAGES) r.cut = true;
      if (page.before && !r.cut) return { before: page.before };
      c.cut = r.cut;
      for (let p = r.pages.length - 1; p >= 0; p--) keep(c, r.pages[p], WINDOW, PAGE);
      return null;
    }
    keep(c, page.records || [], WINDOW, PAGE);
    return page.after ? { after: page.after } : null;
  }

  // Turn is what inTurn holds of one run: the read under way, and the one
  // that waits for it, or null for none.
  export interface Turn<T> {
    busy: Promise<T> | null;
    next: Promise<T> | null;
  }

  // inTurn runs start, a read of one run, one at a time for t: a call while
  // a read is under way waits for it and reads once more after it, and the
  // calls that come meanwhile share that one read. So a reply always
  // answers the read that is under way, and never one of an older window.
  export function inTurn<T>(t: Turn<T>, start: () => Promise<T>): Promise<T> {
    function go(): Promise<T> {
      t.next = null;
      const p: Promise<T> = start().then((res) => {
        if (t.busy === p) t.busy = null;
        return res;
      });
      t.busy = p;
      return p;
    }
    if (t.next !== null) return t.next;
    if (t.busy !== null) return (t.next = t.busy.then(go));
    return go();
  }

  // ---- the State view's list ----

  // lines folds the tree of the runs into the lines of the list: the runs
  // of one looprail step, of one item, under the same line, oldest first,
  // each line before the lines of the runs under it.
  export function lines(nodes: Node[], depth = 0, out: Line[] = [], up = ''): Line[] {
    const byId = new Map<string, Line>();
    const here: Line[] = [];
    nodes.forEach((n) => {
      const id = (up ? up + '>' : '') + n.path + '|' + (given(n.item) ? n.item : '');
      let g = byId.get(id);
      if (!g) {
        g = { id: id, runs: [], depth: depth, changes: 0 };
        byId.set(id, g);
        here.push(g);
      }
      g.runs.push(n);
      g.changes += n.changes || 0;
    });
    here.forEach((g) => {
      out.push(g);
      lines(
        g.runs.flatMap((n) => n.children),
        depth + 1,
        out,
        g.id,
      );
    });
    return out;
  }

  // find is the node of the run key in tree, or null.
  export function find(tree: Node[], key: string): Node | null {
    for (const n of tree) {
      if (n.key === key) return n;
      const got = find(n.children, key);
      if (got) return got;
    }
    return null;
  }

  export function lineOf(all: Line[], node: Node): Line | null {
    return all.filter((g) => g.runs.indexOf(node) >= 0)[0] || null;
  }

  // chain is node and the runs above it, from the top.
  export function chain(node: Node): Node[] {
    const out: Node[] = [];
    for (let n: Node | null = node; n; n = n.parent) out.unshift(n);
    return out;
  }

  // ---- words and marks ----

  export function plural(n: number, one: string, many?: string): string {
    return n + ' ' + (n === 1 ? one : many || one + 's');
  }
  export function base(file: string | null | undefined): string {
    return String(file || '').replace(/^.*[\\/]/, '');
  }

  // diff is what a change of a list took out, gone, and added, came: the
  // items of each that the other lacks, compared as JSON.
  export function diff(before: unknown[], after: unknown[]): { gone: unknown[]; came: unknown[] } {
    const a = before.map((x) => JSON.stringify(x));
    const b = after.map((x) => JSON.stringify(x));
    return { gone: before.filter((_x, i) => b.indexOf(a[i]) < 0), came: after.filter((_x, i) => a.indexOf(b[i]) < 0) };
  }

  // spark is the step line of a number's values, oldest first, w wide and
  // h high, as its path d: null for fewer than two.
  export function spark(nums: number[]): { d: string; w: number; h: number } | null {
    if (nums.length < 2) return null;
    const max = Math.max(...nums);
    const min = Math.min(...nums);
    const w = 64;
    const h = 18;
    const dx = w / (nums.length - 1);
    const y = (n: number): string => (max === min ? h / 2 : h - 2 - ((n - min) / (max - min)) * (h - 4)).toFixed(1);
    let d = 'M0 ' + y(nums[0]);
    nums.forEach((n, i) => {
      if (i) d += 'H' + (i * dx).toFixed(1) + 'V' + y(n);
    });
    return { d, w, h };
  }
}
