// Tests of the trail's decisions as sequences of actions, run by
// TestPageModulesInNode with node --test, in place of replaying them on a
// page: the keys pressed on a fake clock, the search walking a fake
// server's pages as replies come, late and out of turn, the selection and
// what the body scrolls to, follow-live over scrolls, the bounds of what
// is drawn and held, records heard twice, and the rules a width changes,
// at a phone's width and a desktop's. What needs a page stays in the live
// scenarios of render/testdata/checks: live-keys.ts and live-trail.ts.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const TM = load('common/format', 'expert/model/live-loopback', 'expert/model/live-model', 'expert/trail/live-trail-names', 'expert/trail/live-trail-model').trailModel;

type Walk = looprail.trailModel.Walk;
type Ask = looprail.trailModel.Ask;
type Act = looprail.trailModel.Act;

const at = (s: number): string => new Date(Date.UTC(2026, 10, 12, 1, 0, 0) + s * 1000).toISOString();
const rec = (id: string, t: number, more?: Partial<LooprailRecord>): LooprailRecord =>
  Object.assign({ v: 1, id, seq: t, at: at(t), session: 1, source: 'shell', kind: 'call', step: 'check', loop: 1, item: null, block: '', text: id, data: null }, more);
const id = (r: LooprailRecord): string => r.id;

// Keyboard is the keys pressed on a trail of marks, as live-trail-keys and
// live-trail do it, through TM.press, TM.motion and TM.target: the chord
// and the clock, the selected mark, and what each key did.
interface Keyboard {
  chord: looprail.trailModel.Chord;
  now: number;
  sel: number;
  acts: Act[];
}

// press presses each key of keys, ms apart, on marks, where sight is the
// first mark in sight, and answers the keyboard after them.
function press(marks: looprail.trailModel.Mark[], keys: string[], ms = 100, kb: Keyboard = { chord: { key: '', at: 0 }, now: 1000, sel: -1, acts: [] }, sight = 0): Keyboard {
  for (const k of keys) {
    kb.now += ms;
    const p = TM.press(kb.chord, k, kb.now, { collapsed: false, searching: false, selected: kb.sel >= 0, control: false });
    kb.chord = p.chord;
    kb.acts.push(p.act);
    // How far each act moves is the model's, as live-trail-keys and
    // live-trail's go ask it.
    const m = TM.motion(p.act);
    const to = m ? TM.target(m, kb.sel, marks, () => sight) : undefined;
    if (to !== undefined) kb.sel = to;
    else if (p.act === 'unselect') kb.sel = -1;
  }
  return kb;
}

// Three episodes of a trail: a header and its rows each, a send-back
// divider in the second.
const m = (ep: boolean, run: string, back = false): looprail.trailModel.Mark => ({ ep, back, run });
const TRAIL = [m(true, 'plan~1'), m(false, 'plan~1'), m(true, 'check~1'), m(false, 'check~1'), m(false, 'check~1', true), m(true, 'plan~2'), m(false, 'plan~2'), m(false, 'plan~2')];

test('] and [ walk the episodes forward and back, held at both ends, and j and k the marks', () => {
  let kb = press(TRAIL, [']']);
  assert.equal(kb.sel, 0, '] with nothing selected goes to the first episode');
  kb = press(TRAIL, [']', ']', ']'], 100, kb);
  assert.equal(kb.sel, 5, '] walks to the last episode and stays');
  kb = press(TRAIL, ['['], 100, kb);
  assert.equal(kb.sel, 2, '[ goes back one episode');
  kb = press(TRAIL, ['[', '['], 100, kb);
  assert.equal(kb.sel, 0, '[ stays at the first');
  kb = press(TRAIL, ['j', 'j', 'j'], 100, kb);
  assert.equal(kb.sel, 3, 'j moves one mark at a time');
  kb = press(TRAIL, ['['], 100, kb);
  assert.equal(kb.sel, 2, '[ from a row goes to its own header');
  kb = press(TRAIL, ['k', 'k', 'k'], 100, kb);
  assert.equal(kb.sel, 0, 'k is held at the top');
  kb = press(TRAIL, ['G'], 100, kb);
  assert.equal(kb.sel, TRAIL.length - 1, 'G goes to the last mark');
  kb = press(TRAIL, ['Escape', '['], 100, kb);
  assert.equal(kb.sel, 5, '[ with nothing selected goes to the last episode');
  // A view with no headers starts an episode where its run changes, but
  // not at a send-back.
  const flat = TRAIL.filter((x) => !x.ep);
  const f = press(flat, [']', ']', ']', '[']);
  assert.deepEqual(TM.starts(flat), [0, 1, 3]);
  assert.equal(f.sel, 1, 'the flat view walks by its runs');
});

test('each act moves the selection by its own motion, and the others move nothing', () => {
  const want: [Act, looprail.trailModel.Motion | null][] = [
    ['down', { step: 1 }],
    ['up', { step: -1 }],
    ['top', { step: -Infinity, end: 'top' }],
    ['bottom', { step: Infinity, end: 'bottom' }],
    ['back', { move: -1 }],
    ['forth', { move: 1 }],
    ['open', null],
    ['unselect', null],
    ['fold', null],
    ['wait', null],
    ['', null],
  ];
  for (const [act, m] of want) assert.deepEqual(TM.motion(act), m, 'the motion of ' + (act || 'no act'));
  let asked = 0;
  const sight = (): number => {
    asked++;
    return 4;
  };
  assert.equal(TM.target({ step: 1 }, -1, TRAIL, sight), 4, 'a step from nothing starts in sight');
  assert.equal(TM.target({ step: 1 }, 2, TRAIL, sight), 3);
  assert.equal(TM.target({ step: Infinity }, -1, TRAIL, sight), 7, 'an end needs no sight');
  assert.equal(TM.target({ move: 1 }, 2, TRAIL, sight), 5);
  assert.equal(asked, 1, 'the sight is read only for a step from nothing');
  assert.equal(TM.target({ step: 1 }, -1, [], sight), undefined, 'nothing drawn, nothing selected');
  assert.equal(TM.target({}, 2, TRAIL, sight), undefined);
});

test('gg and za count only within 800 ms of their first key, and j from nothing starts in sight', () => {
  let kb = press(TRAIL, ['j', 'j', 'j', 'j']);
  kb = press(TRAIL, ['g', 'g'], 799, kb);
  assert.deepEqual(kb.acts.slice(-2), ['wait', 'top']);
  assert.equal(kb.sel, 0, 'gg goes to the top');
  kb = press(TRAIL, ['j', 'g', 'g'], 800, kb);
  assert.deepEqual(kb.acts.slice(-2), ['wait', 'wait'], 'a g 800 ms late starts gg again');
  assert.equal(kb.sel, 1);
  kb = press(TRAIL, ['g', 'g', 'g'], 100, kb);
  assert.deepEqual(kb.acts.slice(-3), ['top', 'wait', 'top'], 'a third g starts anew after gg');
  kb = press(TRAIL, ['z', 'a'], 500, kb);
  assert.deepEqual(kb.acts.slice(-2), ['chord', 'fold']);
  kb = press(TRAIL, ['a'], 100, kb);
  assert.deepEqual(kb.acts.slice(-1), [''], 'a fold ends za');
  kb = press(TRAIL, ['z', 'a'], 800, kb);
  assert.deepEqual(kb.acts.slice(-2), ['chord', ''], 'an a 800 ms late does not fold');
  kb = press(TRAIL, ['z', 'g', 'a'], 100, kb);
  assert.deepEqual(kb.acts.slice(-3), ['chord', 'wait', ''], 'a g between them ends za');
  assert.deepEqual(TM.press({ key: 'g', at: 1000 }, 'g', 1100, { collapsed: true, searching: false, selected: false, control: false }), { act: '', chord: { key: 'g', at: 1000 } }, 'a g counts nothing while the panel is collapsed');
  const s = press(TRAIL, ['j'], 100, undefined, 4);
  assert.equal(s.sel, 4, 'j with nothing selected picks the first in sight');
  assert.equal(TM.inSight([10, 90, 150, 300], 0), 2, 'the first below the stuck headers');
  assert.equal(TM.inSight([10, 50], 0), 1, 'else the last');
});

// Server is a fake search of the run's matches, newest first, as the
// server pages them: PAGE at a time, before and after a match, with the
// count when asked.
class Server {
  matches: LooprailRecord[];
  constructor(n: number) {
    this.matches = Array.from({ length: n }, (_, i) => rec('m' + (n - i), n - i));
  }
  page(a: Ask): looprail.trailModel.Found {
    const all = this.matches;
    let from = 0;
    let to = Math.min(all.length, TM.PAGE);
    if (a.page === 'older') {
      from = all.findIndex((r) => r.id === a.before) + 1;
      to = Math.min(all.length, from + TM.PAGE);
    } else if (a.page === 'newer') {
      to = all.findIndex((r) => r.id === a.after);
      from = Math.max(0, to - TM.PAGE);
    }
    const records = all.slice(from, to);
    const before = a.page !== 'newer' && to < all.length ? records[records.length - 1].id : '';
    return Object.assign({ records, before }, a.page === 'older' ? {} : { count: all.length, capped: false });
  }
}

// Search is the box's walk over a server, whose replies come when it
// answers them.
class Search {
  w: Walk = TM.walk(0);
  server: Server;
  waiting: { asked: number; ask: Ask }[] = [];
  selected: string[] = [];
  constructor(server: Server) {
    this.server = server;
  }
  begin(q: string): void {
    this.w = TM.begin(this.w, q, '|false');
    this.waiting.push({ asked: this.w.asked, ask: { page: 'first' } });
  }
  key(dir: number): void {
    const s = TM.seek(this.w, dir, id);
    if (!s) return;
    if ('go' in s) this.go(s.go);
    else {
      this.waiting.push({ asked: this.w.asked, ask: s.ask });
      this.w = TM.asking(this.w);
    }
  }
  // answer answers the oldest request waiting, or the one at i.
  answer(i = 0): void {
    const [x] = this.waiting.splice(i, 1);
    assert.ok(x, 'no request waits');
    const t = TM.took(this.w, x.asked, x.ask, this.server.page(x.ask));
    this.w = t.w;
    if (t.go !== null) this.go(t.go);
  }
  go(i: number): void {
    this.w = Object.assign({}, this.w, { i });
    this.selected.push(this.w.list[i].id);
  }
  // walk presses n (dir 1) or N times times, answering each page asked.
  walk(dir: number, times: number): void {
    for (let k = 0; k < times; k++) {
      this.key(dir);
      while (this.waiting.length) this.answer();
    }
  }
}

test('n walks every match once, newest to oldest across pages, then around; N walks back', () => {
  const s = new Search(new Server(120));
  s.begin('check');
  assert.equal(s.w.busy, true);
  s.key(1);
  assert.equal(s.waiting.length, 1, 'n waits for the first page');
  s.answer();
  assert.deepEqual([s.w.count, s.w.list.length, s.w.i, s.w.before], [120, 50, 0, 'm71']);
  s.walk(1, 119);
  assert.deepEqual(
    s.selected,
    s.server.matches.map((r) => r.id),
    'n selects each match once, newest first, fetching older pages before the oldest held',
  );
  assert.equal(s.w.list.length, 120);
  assert.equal(new Set(s.w.list.map(id)).size, 120, 'no match held twice');
  s.walk(1, 1);
  assert.equal(s.selected.at(-1), 'm120', 'past the oldest, n goes around to the newest');
  s.walk(-1, 1);
  assert.equal(s.selected.at(-1), 'm1', 'N from the newest, with nothing newer, goes around to the oldest');
  s.walk(-1, 3);
  assert.deepEqual(s.selected.slice(-3), ['m2', 'm3', 'm4'], 'N walks to newer matches');
  s.walk(1, 2);
  assert.deepEqual(s.selected.slice(-2), ['m3', 'm2'], 'and n back to older ones');
});

test('N past the newest asks the server for newer matches and takes its new count', () => {
  const server = new Server(60);
  const s = new Search(server);
  s.begin('check');
  s.answer();
  assert.equal(s.w.i, 0);
  // The run goes on: three newer records match.
  server.matches = [rec('n3', 203), rec('n2', 202), rec('n1', 201)].concat(server.matches);
  s.key(-1);
  assert.equal(s.waiting[0].ask.page, 'newer');
  assert.deepEqual(s.waiting[0].ask, { page: 'newer', after: 'm60' });
  s.answer();
  assert.deepEqual([s.w.count, s.w.list[0].id, s.w.i, s.selected.at(-1)], [63, 'n3', 2, 'n1'], 'the newer ones go first, the nearest selected');
  s.walk(-1, 2);
  assert.deepEqual(s.selected.slice(-2), ['n2', 'n3']);
  assert.equal(s.w.list.length, 53, 'the older page is not yet held');
  s.walk(-1, 1);
  assert.equal(s.selected.at(-1), 'n3', 'with older ones still to ask for, N past the newest stays');
});

test('a reply to an older search, or one that failed, is taken as it should be', () => {
  const s = new Search(new Server(80));
  s.begin('tls');
  s.begin('disk');
  assert.equal(s.w.q, 'disk');
  const stale = s.w;
  s.answer(0);
  assert.equal(s.w, stale, "the first search's reply is dropped");
  assert.deepEqual(s.selected, [], 'and selects nothing');
  s.answer(0);
  assert.deepEqual([s.w.i, s.selected], [0, ['m80']]);
  // Keys while a page is asked do nothing, and a second search drops the
  // page the first asked.
  s.walk(1, 49);
  s.key(1);
  assert.equal(s.w.busy, true);
  const asked = s.selected.length;
  s.key(1);
  s.key(-1);
  assert.equal(s.selected.length, asked, 'no key moves while a page is asked');
  s.begin('dns');
  s.answer(0);
  assert.equal(s.w.q, 'dns');
  assert.equal(s.w.list.length, 0, 'the older page of tls is not taken by dns');
  s.answer(0);
  assert.equal(s.w.list.length, 50);
  const bad = TM.took(s.w, s.w.asked, { page: 'older', before: 'm31' }, { records: [], before: '', error: 'status 500' });
  assert.deepEqual([bad.go, bad.w.error, bad.w.busy, bad.w.list.length], [null, 'status 500', false, 50], 'an error is said and keeps the matches');
  assert.equal(TM.seek(TM.walk(3), 1, id), null, 'no search, no walk');
  const none = TM.took(TM.begin(TM.walk(0), 'zzz', ''), 1, { page: 'first' }, { records: [], before: '', count: 0 });
  assert.deepEqual([none.go, none.w.count, none.w.busy], [null, 0, false], 'no match selects nothing');
});

test('the selection is a row, a record no episode holds, a header or a send-back, and the body scrolls to show it', () => {
  assert.deepEqual(TM.pickOf({ id: 'r9' }, 'w3', 'check~2'), { id: 'w3', header: false, focus: true }, 'a row of its episode');
  assert.deepEqual(TM.pickOf({ id: 'r9' }, null, 'check~2'), { id: 'r9', header: false, focus: true }, 'a step record a view draws');
  assert.deepEqual(TM.pickOf({ ep: 'check~2', id: 'x' }, null, 'check~2'), { id: 'check~2', header: true, focus: false }, 'a header');
  assert.deepEqual(TM.pickOf({ back: 'b:plan~2', id: 'x' }, null, 'check~1'), { id: 'b:plan~2', header: true, focus: false }, 'a send-back');
  const body = { top: 100, bottom: 700 };
  assert.equal(TM.nearBy({ top: 300, bottom: 330 }, body, 50, false), null, 'in sight');
  assert.equal(TM.nearBy({ top: 150, bottom: 180 }, body, 50, false), 50 + 150 - 100 - 96, 'a row under the stuck headers scrolls below them');
  assert.equal(TM.nearBy({ top: 150, bottom: 180 }, body, 50, true), null, 'a header sticks among them');
  assert.equal(TM.nearBy({ top: 40, bottom: 70 }, body, 50, true), -10, 'a header above the body scrolls to its top');
  assert.equal(TM.nearBy({ top: 720, bottom: 750 }, body, 50, false), 50 + 58, 'below the body scrolls it up to show it, 8 px under');
  assert.equal(TM.nearBy({ top: 650, bottom: 1500 }, body, 0, false), 650 - 100 - 96, 'a tall one shows its top');
  assert.equal(TM.nearBy({ top: 110, bottom: 120 }, { top: 100, bottom: 160 }, 0, false), 10 - 20, 'a short body keeps a third of itself for the stuck headers');
});

test('follow-live pauses when the reader scrolls up, resumes at the end, and ignores the trail’s own scrolls', () => {
  // The body: 2000 px of rows in a 600 px box, followed from the end.
  const s = (top: number): looprail.trailModel.Scroll => ({ top, height: 2000, client: 600 });
  let follow = true;
  let mine = 1400;
  const seen: boolean[] = [];
  for (const top of [1401, 1300, 1200, 1300, 1390, 1380, 1377, 0, 1400]) {
    const r = TM.scrolled(s(top), mine, follow);
    if (r) {
      follow = r.follow;
      mine = r.mine;
    }
    seen.push(follow);
  }
  assert.deepEqual(seen, [true, false, false, false, true, true, true, false, true], 'follow-live over the scrolls');
  assert.equal(TM.scrolled(s(1401), 1400, true), null, 'a scroll of less than 2 px is the trail’s own');
  assert.deepEqual(TM.scrolled(s(1500), 1200, false), { follow: true, mine: 1500 }, 'scrolling down to the end resumes');
  assert.deepEqual(TM.scrolled(s(1300), 1200, false), { follow: false, mine: 1300 }, 'down, short of the end, stays paused');
  assert.equal(TM.atEnd(s(1377)), true);
  assert.equal(TM.atEnd(s(1376)), false);
  assert.equal(TM.paused(s(1000), 1400, true), true, 'a draw finds the reader scrolled up');
  assert.equal(TM.paused(s(1398), 1400, true), false, 'by no more than 2 px');
  assert.equal(TM.paused(s(1380), 1400, true), false, 'or at the end');
  assert.equal(TM.paused(s(1000), 1400, false), false, 'or not following');
});

test('the rows drawn stay within the budget, from the focus, and the held within their caps', () => {
  // Three hundred quiet items and the rows of twelve episodes.
  const held = [400, 12, 0, 45, 30, 300, 5, 61, 30, 2, 400, 120];
  const want = TM.wants(held, held.map((_, i) => (i === 5 ? 250 : undefined)));
  assert.deepEqual(want, [30, 12, 0, 30, 30, 250, 5, 30, 30, 2, 30, 30], 'an episode asks for its window, PER until widened, no more than it holds');
  for (const focus of [0, 5, 11]) {
    const got = TM.share(want, focus, TM.BUDGET);
    assert.ok(
      got.reduce((a, b) => a + b, 0) <= TM.BUDGET,
      'the focus at ' + focus + ' draws ' + got.reduce((a, b) => a + b, 0),
    );
    got.forEach((g, i) => {
      assert.ok(g >= 0 && g <= want[i], 'episode ' + i + ' draws ' + g + ' of ' + want[i]);
    });
    assert.equal(got[focus], want[focus], 'the focus draws all it asks');
  }
  assert.deepEqual(TM.share(want, 5, TM.BUDGET), [0, 0, 0, 15, 30, 250, 5, 0, 0, 0, 0, 0], 'out from the focus, one side then the other');
  assert.equal(TM.BUDGET, 300);
  // The window widens to show an old row, past the budget's share.
  assert.equal(TM.widen(400, 10, TM.PER), 395);
  // Records heard twice, and out of order, are held once each, the newest
  // HOLD of them.
  const h: looprail.trailModel.Held = { recs: [], ids: new Set(), older: null };
  const live = Array.from({ length: 450 }, (_, i) => rec('r' + i, i));
  TM.merge(h, live.slice(0, 300), id, TM.HOLD);
  TM.merge(h, live.slice(250).concat(live.slice(280, 290)).reverse(), id, TM.HOLD);
  assert.equal(h.recs.length, TM.HOLD);
  assert.deepEqual([h.recs[0].id, h.recs.at(-1)?.id], ['r50', 'r449']);
  assert.equal(new Set(h.recs.map(id)).size, TM.HOLD, 'no record twice');
  // A block heard again is not a row of its own.
  const last = new Map<string, string>();
  const block = rec('b1', 1, { kind: 'output', block: 'o1' });
  assert.deepEqual(
    [block, block, rec('b2', 2, { kind: 'output', block: 'o1' }), rec('b3', 3, { kind: 'output', block: 'o2' })].map((r) => TM.fresh(r, 'check~1', last)),
    [true, false, false, true],
  );
});

test('the rules a width changes: a key opens the sheet on a phone, and the panel, not the window, widens the flat view', () => {
  // At a phone's width, 390 px.
  assert.deepEqual(TM.reopen(true, true, 'peek'), { open: true, sheet: 'half' }, 'a phone raises its peek bar to half');
  assert.deepEqual(TM.reopen(false, true, 'full'), { open: false, sheet: null }, 'and leaves a full sheet');
  assert.deepEqual(TM.reopen(false, true, 'half'), { open: false, sheet: null });
  // At a desktop's width, 1440 px.
  assert.deepEqual(TM.reopen(true, false, 'peek'), { open: true, sheet: null }, 'a desktop has no sheet to raise');
  assert.deepEqual(TM.reopen(false, false, 'peek'), { open: false, sheet: null });
  // The default panel, 460 px, and a phone's, are narrow; 640 is wide.
  assert.equal(TM.wide(390), false, 'a phone’s panel is narrow');
  assert.equal(TM.wide(460), false, 'the default panel is narrow');
  assert.equal(TM.wide(639), false, 'a panel of 639 px is narrow');
  assert.equal(TM.wide(640), true, 'a panel of 640 px is wide');
  assert.equal(TM.wide(1008), true, 'a desktop panel at 70% of 1440 px');
  // What the flat view opens of the selection.
  assert.deepEqual(TM.opened(null), { selRow: null, selEp: null });
  assert.deepEqual(TM.opened({ id: 'w3', key: 'check', loop: 2, header: false }), { selRow: 'w3', selEp: null }, 'a selected row opens itself');
  assert.deepEqual(TM.opened({ id: 'check~2', key: 'check', loop: 2, header: true }), { selRow: null, selEp: 'check~2' }, 'a selected header opens its episode');
});
