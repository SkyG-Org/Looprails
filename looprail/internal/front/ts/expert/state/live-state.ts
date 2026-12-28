// live-state.js holds what the live page knows of the run's [state] and
// answers the State view, the state chips of the Line and the State part
// of In and out the same way, as looprail.state. It reads the
// design event and the state views live.js keeps, and draws nothing on
// the page itself: it hands the others the pieces they draw. On a page
// looprail render wrote, state-file.js answers in place of live.js, with
// the looprail's design and a run that changed none of its state.
//
// A run that keeps a state is named by its key, the loop path of the run
// as the state views name it: '' for the run itself, ticket@1[1]/ for the
// run of item 1 of the looprail step ticket in its first loop, and
// ticket@1[1]/checks@2/ for the second run of checks inside it. Its prefix
// is what its steps show under, as ticket[1]/checks/, and its page path
// the looprail step's, as ticket/checks ('' for the run itself). A step of
// the design is named by its page path, as ticket/checks/lint.
//
//   source()              What the State scripts read the run from: live.js
//                         on the live page, state-file.js on a page
//                         looprail render wrote, or null. Both satisfy
//                         Source.
//   any()                 Whether the run, or a looprail it runs, declares
//                         state. With none, every other piece shows
//                         nothing.
//   declared(run)         What the run of a key, prefix or page path
//                         declares: { looprail, path, step, state, outputs },
//                         step its looprail step's page path, state its
//                         entries in file order, as the design has them,
//                         and outputs each of its [outputs] taken from its
//                         state, by name, to the entry. Null when it
//                         declares no state.
//   entry(run, name)      One entry of what the run declares, or null.
//   initial(decl)         The value an entry starts from: its default, or
//                         its type's empty value.
//   views()               The state views, as live.js keeps them.
//   view(key)             The state view of a run, or null.
//   values(key)           The whole state of a run now: its view's
//                         values, or the defaults while no view came.
//   itemLabel(raw, i)     The label of item i, from 0, whose value as JSON
//                         is raw, as looprail.items names it on the live
//                         page; item i+1 on a page looprail render wrote,
//                         which carries no namer, so a value cut short
//                         never shows.
//   tree()                The runs with state, as a tree: the run itself
//                         when it declares state, then each run of a
//                         looprail step under the run it ran in, nested as
//                         the steps are. A node is { key, prefix, path,
//                         step, item, loop, name, label, looprail, file,
//                         changes, view, parent, children, runs, depth }:
//                         step the looprail step's own name and item its
//                         for_each item, name what the page calls it (the
//                         looprail's name for the run, else the step, and
//                         the item's label after a middle dot, as
//                         ticket · 415), runs every run of its step under
//                         the same run and item, oldest first, when it ran
//                         more than once, and none otherwise. A run whose
//                         parent keeps no state hangs under the nearest
//                         that does.
//   node(key)             The node of a run, or null.
//   step(path)            What a step of the design does with state:
//                         { run, refs, file, takes, back, wrote }: run the
//                         page path of the run it is a step of, refs the
//                         entries its text references, file whether its
//                         run reads the state's file, takes the outputs of
//                         a looprail step it takes that are handed back
//                         from a state ({ step, output, looprail, entry,
//                         run }), back for a looprail step the outputs it
//                         hands back ({ output, entry }), and wrote the
//                         entries any run of it was seen to write, in file
//                         order. Null for a step the design lacks.
//   wrote(path, key)      The entries the step was seen to write, in the
//                         run key or, without key, in any run.
//   touches(run, entry)   The steps of the run, by page path, that touch
//                         an entry: { wrote, refs, file, back, takes },
//                         back the run's outputs that hand it back and
//                         takes the steps of the run above that take them.
//   made(name, loop, item, key)  The changes one run of a step, or of an
//                         item, made, by entry, as { errors: 2 }: name a
//                         step view's name, loop its loop and item its
//                         item. The run's key comes from the step view's
//                         loop path when key is left out. Null when it
//                         made none.
//   keyOf(name)           The key of the run a step view's step runs in.
//   history(key, entry)   Reads the changes of one entry of one run from
//                         the records search and resolves to { status,
//                         error, start, changes, truncated, missing }:
//                         start the value it started from, and changes
//                         oldest first, each { id, at, step, loop, item,
//                         op, value, before, after, knew, known }, folded
//                         from start. The records of each run are read
//                         once, at most PAGES pages back from the newest,
//                         and kept: a later call reads only the records
//                         newer than those kept. It keeps the newest
//                         PAGES pages of records of each run at most, and
//                         forgets the older ones. When the records kept
//                         start after the run's first and the run's view
//                         counts more changes of the entry than they hold,
//                         the history is truncated, missing says how many
//                         changes it lacks, and start is unknown. The
//                         count leaves out the records newer than the
//                         view's last change of the entry, counts the
//                         records of the changes that share its tick,
//                         and while no record read is of that change it
//                         reads the newer records again, RETRIES times at
//                         most. An entry the view counts no change of has
//                         lost none, and its history is whole. Without a
//                         view of the run, or while the records still lag
//                         it, a history whose records were cut is
//                         truncated with missing null, as it may lack
//                         some. Each change's before (knew) and after
//                         (known) are unknown up to its first set, which
//                         carries the whole value. It never throws.
//   saw(of)               Reads what a run of a step saw of the state at
//                         its start, from a step view, attempt or item
//                         with start_state, or the pointer itself, and
//                         resolves to { status, error, state }. It never
//                         throws.
//   words(v, decl)        A value in a few words: a list as its count,
//                         empty and empty list in words, a secret's
//                         masked, or not set when it is empty.
//   value(v, decl)        A value drawn by its type: an enum with the
//                         current value lit, a bool as a switch, a number,
//                         a URL as a link, and anything else as whole
//                         draws it.
//   whole(v, decl)        A value as looprail.json.value draws it: its line,
//                         or a chip that opens it whole in the value
//                         viewer, a secret's masked, or not set when it
//                         is empty.
//   chip(c)               A chip of what a step does with an entry, as a
//                         button: c is { kind, entry, key, label, title },
//                         kind write, read, file (reads the state file)
//                         or back (handed back as an output), key the key,
//                         prefix or page path of the run whose entry it
//                         is. A click on one that names an entry asks for
//                         its trace, or clears it, unless a listener
//                         prevented it; it is pressed while any run of
//                         that looprail step has the entry traced.
//   open(key, entry)      Opens the State view at a run and entry, through
//                         the address #<view>~state~<key>, and dispatches
//                         looprail-state-open on document with { key,
//                         entry }.
//   target()              The run and entry the address opens the State
//                         view at, { key, entry }, or null.
//   trace(key, entry)     Asks for the trace of an entry of a run on the
//                         Line: dispatches looprail-state-trace on
//                         document with { key, entry, path, touches }, or
//                         with null detail when entry is empty, which
//                         clears it. The chips of that entry are pressed.
//   tracing()             The trace asked for, or null.
//   onChange(fn)          Registers fn(view, fresh), called once per state
//                         view that came or changed, as live.js's onState.
//   here()                The id of the view the page shows: the live
//                         page's one, or the looprail of a folder's page
//                         looprail render wrote.
//
// The rules it reads the design, the views and the records by are
// live-state-model.ts's, looprail.stateModel, which it reads as it loads.
// It holds the small helpers the other State scripts share too, which
// they look up as they call them, never as they load, for live-state.js
// is carried after them:
//
//   given(x)              Whether x is neither undefined nor null.
//   el(tag, cls, words)   A new element, with its class and its text when
//                         given.
//   code(words)           A code element of words.
//   pathOf(name)          The page path of a key, prefix or step name, as
//                         ticket/checks for ticket@1[1]/checks@2/.
//   noLoops(name)         A name without its loops, as ticket[1]/checks
//                         for ticket@1[1]/checks@2.
//   parentPath(path)      The page path of the run a step of the design
//                         is in.
//   local(name)           The last segment of a name, as it is: a page
//                         path's own step name.
//   time(t)               The milliseconds of a timestamp, NaN for none.
namespace looprail.state {
  const M = looprail.stateModel;

  export type DesignStep = looprail.stateModel.DesignStep;
  export type Design = looprail.stateModel.Design;
  export type Declared = looprail.stateModel.Declared;
  export type Node = looprail.stateModel.Node;
  export type Take = looprail.stateModel.Take;
  export type Back = looprail.stateModel.Back;
  export type StepUse = looprail.stateModel.StepUse;
  export type Touches = looprail.stateModel.Touches;
  export type Change = looprail.stateModel.Change;
  export type History = looprail.stateModel.History;

  // Source is the part of the run the State scripts read. looprail.live
  // answers it on the live page, and looprail.stateFile, which stands in
  // for the run, on a page looprail render wrote.
  export interface Source {
    design(): Design | null;
    states(): LooprailStateView[];
    state(key: string): LooprailStateView | null;
    content(of: string, params: Record<string, unknown>): Promise<LooprailReply>;
    step(name: string): LooprailStepView | null;
    all(): LooprailStepView[];
    elapsed(from: string | number | null | undefined, to?: string | null): string;
    onState(fn: (view: LooprailStateView, fresh: boolean) => void): void;
    onPaint(fn: () => void): void;
  }

  // Saw is what saw resolves to.
  export interface Saw {
    status: number;
    error: string;
    state: Record<string, unknown> | null;
  }

  // ChipSpec is a chip as chip takes it.
  export interface ChipSpec {
    kind: string;
    entry?: string;
    key?: string;
    label?: string;
    title?: string;
  }

  // Target is the run and entry the State view opens at.
  export interface Target {
    key: string;
    entry: string;
  }

  // Trace is the trace asked for, the detail of looprail-state-trace.
  export interface Trace {
    key: string;
    entry: string;
    path: string;
    touches: Touches;
  }

  // source is the run, from live.js on the live page or state-file.js on
  // a page looprail render wrote. A page carries one of them, never both,
  // so which is a check at run time.
  export function source(): Source | null {
    const page: { live?: Source; stateFile?: Source } = looprail;
    return page.live || page.stateFile || null;
  }

  const L = source();
  // PAGE is how many records one page of the search reads, and PAGES the
  // most pages a history reads.
  const PAGE = 1000;
  const PAGES = 50;
  // WINDOW is the most records kept of one run.
  const WINDOW = PAGE * PAGES;
  // RETRIES is how many more times a history of a cut read reads the newer
  // records while they lag the run's view, first after WAIT ms and twice as
  // long each time after.
  const RETRIES = 3;
  const WAIT = 100;
  let trail: Trace | null = null;
  let wanted: Target | null = null;
  const hearers: ((view: LooprailStateView, fresh: boolean) => void)[] = [];
  const NS = 'http://www.w3.org/2000/svg';
  const ICONS: Record<string, string> = {
    write: 'M2.5 13.5l.6-3L10.6 3l2.4 2.4-7.5 7.5zM9.2 4.4l2.4 2.4',
    read: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM9.8 8a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0z',
    file: 'M4 1.5h5.5L12.5 4.5v10H4zM9.5 1.5v3h3M6 8h4.5M6 10.5h4.5',
    back: 'M13 12V8a3 3 0 0 0-3-3H3M6 2L3 5l3 3',
  };
  const SAYS: Record<string, string> = { write: 'Writes', read: 'Reads', file: 'Reads the whole state through $LOOPRAIL_STATE', back: 'Hands back' };

  // ---- the helpers the State scripts share ----

  export function given<T>(x: T | null | undefined): x is T {
    return M.given(x);
  }
  export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, words?: string | null): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (given(words)) e.textContent = words;
    return e;
  }
  export function code(words: string): HTMLElement {
    return el('code', '', words);
  }
  export const noLoops = M.noLoops;
  export const pathOf = M.pathOf;
  export const parentPath = M.parentPath;
  export const local = M.local;
  export const time = M.time;

  function design(): Design {
    return (L && L.design()) || { looprail: '', path: '', steps: [] };
  }
  function steps(): DesignStep[] {
    return design().steps || [];
  }

  // ---- what the design declares ----

  export function declared(run: string | null | undefined): Declared | null {
    return M.declared(design(), run);
  }

  export function entry(run: string | null | undefined, name: string): LooprailDesignState | null {
    const dc = declared(run);
    return dc ? dc.state.filter((e) => e.name === name)[0] || null : null;
  }

  // initial is as the runner's: the default, else false, 0, an empty list
  // or an empty string.
  export function initial(decl: LooprailDesignState | null | undefined): unknown {
    if (!decl) return null;
    if (given(decl.default)) return M.copy(decl.default);
    return looprail.kit.schema.empty(decl.schema);
  }

  export function any(): boolean {
    return M.anyState(design());
  }

  // ---- the runs ----

  export function views(): LooprailStateView[] {
    return L ? L.states() : [];
  }
  export function view(key: string): LooprailStateView | null {
    return L ? L.state(key) : null;
  }

  export function values(key: string): Record<string, unknown> {
    const v = view(key);
    if (v) return v.values || {};
    const dc = declared(key);
    const out: Record<string, unknown> = {};
    if (dc)
      dc.state.forEach((e) => {
        out[e.name] = initial(e);
      });
    return out;
  }

  // labelOf names item i of the looprail step name, in its loop, from its
  // step view's labels or items.
  // The run of that loop goes first, then any other, for an item keeps its
  // value across the loops of its step.
  function labelOf(name: string, loopName: string, loop: number, i: number): string {
    const v = L ? L.step(name) || L.step(loopName) : null;
    return itemLabel(M.rawLabel(v, loop, i, true), i);
  }

  export function itemLabel(raw: string | null, i: number): string {
    // looprail.items is the live page's: a page looprail render wrote
    // carries none, so it is a check at run time.
    const page: looprail.Hooks = looprail;
    const M = page.items;
    return M && M.label ? M.label(raw, i) : 'item ' + (i + 1);
  }

  function makeNode(key: string, v: LooprailStateView | null): Node {
    const segs = M.segments(key);
    const last = segs[segs.length - 1];
    const path = pathOf(key);
    const dc = declared(key);
    const pk = M.parentKey(key);
    const pp = M.prefixOf(pk || '');
    const n: Node = {
      key: key,
      prefix: v && typeof v.prefix === 'string' ? v.prefix : M.prefixOf(key),
      path: path,
      step: last ? last.name : '',
      item: last ? last.item : null,
      loop: last ? last.loop : 0,
      name: '',
      label: null,
      looprail: dc ? dc.looprail : '',
      file: dc ? dc.path : '',
      changes: v ? v.changes || 0 : 0,
      view: v || null,
      parent: null,
      children: [],
      runs: [],
      depth: 0,
    };
    if (!last) n.name = n.looprail || design().looprail || '';
    else {
      if (given(last.item)) n.label = labelOf(pp + last.name, (pk || '') + last.name, last.loop, last.item);
      n.name = last.name + (n.label !== null ? ' · ' + n.label : '');
    }
    return n;
  }

  export function tree(): Node[] {
    const byKey = new Map<string, Node>();
    if (declared('')) byKey.set('', makeNode('', view('')));
    views().forEach((v) => {
      if (!byKey.has(v.key)) byKey.set(v.key, makeNode(v.key, v));
    });
    return M.nest(
      byKey,
      steps().map((s) => s.step),
    );
  }

  export function node(key: string): Node | null {
    let found: Node | null = null;
    (function walk(list: Node[]): void {
      list.forEach((n) => {
        if (n.key === key) found = n;
        else walk(n.children);
      });
    })(tree());
    return found;
  }

  // keyOf is the key of the run a step view's step runs in: from its loop
  // path, else from its name, which names the run's latest loop.
  export function keyOf(name: string): string | null {
    return M.keyFrom(name, L ? L.step(name) : null, views());
  }

  // ---- what each step does with state ----

  // inFileOrder sorts entries of the run of a page path as it declares
  // them.
  function inFileOrder(run: string, names: string[]): string[] {
    const dc = declared(run);
    return M.inFileOrder(
      names,
      dc ? dc.state.map((e) => e.name) : [],
    );
  }

  export function wrote(path: string, key?: string | null): string[] {
    const seen: string[] = [];
    (given(key) ? [view(key)] : views()).forEach((v) => {
      if (!v) return;
      M.writes(path, v).forEach((e) => {
        if (seen.indexOf(e) < 0) seen.push(e);
      });
    });
    return inFileOrder(parentPath(path), seen);
  }

  export function step(path: string): StepUse | null {
    const d = design();
    const s = M.designStep(d, path);
    if (!s) return null;
    return { run: parentPath(path), refs: (s.state || []).slice(), file: !!s.state_file, takes: M.takesOf(d, s), back: M.backOf(s), wrote: wrote(path) };
  }

  export function touches(run: string, name: string): Touches {
    return M.touches(design(), run, name, (path) => wrote(path));
  }

  export function made(name: string, loop?: number | null, item?: number | null, key?: string | null): Record<string, number> | null {
    const k = given(key) ? key : keyOf(name);
    const v = given(k) ? view(k) : null;
    if (!v) return null;
    return M.made(v, name, loop, item);
  }

  // ---- what the records and content say ----

  // content reads what the run's content says, and answers that there is
  // no run to read when there is none.
  function content(of: string, params: Record<string, unknown>): Promise<LooprailReply> {
    if (!L) return Promise.resolve({ status: 0, body: { error: 'There is no run to read' } });
    return L.content(of, params);
  }

  // Kept is what the search read of the state records of one run, for
  // every entry of it: records oldest first, at most WINDOW + PAGE of them,
  // newest the id of the newest ('' while none was read), cut whether the
  // run has older records than those kept, as the first read stopped at
  // PAGES with older records left or the window forgot some since, busy
  // the read under way and next the one that waits for it.
  interface Kept {
    records: LooprailRecord[];
    newest: string;
    cut: boolean;
    busy: Promise<LooprailReply> | null;
    next: Promise<LooprailReply> | null;
  }
  // kept holds what was read of each run, by key.
  const kept = new Map<string, Kept>();

  // read reads the state records of the run key that c lacks and keeps
  // them: at most PAGES pages back from the newest while c holds none,
  // else each page newer than its newest. It adds them to those kept, and
  // once they pass the window by a page it forgets the oldest down to
  // WINDOW, so the records kept do not grow with the run, and a change
  // copies none of them. A first read keeps nothing when it fails. A read
  // of newer pages keeps each page as it comes, so it never holds more than
  // the window and a page, however long the page was away, and one that
  // fails keeps the pages it read before, from which the next read goes on.
  function read(key: string, c: Kept): Promise<LooprailReply> {
    const params = { kind: 'state', limit: PAGE, step: key ? key.replace(/\/$/, '') : undefined };
    // keep adds page, the records of one page newest first, to those kept,
    // and forgets the oldest down to WINDOW once they pass it by a page.
    function keep(page: LooprailRecord[]): void {
      M.keep(c, page, WINDOW, PAGE);
    }
    // pages are the pages the first read found, newest first, the records
    // of each newest first too: PAGES of them at most, the window.
    const pages: LooprailRecord[][] = [];
    let cut = false;
    function older(at: string | undefined, n: number): Promise<LooprailReply> {
      return content('search', Object.assign({}, params, { before: at })).then((res) => {
        if (res.status !== 200) return res;
        const body = res.body || {};
        pages.push(body.records || []);
        if (body.before && n + 1 >= PAGES) cut = true;
        return body.before && !cut ? older(body.before, n + 1) : res;
      });
    }
    function newer(at: string): Promise<LooprailReply> {
      return content('search', Object.assign({}, params, { after: at })).then((res) => {
        if (res.status !== 200) return res;
        const body = res.body || {};
        keep(body.records || []);
        return body.after ? newer(body.after) : res;
      });
    }
    const fresh = !c.newest;
    return (fresh ? older(undefined, 0) : newer(c.newest))
      .then((res) => {
        if (res.status !== 200 || !fresh) return res;
        c.cut = cut;
        for (let p = pages.length - 1; p >= 0; p--) keep(pages[p]);
        return res;
      })
      .catch((err: unknown): LooprailReply => ({ status: 0, body: { error: err instanceof Error ? err.message : String(err) } }));
  }

  // caught brings what is kept of the run key up to date: a call while a
  // read is under way waits for it and reads once more after it, and the
  // calls that come meanwhile share that one read.
  function caught(key: string): Promise<{ c: Kept; res: LooprailReply }> {
    let c = kept.get(key);
    if (!c) {
      c = { records: [], newest: '', cut: false, busy: null, next: null };
      kept.set(key, c);
    }
    const k: Kept = c;
    function start(): Promise<LooprailReply> {
      k.next = null;
      const p: Promise<LooprailReply> = read(key, k).then((res) => {
        if (k.busy === p) k.busy = null;
        return res;
      });
      k.busy = p;
      return p;
    }
    let p: Promise<LooprailReply>;
    if (k.next !== null) p = k.next;
    else if (k.busy !== null) p = k.next = k.busy.then(start);
    else p = start();
    return p.then((res) => ({ c: k, res: res }));
  }

  // own are the records c holds of the entry name of the run key, oldest
  // first.
  function own(c: Kept, key: string, name: string): LooprailRecord[] {
    return c.records.filter((r) => r.kind === 'state' && !!r.data && M.stateOf(r.data).name === name && M.recordKey(r) === (key || ''));
  }

  // entryView is the run key's view of the entry name, null when it counts
  // no change of it.
  function entryView(key: string, name: string): LooprailStateView['entries'][string] | null {
    const v = view(key);
    const e = v && v.entries ? v.entries[name] : null;
    return e && typeof e.changes === 'number' ? e : null;
  }

  // settled is caught, again while a cut read's records lag the run's view
  // of the entry name, at most RETRIES more times: the view's count says
  // how many changes the read lacks only once the records hold the view's
  // last change.
  function settled(key: string, name: string, tries: number): Promise<{ c: Kept; res: LooprailReply }> {
    return caught(key).then((got) => {
      const e = entryView(key, name);
      if (got.res.status !== 200 || !got.c.cut || !e || tries >= RETRIES || M.counted(e.last, own(got.c, key, name), got.c.records[0]) !== null) return got;
      return new Promise<void>((ok) => setTimeout(ok, WAIT * Math.pow(2, tries))).then(() => settled(key, name, tries + 1));
    });
  }

  export function history(key: string, name: string): Promise<History> {
    const decl = entry(key, name);
    const start = initial(decl);
    return settled(key, name, 0).then(({ c, res }): History => {
      if (res.status !== 200) return { status: res.status, error: (res.body && res.body.error) || 'Could not read the history', start: start, changes: [], truncated: false, missing: 0 };
      const mine = own(c, key, name);
      // Cut records lack the changes the view counts that they do not
      // hold. The view counts every change of the run, so an entry it
      // counts none of lacks none: each record of it is newer than the
      // view. How many is unknown (null) with no view of the run, or while
      // the records still lag the view.
      const e = entryView(key, name);
      const n = e ? M.counted(e.last, mine, c.records[0]) : view(key) ? 0 : null;
      const all = e ? e.changes : 0;
      const missing = M.lacking(c.cut, n, all);
      const truncated = missing !== 0;
      // A truncated history knows no value until its first set.
      const changes = M.told(mine, start, !truncated);
      return { status: 200, error: '', start: truncated ? null : start, changes: changes, truncated: truncated, missing: missing };
    });
  }

  export function saw(of: string | { start_state?: string } | null | undefined): Promise<Saw> {
    const at = typeof of === 'string' ? of : of && of.start_state;
    if (!at) return Promise.resolve({ status: 0, error: 'No state was kept for this run', state: null });
    return content('state', { path: at }).then((res) => {
      const b = res.body || {};
      return { status: res.status, error: res.status === 200 ? '' : b.error || 'Could not read the state', state: res.status === 200 ? b.state || {} : null };
    });
  }

  // ---- drawing ----

  // NOT_SET is what an empty secret says: that it holds none, where the
  // mask would say it holds one.
  const NOT_SET = 'not set';

  // unset says v is the value of the entry decl, a secret's, and holds
  // nothing.
  function unset(v: unknown, decl?: LooprailDesignState | null): boolean {
    return !!decl && looprail.values.secret(decl.name) && (!given(v) || v === '');
  }

  // words is a value in words, as looprail.json.words says it. A secret's
  // value, and the value under each secret key in it, say the mask, and
  // an empty secret says it is not set.
  export function words(v: unknown, decl?: LooprailDesignState | null): string {
    if (unset(v, decl)) return NOT_SET;
    return looprail.json.words(looprail.json.hide(v, decl ? decl.name : undefined), decl ? decl.schema : undefined);
  }

  // whole is a value of the entry decl as looprail.json.value draws it:
  // its line, or a chip that opens it whole in the viewer, a secret's
  // masked, and an empty secret's line that it is not set.
  export function whole(v: unknown, decl?: LooprailDesignState | null): HTMLElement {
    if (unset(v, decl)) return el('span', 'jv jv-line lst-none', NOT_SET);
    const o: looprail.json.ValueOpts = {};
    if (decl) {
      o.name = decl.name;
      o.schema = decl.schema;
    }
    return looprail.json.valueEl(v, o);
  }

  // value draws a value as its entry's schema says: the values of an enum with
  // the one it holds on, a boolean as a switch, a number, and anything
  // else, a list, a text or an object, as looprail.json.value draws it.
  // Without a schema it goes by what the value is. The value of an entry
  // whose name is a secret's shows masked until a person reveals it, and
  // says it is not set while it is empty.
  export function value(v: unknown, decl?: LooprailDesignState | null): HTMLElement {
    const name = decl ? decl.name : '';
    if (unset(v, decl)) return el('span', 'lst-val lst-none', NOT_SET);
    if (looprail.values.secret(name)) return whole(v, decl);
    const K = looprail.kit.schema;
    const sch = decl ? decl.schema : null;
    const choices = K.choices(sch);
    const isBool = sch ? K.only(sch, 'boolean') : typeof v === 'boolean';
    const isNum = sch ? K.numeric(sch) : typeof v === 'number';
    const isList = sch ? K.only(sch, 'array') : Array.isArray(v);
    if (choices) {
      const out = el('span', 'lst-val lst-enum');
      choices.forEach((x) => {
        const on = given(v) && K.word(v) === x;
        const s = el('span', on ? 'is-on' : '', x);
        if (on) s.title = 'The value now';
        out.append(s);
      });
      out.setAttribute('aria-label', given(v) && v !== '' ? K.word(v) + ', of ' + choices.join(', ') : 'empty, of ' + choices.join(', '));
      return out;
    }
    if (isBool) {
      const out = el('span', 'lst-val lst-bool' + (v ? ' is-on' : ''));
      const sw = el('span', 'lst-sw');
      sw.setAttribute('aria-hidden', 'true');
      out.append(sw, v ? 'true' : 'false');
      return out;
    }
    if (isNum && typeof v === 'number') return el('span', 'lst-val lst-num', String(v));
    if (isList || Array.isArray(v)) return whole(Array.isArray(v) ? v : [], decl);
    if (!given(v) || v === '') return el('span', 'lst-val lst-none', 'empty');
    if (typeof v === 'string' && /^https?:\/\/\S+$/.test(v)) {
      const out = el('a', 'lst-val lst-str lst-url', v);
      out.href = v;
      out.rel = 'noreferrer';
      out.target = '_blank';
      return out;
    }
    return whole(v, decl);
  }

  function icon(kind: string): SVGSVGElement {
    const svg = document.createElementNS(NS, 'svg');
    const p = document.createElementNS(NS, 'path');
    svg.setAttribute('class', 'lst-icon');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', ICONS[kind] || ICONS.read);
    svg.append(p);
    return svg;
  }

  // pressed is whether a chip names the entry traced, of a run of the same
  // looprail step: the Line draws each step once for all its runs.
  function pressed(b: HTMLElement): boolean {
    return !!trail && b.dataset.entry === trail.entry && pathOf(b.dataset.key) === trail.path;
  }

  export function chip(c: ChipSpec): HTMLButtonElement {
    const kind = ICONS[c.kind] ? c.kind : 'read';
    const b = el('button', 'lst-chip lst-chip-' + kind);
    b.type = 'button';
    b.dataset.kind = kind;
    if (c.entry) b.dataset.entry = c.entry;
    b.dataset.key = c.key || '';
    b.title = c.title || (kind === 'file' ? SAYS.file : SAYS[kind] + ' ' + (c.entry || c.label || '') + '. Show it on the line');
    b.append(icon(kind), el('span', '', c.label || c.entry || (kind === 'file' ? 'state file' : '')));
    if (c.entry && kind !== 'file') {
      b.setAttribute('aria-pressed', String(pressed(b)));
      b.classList.toggle('is-on', pressed(b));
    }
    return b;
  }

  // lit presses the chips of the entry traced, and unpresses the others.
  function lit(): void {
    document.querySelectorAll<HTMLElement>('.lst-chip[aria-pressed]').forEach((b) => {
      const on = pressed(b);
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('is-on', on);
    });
  }

  // ---- what it asks of the other scripts ----

  function viewId(): string {
    const lr = document.body.dataset.lr;
    const v = document.querySelector<HTMLElement>('.view[data-view]');
    if (lr && lr !== 'index') return lr;
    return v ? v.dataset.view || '' : 'overview';
  }
  export const here = viewId;

  export function open(key?: string | null, name?: string | null): void {
    const k = key || '';
    wanted = { key: k, entry: name || '' };
    const hash = '#' + viewId() + '~state~' + encodeURIComponent(k);
    if (location.hash !== hash) location.hash = hash;
    looprail.dom.emit('looprail-state-open', { key: k, entry: name || '' });
  }

  export function target(): Target | null {
    const h = looprail.page.hash();
    if (!h || h.mode !== 'state') return null;
    return { key: h.target, entry: wanted && wanted.key === h.target ? wanted.entry : '' };
  }

  export function trace(key: string | null | undefined, name: string | null | undefined): void {
    trail = name ? { key: key || '', entry: name, path: pathOf(key), touches: touches(key || '', name) } : null;
    looprail.dom.emit('looprail-state-trace', trail);
    lit();
  }

  export function tracing(): Trace | null {
    return trail;
  }

  export function onChange(fn: (view: LooprailStateView, fresh: boolean) => void): void {
    hearers.push(fn);
  }

  document.addEventListener('click', (e) => {
    const b = looprail.dom.closest(e.target, '.lst-chip[aria-pressed]');
    if (!b || e.defaultPrevented) return;
    if (pressed(b)) trace(null, '');
    else trace(b.dataset.key || '', b.dataset.entry);
  });

  if (L && L.onState)
    L.onState((v, fresh) => {
      hearers.forEach((fn) => {
        try {
          fn(v, fresh);
        } catch (err) {
          setTimeout(() => {
            throw err;
          });
        }
      });
    });
}
