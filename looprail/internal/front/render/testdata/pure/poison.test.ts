// A test that changes what its load gave, the namespace and its globals,
// which fresh.test.ts must not see in the same process, and tries to
// change a fixture the two share, which is frozen.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, globalsOf, load } from '../../../ts/load.ts';

const lr = load('common/escape');

test('a load can change its own namespace and globals', () => {
  Object.assign(lr.escape, { poisoned: true });
  globalsOf(lr).document = { poisoned: true };
  assert.equal((lr.escape as unknown as { poisoned: boolean }).poisoned, true);
});

test('a fixture the files share cannot be changed', () => {
  const cases = fixture<{ n: number; list: number[] }>(new URL('./cases.json', import.meta.url));
  assert.throws(() => {
    cases.n = 2;
  }, TypeError);
  assert.throws(() => cases.list.push(2), TypeError);
});
