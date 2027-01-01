// Tests of simple/model.ts: the pin and the view stream of an address,
// what the page announces of the requests, Show log's words, a running
// clock's time and words, and the stall rows a person keeps waiting on.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { simple } = load('simple/model');

type PartChange = looprail.simple.PartChange;
type Tip = looprail.simple.Tip;
type TipAction = looprail.simple.TipAction;
type Stream = looprail.simple.Stream;
type StreamAction = looprail.simple.StreamAction;
type Update = looprail.simple.Update;

test('the pin and the view stream follow the address, query and all', () => {
  assert.equal(simple.pinOf(''), '');
  assert.equal(simple.pinOf('?pin=ask'), 'ask');
  assert.equal(simple.pinOf('?view=gen&pin=work%5B2%5D%2Fdo'), 'work[2]/do');
  assert.equal(simple.viewURL(''), 'view');
  assert.equal(simple.viewURL('?pin=ask'), 'view?pin=ask');
  assert.equal(simple.viewURL('?view=gen&open=inputs'), 'view?view=gen&open=inputs');
});

test('the page announces a request more, or other words, and nothing before the first change', () => {
  const first = { needs: -1, asking: '' };
  assert.equal(simple.announcement(first, { needs: 2, asking: 'Ship it?' }), '');
  assert.equal(simple.announcement({ needs: 0, asking: '' }, { needs: 1 }), 'Needs you');
  assert.equal(simple.announcement({ needs: 0, asking: '' }, { needs: 1, asking: 'Ship it?' }), 'Needs you: Ship it?');
  assert.equal(simple.announcement({ needs: 1, asking: 'Ship it?' }, { needs: 1, asking: 'Ship it?' }), '');
  assert.equal(simple.announcement({ needs: 1, asking: 'Ship it?' }, { needs: 1, asking: 'Sign in' }), 'Needs you: Sign in');
  assert.equal(simple.announcement({ needs: 1, asking: 'Ship it?' }, { needs: 1 }), '');
  assert.equal(simple.announcement({ needs: 2, asking: '' }, { needs: 1 }), '');
  assert.equal(simple.announcement({ needs: 1, asking: 'Ship it?' }, { needs: 0, asking: 'Sign in' }), '');
});

test('a log is its text, empty with no output, and none when the route refuses it', () => {
  assert.equal(simple.logKey('build', undefined), 'build|');
  assert.equal(simple.logKey('each', '3'), 'each|3');
  assert.equal(simple.logKey(undefined, undefined), '|');
  assert.equal(simple.logOf(true, { output: 'line 1\n' }), 'line 1\n');
  assert.equal(simple.logOf(true, {}), '');
  assert.equal(simple.logOf(true, { output: 3 }), '');
  assert.equal(simple.logOf(false, { output: 'stale' }), null);
  assert.equal(simple.logWords('line 1'), 'line 1');
  assert.equal(simple.logWords(''), 'The output.log is empty.');
  assert.equal(simple.logWords(null), 'no log for this step');
});

test('a running clock counts on from its base, and words a duration as the Gen view does', () => {
  const since = '2026-11-12T01:00:00Z';
  const now = Date.parse(since) + 90_500;
  assert.equal(simple.clockSeconds(since, '', now), 90.5);
  assert.equal(simple.clockSeconds(since, '30', now), 120.5);
  assert.equal(simple.clockSeconds('soon', '30', now), null);
  assert.deepEqual(
    [0, 45, 59.6, 60, 425, 540, 600, 719, 3599, 3600, 3900, -5].map(simple.words),
    ['0 s', '45 s', '1 min', '1 min', '7 min 05 s', '9 min', '10 min', '12 min', '60 min', '1 h 00 min', '1 h 05 min', '0 s'],
  );
  assert.deepEqual(simple.pieces('7 min 05 s'), [
    { text: '7', unit: false },
    { text: 'min', unit: true },
    { text: '05', unit: false },
    { text: 's', unit: true },
  ]);
  assert.deepEqual(simple.pieces('45'), [{ text: '45', unit: false }]);
});

test('a stall row is kept waiting on for five minutes, and a row whose wait is over is dropped', () => {
  assert.deepEqual(simple.hushesOf(null), {});
  assert.deepEqual(simple.hushesOf('not json'), {});
  assert.deepEqual(simple.hushesOf('[1]'), {});
  assert.deepEqual(simple.hushesOf('{"stall:a":5}'), { 'stall:a': 5 });
  const now = 1_000_000;
  const h = simple.hushed({ old: now - 1, still: now + 10 }, 'stall:b', now);
  assert.deepEqual(h, { still: now + 10, 'stall:b': now + simple.HUSH_FOR });
  assert.equal(simple.HUSH_FOR, 5 * 60 * 1000);
  assert.equal(simple.HUSH_KEY, 'looprail.gen.hush');
  assert.ok(simple.isHushed(h, 'stall:b', now + simple.HUSH_FOR - 1));
  assert.ok(!simple.isHushed(h, 'stall:b', now + simple.HUSH_FOR));
  assert.ok(!simple.isHushed(h, 'other', now));
});

// change is a change of the part name, as the page finds it, with what
// the case changes.
const change = (over: Partial<PartChange> = {}): PartChange => ({
  name: 'now',
  html: '<p>b</p>',
  placed: true,
  shown: '<p>a</p>',
  flashing: false,
  titling: false,
  first: undefined,
  canon: undefined,
  ...over,
});

test('a change is drawn anew, held, kept as the server drew it, or ignored', () => {
  assert.equal(simple.replacement(change({ placed: false })), 'reload', 'a part with no place reloads the page');
  assert.equal(simple.replacement(change({ placed: false, html: '' })), 'ignore', 'an empty part with no place reloads nothing');
  assert.equal(simple.replacement(change({ shown: '<p>b</p>' })), 'ignore', 'a change the part shows already is ignored');
  assert.equal(simple.replacement(change()), 'draw', 'a later change is drawn anew');
  assert.equal(simple.replacement(change({ name: 'head', flashing: true })), 'hold', 'a header is held while a chip flashes');
  assert.equal(simple.replacement(change({ flashing: true })), 'draw', 'another part is drawn while a chip flashes');
  assert.equal(simple.replacement(change({ name: 'head', titling: true })), 'hold', 'a header is held while the title is written');
  assert.equal(simple.replacement(change({ name: 'head', titling: true, shown: '<p>b</p>' })), 'hold', 'a header the title field covers is held even unchanged');
  assert.equal(simple.replacement(change({ titling: true })), 'draw', 'another part is drawn while the title is written');
  // The first change of each part, of an identical snapshot or a partial
  // one: only a part drawn otherwise than the server drew it is drawn.
  const first = (html: string) => change({ shown: undefined, html, first: '<p>as drawn</p>', canon: html === '<p>as drawn</p> ' ? '<p>as drawn</p>' : html });
  assert.equal(simple.replacement(first('<p>as drawn</p>')), 'keep', 'a first change the server drew the same keeps the part');
  assert.equal(simple.replacement(first('<p>as drawn</p> ')), 'keep', 'a first change that reads the same keeps the part');
  assert.equal(simple.replacement(first('<p>swapped in</p>')), 'draw', 'a first change that differs draws the part');
});

test('a held header is drawn once the flash ends and the title is left', () => {
  assert.equal(simple.released(false, false), true, 'the header is drawn once the flash ended');
  assert.equal(simple.released(true, false), false, 'a header is drawn while a chip flashes');
  assert.equal(simple.released(false, true), false, 'a header is drawn while the title is written');
});

test("the estimate's tip opens, hushes and forgets, through redraws", () => {
  let tip: Tip = { open: false, hush: false };
  const act = (a: TipAction): Tip => {
    tip = simple.tipStep(tip, a);
    return tip;
  };
  assert.deepEqual(act({ type: 'escape', shown: false }), { open: false, hush: false }, 'Escape with no tip shown hushes nothing');
  assert.deepEqual(act({ type: 'escape', shown: true }), { open: false, hush: true }, 'Escape hushes the tip the focus shows');
  assert.deepEqual(act({ type: 'drawn', tips: 1 }), { open: false, hush: true }, 'the hush holds as the part is drawn anew');
  assert.deepEqual(act({ type: 'leave', redrawing: true }), { open: false, hush: true }, 'the hush holds as a redraw takes the focus');
  assert.deepEqual(act({ type: 'leave', redrawing: false }), { open: false, hush: false }, 'the hush ends once the focus leaves the estimate');
  assert.deepEqual(act({ type: 'press' }), { open: true, hush: false }, 'a click opens the tip');
  assert.deepEqual(act({ type: 'drawn', tips: 1 }), { open: true, hush: false }, 'the tip stays open as the part is drawn anew');
  assert.deepEqual(act({ type: 'outside', inTip: true }), { open: true, hush: false }, 'a click on the tip leaves it open');
  assert.deepEqual(act({ type: 'outside', inTip: false }), { open: false, hush: false }, 'a click outside closes the tip');
  act({ type: 'press' });
  assert.deepEqual(act({ type: 'press' }), { open: false, hush: false }, 'a second click closes the tip');
  act({ type: 'press' });
  assert.deepEqual(act({ type: 'drawn', tips: 0 }), { open: false, hush: false }, 'a tip drawn away forgets it was open');
  assert.deepEqual(act({ type: 'drawn', tips: 1 }), { open: false, hush: false }, 'a tip drawn away and back opens by itself');
  act({ type: 'press' });
  assert.deepEqual(act({ type: 'escape', shown: false }), { open: false, hush: true }, 'Escape hushes an open tip');
  assert.deepEqual(act({ type: 'press' }), { open: true, hush: false }, 'a click on a hushed tip opens it');
});

// update is a change the view stream sends, named by its title.
const update = (title: string): Update => ({ parts: { now: '<p>' + title + '</p>' }, title, icon: '', end: '', needs: 0 });

test('Follow live off holds the latest change, and draws it once on again', () => {
  let s: Stream = { following: true, pending: null };
  const act = (a: StreamAction): Update | null => {
    const r = simple.streamStep(s, a);
    s = r.next;
    return r.draw;
  };
  assert.equal(act({ type: 'update', u: update('one') })?.title, 'one', 'a change is drawn while the page follows');
  assert.equal(act({ type: 'follow', on: true }), null, 'Follow live on with nothing held draws nothing');
  assert.equal(act({ type: 'follow', on: false }), null, 'Follow live off draws nothing');
  assert.equal(act({ type: 'update', u: update('two') }), null, 'a change is drawn while Follow live is off');
  assert.equal(act({ type: 'update', u: update('three') }), null, 'a change is drawn while Follow live is off');
  assert.equal(act({ type: 'follow', on: true })?.title, 'three', 'Follow live on draws the latest change held');
  assert.equal(act({ type: 'follow', on: true }), null, 'a change held is drawn twice');
  assert.equal(act({ type: 'update', u: update('four') })?.title, 'four', 'a change is drawn once Follow live is on again');
});

test('a press on a stop sends the focus to the panel, Close back to the stop, and another pin starts at the top', () => {
  assert.deepEqual(simple.pinFocus(false, ''), { panel: true }, 'a press on a stop sends the focus to its panel');
  assert.deepEqual(simple.pinFocus(false, 'setup'), { panel: true }, 'a press on another stop sends the focus to its panel');
  assert.deepEqual(simple.pinFocus(true, 'setup'), { loop: 'setup' }, 'Close gives the focus back to the stop pinned before');
  assert.equal(simple.keepsPlace('detail', 'setup', 'setup'), true, 'a panel drawn anew for its pin keeps its place');
  assert.equal(simple.keepsPlace('detail', 'setup', 'existing'), false, 'a panel of another pin starts at its top');
  assert.equal(simple.keepsPlace('now', 'setup', 'existing'), true, 'another part keeps its place as the pin changes');
});

test("the title's field closes once the run takes the title, and says why it did not", () => {
  assert.equal(simple.titleNote({ ok: true }), null, 'a title taken closes the field');
  assert.equal(simple.titleNote({ error: 'a title is at most 80 characters' }), 'a title is at most 80 characters', 'the field says why the run refused the title');
  assert.equal(simple.titleNote({}), 'The run did not take the title.', 'the field says the run did not take the title');
  assert.equal(
    simple.titleNote({ error: 'The page could not reach looprail: TypeError' }),
    'The page could not reach looprail: TypeError',
    'the field says the page could not reach looprail',
  );
});
