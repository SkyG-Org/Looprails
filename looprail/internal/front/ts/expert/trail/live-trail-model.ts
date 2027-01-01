// live-trail-model is what the trail of live-trail decides with no page
// under it, so Node tests it (live-trail-model.test.ts): the episodes'
// types, how they fold, order and share the rows drawn, the jump index,
// how a row says itself, which header or row a key moves to, the lines of
// the Episodes and flat views, and what the keys and the search box of
// live-trail-keys do and say. The scripts that draw call it; it reads no
// element and keeps no state. As looprail.trailModel:
//
//   idOf(key, loop)         An episode's id, key~loop.
//   time(t)                 t in ms, NaN when there is none.
//   order(a, b)             Records by time, then by seq.
//   merge(h, recs, id, cap) Puts records into what an episode holds,
//                           oldest first, keeping its newest cap.
//   pruned(held, seen, activity, cap)
//                           The episodes whose records go once the trail
//                           holds more than cap: the longest quiet first.
//   fresh(r, run, last)     Whether a live record starts a row of its own.
//   within(started, prec)   Whether a run that started then ran in prec.
//   settle(e, activity)     Marks an episode and its children bad, quiet,
//                           live, and when they last did something.
//   inside(e, id), opens(e, scope, holds)
//   sorted(list, frozen)    Siblings in the trail's order.
//   focusOf(ids, focus, follow, anchor), wants(held, windows),
//   share(want, focus, budget)
//   crumbs(key, labelOf), chain(e), path(e)
//   index(all), tally(groups), controlKey(data)
//   tag(w), tail(w), text(w), what(w), peekWords(...), idleWords(...)
//   stepTo(i, n, count, sight), starts(marks), moveTo(starts, i, dir),
//   motion(act), target(motion, i, marks, sight)
//                           Where a key moves the selection.
//   widen(count, at, win)   The window that shows the row at.
//   count(n, one, many), stateWord(e, says), stick(depth), headTitle(e),
//   twisty(e), nameCrumbs(e), rowLines(e), outputLines(w, whole),
//   quote(text), oneLine(text), foldWords(g), foldState(group),
//   backWords(back), actLabel(act), tagClass(tag)
//                           The Episodes view's words and lines.
//   real(t), nameOf(e), idParts(e, short), flatText(w), entries(list, o)
//                           The flat view's words and lines.
//   opened(sel)             What the selection opens of the flat view.
//   pickOf(data, row, ep)   What a header, divider or row selects.
//   nearBy(el, body, top, header), inSight(bottoms, top)
//                           Where the body scrolls to show the selection,
//                           and the first mark in sight.
//   scrolled(s, mine, follow), atEnd(s), paused(s, mine, follow)
//                           What a scroll of the body does to follow-live.
//   reopen(collapsed, phone, sheet)
//                           What a key that needs the trail does to the
//                           panel: the keys' one rule a width changes.
//   wide(width)             Whether a panel that wide shows every column
//                           of the flat view.
//   counter(q), twice(chord, k, now), under(h, key, loop, inside),
//   pieces(s, q), action(k, s), press(chord, k, now, s)
//                           The keys and the search box.
//   walk(asked), begin(w, q, sig), seek(w, dir, id), asking(w),
//   took(w, asked, ask, page)
//                           The search's walk of its matches: n and N,
//                           the pages it asks and the replies it takes.
namespace looprail.trailModel {
  type Row = looprail.records.Row;
  type Run = looprail.items.Run;
  type NamedStep = looprail.items.NamedStep;

  // Back is the send-back an episode's run ended in: the step it sent the
  // run back to, which send-back of its step it was, and its max_loops.
  export interface Back {
    to: string;
    n: number;
    max: number | null | undefined;
  }

  // Fold is a group of a for_each's items folded into one line: how many
  // items, how many of them have an episode, and their calls, null when
  // the page did not see them all.
  export interface Fold {
    group: string;
    words: string;
    n: number;
    eps: number;
    calls: number | null;
  }

  // Crumb is a step or an item of a key, with its own key.
  export interface Crumb {
    key: string;
    label: string;
  }

  // Episode is a step run, or an item of a for_each run, as the trail
  // draws it.
  export interface Episode {
    id: string;
    key: string;
    loop: number;
    parent: Episode | null;
    depth: number;
    kind: string | undefined;
    title: string;
    kids: Episode[];
    items: looprail.items.Item[] | null;
    item: looprail.items.Item | null;
    loops: looprail.items.Gate[];
    forEach: boolean;
    v: NamedStep | null;
    rec: Run | null;
    design: LooprailDesignStep | null;
    run: looprail.items.RunRef | null;
    state: string;
    started: string | null | undefined;
    finished: string | null | undefined;
    many: boolean;
    old: boolean;
    back: Back | null;
    bad: boolean;
    quiet: boolean;
    last: number;
    live: boolean;
    open: boolean;
    rows: Row[];
    earlier: number;
    later: boolean;
    older: boolean;
    starved: number;
    loading: boolean;
    error: string;
    folds: Fold[];
    refold: number;
    more: number;
    shown: Episode[];
    // input is what the episode was given, in words, and given the same as
    // a value, which its header draws as looprail.json.value does.
    input: string;
    given: unknown;
    crumbs: Crumb[];
    summary: string;
    record: string;
  }

  // Model is the episodes drawn: the roots, every episode drawn in order,
  // and every episode built, by id and in order.
  export interface Model {
    roots: Episode[];
    list: Episode[];
    byId: Map<string, Episode>;
    all: Episode[];
  }

  // Tail is how a row ended, and its class.
  export interface Tail {
    text: string;
    cls: string;
  }

  // Held is what the trail holds of an episode's records, oldest first,
  // and whether older ones are in the logs.
  export interface Held {
    recs: LooprailRecord[];
    ids: Set<string>;
    older: boolean | null;
  }

  // JumpRow is an entry of the jump index: the header or divider it
  // reaches, when, the item it ran for, its run and its name.
  export interface JumpRow {
    id: string;
    ep: string;
    back: boolean;
    t: number;
    lead: string;
    item: looprail.trailNames.Named;
    run: string;
    loop: number;
    tip: string;
    name: string;
  }

  // JumpGroup is a group of the jump index: the failures of one step, or
  // the send-backs to one.
  export interface JumpGroup {
    id: string;
    back: boolean;
    title: string;
    tip: string;
    rows: JumpRow[];
  }

  // Prec is the run of a parent step that its children's runs started in.
  export interface Prec {
    started?: string | null;
    finished?: string | null;
    cur?: boolean;
  }

  // Mark is what a key reads of a header, a divider or a row drawn: whether
  // it is a header, a divider, and the episode it belongs to.
  export interface Mark {
    ep: boolean;
    back: boolean;
    run: string;
  }

  function given<T>(x: T | null | undefined): x is T {
    return x !== undefined && x !== null;
  }

  // LINES lines of a failed output show at first.
  export const LINES = 12;
  // The trail's bounds: PER rows of an episode are drawn at first, STEP
  // more each time; BUDGET rows are drawn in all, KIDS episodes of one
  // for_each; PAGE records, or matches of the search box, are asked for at
  // a time; HOLD records are held per episode and CAP in all.
  export const PER = 30;
  export const STEP = 30;
  export const BUDGET = 300;
  export const KIDS = 100;
  export const PAGE = 50;
  export const HOLD = 400;
  export const CAP = 3000;
  // STICK levels of headers stick, each HEAD px below the one above.
  export const STICK = 3;
  export const HEAD = 31;

  export function idOf(key: string | undefined, loop: number | string | undefined): string {
    return key + '~' + loop;
  }

  export function time(t: string | null | undefined): number {
    return t ? Date.parse(t) : NaN;
  }

  // ---- the rows held ----

  export function order(a: LooprailRecord, b: LooprailRecord): number {
    return time(a.at) - time(b.at) || (a.seq || 0) - (b.seq || 0);
  }

  // merge puts recs into what h holds, oldest first, by their id, keeping
  // the newest cap, and says whether it took any.
  export function merge(h: Held, recs: LooprailRecord[], id: (r: LooprailRecord) => string, cap: number): boolean {
    let grew = false;
    recs.forEach((r) => {
      const k = id(r);
      if (h.ids.has(k)) return;
      h.ids.add(k);
      h.recs.push(r);
      grew = true;
    });
    if (!grew) return false;
    h.recs.sort(order);
    if (h.recs.length > cap) {
      h.recs.splice(0, h.recs.length - cap).forEach((r) => {
        h.ids.delete(id(r));
      });
      h.older = true;
    }
    return true;
  }

  // pruned is the episodes whose records go, of held, each episode's id
  // with how many records it holds and whether they load: none while all
  // hold cap or fewer, else those the reader cannot see and that do not
  // load, the longest quiet first, until 80% of cap are left.
  export function pruned(held: [string, number, boolean][], seen: Set<string>, activity: (id: string) => number, cap: number): string[] {
    let total = 0;
    held.forEach(([, n]) => {
      total += n;
    });
    if (total <= cap) return [];
    const gone = held.filter(([id, , loading]) => !seen.has(id) && !loading);
    gone.sort((a, b) => activity(a[0]) - activity(b[0]));
    const out: string[] = [];
    for (let i = 0; i < gone.length && total > cap * 0.8; i++) {
      out.push(gone[i][0]);
      total -= gone[i][1];
    }
    return out;
  }

  // fresh is whether a live record r of the run starts a row of its own: a
  // result never does, and a block's thought, message or output only its
  // first; last holds the block each run wrote last, at most 2000 runs.
  export function fresh(r: LooprailRecord, run: string, last: Map<string, string>): boolean {
    if (r.kind === 'result') return false;
    if (r.block && (r.kind === 'thought' || r.kind === 'message' || r.kind === 'output')) {
      const was = last.get(run);
      last.set(run, r.block);
      if (last.size > 2000) {
        const first = last.keys().next().value;
        if (first !== undefined) last.delete(first);
      }
      return was !== r.block;
    }
    return true;
  }

  // ---- the episodes ----

  // within is whether a run that started at s, in ms, ran within prec, its
  // parent's run, a second either side: always for a top step's.
  export function within(s: number, prec: Prec | null): boolean {
    if (isNaN(s)) return false;
    if (!prec) return true;
    const from = time(prec.started);
    const to = !prec.cur ? time(prec.finished) : NaN;
    return (isNaN(from) || s >= from - 1000) && (!!prec.cur || isNaN(to) || s <= to + 1000);
  }

  // quiet is whether an episode folds: the rule a stop folds its rows by,
  // with the episode and its children as the items. The rule reads only
  // an item's status and whether it was stopped.
  export function quiet(e: Episode): boolean {
    const as = (status: string, stopped: boolean): looprail.items.Foldable => ({ index: 0, label: '', notRun: false, status, stopped });
    const items = e.kids.map((k) => as(k.bad ? 'failed' : k.state, !!(k.item && k.item.stopped)));
    items.push(as(e.state, !!(e.item && e.item.stopped)));
    return looprail.items.quiet({ status: e.state }, items, e.loops);
  }

  // settle marks e and its children: bad when it failed and was not
  // stopped, or a child is bad; quiet; live while it runs or asks; and
  // last, when it or a child last did something, activity the time of an
  // episode's newest record.
  export function settle(e: Episode, activity: (id: string) => number): void {
    e.kids.forEach((k) => {
      settle(k, activity);
    });
    e.bad = (e.state === 'failed' && !(e.item && e.item.stopped)) || e.kids.some((k) => k.bad);
    e.quiet = quiet(e);
    let t = Math.max(time(e.started) || 0, time(e.finished) || 0, activity(e.id) || 0);
    e.kids.forEach((k) => {
      t = Math.max(t, k.last);
    });
    e.last = t;
    e.live = e.state === 'running' || e.state === 'asking';
  }

  // inside is whether e is the episode id or one inside it.
  export function inside(e: Episode, id: string): boolean {
    for (let x: Episode | null = e; x; x = x.parent) if (x.id === id) return true;
    return false;
  }

  // opens is whether e is open when the reader did not fold or open it:
  // the root of the scope, an episode that is not quiet, or one that holds
  // the selection.
  export function opens(e: Episode, scope: string, holds: boolean): boolean {
    return e.key === scope || !e.quiet || holds;
  }

  // sorted orders siblings: with no frozen order, by their latest
  // activity, the live ones last, by their start; with one, as frozen
  // ranks them, and the new ones after them by their start.
  export function sorted(list: Episode[], frozen: Map<string, number> | null): Episode[] {
    const a = list.slice();
    if (!frozen) {
      a.sort(
        (x, y) =>
          (x.live ? 1 : 0) - (y.live ? 1 : 0) || (x.live ? (time(x.started) || 0) - (time(y.started) || 0) : x.last - y.last) || x.loop - y.loop,
      );
    } else {
      a.sort((x, y) => {
        const fx = frozen.get(x.id);
        const fy = frozen.get(y.id);
        return (given(fx) ? fx : 1e9 + (time(x.started) || 0)) - (given(fy) ? fy : 1e9 + (time(y.started) || 0));
      });
    }
    return a;
  }

  // focusOf is the open episode, of ids, the rows are given out from: the
  // one focus names, else the last while following, else anchor's, else
  // the first.
  export function focusOf(ids: string[], focus: string | null, follow: boolean, anchor: string | null): number {
    const at = focus ? ids.indexOf(focus) : -1;
    if (at >= 0) return at;
    return follow ? ids.length - 1 : Math.max(0, ids.indexOf(anchor || ''));
  }

  // wants is how many rows each open episode asks to draw: what it holds,
  // up to its window, PER until the reader widened it.
  export function wants(held: number[], windows: (number | undefined)[]): number[] {
    return held.map((n, i) => Math.min(n, windows[i] || PER));
  }

  // share gives out budget rows to the episodes that want them, from the
  // one at focus outwards, one side then the other: how many each gets.
  export function share(want: number[], focus: number, budget: number): number[] {
    let left = budget;
    const got = want.map(() => 0);
    for (let k = 0; k < 2 * want.length && left > 0; k++) {
      const i = focus + (k % 2 ? -(k + 1) / 2 : k / 2);
      if (i < 0 || i >= want.length) continue;
      got[i] = Math.min(want[i], left);
      left -= got[i];
    }
    return got;
  }

  // crumbs is the steps and items of a key, each with its own key: region,
  // eu, zone, eu/b for region[0]/zone[1]. labelOf names item i of the step
  // at.
  export function crumbs(k: string, labelOf: (at: string, i: number) => string): Crumb[] {
    const out: Crumb[] = [];
    const re = /(?:^|\/)([^/[]+)|\[(\d+)\]/g;
    let at = '';
    let m: RegExpExecArray | null;
    while ((m = re.exec(k))) {
      if (m[1] !== undefined) {
        at = at ? at + '/' + m[1] : m[1];
        out.push({ key: at, label: m[1] });
        continue;
      }
      const label = labelOf(at, +m[2]);
      at += '[' + m[2] + ']';
      out.push({ key: at, label });
    }
    return out;
  }

  // chain is the crumbs of an episode from the episodes above it, each
  // item named as it was in its own run.
  export function chain(e: Episode): Crumb[] {
    const out: Crumb[] = [];
    for (let x: Episode | null = e; x; x = x.parent) out.unshift({ key: x.key, label: x.title });
    return out;
  }

  // path is the chain of an episode in words: region ▸ eu ▸ zone.
  export function path(e: Episode): string {
    return chain(e)
      .map((c) => c.label)
      .join(' ▸ ');
  }

  // ---- the jump index ----

  // index is the failures and send-backs of the run grouped as the jump
  // index lists them: a failure under the step that failed, a send-back
  // under the step it sent the run back to, the groups by their first
  // entry and each group's entries oldest first. An entry names the item it
  // ran for and its run when its step ran more than once.
  export function index(all: Episode[]): JumpGroup[] {
    const TN = looprail.trailNames;
    const marks: { e: Episode; back: Back | null; t: number; n: number }[] = [];
    all.forEach((e) => {
      const t = time(e.finished) || e.last;
      if (e.bad && !e.kids.some((k) => k.bad)) marks.push({ e, back: null, t, n: marks.length });
      if (e.back) marks.push({ e, back: e.back, t, n: marks.length });
    });
    marks.sort((a, b) => a.t - b.t || (a.back ? 1 : 0) - (b.back ? 1 : 0) || a.n - b.n);
    const groups: JumpGroup[] = [];
    const by = new Map<string, JumpGroup>();
    marks.forEach((x) => {
      const e = x.e;
      const s = e.item && e.parent ? e.parent : e;
      const key = s.key.replace(/\[\d+\]/g, '');
      let at: Episode | null = null;
      for (let y: Episode | null = e; y && !at; y = y.parent) if (y.item) at = y;
      const back = x.back;
      const id = back ? 'b:' + back.to : 'f:' + key;
      let g = by.get(id);
      if (!g) {
        g = { id, back: !!back, title: back ? back.to : s.title, tip: back ? 'sent back to ' + back.to : key + ' failed', rows: [] };
        by.set(id, g);
        groups.push(g);
      }
      const item = TN.named(at ? TN.said(at.item && at.item.raw, at.title) : '');
      g.rows.push({
        id: back ? e.id + '~back' : e.id,
        ep: e.id,
        back: !!back,
        t: x.t,
        lead: back ? s.title : '',
        item,
        run: s.many ? 'r' + s.loop : '',
        loop: s.loop,
        tip: back ? path(e) + ' sent the run back to ' + back.to : path(e) + ' failed',
        name: '',
      });
    });
    // A group leaves out the path all its items end in.
    groups.forEach((g) => {
      const end = TN.tail(g.rows.filter((r) => r.item.text && !r.item.raw).map((r) => r.item.text));
      g.rows.forEach((r) => {
        const it = !r.item.raw && end ? r.item.text.slice(0, r.item.text.length - end.length) : r.item.text;
        r.name = TN.entry(r.lead, it, r.run, r.loop);
      });
    });
    return groups;
  }

  // tally is how many failures and send-backs the groups hold.
  export function tally(groups: JumpGroup[]): { fails: number; backs: number } {
    let fails = 0;
    let backs = 0;
    groups.forEach((g) => {
      if (g.back) backs += g.rows.length;
      else fails += g.rows.length;
    });
    return { fails, backs };
  }

  // controlKey is a selector for a control of the jump bar, by its data-
  // attributes, to find it again once the bar is drawn anew; '' for one
  // with no data-act.
  export function controlKey(d: Readonly<Record<string, string | undefined>>): string {
    if (!d.act) return '';
    let sel = '[data-act="' + d.act + '"]';
    ['ep', 'back', 'group', 'raw'].forEach((k) => {
      const v = d[k];
      if (given(v)) sel += '[data-' + k + '="' + v.replace(/["\\]/g, '\\$&') + '"]';
    });
    return sel;
  }

  // ---- how a row says itself ----

  // TAGS is the tag a row of each kind shows; a call shows its source.
  const TAGS: Record<string, string> = { thought: 'think', message: 'msg', output: 'out', file: 'file', result: 'result', stderr: 'err', question: 'ask', answer: 'answer', task: 'task' };
  export function tag(w: Row): string {
    if (w.kind === 'call') return w.source === 'shell' ? '$' : w.source === 'agent' ? 'tool' : w.source;
    return TAGS[w.kind] || w.kind;
  }
  export function tail(w: Row): Tail {
    const F = looprail.format;
    if (w.kind === 'call') {
      if (!w.end) return { text: '⋯', cls: '' };
      const t = w.source === 'shell' && /^exit 0$/.test(w.end.text) ? '' : w.end.text;
      return { text: (w.failed ? '✗ ' : '✓ ') + t + (w.began && w.ended !== w.began ? ' · ' + F.elapsed(w.began, w.ended) : ''), cls: w.failed ? 'bad' : 'ok' };
    }
    if (w.kind === 'result') return { text: w.failed ? '✗' : '', cls: w.failed ? 'bad' : '' };
    if (w.kind === 'thought' || w.kind === 'message') return { text: F.elapsed(w.began, w.ended), cls: '' };
    if (w.kind === 'output') return { text: '✗', cls: 'bad' };
    return { text: '', cls: '' };
  }
  export function text(w: Row): string {
    if (w.kind !== 'output') return w.text;
    const n = (w.lines || []).length;
    return 'failed output, ' + n + (n === 1 ? ' line' : ' lines');
  }

  // What is what the Line shows of a node a row opens, and its file.
  export interface What {
    what: looprail.nodes.What;
    file?: string;
  }

  // what is what a row opens of its node: a failed output its failure, a
  // file its file, any other row its stream; no row, a header, its
  // failure when bad, else its details.
  export function what(w: Row | null, bad?: boolean): What {
    if (!w) return { what: bad ? 'failure' : 'detail' };
    if (w.kind === 'output') return { what: 'failure' };
    if (w.kind === 'file') return { what: 'files', file: w.text };
    return { what: 'stream' };
  }

  // peekWords is what the phone's peek bar says of the episode that runs,
  // names its chain: what its newest row w is doing, or its state in
  // words, by says.
  export function peekWords(names: string[], state: string, w: Row | null | undefined, says: (s: string) => string): string {
    let doing: string;
    if (state === 'asking') doing = says('asking');
    else if (!w) doing = says(state);
    else if (w.kind === 'thought') doing = 'thinking…';
    else if (w.kind === 'message') doing = 'writing…';
    else doing = text(w).split('\n')[0].slice(0, 60);
    return names.join(' ▸ ') + ' · ' + doing;
  }

  // idleWords is what the peek bar says when nothing runs.
  export function idleWords(over: boolean, any: boolean): string {
    return 'Trail · ' + (over ? 'the run is over' : any ? 'nothing runs' : 'the run is starting');
  }

  // ---- the keys' moves, by what is drawn ----

  // stepTo is the mark, of count, n headers or rows on from i, held to the
  // ends: the first or the last for -Infinity or Infinity, and sight, the
  // first in sight, when nothing is selected.
  export function stepTo(i: number, n: number, count: number, sight: number): number {
    if (!isFinite(n)) return n > 0 ? count - 1 : 0;
    if (i < 0) return sight;
    return Math.max(0, Math.min(count - 1, i + n));
  }

  // starts is where each episode starts among marks: its header, or in a
  // view with none, a row whose episode is not the one before it.
  export function starts(marks: Mark[]): number[] {
    const heads = marks.some((m) => m.ep);
    const out: number[] = [];
    marks.forEach((m, j) => {
      if (heads ? m.ep : !m.back && (!j || marks[j - 1].run !== m.run)) out.push(j);
    });
    return out;
  }

  // moveTo is the start after i, or before it for a dir below 0: the first
  // or the last when nothing is selected, and undefined past the ends.
  export function moveTo(at: number[], i: number, dir: number): number | undefined {
    if (!at.length) return undefined;
    if (i < 0) return dir > 0 ? at[0] : at[at.length - 1];
    if (dir > 0) return at.filter((j) => j > i)[0];
    return at.filter((j) => j < i).pop();
  }

  // Motion is how a key moves the selection: by marks, step, to an end for
  // -Infinity or Infinity, or between the starts of episodes, move; and
  // the end of the body it goes to then, end.
  export interface Motion {
    step?: number;
    move?: number;
    end?: 'top' | 'bottom';
  }

  // motion is how the act moves the selection: j and k a mark, gg and G to
  // the ends, [ and ] an episode; null for an act that moves nothing.
  export function motion(act: Act): Motion | null {
    switch (act) {
      case 'down':
        return { step: 1 };
      case 'up':
        return { step: -1 };
      case 'top':
        return { step: -Infinity, end: 'top' };
      case 'bottom':
        return { step: Infinity, end: 'bottom' };
      case 'back':
        return { move: -1 };
      case 'forth':
        return { move: 1 };
      default:
        return null;
    }
  }

  // target is the mark, of marks, the motion m selects from the mark i, -1
  // for none: sight, the first in sight, is asked only when a step starts
  // from no selection. undefined when it selects nothing.
  export function target(m: Motion, i: number, marks: Mark[], sight: () => number): number | undefined {
    if (m.move !== undefined) return moveTo(starts(marks), i, m.move);
    if (m.step === undefined || !marks.length) return undefined;
    return stepTo(i, m.step, marks.length, i < 0 && isFinite(m.step) ? sight() : 0);
  }

  // widen is the window of an episode of count rows that shows its row at,
  // win now: wider by five past it, when win does not reach it.
  export function widen(count: number, at: number, win: number): number {
    const back = count - at;
    return back > win ? back + 5 : win;
  }

  // ---- the selection, and what the body scrolls to ----

  // Pick is what a header, divider or row selects: the id it selects,
  // whether that is a header's, and whether its episode takes the focus.
  export interface Pick {
    id: string;
    header: boolean;
    focus: boolean;
  }

  // pickOf is what the mark of data selects in the episode ep: the row
  // row, when an episode holds it; a row no episode holds, such as a step
  // record a view draws, by its id; else the header, or the send-back of a
  // divider.
  export function pickOf(d: { ep?: string; back?: string; id?: string }, row: string | null, ep: string): Pick {
    if (row) return { id: row, header: false, focus: true };
    if (!d.ep && !d.back && d.id) return { id: d.id, header: false, focus: true };
    return { id: d.back || ep, header: true, focus: false };
  }

  // STUCK px is the room the stuck headers take at the top of the body.
  export const STUCK = 96;

  // Span is the top and the bottom of a box, in the page's px.
  export interface Span {
    top: number;
    bottom: number;
  }

  // nearBy is where the body, scrolled to top, scrolls so that the mark el
  // is in sight below the stuck headers, which a header itself sticks
  // among; null when it is in sight already.
  export function nearBy(el: Span, body: Span, top: number, header: boolean): number | null {
    const stuck = header ? 0 : Math.min(STUCK, (body.bottom - body.top) / 3);
    if (el.top < body.top + stuck) return top + el.top - body.top - stuck;
    if (el.bottom > body.bottom) return top + Math.min(el.bottom - body.bottom + 8, el.top - body.top - stuck);
    return null;
  }

  // inSight is the index of the first mark whose bottom, of bottoms, is
  // below the stuck headers of a body whose top is top, else the last.
  export function inSight(bottoms: number[], top: number): number {
    const line = top + STUCK;
    for (let i = 0; i < bottoms.length; i++) if (bottoms[i] > line) return i;
    return bottoms.length - 1;
  }

  // Scroll is the body's scroll: where it is, how tall its content and
  // its box are.
  export interface Scroll {
    top: number;
    height: number;
    client: number;
  }

  // END px from the bottom, the body is at its end.
  export const END = 24;

  // scrolled is what a scroll of the body to s does to follow-live, from
  // mine, where the trail last saw it: on at the end, off scrolling up
  // from it, and where the trail sees it now; null for a scroll of less
  // than 2 px, such as the trail's own.
  export function scrolled(s: Scroll, mine: number, follow: boolean): { follow: boolean; mine: number } | null {
    if (Math.abs(s.top - mine) < 2) return null;
    const end = atEnd(s);
    if (end && !follow) return { follow: true, mine: s.top };
    if (!end && follow && s.top < mine) return { follow: false, mine: s.top };
    return { follow, mine: s.top };
  }

  // atEnd is whether the body scrolled as s is at its end.
  export function atEnd(s: Scroll): boolean {
    return s.height - s.top - s.client < END;
  }

  // paused is whether a draw, before the scroll event comes, finds the
  // reader scrolled up from mine, off the end, while it follows.
  export function paused(s: Scroll, mine: number, follow: boolean): boolean {
    return follow && s.top < mine - 2 && !atEnd(s);
  }

  // reopen is what a key that needs the trail does to the panel: opens it
  // when collapsed and, on a phone, raises the sheet from its peek bar to
  // half, the one rule of the keys a width changes.
  export function reopen(collapsed: boolean, phone: boolean, sheet: string): { open: boolean; sheet: 'half' | null } {
    return { open: collapsed, sheet: phone && sheet === 'peek' ? 'half' : null };
  }

  // WIDE px of panel, not of window, shows the flat view's seven columns;
  // narrower shows the time, the type, a short step and the text.
  export const WIDE = 640;

  // wide is whether a panel width px wide shows every column.
  export function wide(width: number): boolean {
    return width >= WIDE;
  }

  // ---- the Episodes view ----

  // count is n and the noun, one for 1, else many or one with an s.
  export function count(n: number, one: string, many?: string): string {
    return n + ' ' + (n === 1 ? one : many || one + 's');
  }

  // stateWord is the word of an episode's state chip.
  export function stateWord(e: Episode, says: (s: string) => string): string {
    if (e.item && e.item.stopped) return 'stopped';
    if (e.item && e.item.retries) return says(e.state) + ', try ' + (e.item.retries + 1);
    return says(e.state);
  }

  // stick is where a header of depth sticks, top in px and its z-index,
  // or null past the levels that stick.
  export function stick(depth: number): { top: number; z: number } | null {
    return depth < STICK ? { top: depth * HEAD, z: 20 - depth } : null;
  }

  // headTitle is the tip of an episode's header.
  export function headTitle(e: Episode): string {
    return e.crumbs.map((x) => x.label).join(' ▸ ') + (e.many ? ', run ' + e.loop : '') + (e.old ? ': an earlier run, click to show it on the Line' : '');
  }

  // twisty is whether a header has a fold button: a folded one, or one
  // with anything to show under it.
  export function twisty(e: Episode): boolean {
    return !e.open || !!e.kids.length || !!e.rows.length || e.older || !!e.earlier || e.forEach || e.loading;
  }

  // nameCrumbs is the crumbs a header draws before its name: below the top
  // only the nearest, after an ellipsis that scopes to the one above it
  // and names the rest, when there are more.
  export function nameCrumbs(e: Episode): { more: { key: string; title: string } | null; crumbs: Crumb[] } {
    const c = e.crumbs.slice(0, -1);
    const more =
      e.depth && c.length > 1
        ? {
            key: c[c.length - 2].key,
            title:
              'Show ' +
              c
                .slice(0, -1)
                .map((x) => x.label)
                .join(' ▸ '),
          }
        : null;
    return { more, crumbs: e.depth ? c.slice(-1) : c };
  }

  // Line is a line of the Episodes view's rows: a row, or a gap with its
  // words, its class and the act of its button.
  export type Line = { row: Row } | { gap: string; cls: string; act: string | null };

  // rowLines is what an open episode draws of its rows: the gaps of the
  // rows before them and not drawn, the rows, the gap of the later ones,
  // and what it says when it fetches, failed or has none.
  export function rowLines(e: Episode): Line[] {
    const out: Line[] = [];
    const gap = (words: string, act?: string | null, cls?: string): void => {
      out.push({ gap: words, cls: cls || 'tr-gap', act: act || null });
    };
    if (e.earlier || e.older) gap(e.earlier ? count(e.earlier, 'earlier row') : 'Earlier rows are in the logs.', e.loading ? null : 'earlier');
    if (e.starved && !e.rows.length) gap(count(e.starved, 'row') + ' not drawn.', 'show');
    else if (e.starved) gap(count(e.starved, 'more row') + ' not drawn.', 'show');
    e.rows.forEach((w) => {
      out.push({ row: w });
    });
    if (e.later) gap('Later rows are in the logs.', e.loading ? null : 'later');
    if (e.loading && !e.rows.length) gap('Fetching its rows…');
    else if (e.error) gap(e.error, null, 'tr-gap is-bad');
    else if (!e.rows.length && !e.older && !e.earlier && !e.kids.length && !e.forEach && e.kind !== 'looprail') gap(e.live ? 'No rows yet.' : 'It wrote no rows.');
    return out;
  }

  // outputLines is what a failed output shows: its first LINES lines, or
  // all when whole, and the words of its toggle, null when it has no more.
  export function outputLines(w: Row, whole: boolean): { lines: string[]; toggle: string | null } {
    const out = w.lines || [];
    return { lines: whole ? out : out.slice(0, LINES), toggle: out.length > LINES ? (whole ? 'show ' + LINES : 'show all ' + out.length) : null };
  }

  // quote is a thought or a message folded: in quotes, on one line.
  export function quote(t: string): string {
    return '"' + t.trim().replace(/\s+/g, ' ') + '"';
  }

  // oneLine is a row's text on one line, each break a ⏎.
  export function oneLine(t: string): string {
    return t.replace(/\n/g, ' ⏎ ');
  }

  // foldWords is what the line of a fold says: how many of what, in bold,
  // then its calls when its episodes have any and the page saw them all.
  export function foldWords(g: Fold): { bold: string; calls: string } {
    return { bold: g.n + ' ' + g.words, calls: g.calls !== null && g.eps ? ' (' + count(g.calls, 'call') + ')' : '' };
  }

  // foldState is the state a fold's group draws in.
  export function foldState(group: string): string {
    return group === 'notrun' ? 'pending' : group;
  }

  // backWords is how many send-backs of how many: 1 of 2, or 1 with no
  // max_loops.
  export function backWords(b: Back): string {
    return b.n + (b.max !== null && b.max !== undefined ? ' of ' + b.max : '');
  }

  // ACTS are the words of the button of each act of a gap or a fold.
  const ACTS: Record<string, string> = { earlier: 'earlier rows', later: 'later rows', show: 'show', more: 'show', quiet: 'show' };
  export function actLabel(act: string): string {
    return ACTS[act] || act;
  }

  // tagClass is the class a row's tag draws with: t-sh for a shell's $.
  export function tagClass(t: string): string {
    return 't-' + (t === '$' ? 'sh' : t);
  }

  // ---- the flat view ----

  // real is the time t unless it is missing or Go's zero time, as a
  // skipped item's start is.
  export function real(t: string | null | undefined): string | null {
    return t && Date.parse(t) > 0 ? t : null;
  }

  // flatTime is t in ms, or Infinity when it is not real: last in the
  // table.
  export function flatTime(t: string | null | undefined): number {
    const r = real(t);
    return r ? Date.parse(r) : Infinity;
  }

  // nameOf is the name of an episode's step, without its item.
  export function nameOf(e: Episode): string {
    if (e.design) return e.design.name;
    const k = e.key.replace(/\[\d+\]$/, '');
    return k.slice(k.lastIndexOf('/') + 1);
  }

  // IdPart is a part of a step id: the crumb it scopes to, its words, an
  // item as [its label], and whether a / goes before it.
  export interface IdPart {
    key: string;
    label: string;
    words: string;
    slash: boolean;
  }

  // idParts is an episode's step id from its crumbs, and its run when it
  // ran more than once; short keeps its last step and its item, after
  // …/ when it left any out.
  export function idParts(e: Episode, short: boolean): { lead: string; parts: IdPart[]; run: string } {
    const c = e.crumbs || [];
    let from = 0;
    let lead = '';
    if (short) {
      for (from = c.length - 1; from > 0 && /\]$/.test(c[from].key); from--);
      if (from > 0) lead = '…/';
    }
    const parts = c.slice(from).map((x, i) => {
      const item = /\]$/.test(x.key);
      return { key: x.key, label: x.label, words: item ? '[' + x.label + ']' : x.label, slash: !!i && !item };
    });
    return { lead, parts, run: e.many ? 'r' + e.loop : '' };
  }

  // flatText is a row's text on one line of the table, a thought or a
  // message in quotes.
  export function flatText(w: Row): string {
    const t = text(w).replace(/\s*\n\s*/g, ' ⏎ ');
    return w.kind === 'thought' || w.kind === 'message' ? '"' + t.trim() + '"' : t;
  }

  // Entry is a line of the table, with when it happened, its rank among
  // lines of the same moment and its place, of the episode e:
  //   start    The step event of its start, open when selected.
  //   folded   A folded episode, words its summary or state; marked, and
  //            open when selected, while step events hide.
  //   fold     A for_each's quiet group, or refold to fold them again.
  //   gap      Rows not drawn, earlier or later ones, or what it says when
  //            it fetches or failed, with the act of its button.
  //   row      A row of the episode, open when selected.
  //   end      The step event of its end, words its state and error.
  //   back     The send-back its run ended in.
  export type Entry = { t: number; rank: number; i: number; e: Episode } & (
    | { is: 'start'; at: string; open: boolean }
    | { is: 'folded'; at: string | null; words: string; marked: boolean; open: boolean }
    | { is: 'fold'; fold: Fold }
    | { is: 'refold'; n: number }
    | { is: 'gap'; words: string; act: string | null; bad: boolean }
    | { is: 'row'; row: Row; open: boolean }
    | { is: 'end'; at: string; words: string }
    | { is: 'back'; back: Back }
  );

  // Entries are what entries reads besides the episodes: whether the step
  // events hide, the selected row and episode, a state in words, and the
  // error a step run ended with.
  export interface EntriesOpts {
    hide: boolean;
    selRow: string | null;
    selEp: string | null;
    says: (s: string) => string;
    error: (key: string, loop: number) => string;
  }

  // opened is what the selection sel opens of the flat view: its row, or
  // for a header its episode, which entries reads as selRow and selEp.
  export function opened(sel: { id: string; key: string; loop: number; header: boolean } | null): { selRow: string | null; selEp: string | null } {
    return { selRow: sel && !sel.header ? sel.id : null, selEp: sel && sel.header ? idOf(sel.key, sel.loop) : null };
  }

  // Entry's lines without where they sort.
  type Body = Entry extends infer E ? (E extends Entry ? Omit<E, 't' | 'rank' | 'i' | 'e'> : never) : never;

  // entries is every line of the table, of the episodes drawn in list, by
  // when it happened and its rank among lines of the same moment.
  export function entries(list: Episode[], o: EntriesOpts): Entry[] {
    const out: Entry[] = [];
    list.forEach((e) => {
      const put = (t: string | null | undefined, rank: number, b: Body): void => {
        out.push(Object.assign({ t: flatTime(t), rank, i: out.length, e }, b));
      };
      const started = real(e.started) || real(e.finished);
      const finished = real(e.finished);
      const first = e.rows.length ? e.rows[0].began : started;
      const last = e.rows.length ? e.rows[e.rows.length - 1].began : started;
      const gap = (t: string | null | undefined, rank: number, words: string, act?: string | null, bad?: boolean): void => {
        put(t, rank, { is: 'gap', words, act: act || null, bad: !!bad });
      };
      const st = real(e.started);
      if (!o.hide && st) put(started, 0, { is: 'start', at: st, open: o.selEp === e.id });
      if (!e.open) {
        put(started, 1, { is: 'folded', at: started, words: e.summary || o.says(e.state), marked: o.hide, open: o.hide && o.selEp === e.id });
      } else {
        e.folds.forEach((g) => {
          put(started, 2, { is: 'fold', fold: g });
        });
        if (e.refold) put(started, 2, { is: 'refold', n: e.refold });
        if (e.more) gap(started, 2, count(e.more, 'more item') + ' not drawn.', 'more');
        if (e.earlier || e.older) gap(first, 3, e.earlier ? count(e.earlier, 'earlier row') : 'Earlier rows are in the logs.', e.loading ? null : 'earlier');
        if (e.starved) gap(first, 3, count(e.starved, e.rows.length ? 'more row' : 'row') + ' not drawn.', 'show');
        e.rows.forEach((w) => {
          put(w.began, 4, { is: 'row', row: w, open: o.selRow === w.id });
        });
        if (e.later) gap(last, 5, 'Later rows are in the logs.', e.loading ? null : 'later');
        if (e.loading && !e.rows.length) gap(started, 3, 'Fetching its rows…');
        else if (e.error) gap(started, 3, e.error, null, true);
      }
      if (!o.hide && finished && !e.live) {
        const err = o.error(e.key, e.loop);
        put(finished, 6, { is: 'end', at: finished, words: o.says(e.state) + (err ? ': ' + err : '') });
      }
      if (e.back) put(finished, 7, { is: 'back', back: e.back });
    });
    return out.sort((a, b) => a.t - b.t || a.rank - b.rank || a.i - b.i);
  }

  // ---- the keys and the search box ----

  // Query is what the search box says of its search: its text, whether it
  // asked and still waits for its first match, its error, how many match,
  // whether that count is capped and which is selected.
  export interface Query {
    q: string;
    asked: boolean;
    busy: boolean;
    error: string;
    count: number;
    capped: boolean;
    i: number;
  }

  // counter is what the box says beside it: i/N, at least N when capped,
  // no match, … while it asks, or its error; and the title of the count.
  export function counter(s: Query): { text: string; bad: boolean; title: string } {
    const n = s.capped ? 'at least ' + s.count : String(s.count);
    let t: string;
    if (!s.q) t = '';
    else if (s.error) t = s.error;
    else if (!s.asked || (s.busy && s.i < 0)) t = '…';
    else if (!s.count) t = 'no match';
    else t = (s.i < 0 ? '–' : s.i + 1) + '/' + n;
    return { text: t, bad: !!s.error, title: s.q && s.count ? 'Match ' + (s.i + 1) + ' of ' + n + ' in the run' : '' };
  }

  // Walk is a search of the box and the matches it holds: its text, the
  // scope and view it asked them in (sig), the matches held, newest first,
  // the cursor of older ones, how many match in all and whether that is
  // capped, which is selected, whether a page is asked, its error, and
  // asked, the search's number, which a reply must match to be taken.
  export interface Walk {
    q: string;
    sig: string;
    list: LooprailRecord[];
    before: string;
    count: number;
    capped: boolean;
    i: number;
    busy: boolean;
    error: string;
    asked: number;
  }

  // Ask is a page of matches to ask for: the newest, with the count, the
  // older ones before a cursor, or the newer ones after a match, with the
  // count again.
  export type Ask = { page: 'first' } | { page: 'older'; before: string } | { page: 'newer'; after: string };

  // Found is a page the search gave.
  export interface Found {
    records: LooprailRecord[];
    before: string;
    count?: number;
    capped?: boolean;
    error?: string;
  }

  // Seek is what a walk does next: select the match go, ask for a page,
  // or nothing.
  export type Seek = { go: number } | { ask: Ask } | null;


  // walk is no search, numbered asked.
  export function walk(asked: number): Walk {
    return { q: '', sig: '', list: [], before: '', count: 0, capped: false, i: -1, busy: false, error: '', asked };
  }

  // begin is a new search for q, in the scope and view sig, after w: its
  // number one on, busy with the first page.
  export function begin(w: Walk, q: string, sig: string): Walk {
    return Object.assign(walk(w.asked + 1), { q, sig, busy: true });
  }

  // seek is where n (dir 1) or N (dir -1) goes: to older matches, asking
  // for them before the oldest held, or to newer ones, asking after the
  // newest held, by id; around at either end once every match is held.
  export function seek(w: Walk, dir: number, id: (r: LooprailRecord) => string): Seek {
    if (!w.q || w.busy || !w.list.length) return null;
    if (dir > 0) {
      if (w.i + 1 < w.list.length) return { go: w.i + 1 };
      if (!w.before) return { go: 0 };
      return { ask: { page: 'older', before: w.before } };
    }
    if (w.i > 0) return { go: w.i - 1 };
    return { ask: { page: 'newer', after: id(w.list[0]) } };
  }

  // asking is w once it asked for a page.
  export function asking(w: Walk): Walk {
    return Object.assign({}, w, { busy: true });
  }

  // took is the walk once the page p answered ask, of the search asked:
  // the walk as it was for a reply to an older search, whose go is null;
  // else the page held, newer ones before the rest, the count a page gives
  // taken, and the match to select, if any.
  export function took(w: Walk, asked: number, ask: Ask, p: Found): { w: Walk; go: number | null } {
    if (asked !== w.asked) return { w, go: null };
    const n: Walk = Object.assign({}, w, { busy: false });
    if (p.error) {
      n.error = p.error;
      return { w: n, go: null };
    }
    if (ask.page === 'first') {
      n.list = w.list.concat(p.records);
      n.before = p.before;
      n.count = p.count || 0;
      n.capped = !!p.capped;
      return { w: n, go: n.list.length ? 0 : null };
    }
    if (ask.page === 'older') {
      n.before = p.before;
      n.list = w.list.concat(p.records);
      return { w: n, go: w.i + 1 < n.list.length ? w.i + 1 : null };
    }
    if (p.count !== undefined) {
      n.count = p.count;
      n.capped = !!p.capped;
    }
    if (p.records.length) {
      n.list = p.records.concat(w.list);
      return { w: n, go: p.records.length - 1 };
    }
    return { w: n, go: w.before ? null : w.list.length - 1 };
  }

  // Chord is the first key of gg or za, and when it came.
  export interface Chord {
    key: string;
    at: number;
  }

  // TWICE ms is how close a second key of gg or za comes to count.
  export const TWICE = 800;

  // twice is whether k pressed at now is the second of two, and the chord
  // after it: none after a second, else k.
  export function twice(c: Chord, k: string, now: number): { was: boolean; chord: Chord } {
    const was = c.key === k && now - c.at < TWICE;
    return { was, chord: was ? { key: '', at: 0 } : { key: k, at: now } };
  }

  // press is what the key k pressed at now does, after the chord c, where
  // s says it was pressed: its act, by action, and the chord after it. A z
  // starts za, which a fold ends; a g counts towards gg only where it acts.
  export function press(c: Chord, k: string, now: number, s: Omit<Keys, 'z' | 'gg'>): { act: Act; chord: Chord } {
    const z = c.key === 'z' && now - c.at < TWICE;
    let chord = c;
    let gg = false;
    if (k === 'g' && !s.collapsed) {
      const t = twice(c, 'g', now);
      gg = t.was;
      chord = t.chord;
    }
    const act = action(k, Object.assign({ z, gg }, s));
    if (act === 'fold') chord = { key: '', at: 0 };
    else if (act === 'chord') chord = { key: 'z', at: now };
    return { act, chord };
  }

  // under is whether a hit of the step run key~loop lies in the episode of
  // the header of hKey and hLoop: its own, or that of a step inside it,
  // by inside.
  export function under(hKey: string, hLoop: number, key: string, loop: number, inside: (k: string, base: string) => boolean): boolean {
    if (key === hKey) return loop === hLoop;
    return inside(key, hKey) && (key.slice(hKey.length).indexOf('/') >= 0 || loop === hLoop);
  }

  // pieces is s cut where q matches, in any case: each piece its text and
  // whether it is a match.
  export function pieces(s: string, q: string): { text: string; hit: boolean }[] {
    const low = q.toLowerCase();
    const lo = s.toLowerCase();
    const out: { text: string; hit: boolean }[] = [];
    let i = 0;
    let j: number;
    if (!low) return [{ text: s, hit: false }];
    while ((j = lo.indexOf(low, i)) >= 0) {
      out.push({ text: s.slice(i, j), hit: false });
      out.push({ text: s.slice(j, j + q.length), hit: true });
      i = j + q.length;
    }
    out.push({ text: s.slice(i), hit: false });
    return out;
  }

  // Keys is what a key's act depends on: whether z came just before it,
  // the panel is collapsed, the box holds a search, a row is selected, it
  // was pressed on a control, and whether a g is the second of gg.
  export interface Keys {
    z: boolean;
    collapsed: boolean;
    searching: boolean;
    selected: boolean;
    control: boolean;
    gg: boolean;
  }

  // Act is what a key does: toggle the panel, focus the search box, fold
  // the selection, start za, walk the matches, clear the search or the
  // selection, move, go to the top or the bottom, open the selection's
  // node, move between episodes; or none, and the key is not the trail's.
  export type Act = 'panel' | 'search' | 'fold' | 'chord' | 'next' | 'prev' | 'clear' | 'unselect' | 'down' | 'up' | 'wait' | 'top' | 'bottom' | 'open' | 'back' | 'forth' | '';

  // action is the act of the key k, by s.
  export function action(k: string, s: Keys): Act {
    if (k === 't') return 'panel';
    if (k === '/') return 'search';
    if (s.collapsed) return '';
    if (s.z && k === 'a') return 'fold';
    if (k === 'z') return 'chord';
    if (k === 'n') return 'next';
    if (k === 'N') return 'prev';
    if (k === 'Escape') return s.searching ? 'clear' : s.selected ? 'unselect' : '';
    if (k === 'j') return 'down';
    if (k === 'k') return 'up';
    if (k === 'g') return s.gg ? 'top' : 'wait';
    if (k === 'G') return 'bottom';
    if (k === 'o' || (k === 'Enter' && !s.control)) return 'open';
    if (k === '[') return 'back';
    if (k === ']') return 'forth';
    return '';
  }
}
