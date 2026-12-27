// Tests of simple/model.ts: pure Simple page update buffering, part-swap
// deduplication, URL/pin routing, clock formatting, stall hushes and
// operator-view toggle helpers.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { simple } = load('common/live-header', 'common/live-opctl', 'simple/model');

const sampleUpdate = (nowHtml: string, overrides: Partial<looprail.simple.Update> = {}): looprail.simple.Update => ({
  parts: { now: nowHtml },
  title: 'demo',
  icon: '',
  end: '',
  needs: 0,
  ...overrides,
});

test('follow state buffers updates while paused and flushes the latest on resume', () => {
  const st = simple.createFollowState();
  const u1 = sampleUpdate('<p>first</p>');
  const u2 = sampleUpdate('<p>second</p>');
  const u3 = sampleUpdate('<p>third</p>');

  assert.equal(simple.receiveUpdate(st, u1), u1);
  assert.equal(st.pending, null);

  assert.equal(simple.setFollowing(st, false), null);
  assert.equal(simple.receiveUpdate(st, u2), null);
  assert.equal(simple.receiveUpdate(st, u3), null);
  assert.equal(st.pending, u3);

  assert.equal(simple.setFollowing(st, true), u3);
  assert.equal(st.pending, null);
  assert.equal(simple.setFollowing(st, true), null);
});

test('decideSwap skips identical updates and initial server-drawn matches', () => {
  const shown: Partial<Record<looprail.simple.PartName, string>> = {};
  const drawn: Partial<Record<looprail.simple.PartName, string>> = { now: '<p>same</p>' };

  let canonCalls = 0;
  const canon = (s: string) => () => {
    canonCalls++;
    return s;
  };

  // First update matching server-rendered canonical HTML skips DOM swap.
  assert.equal(simple.decideSwap(shown, drawn, 'now', '<p>same</p>', canon('<p>same</p>')), 'skip-initial');
  assert.equal(canonCalls, 1);
  assert.equal(drawn.now, undefined);

  // Repeating the same raw HTML skips before calling canon.
  assert.equal(simple.decideSwap(shown, drawn, 'now', '<p>same</p>', canon('<p>same</p>')), 'skip-same');
  assert.equal(canonCalls, 1);

  // Changed HTML swaps in.
  assert.equal(simple.decideSwap(shown, drawn, 'now', '<p>changed</p>', canon('<p>changed</p>')), 'swap');
  assert.equal(shown.now, '<p>changed</p>');
});

test('shouldDeferPart and samePanelForSwap protect head edits and fresh pins', () => {
  assert.equal(simple.shouldDeferPart('head', true, false), true);
  assert.equal(simple.shouldDeferPart('head', false, true), true);
  assert.equal(simple.shouldDeferPart('head', false, false), false);
  assert.equal(simple.shouldDeferPart('now', true, true), false);

  assert.equal(simple.samePanelForSwap('now', 'a', 'b'), true);
  assert.equal(simple.samePanelForSwap('detail', 'a', 'a'), true);
  assert.equal(simple.samePanelForSwap('detail', 'a', 'b'), false);
});

test('needsAnnouncement announces new requests and replaced startup prompts', () => {
  // Initial load (prevNeeds = -1) does not announce.
  assert.equal(simple.needsAnnouncement(-1, '', 1, 'Pick a way'), null);
  // Needs increased from 0 to 1.
  assert.equal(simple.needsAnnouncement(0, '', 1, 'Pick a way'), 'Needs you: Pick a way');
  assert.equal(simple.needsAnnouncement(0, '', 1, ''), 'Needs you');
  // Same count and same words stays quiet.
  assert.equal(simple.needsAnnouncement(1, 'Pick a way', 1, 'Pick a way'), null);
  // Same count with replaced prompt announces.
  assert.equal(simple.needsAnnouncement(1, 'Pick a way', 1, 'Confirm inputs'), 'Needs you: Confirm inputs');
  // Zero needs never announces.
  assert.equal(simple.needsAnnouncement(1, 'Pick a way', 0, 'Confirm inputs'), null);
});

test('connection status reflects running, ended and disconnected states', () => {
  assert.deepEqual(simple.connectionForUpdate(''), { words: 'Connected', connected: true });
  assert.deepEqual(simple.connectionForUpdate('passed'), { words: 'Run ended', connected: true });
  assert.deepEqual(simple.connectionForError(undefined), { words: 'Disconnected · reconnecting', connected: false });
  assert.deepEqual(simple.connectionForError(''), { words: 'Disconnected · reconnecting', connected: false });
  assert.deepEqual(simple.connectionForError('failed'), {
    words: 'Run ended · looprail stopped',
    connected: false,
  });
});

test('pin, URL and view helpers preserve open sections and focus targets', () => {
  assert.equal(simple.pinFromSearch(''), '');
  assert.equal(simple.pinFromSearch('?pin=build&open=slots'), 'build');
  assert.equal(simple.viewStreamUrl('?pin=build'), 'view?pin=build');
  assert.equal(simple.viewStreamUrl(''), 'view');
  assert.equal(simple.selfView(undefined), 'simple');
  assert.equal(simple.selfView('gen'), 'gen');
  assert.equal(simple.pinTargetUrl('/run/simple', '?open=slots,now', '?pin=ask'), '/run/simple?pin=ask&open=slots,now');
  assert.equal(simple.pinTargetUrl('/run/simple', '?pin=ask', ''), '/run/simple');
  assert.deepEqual(simple.pinFocusTarget(false, 'prev'), { panel: true });
  assert.deepEqual(simple.pinFocusTarget(true, 'prev'), { loop: 'prev' });
});

test('log helpers format keys and empty or missing output logs', () => {
  assert.equal(simple.logKey('build'), 'build|');
  assert.equal(simple.logKey('fan', '2'), 'fan|2');
  assert.equal(simple.logText(null), 'no log for this step');
  assert.equal(simple.logText(''), 'The output.log is empty.');
  assert.equal(simple.logText('hello\n'), 'hello\n');
});

test('clock helpers format durations and split large fact values into units', () => {
  const start = Date.parse('2026-12-06T10:00:00Z');
  assert.equal(simple.clockSeconds('not-a-date', 0, start), null);
  assert.equal(simple.clockSeconds('2026-12-06T10:00:00Z', 10, start + 5000), 15);

  assert.equal(simple.words(-4), '0 s');
  assert.equal(simple.words(45), '45 s');
  assert.equal(simple.words(120), '2 min');
  assert.equal(simple.words(425), '7 min 05 s');
  assert.equal(simple.words(720), '12 min');
  assert.equal(simple.words(3900), '1 h 05 min');

  assert.deepEqual(simple.bigClockParts('7 min 05 s'), [
    { text: '7', unit: false },
    { text: 'min', unit: true },
    { text: '05', unit: false },
    { text: 's', unit: true },
  ]);
});

test('stall hush helpers parse, prune expired entries and hide active rows', () => {
  assert.deepEqual(simple.parseHushes(null), {});
  assert.deepEqual(simple.parseHushes('{broken'), {});
  assert.deepEqual(simple.parseHushes('[1,2]'), {});
  assert.deepEqual(simple.parseHushes('{"a":1000,"bad":"x"}'), { a: 1000 });

  const now = 10_000;
  const next = simple.addHush({ old: 9_000, keep: 12_000 }, 'stall-1', now, 5_000);
  assert.deepEqual(next, { keep: 12_000, 'stall-1': 15_000 });
  assert.equal(simple.isHushed(next, 'stall-1', 14_999), true);
  assert.equal(simple.isHushed(next, 'stall-1', 15_000), false);
  assert.equal(simple.isHushed(next, 'missing', now), false);
});

test('operator view helpers govern transitions, hash detection and close targets', () => {
  assert.equal(simple.isOperatorHash('#operator'), true);
  assert.equal(simple.isOperatorHash('#other'), false);
  assert.equal(simple.isOperatorHash(''), false);

  // Opening with an operator control transitions to #operator.
  assert.deepEqual(simple.operatorTransition(true, true, false), {
    effectiveOn: true,
    markRanHere: false,
    changed: true,
    hash: '#operator',
  });
  // Opening without an operator control falls back to off and marks ranHere.
  assert.deepEqual(simple.operatorTransition(true, false, false), {
    effectiveOn: false,
    markRanHere: true,
    changed: false,
    hash: '',
  });
  // Closing from operator view returns to run and clears hash.
  assert.deepEqual(simple.operatorTransition(false, true, true), {
    effectiveOn: false,
    markRanHere: true,
    changed: true,
    hash: '',
  });

  // Close target returns to simple when the run was already shown here, or
  // navigates to expert when opened directly at #operator from Expert.
  assert.equal(simple.operatorCloseTarget(true, 'expert', true), 'simple');
  assert.equal(simple.operatorCloseTarget(false, 'expert', true), 'expert');
  assert.equal(simple.operatorCloseTarget(false, 'expert', false), 'simple');
  assert.equal(simple.operatorCloseTarget(false, 'simple', true), 'simple');
  assert.equal(simple.operatorCloseTarget(false, null, true), 'simple');
});
