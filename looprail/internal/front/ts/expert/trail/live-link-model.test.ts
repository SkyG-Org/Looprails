// Tests of live-link-model.ts, run by TestPageModulesInNode with node
// --test: what a hover of either side lights, which note lines mark the
// trail's selection, and what a tap pins to the phone's peek bar as the
// trail's selection and the sheet move, as sequences of what the page
// hears, at a phone's width and a desktop's. What needs a page stays in
// render/testdata/checks/live-link.ts.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const K = load('expert/trail/live-link-model').linkModel;

type Sel = looprail.linkModel.Sel;
type Pin = looprail.linkModel.Pin;

test('a node without a note lights the note of the nearest step or item above it', () => {
  assert.deepEqual(K.above('region[0]/zone[1]/canary'), ['region[0]/zone[1]', 'region[0]/zone', 'region[0]', 'region']);
  assert.deepEqual(K.above('plan'), []);
  const notes = [['plan'], ['check'], ['region[0]/zone[1]'], ['region'], ['check', 'plan']];
  assert.deepEqual(K.nearest(notes, 'check'), [1, 4], 'its own notes, a fold of many among them');
  assert.deepEqual(K.nearest(notes, 'region[0]/zone[1]/canary'), [2], 'the nearest above it, not the farther');
  assert.deepEqual(K.nearest(notes, 'region[1]/zones'), [3]);
  assert.deepEqual(K.nearest(notes, 'other'), []);
  assert.equal(K.runs(null, '2'), true, 'a note names no loop');
  assert.equal(K.runs(2, ''), true, 'a mark of no run');
  assert.equal(K.runs(2, '2'), true);
  assert.equal(K.runs(2, '1'), false, 'another run of the step');
});

test('a hover of the Line lights the headers of its runs, else their rows, and its record’s row', () => {
  const marks = [
    { head: true, key: 'check', loop: '1', record: '' },
    { head: true, key: 'check', loop: '2', record: '' },
    { head: false, key: 'check', loop: '2', record: 'r7' },
    { head: true, key: 'plan', loop: '2', record: '' },
    { head: false, key: 'plan', loop: '2', record: 'r9' },
    { head: false, key: null, loop: '', record: 'r9' },
  ];
  assert.deepEqual(K.lit({ keys: ['check'], loop: 2, record: '' }, marks, true), [1], 'the header of its run');
  assert.deepEqual(K.lit({ keys: ['check'], loop: null, record: '' }, marks, true), [0, 1], 'a note lights every run');
  assert.deepEqual(K.lit({ keys: ['plan'], loop: 2, record: 'r9' }, marks, true), [3, 4, 5], 'a note line its record’s rows too');
  assert.deepEqual(K.lit({ keys: ['check', 'plan'], loop: 2, record: '' }, marks, true), [1, 3], 'a fold of many');
  const flat = marks.filter((x) => !x.head);
  assert.deepEqual(K.lit({ keys: ['check'], loop: 2, record: '' }, flat, false), [0], 'a view without headers lights the rows of its runs');
  assert.deepEqual(K.lit({ keys: ['check'], loop: 1, record: '' }, flat, false), [], 'of its runs alone');
  assert.equal(K.said({ trail: true, keys: ['check'], loop: 2, record: 'r7' }), 't|check|2|r7');
  assert.equal(K.said({ keys: ['check'], loop: 2, record: 'r7' }), 'l|check|2|r7', 'a hover of the trail is told apart from one of the Line');
  assert.equal(K.said(null), '');
});

test('the selection marks its record’s note lines, else the summary of its run once settled', () => {
  const lines = [
    { key: 'plan', loop: '1', record: 'r1' },
    { key: 'plan', loop: '2', record: '', sum: true },
    { key: 'check', loop: '2', record: 'r7' },
    { key: 'check', loop: '2', record: 'r7' },
    { key: 'check', loop: '1', record: '', sum: true },
  ];
  assert.deepEqual(K.marked(lines, { record: 'r7', key: 'check', loop: 2 }), [2, 3]);
  assert.deepEqual(K.marked(lines, { record: 'r8', key: 'plan', loop: 2 }), [1], 'a record gone from the notes: its summary');
  assert.deepEqual(K.marked(lines, { record: '', key: 'plan', loop: 2 }), [1], 'a header');
  assert.deepEqual(K.marked(lines, { record: '', key: 'check', loop: 2 }), [], 'a run still running has no summary');
  assert.deepEqual(K.marked(lines, { record: '', key: 'plan', loop: 1 }), [], 'nor another run’s');
});

// Link is what live-link keeps: the selection its note lines mark, the
// trail's selection it last heard, the pin, and what it asked the trail
// to find.
interface Link {
  sel: Sel | null;
  seen: string;
  pin: Pin | null;
  found: Sel[];
}

// tap and the rest are what live-link hears, in order.
const tap = (l: Link, line: Sel, phone: boolean, sheet: string, text: string): void => {
  const t = K.tapped(line, phone, sheet, text);
  l.sel = t.sel;
  l.pin = t.pin;
  l.found.push(line);
};
const drawn = (l: Link, selected: looprail.linkModel.Selected | null): void => {
  const h = K.heard(l.seen, selected, l.sel, l.pin);
  l.seen = h.seen;
  l.sel = h.sel;
  l.pin = h.pin;
};
const sheet = (l: Link, s: string): void => {
  const m = K.moved(l.pin, s);
  if (!m) return;
  l.pin = null;
  if (m.find) l.found.push(m.find);
};

test('on a phone a tap pins its episode to the peek bar until the trail selects another or the sheet moves', () => {
  const l: Link = { sel: null, seen: '', pin: null, found: [] };
  const plan = { record: '', key: 'plan', loop: 2 };
  tap(l, plan, true, 'peek', 'Σ ' + 'x'.repeat(80));
  assert.deepEqual(l.pin, { ep: 'plan~2', record: '', text: 'Σ ' + 'x'.repeat(58), sheet: 'peek' }, 'the pin keeps the sheet and 60 characters');
  drawn(l, { id: 'plan~2', key: 'plan', loop: 2, header: true });
  assert.ok(l.pin, 'the trail selecting the episode keeps the pin');
  assert.deepEqual(l.sel, { record: '', key: 'plan', loop: 2 });
  drawn(l, { id: 'plan~2', key: 'plan', loop: 2, header: true });
  drawn(l, null);
  assert.ok(l.pin && l.sel, 'a repaint, or nothing selected, keeps both');
  assert.equal(l.seen, '');
  sheet(l, 'peek');
  assert.ok(l.pin, 'the sheet staying in peek keeps the pin');
  sheet(l, 'half');
  assert.equal(l.pin, null, 'the sheet moving drops it');
  assert.deepEqual(l.found.at(-1), { key: 'plan', loop: 2, record: '' }, 'and the trail scrolls to the selection again');
  // A tap on a record's line, then the trail selecting another row.
  const r7 = { record: 'r7', key: 'check', loop: 2 };
  tap(l, r7, true, 'half', 'exit 1');
  drawn(l, { id: 'r7', key: 'check', loop: 2, header: false });
  assert.ok(l.pin, 'its record selected keeps the pin');
  drawn(l, { id: 'r9', key: 'check', loop: 2, header: false });
  assert.equal(l.pin, null, 'another selection drops it');
  assert.deepEqual(l.sel, { record: 'r9', key: 'check', loop: 2 }, 'and the notes mark the new one');
  const before = l.found.length;
  sheet(l, 'full');
  assert.equal(l.found.length, before, 'with no pin the sheet finds nothing');
  // From a half sheet down to its peek bar: the pin goes, nothing scrolls.
  tap(l, r7, true, 'half', 'exit 1');
  sheet(l, 'peek');
  assert.deepEqual([l.pin, l.found.length], [null, before + 1]);
});

test('on a desktop a tap selects and pins nothing, and a selection moves the marks', () => {
  const l: Link = { sel: null, seen: '', pin: null, found: [] };
  tap(l, { record: 'r7', key: 'check', loop: 2 }, false, 'peek', 'exit 1');
  assert.deepEqual([l.pin, l.sel], [null, { record: 'r7', key: 'check', loop: 2 }]);
  drawn(l, { id: 'check~2', key: 'check', loop: 2, header: true });
  assert.deepEqual(l.sel, { record: '', key: 'check', loop: 2 }, 'a header marks its summary');
  drawn(l, { id: 'r1', key: 'plan', loop: 1, header: false });
  assert.deepEqual(l.sel, { record: 'r1', key: 'plan', loop: 1 }, 'not the stale selection');
  sheet(l, 'half');
  assert.equal(l.found.length, 1, 'a desktop has no pin for the sheet to find');
});
