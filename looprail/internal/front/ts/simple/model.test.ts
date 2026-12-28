// Tests of simple/model.ts: the pin and the view stream of an address,
// what the page announces of the requests, Show log's words, a running
// clock's time and words, and the stall rows a person keeps waiting on.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { simple } = load('simple/model');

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
