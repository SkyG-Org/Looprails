// A test that finds its load as the scripts made it, and the fixture it
// shares as the file holds it, whatever poison.test.ts did before or after.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, globalsOf, load } from '../../../ts/load.ts';

const lr = load('common/escape');

test('a load sees nothing another load changed', () => {
  assert.equal('poisoned' in lr.escape, false);
  assert.equal(globalsOf(lr).document, undefined);
  assert.equal(typeof lr.escape.esc, 'function');
});

test('a fixture the files share is as its file holds it', () => {
  assert.deepEqual(fixture<{ n: number; list: number[] }>(new URL('./cases.json', import.meta.url)), { n: 1, list: [1] });
});
