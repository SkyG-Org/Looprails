// live-trail is the trail beside the Line view, in the frame of
// live-trail-panel: the run's log records grouped as episodes, one per
// step run, nested the way the Line nests, and drawn by a view. It builds
// the episodes from the step views, so the whole run is listed before any
// record of it; holds the rows of the episodes the reader can see, live and
// fetched a page at a time through search, and drops them again once they
// are folded away; folds an episode by the rules of looprail.items; orders
// them, follows the run live, scopes them to a node and keeps a selection;
// and draws the head: the scope, the jump bar that counts the failures and
// send-backs and opens their index, grouped by step, which jumps to one and
// flashes it, the follow button and the view toggle. A click on a row or a
// header opens its node on the Line with looprail.nodes. As looprail.trail:
//
//   view(name, { label, steps, draw(host, model, trail) })  Registers a view; the
//                          first registered draws until another is shown.
//   views(), show(name), current()
//   model()                The episodes drawn: { roots, list, byId }. An
//                          episode is { id, key, loop, depth, parent, kids,
//                          kind, title, crumbs, run, many, old, input,
//                          summary, state, started, finished, open, rows,
//                          earlier, later, starved, folds, more, back, ... }.
//   rows()                 The rows now drawn, in order: { id, ids, key, loop,
//                          el }, ids the records the row holds.
//   selected()             { id, key, loop, el, header } or null.
//   step(n)                Moves the selection n headers or rows down, or up
//                          when n is negative, among those drawn: from the
//                          first in sight when nothing is selected, to the
//                          first or last for -Infinity or Infinity.
//   unselect()             Clears the selection.
//   select(id)             Selects the row of a record id, fetching and
//                          opening the episode that holds it, and scrolls to
//                          it. Resolves to whether it could.
//   reveal(epId)           Selects an episode's header and scrolls to it.
//   open()                 Opens the selection's node on the Line.
//   move(dir)              Selects the previous (-1) or next (1) episode
//                          drawn: its header, or its first row in a view
//                          that draws no headers.
//   fold(key, loop, open)  Folds or opens an episode.
//   toggle()               Folds or opens the selection's episode, and
//                          selects its header.
//   scope(), scope(key)    The node key the trail is scoped to, '' for all.
//   follow(), follow(on)   Whether the trail follows the run live.
//   top(), bottom()        Scrolls to the top, or to the bottom and follows.
//   slot()                 The place in the head for another script's
//                          controls, such as a search box.
//   steps()                Whether the view shown draws step records: a
//                          view registered with steps: true does.
//   text(row), tag(row), tail(row), clock(at), shape(kind, px)  How a row
//                          says itself, for every view alike.
//   peekOf(cls, kind, words)  A span for the phone's peek bar.
//   repaint()
//
// A view marks every header and row with data-key, data-loop and data-id
// (its record's id), a header with data-ep, and its controls with data-act:
// fold, quiet, more, scope, earlier, later, show, expand, all. The trail
// handles them. After every draw it dispatches looprail-trail on document,
// with { view }.
namespace looprail.trail {
  type Row = looprail.records.Row;
  type Run = looprail.items.Run;
  type NamedStep = looprail.items.NamedStep;

  // The episodes and what they hold are looprail.trailModel's.
  export type Back = looprail.trailModel.Back;
  export type Fold = looprail.trailModel.Fold;
  export type Crumb = looprail.trailModel.Crumb;
  export type Episode = looprail.trailModel.Episode;
  export type Model = looprail.trailModel.Model;
  export type Tail = looprail.trailModel.Tail;

  // View is a way to draw the episodes.
  export interface View {
    name: string;
    label?: string;
    steps?: boolean;
    draw(host: HTMLElement, model: Model, trail: typeof looprail.trail): void;
  }

  // Mark is a row drawn, as rows gives it.
  export interface Mark {
    id: string;
    ids: string[];
    key: string;
    loop: number;
    el: HTMLElement;
  }

  // Selected is the selection, as selected gives it.
  export interface Selected {
    id: string;
    key: string;
    loop: number;
    header: boolean;
    el: HTMLElement | null;
  }

  // Detail is the detail of looprail-trail.
  export interface Detail {
    view: string;
  }

  // Hold is what the trail holds of an episode: its records, oldest first,
  // whether older ones are in the logs, the cursor of the later ones when
  // it was shown from the middle, and its rows once folded.
  interface Hold {
    recs: LooprailRecord[];
    ids: Set<string>;
    older: boolean | null;
    later: string;
    loading: boolean;
    asked: boolean;
    rows: Row[] | null;
    pending: Promise<boolean>;
    error: string;
  }

  // Sel is the selection: the header or row's id, and its episode.
  interface Sel {
    id: string;
    ep: Episode;
    header: boolean;
  }

  // Ui is the trail's elements, once mounted.
  interface Ui {
    head: HTMLElement;
    body: HTMLElement;
    host: HTMLElement;
    pill: HTMLElement;
    scopeBar: HTMLElement;
    jumps: HTMLElement;
    followBtn: HTMLElement;
    viewsEl: HTMLElement;
    slot: HTMLElement;
  }

  // Anchor is the header or row a paused trail keeps where it is.
  interface Anchor {
    id: string | undefined;
    ep: string;
    off: number;
  }

  // A run of a step view, with what it says of itself.
  interface RunIn {
    r: looprail.items.RunRef;
    rec: Run;
  }

  // Shown is what the trail shows and how: S holds it.
  interface Shown {
    follow: boolean;
    scope: string;
    sel: Sel | null;
    focus: string | null;
    opened: Map<string, boolean>;
    quiet: Set<string>;
    more: Set<string>;
    windows: Map<string, number>;
    expanded: Set<string>;
    all: Set<string>;
    frozen: Map<string, number> | null;
    fresh: number;
    lastBlock: Map<string, string>;
    index: boolean;
    shut: Set<string>;
    flash: { id: string; until: number } | null;
  }

  const L = looprail.live;
  const M = looprail.items;
  const R = looprail.records;
  const P = looprail.panel;
  const TM = looprail.trailModel;
  const TN = looprail.trailNames;
  const F = looprail.format;
  const D = looprail.dom;
  // PER rows of an episode are drawn at first, STEP more each time; BUDGET
  // rows are drawn in all and KIDS episodes of one for_each. PAGE records
  // are fetched at a time, HOLD are held per episode and CAP in all, by at
  // most FETCHES requests at once. LINES lines of a failed output show.
  // What a jump in the jump index reaches flashes for FLASH ms.
  const PER = 30;
  const STEP = 30;
  const BUDGET = 300;
  const KIDS = 100;
  const PAGE = 50;
  const HOLD = 400;
  const CAP = 3000;
  const FETCHES = 4;
  const LINES = TM.LINES;
  const FLASH = 1500;
  let registry: View[] = [];
  let active: View | null = null;
  const kept = new Map<string, Hold>();
  const dropped = new Set<string>();
  const calls = new Map<string, number>();
  const activity = new Map<string, number>();
  const S: Shown = {
    follow: true,
    scope: '',
    sel: null,
    focus: null,
    opened: new Map<string, boolean>(),
    quiet: new Set<string>(),
    more: new Set<string>(),
    windows: new Map<string, number>(),
    expanded: new Set<string>(),
    all: new Set<string>(),
    frozen: null,
    fresh: 0,
    lastBlock: new Map<string, string>(),
    index: false,
    shut: new Set<string>(),
    flash: null,
  };
  let ui: Ui | null = null;
  let drawn: Model = { roots: [], list: [], byId: new Map(), all: [] };
  let queued = false;
  let mine = -1;
  let told = '';
  let running = 0;
  const waiting: (() => Promise<void>)[] = [];

  export const esc = looprail.escape.esc;
  export const clock = F.timeOfDay;
  export const lines = LINES;

  const time = TM.time;
  const idOf = TM.idOf;
  function lineApi(): LooprailLine | null {
    return looprail.pageLine.line || null;
  }
  function stepView(name: string): NamedStep | null {
    const v = L.step(name);
    return v && named(v) ? v : null;
  }
  function named(v: LooprailStepView): v is NamedStep {
    return v.name !== undefined && v.name !== null;
  }
  function designOf(name: string): LooprailDesignStep | null {
    const l = lineApi();
    const v = L.step(name);
    return l ? l.stepAt(v ? (v.path as string) : name.replace(/\[\d+\]/g, '')) : null;
  }
  function kidsOf(d: LooprailDesignStep | null): LooprailDesignStep[] {
    const l = lineApi();
    return l && d ? l.kids(d.id) : [];
  }
  // ---- the rows held ----

  function hold(id: string): Hold {
    let h = kept.get(id);
    if (!h) {
      h = { recs: [], ids: new Set(), older: null, later: '', loading: false, asked: false, rows: null, pending: Promise.resolve(false), error: '' };
      kept.set(id, h);
    }
    return h;
  }

  // add puts records into what an episode holds, oldest first, keeping its
  // newest HOLD.
  function add(h: Hold, recs: LooprailRecord[]): void {
    if (TM.merge(h, recs, R.id, HOLD)) h.rows = null;
  }

  function rowsOf(id: string): Row[] {
    const h = kept.get(id);
    if (!h) return [];
    if (!h.rows) h.rows = R.fold(h.recs);
    return h.rows;
  }

  // prune drops what the episodes the reader cannot see hold, the longest
  // quiet first, once the trail holds more than CAP records.
  function prune(seen: Set<string>): void {
    const held = Array.from(kept, ([id, h]): [string, number, boolean] => [id, h.recs.length, h.loading]);
    TM.pruned(held, seen, (id) => activity.get(id) || 0, CAP).forEach((id) => {
      kept.delete(id);
      dropped.add(id);
    });
  }

  function heard(r: LooprailRecord): void {
    const run = R.runOf(r);
    const t = time(r.at) || Date.now();
    activity.set(run, t);
    if (r.source === 'looprail' && r.kind === 'step') {
      queue();
      return;
    }
    if (r.kind === 'call') calls.set(run, (calls.get(run) || 0) + 1);
    if (!S.follow && TM.fresh(r, run, S.lastBlock)) S.fresh++;
    const h = hold(run);
    // An episode shown from the middle of its records takes no live record
    // until the pages after it reach the newest.
    if (!h.later) add(h, [r]);
    queue();
  }

  // ---- fetching ----

  function limit(job: () => Promise<void>): void {
    if (running >= FETCHES) {
      waiting.push(job);
      return;
    }
    running++;
    void job().then(() => {
      running--;
      const next = waiting.shift();
      if (next) limit(next);
    });
  }

  function filterOf(e: Episode): looprail.records.Filter {
    return Object.assign(R.search.filter(e.key, e.loop), { kind: '!step' });
  }

  // own keeps the records of a page that are the episode's own: a step's
  // filter matches what runs inside it too.
  function own(e: Episode, recs: LooprailRecord[]): LooprailRecord[] {
    const f = R.search.filter(e.key, e.loop);
    return recs.filter((r) => R.key(r) === e.key && (f.loop === undefined || f.loop === null || (r.loop || 0) === e.loop));
  }

  // fetchPage asks for a page of an episode's records: its newest, those
  // before or after an id, or around one. A page asked for while another
  // loads waits for it; its newest again is not asked for.
  function fetchPage(e: Episode, at: looprail.records.At | null): Promise<boolean> {
    const h = hold(e.id);
    if (h.loading) return at ? h.pending.then(() => fetchPage(e, at)) : Promise.resolve(false);
    h.loading = true;
    h.pending = new Promise<boolean>((done) => {
      limit(() =>
        R.search.page(filterOf(e), Object.assign({ limit: PAGE }, at || {})).then((p) => {
          h.loading = false;
          if (p.error) {
            h.error = p.error;
            queue();
            done(false);
            return;
          }
          h.error = '';
          const recs = own(e, p.records);
          if (at && at.around && !recs.some((r) => h.ids.has(R.id(r)))) {
            h.recs = [];
            h.ids = new Set();
            h.later = p.after;
          }
          if (at && at.after) h.later = p.after;
          add(h, recs);
          if (!at || at.before || at.around) h.older = !!p.before;
          dropped.delete(e.id);
          queue();
          done(true);
        }),
      );
    });
    return h.pending;
  }

  // complete is whether the page saw every record of the episode live.
  function complete(e: Episode): boolean {
    if (dropped.has(e.id)) return false;
    const since = L.since();
    const h = kept.get(e.id);
    if (h && h.older) return false;
    return !since || time(e.started) >= since;
  }

  // leaf is whether an episode has rows of its own to fetch: a for_each
  // step and a looprail step or item hold only what runs inside them.
  function leaf(e: Episode): boolean {
    return !e.forEach && e.kind !== 'looprail';
  }

  function need(e: Episode): void {
    const h = hold(e.id);
    if (h.asked || h.loading || !leaf(e) || complete(e)) return;
    h.asked = true;
    void fetchPage(e, null);
  }

  // ---- the episodes ----

  // runsIn is the runs of the step view v that started within the run prec
  // of its parent, or every run that started for a top step.
  function runsIn(v: NamedStep | null, prec: Run | null): RunIn[] {
    if (!v) return [];
    let rs = M.runs(v);
    if (!rs.length) rs = [{ sel: null, n: v.loops || 1, retry: v.retry || 0, status: v.status }];
    const out: RunIn[] = [];
    rs.forEach((r) => {
      // A step view always has a record of each of its runs.
      const rec = M.record(v, r.sel);
      if (rec && TM.within(time(rec.started), prec)) out.push({ r, rec });
    });
    return out;
  }

  function make(key: string, loop: number, parent: Episode | null, kind: string | undefined): Episode {
    return {
      id: idOf(key, loop),
      key,
      loop,
      parent,
      depth: 0,
      kind,
      title: '',
      kids: [],
      items: null,
      item: null,
      loops: [],
      forEach: false,
      v: null,
      rec: null,
      design: null,
      run: null,
      state: '',
      started: null,
      finished: null,
      many: false,
      old: false,
      back: null,
      bad: false,
      quiet: false,
      last: 0,
      live: false,
      open: false,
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
    };
  }

  function stepEp(v: NamedStep, x: RunIn, parent: Episode | null): Episode {
    const rec = x.rec;
    const name = v.name;
    const d = designOf(name);
    const kind = d ? d.kind : v.kind;
    const rail = kind === 'looprail';
    // The server numbers every run of a step it lists.
    const e = make(name, x.r.n as number, parent, kind);
    e.v = v;
    e.rec = rec;
    e.design = d;
    e.run = x.r;
    e.state = M.state(rec, name);
    e.started = rec.started;
    e.finished = rec.finished;
    e.title = d ? d.name : name.slice(name.lastIndexOf('/') + 1);
    e.forEach = d ? d.forEach : !!(rec.labels || rec.items.length);
    if (e.forEach) {
      if (!(rec.cur && rec.status === 'pending')) {
        const items = M.indices(rec, rail).map((i) => M.item(rec, i, rail));
        e.items = items;
        e.loops = rail ? M.loops((rec.base || name) + '[', rec) : [];
        items.forEach((it) => {
          if (!it.notRun && (it.status !== 'pending' || it.from)) e.kids.push(itemEp(e, rec, it, rail));
        });
      }
    } else if (rail) nest(e, M.kid(rec), rec);
    return e;
  }

  function itemEp(p: Episode, rec: Run, it: looprail.items.Item, rail: boolean): Episode {
    const e = make(p.key + '[' + it.index + ']', p.loop, p, p.kind);
    e.item = it;
    e.v = p.v;
    e.design = p.design;
    e.rec = rec;
    e.state = it.status;
    e.started = it.from;
    e.finished = it.to;
    e.title = it.label;
    // A loop of a looprail step before its latest has its steps under its
    // loop path.
    if (rail) nest(e, rec.base ? M.kid(rec, it.index) : e.key + '/', rec);
    return e;
  }

  // runs makes an episode of each run x of the step view v, numbers its
  // send-backs and greys every run but the last.
  function runs(v: NamedStep, xs: RunIn[], parent: Episode | null): Episode[] {
    const d = designOf(v.name);
    const l = lineApi();
    let backs = 0;
    return xs.map((x, i) => {
      const e = stepEp(v, x, parent);
      e.many = xs.length > 1 || ((v.loops || 0) > 1 && L.again(v));
      e.old = i < xs.length - 1;
      if (d && d.onFail && !x.rec.cur) {
        const b = M.backs(v, x.rec);
        if (b.n && b.last && b.last.sel === x.rec.sel) {
          const to = l && l.step(d.onFail.to);
          e.back = { to: to ? to.name : d.onFail.to, n: ++backs, max: d.onFail.loops };
        }
      }
      return e;
    });
  }

  function nest(e: Episode, prefix: string, rec: Run): void {
    kidsOf(e.design).forEach((c) => {
      const cv = stepView(prefix + c.name);
      if (cv) e.kids = e.kids.concat(runs(cv, runsIn(cv, rec), e));
    });
    e.loops = M.loops(prefix, rec);
  }

  function tops(): NamedStep[] {
    return L.all().filter(named).filter((v) => v.name.indexOf('/') < 0 && v.name.indexOf('[') < 0);
  }

  function build(): Model {
    let roots: Episode[] = [];
    tops().forEach((v) => {
      roots = roots.concat(runs(v, runsIn(v, null), null));
    });
    roots.forEach((e) => {
      TM.settle(e, (id) => activity.get(id) || 0);
    });
    const byId = new Map<string, Episode>();
    const all: Episode[] = [];
    const walk = (list: Episode[]): void => {
      list.forEach((e) => {
        byId.set(e.id, e);
        all.push(e);
        walk(e.kids);
      });
    };
    walk(roots);
    return { roots, list: [], all, byId };
  }

  // ---- what is drawn ----

  const inside = TM.inside;
  function holds(e: Episode): boolean {
    return !!S.sel && !!S.sel.ep && inside(S.sel.ep, e.id);
  }

  function isOpen(e: Episode): boolean {
    const o = S.opened.get(e.id);
    if (o !== undefined) return o;
    return TM.opens(e, S.scope, holds(e));
  }

  // sorted orders siblings: while following by their latest activity, the
  // live ones last; while paused as they were when the trail paused, and
  // the new ones after them by their start.
  function sorted(list: Episode[]): Episode[] {
    return TM.sorted(list, S.follow ? null : S.frozen);
  }

  // lay is the children an open episode shows: a for_each's items that
  // the rows of the Line fold away are folded into a line per group, unless
  // the reader showed them, and at most KIDS more.
  function lay(e: Episode): void {
    let kids = e.kids;
    e.folds = [];
    e.refold = 0;
    if (e.forEach && e.items) {
      const layout = M.layout(e.items, e.kind === 'looprail');
      const away = new Set<Episode>();
      const seen = !L.since() || time(e.started) >= L.since();
      layout.folds.forEach((g) => {
        const eps = kids.filter((k) => !!k.item && g.items.indexOf(k.item) >= 0);
        let n = 0;
        const walk = (x: Episode): void => {
          n += calls.get(x.id) || 0;
          x.kids.forEach(walk);
        };
        eps.forEach((k) => {
          away.add(k);
          walk(k);
        });
        e.folds.push({ group: g.group, words: g.words, n: g.items.length, eps: eps.length, calls: seen ? n : null });
      });
      if (S.quiet.has(e.id)) {
        e.refold = away.size;
        e.folds = [];
      } else kids = kids.filter((k) => !away.has(k));
    }
    kids = sorted(kids);
    // Past KIDS, the newest are drawn: the order puts them last.
    e.more = S.more.has(e.id) ? 0 : Math.max(0, kids.length - KIDS);
    e.shown = e.more ? kids.slice(e.more) : kids;
  }

  function roots0(m: Model): Episode[] {
    if (!S.scope) return m.roots;
    const r = m.all.filter((e) => e.key === S.scope);
    return r.length ? r : m.roots;
  }

  // frame chooses what is drawn: the open episodes in order, and their
  // newest rows, at most BUDGET in all, given out from the selection, else
  // the bottom while following, else the top of what the reader sees.
  function frame(m: Model, anchor: string | null): { list: Episode[]; open: Episode[] } {
    const list: Episode[] = [];
    const openEps: Episode[] = [];
    const walk = (eps: Episode[], depth: number): void => {
      sorted(eps).forEach((e) => {
        e.depth = depth;
        e.open = isOpen(e);
        e.rows = [];
        e.earlier = 0;
        e.starved = 0;
        e.later = false;
        e.input = '';
        e.given = undefined;
        list.push(e);
        if (!e.open) return;
        lay(e);
        if (leaf(e) || rowsOf(e.id).length) openEps.push(e);
        walk(e.shown, depth + 1);
      });
    };
    walk(roots0(m), 0);
    const want = openEps.map((e) => Math.min(rowsOf(e.id).length, S.windows.get(e.id) || PER));
    const focus = TM.focusOf(
      openEps.map((e) => e.id),
      S.focus,
      S.follow,
      anchor,
    );
    const got = TM.share(want, focus, BUDGET);
    openEps.forEach((e, i) => {
      const r = rowsOf(e.id);
      const h = kept.get(e.id);
      e.rows = got[i] ? r.slice(r.length - got[i]) : [];
      e.starved = want[i] - got[i];
      e.earlier = Math.max(0, r.length - want[i]);
      e.older = leaf(e) && !complete(e) && !(h && h.older === false && h.asked);
      e.later = !!(h && h.later);
      e.loading = !!(h && h.loading);
      e.error = (h && h.error) || '';
    });
    list.forEach((e) => {
      const j = R.join(e.key, e.loop);
      e.input = j.input;
      e.given = j.given;
      e.crumbs = TM.chain(e);
      e.summary = M.settled(e.state) && !e.live ? R.summary(e.key, e.loop) : '';
      const st = R.status(e.key, e.loop);
      e.record = st ? st.id : '';
    });
    return { list, open: openEps };
  }

  // crumbs is the steps and items of a key, each with its own key: region,
  // eu, zone, eu/b for region[0]/zone[1].
  export function crumbs(k: string): Crumb[] {
    return TM.crumbs(k, (at, i) => {
      const v = L.step(at);
      let raw: unknown = v && v.labels ? v.labels[i] : null;
      if ((raw === undefined || raw === null) && v) {
        const it = (v.items || []).filter((x) => x.index === i)[0];
        raw = it ? it.label : null;
      }
      return M.label(raw, i);
    });
  }

  // ---- how a row says itself ----

  export const tag = TM.tag;
  export const tail = TM.tail;
  export const text = TM.text;
  export function shape(kind: string | null | undefined, px?: number): string {
    return looprail.kit.mini(kind || 'shell', px || 20);
  }
  const SVG = 'http://www.w3.org/2000/svg';

  // shapeEl is shape as an element: the picture looprail.kit.picture
  // gives, its attributes set as they are.
  export function shapeEl(kind: string | null | undefined, px?: number): SVGSVGElement {
    const p = looprail.kit.picture(kind || 'shell', px || 20);
    const set = (e: Element, a: Readonly<Record<string, string>>): void => {
      Object.entries(a).forEach(([k, v]) => {
        e.setAttribute(k, v);
      });
    };
    const svg = document.createElementNS(SVG, 'svg');
    set(svg, p.svg);
    p.shapes.forEach(([t, a]) => {
      const e = document.createElementNS(SVG, t);
      set(e, a);
      svg.appendChild(e);
    });
    return svg;
  }

  // ---- the head ----

  // scopeBar is the scope's crumbs: run, then each step and item of the
  // scope, and ✕ to show the whole run.
  function scopeBar(): Node[] {
    const crumb = (key: string, here: boolean, label: string): HTMLButtonElement =>
      D.el('button', { type: 'button', class: ['tr-cr', here && 'is-here'], dataset: { act: 'scope', scope: key } }, label);
    const out: Node[] = [crumb('', !S.scope, 'run')];
    if (!S.scope) return out;
    crumbs(S.scope).forEach((c) => {
      out.push(D.el('span', { class: 'tr-sep' }, '▸'), crumb(c.key, c.key === S.scope, c.label));
    });
    out.push(
      D.el('button', { type: 'button', class: 'tr-cr tr-x', dataset: { act: 'scope', scope: '' }, title: 'Show the whole run', attrs: { 'aria-label': 'Show the whole run' } }, '✕'),
    );
    return out;
  }

  // ---- the jump index ----

  // jumpBar is the jump bar: one line counting the failures and
  // send-backs, and below it, once opened, the index of them, which
  // scrolls within itself.
  function jumpBar(m: Model): Node[] {
    const groups = TM.index(m.all);
    if (!groups.length) return [];
    const { fails, backs } = TM.tally(groups);
    const bar = D.el(
      'div',
      { class: 'tr-jbar' },
      D.el('span', { class: 'tr-jl' }, 'jump:'),
      fails ? D.el('span', { class: 'tr-jc', title: TM.count(fails, 'failure') }, D.el('span', { class: 'tr-jx' }, '✗'), ' ' + fails) : null,
      backs ? D.el('span', { class: 'tr-jc', title: TM.count(backs, 'send-back') }, D.el('span', { class: 'tr-jb' }, '↩'), ' ' + backs) : null,
      D.el('button', { type: 'button', class: 'tr-jo', dataset: { act: 'jindex' }, attrs: { 'aria-expanded': String(S.index) } }, S.index ? '▾ hide index' : '▸ show index'),
    );
    if (!S.index) return [bar];
    const ix = D.el('div', { class: 'tr-jidx', attrs: { role: 'group', 'aria-label': 'Failures and send-backs' } });
    groups.forEach((g) => {
      const shut = S.shut.has(g.id);
      ix.append(
        D.el(
          'button',
          { type: 'button', class: 'tr-jg', dataset: { act: 'jgroup', group: g.id }, title: g.tip, attrs: { 'aria-expanded': String(!shut) } },
          D.el('span', { class: 'tr-jt' }, shut ? '▸' : '▾'),
          g.back ? D.el('span', { class: 'tr-jb' }, '↩') : D.el('span', { class: 'tr-jx' }, '✗'),
          D.el('span', { class: 'tr-jw' }, TN.cut(g.title)),
          D.el('span', { class: 'tr-jn' }, '(' + g.rows.length + ')'),
        ),
      );
      if (shut) return;
      g.rows.forEach((r) => {
        const here = !!S.sel && S.sel.id === r.id;
        ix.append(
          D.el(
            'div',
            { class: ['tr-ji', here && 'is-cur'] },
            D.el(
              'button',
              { type: 'button', class: 'tr-jump', dataset: r.back ? { act: 'jump', back: r.ep } : { act: 'jump', ep: r.ep }, title: r.tip, attrs: { 'aria-current': here ? 'true' : null } },
              D.el('span', { class: 'tr-jw', title: r.name }, TN.cut(r.name)),
              D.el('span', { class: 'tr-jtime' }, r.t ? clock(r.t) : null),
            ),
            r.item.raw ? D.el('span', { class: 'tr-jraw' }, looprail.json.valueEl(looprail.json.parse(r.item.raw), { label: 'the raw value of ' + r.name, chip: '{…}' })) : null,
          ),
        );
      });
    });
    return [bar, ix];
  }

  // drawnAs is what each part of the head and each view's line was drawn
  // with, as markup, so one drawn the same is left as it is.
  const drawnAs = new WeakMap<Node, string>();

  function markOf(n: Node): string {
    return n instanceof Element ? n.outerHTML : n.textContent || '';
  }

  // set draws kids into el, unless it holds them already, keeping the
  // focus on a node of a value's tree.
  function set(el: HTMLElement, kids: Node[]): void {
    const h = kids.map(markOf).join('');
    if (drawnAs.get(el) === h) return;
    const back = looprail.json.held(el);
    el.replaceChildren(...kids);
    drawnAs.set(el, h);
    back(el);
  }

  // patch draws nodes, a view's lines, into into, one after another: it
  // keeps each line drawn before that is drawn the same, in its place, and
  // puts in or takes out only the lines that changed, so a line that comes
  // at the end is appended.
  export function patch(into: HTMLElement, nodes: Node[]): void {
    const have = Array.from(into.childNodes);
    const at = new Map<string, number[]>();
    have.forEach((n, i) => {
      const h = drawnAs.get(n);
      if (h === undefined) return;
      const list = at.get(h);
      if (list) list.push(i);
      else at.set(h, [i]);
    });
    let j = 0;
    nodes.forEach((n) => {
      const h = markOf(n);
      const list = at.get(h);
      while (list && list.length && list[0] < j) list.shift();
      const k = list && list.length ? list.shift() : undefined;
      if (k !== undefined) {
        for (; j < k; j++) have[j].remove();
        j = k + 1;
        return;
      }
      drawnAs.set(n, h);
      into.insertBefore(n, j < have.length ? have[j] : null);
    });
    for (; j < have.length; j++) have[j].remove();
  }

  // paintJumps draws the jump bar, keeping where its index was scrolled to
  // and which of its controls had the focus.
  function paintJumps(u: Ui, m: Model): void {
    let ix = u.jumps.querySelector('.tr-jidx');
    const top = ix ? ix.scrollTop : 0;
    const a = D.asElement(document.activeElement);
    const focus = a && a !== document.body && u.jumps.contains(a) ? TM.controlKey(a.dataset) : '';
    set(u.jumps, jumpBar(m));
    ix = u.jumps.querySelector('.tr-jidx');
    if (ix) ix.scrollTop = top;
    const f = focus ? u.jumps.querySelector<HTMLElement>(focus) : null;
    if (f && f !== document.activeElement) f.focus({ preventScroll: true });
  }

  function paintHead(u: Ui, m: Model): void {
    set(u.scopeBar, scopeBar());
    paintJumps(u, m);
    u.followBtn.textContent = S.follow ? 'following' : 'paused';
    u.followBtn.classList.toggle('is-on', S.follow);
    u.followBtn.setAttribute('aria-pressed', String(S.follow));
    u.viewsEl.hidden = registry.length < 2;
    set(
      u.viewsEl,
      registry.map((v) =>
        D.el('button', { type: 'button', class: ['tr-b', v === active && 'is-on'], dataset: { act: 'view', view: v.name }, attrs: { 'aria-pressed': String(v === active) } }, v.label || v.name),
      ),
    );
    u.pill.hidden = S.follow || S.fresh <= 0;
    u.pill.textContent = '↓ ' + S.fresh + ' new';
  }

  // peek names the episode that runs, for the phone's peek bar.
  function peek(m: Model): void {
    const run = m.all
      .filter((e) => e.live && !e.kids.some((k) => k.live))
      .sort((a, b) => (activity.get(b.id) || time(b.started) || 0) - (activity.get(a.id) || time(a.started) || 0))[0];
    let words: string;
    let kind: string | undefined | null = null;
    if (run) {
      const r = rowsOf(run.id);
      words = TM.peekWords(
        TM.chain(run).map((c) => c.label),
        run.state,
        r[r.length - 1],
        L.says,
      );
      kind = run.kind;
    } else words = TM.idleWords(L.over(), !!m.all.length);
    const now = (kind || '') + '|' + words;
    if (now === told) return;
    told = now;
    P.peek(peekOf('tr-peek' + (run ? ' st-' + run.state : ''), kind, words));
  }

  // peekOf is what the phone's peek bar says: the shape of kind, when it
  // has one, and the words, in a span of the class cls.
  export function peekOf(cls: string, kind: string | null | undefined, words: string): HTMLSpanElement {
    return D.el('span', { class: cls }, kind ? shapeEl(kind, 22) : null, D.el('span', { class: 'tr-peek-t' }, words));
  }

  // ---- drawing ----

  // anchorOf is the first header or row below the stuck headers, which a
  // paused trail keeps where it is.
  function anchorOf(u: Ui): Anchor | null {
    const top = u.body.getBoundingClientRect().top;
    const els = u.host.querySelectorAll<HTMLElement>('[data-key]');
    for (let i = 0; i < els.length; i++) {
      const d = els[i].dataset;
      const r = els[i].getBoundingClientRect();
      if (r.bottom > top + 96) return { id: d.ep || d.back || d.id, ep: d.ep || idOf(d.key, d.loop), off: r.top - top };
    }
    return null;
  }

  function find(id: string | null | undefined): HTMLElement | null {
    if (!id || !ui) return null;
    const esc0 = id.replace(/["\\]/g, '\\$&');
    return ui.host.querySelector<HTMLElement>('[data-ep="' + esc0 + '"], [data-back="' + esc0 + '"]') || ui.host.querySelector<HTMLElement>('[data-id="' + esc0 + '"]');
  }

  function scrollBody(y: number): void {
    if (!ui) return;
    ui.body.scrollTop = y;
    mine = ui.body.scrollTop;
  }

  function draw(): void {
    queued = false;
    // A collapsed trail does no work until it opens again.
    if (!ui || !active || P.collapsed()) return;
    const u = ui;
    const v = active;
    const body = u.body;
    // A reader who scrolled up since the last draw pauses it, before the
    // scroll event says so.
    if (S.follow && body.scrollTop < mine - 2 && !atBottom(body)) setFollow(false);
    const a = S.follow ? null : anchorOf(u);
    const m = build();
    const f = frame(m, a ? a.ep : null);
    drawn = { roots: roots0(m).filter((e) => f.list.indexOf(e) >= 0), list: f.list, byId: m.byId, all: m.all };
    if (S.sel && S.sel.ep) S.sel.ep = m.byId.get(S.sel.ep.id) || S.sel.ep;
    f.open.forEach(need);
    prune(new Set(f.open.map((e) => e.id)));
    v.draw(u.host, drawn, looprail.trail);
    // The view may have drawn into a host it made anew.
    const host = u.host;
    host.querySelectorAll('.is-sel').forEach((el) => {
      el.classList.remove('is-sel');
    });
    const sel = S.sel && find(S.sel.id);
    if (sel) sel.classList.add('is-sel');
    // What a jump reached flashes, for as long as FLASH lasts.
    if (S.flash && Date.now() >= S.flash.until) S.flash = null;
    const lit = S.flash && find(S.flash.id);
    host.querySelectorAll('.is-flash').forEach((el) => {
      if (el !== lit) el.classList.remove('is-flash');
    });
    if (lit) lit.classList.add('is-flash');
    host.querySelectorAll<HTMLElement>('[data-started]').forEach((t) => {
      t.textContent = F.elapsed(t.dataset.started);
    });
    if (S.follow) scrollBody(body.scrollHeight);
    else if (a) {
      const back = find(a.id);
      if (back) scrollBody(body.scrollTop + back.getBoundingClientRect().top - body.getBoundingClientRect().top - a.off);
    }
    paintHead(u, m);
    peek(m);
    looprail.dom.emit('looprail-trail', { view: v.name });
  }

  function queue(): void {
    if (queued || !ui) return;
    queued = true;
    requestAnimationFrame(draw);
  }

  // ---- what the reader does ----

  function setFollow(on: unknown): void {
    const want = !!on;
    if (want === S.follow) {
      if (want) queue();
      return;
    }
    S.follow = want;
    if (want) {
      S.fresh = 0;
      S.frozen = null;
      S.focus = null;
    } else {
      const frozen = new Map<string, number>();
      drawn.list.forEach((e, i) => {
        frozen.set(e.id, i);
      });
      S.frozen = frozen;
    }
    queue();
  }

  function setScope(k: string | null | undefined): void {
    S.scope = k || '';
    S.focus = null;
    queue();
  }

  // unhide opens what hides an episode: its scope, the folds of the
  // episodes above it, the quiet fold and the cap of its for_each.
  function unhide(e: Episode): void {
    if (S.scope && !drawn.all.some((x) => x.key === S.scope && inside(e, x.id))) S.scope = '';
    for (let c: Episode = e, x = e.parent; x; c = x, x = x.parent) {
      S.opened.set(x.id, true);
      lay(x);
      if (x.shown.indexOf(c) >= 0) continue;
      if (x.folds.length) S.quiet.add(x.id);
      S.more.add(x.id);
    }
  }

  function selectEp(e: Episode): Sel {
    const s: Sel = { id: e.id, ep: e, header: true };
    S.sel = s;
    S.focus = e.id;
    setFollow(false);
    return s;
  }

  function into(id: string): boolean {
    draw();
    const el = find(id);
    if (!el || !ui) return false;
    const body = ui.body;
    const r = el.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    scrollBody(body.scrollTop + r.top - b.top - Math.max(0, (b.height - r.height) / 3));
    return true;
  }

  // reveal selects an episode's header, or with back the divider of its
  // send-back, and scrolls to it.
  export function reveal(epId: string, back?: boolean): boolean {
    const e = drawn.byId && drawn.byId.get(epId);
    if (!e) return false;
    unhide(e);
    S.opened.delete(e.id);
    const s = selectEp(e);
    if (back) s.id = e.id + '~back';
    return into(s.id);
  }

  function heldRow(id: string): { run: string; row: Row } | null {
    let out: { run: string; row: Row } | null = null;
    kept.forEach((h, run) => {
      if (out || !h.ids.has(id)) return;
      const w = rowsOf(run).filter((x) => x.ids.indexOf(id) >= 0)[0];
      if (w) out = { run, row: w };
    });
    return out;
  }

  function selectRow(run: string, w: Row): boolean {
    const e = drawn.byId.get(run);
    if (!e) return false;
    unhide(e);
    S.opened.set(e.id, true);
    const r = rowsOf(run);
    const win = S.windows.get(run) || PER;
    const wide = TM.widen(r.length, r.indexOf(w), win);
    if (wide !== win) S.windows.set(run, wide);
    S.sel = { id: w.id, ep: e, header: false };
    S.focus = e.id;
    setFollow(false);
    return into(w.id);
  }

  export function select(id: string): Promise<boolean> {
    const got = heldRow(id);
    if (got && drawn.byId.get(got.run)) return Promise.resolve(selectRow(got.run, got.row));
    return R.search.page({}, { around: id, limit: 3 }).then((p) => {
      const rec = p.records.filter((r) => R.id(r) === id)[0];
      const e = rec && drawn.byId.get(R.runOf(rec));
      if (!e) return false;
      return fetchPage(e, { around: id }).then(() => {
        const again = heldRow(id);
        return again ? selectRow(again.run, again.row) : reveal(e.id);
      });
    });
  }

  // openNode shows the node of an episode on the Line; quiet when a click
  // only selected it, so the modal of its details stays shut.
  function openNode(e: Episode | null, w: Row | null, quiet?: boolean): HTMLElement | null {
    const N = looprail.nodes;
    if (!N || !e) return null;
    const how = TM.what(w, e.bad);
    return N.open(e.key, e.loop, how.what, how.file, quiet);
  }

  function rowAt(el: HTMLElement): { e: Episode; w: Row | null } | null {
    const d = el.dataset;
    const e = drawn.byId.get(d.ep || idOf(d.key, d.loop));
    if (!e) return null;
    const w = d.ep || d.back ? null : rowsOf(e.id).filter((x) => x.id === el.dataset.id)[0] || null;
    return { e, w };
  }

  function more(e: Episode, later: boolean): void {
    const r = rowsOf(e.id);
    const win = S.windows.get(e.id) || PER;
    if (later) {
      const h = kept.get(e.id);
      const last = h && h.recs[h.recs.length - 1];
      if (last) void fetchPage(e, { after: R.id(last) });
      return;
    }
    if (r.length > win) {
      S.windows.set(e.id, win + STEP);
      queue();
      return;
    }
    const h0 = kept.get(e.id);
    const first = h0 && h0.recs[0];
    S.windows.set(e.id, win + STEP);
    void fetchPage(e, first ? { before: R.id(first) } : null);
  }

  function flip(set0: Set<string>, id: string): void {
    if (set0.has(id)) set0.delete(id);
    else set0.add(id);
  }

  function act(b: HTMLElement, ev: Event): void {
    const x = b.closest<HTMLElement>('[data-key]');
    const at = x ? rowAt(x) : null;
    const ep = b.dataset.ep ? drawn.byId.get(b.dataset.ep) : undefined;
    switch (b.dataset.act) {
      case 'fold':
        if (at) {
          S.opened.set(at.e.id, !at.e.open);
          queue();
        }
        break;
      case 'quiet':
        if (ep) {
          flip(S.quiet, ep.id);
          queue();
        }
        break;
      case 'more':
        if (ep) {
          S.more.add(ep.id);
          queue();
        }
        break;
      case 'scope':
        setScope(b.dataset.scope);
        break;
      case 'earlier':
      case 'later':
        if (ep) more(ep, b.dataset.act === 'later');
        break;
      case 'show':
        if (ep) {
          S.focus = ep.id;
          setFollow(false);
          queue();
        }
        break;
      case 'expand':
      case 'all':
        flip(b.dataset.act === 'all' ? S.all : S.expanded, b.dataset.row || '');
        queue();
        break;
      case 'jump': {
        const to = b.dataset.back || b.dataset.ep || '';
        // A flash already lit starts again: the reflow ends its animation.
        if (ui) {
          ui.host.querySelectorAll<HTMLElement>('.is-flash').forEach((el) => {
            el.classList.remove('is-flash');
            void el.offsetWidth;
          });
        }
        S.flash = { id: b.dataset.back ? to + '~back' : to, until: Date.now() + FLASH };
        reveal(to, !!b.dataset.back);
        break;
      }
      case 'jindex':
        S.index = !S.index;
        queue();
        break;
      case 'jgroup':
        flip(S.shut, b.dataset.group || '');
        queue();
        break;
      case 'view':
        show(b.dataset.view || '');
        break;
      case 'follow':
        setFollow(!S.follow);
        break;
      case 'pill':
        bottom();
        break;
    }
    ev.stopPropagation();
  }

  // selOf selects the header, divider or row el, of the episode and row at:
  // a row whose record no episode holds, such as a step record a view
  // draws, by its id.
  function selOf(el: HTMLElement, at: { e: Episode; w: Row | null }): void {
    const d = el.dataset;
    if (at.w) {
      S.sel = { id: at.w.id, ep: at.e, header: false };
      S.focus = at.e.id;
    } else if (!d.ep && !d.back && d.id) {
      S.sel = { id: d.id, ep: at.e, header: false };
      S.focus = at.e.id;
    } else S.sel = { id: d.back || at.e.id, ep: at.e, header: true };
  }

  function click(ev: MouseEvent): void {
    if (!ui) return;
    const t = looprail.dom.asElement(ev.target, Element);
    if (!t) return;
    // A value chip opens the value viewer and leaves the row, the follow and
    // the Line as they are.
    if (t.closest('.jv-chip')) return;
    const b = t.closest<HTMLElement>('[data-act]');
    if (b && (ui.head.contains(b) || ui.body.contains(b))) {
      act(b, ev);
      return;
    }
    const x = t.closest<HTMLElement>('[data-key]');
    if (!x || !ui.body.contains(x)) return;
    const at = rowAt(x);
    if (!at) return;
    selOf(x, at);
    setFollow(false);
    draw();
    openNode(at.e, at.w, true);
  }

  // ---- the selection, by what is drawn ----

  // STUCK is the room the stuck headers take at the top of the body.
  const STUCK = 96;

  function marks(): HTMLElement[] {
    return ui ? Array.from(ui.host.querySelectorAll<HTMLElement>('[data-key]')) : [];
  }
  function epOf(el: HTMLElement): string {
    return el.dataset.ep || idOf(el.dataset.key, el.dataset.loop);
  }
  function indexOf(els: HTMLElement[]): number {
    const cur = S.sel ? find(S.sel.id) : null;
    return cur ? els.indexOf(cur) : -1;
  }

  // near scrolls the selection into sight when it is out of it.
  function near(): void {
    const el = S.sel && find(S.sel.id);
    if (!el || !ui) return;
    const body = ui.body;
    const r = el.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    const stuck = el.dataset.ep ? 0 : Math.min(STUCK, b.height / 3);
    if (r.top < b.top + stuck) scrollBody(body.scrollTop + r.top - b.top - stuck);
    else if (r.bottom > b.bottom) scrollBody(body.scrollTop + Math.min(r.bottom - b.bottom + 8, r.top - b.top - stuck));
  }

  // pick selects a header, divider or row that is drawn.
  function pick(el: HTMLElement | undefined): boolean {
    const at = el && rowAt(el);
    if (!el || !at) return false;
    selOf(el, at);
    setFollow(false);
    draw();
    near();
    return true;
  }

  // inSight is the index of the first of els below the stuck headers.
  function inSight(u: Ui, els: HTMLElement[]): number {
    const top = u.body.getBoundingClientRect().top + STUCK;
    for (let i = 0; i < els.length; i++) if (els[i].getBoundingClientRect().bottom > top) return i;
    return els.length - 1;
  }

  export function step(n: number): boolean {
    const els = marks();
    if (!els.length || !ui) return false;
    const i = indexOf(els);
    return pick(els[TM.stepTo(i, n, els.length, i < 0 && isFinite(n) ? inSight(ui, els) : 0)]);
  }

  // move selects the next or previous start of an episode: a header, or
  // in a view with none, a row whose episode is not the one before it.
  export function move(dir: number): boolean {
    const els = marks();
    const at = TM.starts(els.map((el) => ({ ep: !!el.dataset.ep, back: !!el.dataset.back, run: epOf(el) })));
    const to = TM.moveTo(at, indexOf(els), dir);
    return to === undefined ? false : pick(els[to]);
  }

  export function toggle(): boolean {
    if (!S.sel) return false;
    const e = drawn.byId.get(S.sel.ep.id) || S.sel.ep;
    S.opened.set(e.id, !e.open);
    S.sel = { id: e.id, ep: e, header: true };
    setFollow(false);
    draw();
    near();
    return true;
  }

  function atBottom(body: HTMLElement): boolean {
    return body.scrollHeight - body.scrollTop - body.clientHeight < 24;
  }

  function scrolled(): void {
    if (!ui) return;
    const body = ui.body;
    if (Math.abs(body.scrollTop - mine) < 2) return;
    const end = atBottom(body);
    if (end && !S.follow) setFollow(true);
    else if (!end && S.follow && body.scrollTop < mine) setFollow(false);
    mine = body.scrollTop;
  }

  // ---- mounting ----

  function mount(): void {
    if (ui || (!L.all().length && !L.records().length)) return;
    const m = P.mount();
    if (!m) return;
    const head = m.head;
    const body = m.body;
    const scopeEl = D.el('nav', { class: 'tr-scope', attrs: { 'aria-label': 'What the trail shows' } });
    const viewsEl = D.el('span', { class: 'tr-views', hidden: true, attrs: { role: 'group', 'aria-label': 'Views' } });
    const followBtn = D.el('button', { type: 'button', class: 'tr-b tr-follow', dataset: { act: 'follow' } }, 'following');
    const slot = D.el('div', { class: 'tr-slot' });
    const jumps = D.el('div', { class: 'tr-jumps' });
    head.replaceChildren(D.el('div', { class: 'tr-l1' }, D.el('span', { class: 'tr-title' }, 'Trail'), scopeEl, viewsEl, followBtn), slot, jumps);
    const host = D.el('div', { class: 'tr-host' });
    const pill = D.el('button', { type: 'button', class: 'tr-pill', dataset: { act: 'pill' }, hidden: true });
    body.replaceChildren(host, pill);
    ui = { head, body, scopeBar: scopeEl, jumps, followBtn, viewsEl, slot, host, pill };
    head.addEventListener('click', click);
    body.addEventListener('click', click);
    body.addEventListener('scroll', scrolled, { passive: true });
    document.body.classList.add('has-trail');
    queue();
  }

  // ---- what it gives other scripts ----

  // It answers the trail, so a caller can chain on it.
  export function view(name: string, def: Omit<View, 'name'>): typeof looprail.trail {
    const v: View = Object.assign({ name }, def);
    registry = registry.filter((x) => x.name !== name).concat([v]);
    if (!active || active.name === name) active = v;
    queue();
    return looprail.trail;
  }
  export function views(): string[] {
    return registry.map((v) => v.name);
  }
  export function show(name: string): boolean {
    const v = registry.filter((x) => x.name === name)[0];
    if (v && v !== active) {
      active = v;
      // Each view draws into a host of its own making.
      if (ui) {
        const host = D.el('div', { class: 'tr-host' });
        ui.host.replaceWith(host);
        ui.host = host;
      }
      queue();
    }
    return !!v;
  }
  export function current(): string | null {
    return active ? active.name : null;
  }
  export function model(): Model {
    return drawn;
  }
  export function rows(): Mark[] {
    if (!ui) return [];
    const by = new Map<string, Map<string, Row>>();
    return Array.from(ui.host.querySelectorAll<HTMLElement>('[data-key][data-id]:not([data-ep])'), (el) => {
      const d = el.dataset;
      const id = looprail.dom.data(el, 'id');
      const run = idOf(d.key, d.loop);
      let m = by.get(run);
      if (!m) {
        const ws = new Map<string, Row>();
        rowsOf(run).forEach((w) => {
          ws.set(w.id, w);
        });
        by.set(run, ws);
        m = ws;
      }
      const w = m.get(id);
      return { id, ids: w ? w.ids.slice() : [id], key: looprail.dom.data(el, 'key'), loop: Number(d.loop), el };
    });
  }
  export function held(id: string): Row[] {
    return rowsOf(id);
  }
  export function selected(): Selected | null {
    if (!S.sel) return null;
    return { id: S.sel.id, key: S.sel.ep.key, loop: S.sel.ep.loop, header: S.sel.header, el: find(S.sel.id) };
  }
  export function unselect(): void {
    S.sel = null;
    S.focus = null;
    queue();
  }
  export function open(): HTMLElement | null {
    const s = S.sel;
    if (!s) return null;
    const w = s.header ? null : rowsOf(s.ep.id).filter((x) => x.id === s.id)[0] || null;
    return openNode(s.ep, w);
  }
  export function fold(key: string, loop: number, opened: unknown): void {
    S.opened.set(idOf(key, loop), !!opened);
    queue();
  }
  export function scope(k?: string): string {
    if (k !== undefined) setScope(k);
    return S.scope;
  }
  export function follow(on?: unknown): boolean {
    if (on !== undefined) setFollow(on);
    return S.follow;
  }
  export function top(): void {
    setFollow(false);
    draw();
    scrollBody(0);
  }
  export function bottom(): void {
    setFollow(true);
    draw();
  }
  export function slot(): HTMLElement | null {
    return ui ? ui.slot : null;
  }
  export function steps(): boolean {
    return !!(active && active.steps);
  }
  export function expanded(id: string): boolean {
    return S.expanded.has(id);
  }
  export function whole(id: string): boolean {
    return S.all.has(id);
  }
  export function repaint(): void {
    queue();
  }

  L.onRecord(heard);
  // The rows of a step that moved to an earlier loop are that loop's:
  // its episode under the old name starts again.
  document.addEventListener('looprail-moved', (e) => {
    const k = e.detail.from;
    Array.from(kept.keys()).forEach((id) => {
      if (id.indexOf(k + '~') === 0 || id.indexOf(k + '[') === 0) kept.delete(id);
    });
    queue();
  });
  R.onChange(() => {
    queue();
  });
  L.onPaint(() => {
    if (!ui) mount();
    else queue();
  });
  document.addEventListener('looprail-panel', () => {
    if (ui) queue();
  });
  setInterval(() => {
    if (!ui) return;
    ui.host.querySelectorAll<HTMLElement>('[data-started]').forEach((t) => {
      t.textContent = F.elapsed(t.dataset.started);
    });
  }, 1000);
}
