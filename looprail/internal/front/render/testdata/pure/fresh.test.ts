// A test that finds its load as the scripts made it, whatever
// poison.test.ts did to its own before or after it.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { globalsOf, load } from '../../../ts/load.ts';

const lr = load('common/escape');

test('a load sees nothing another load changed', () => {
  assert.equal('poisoned' in lr.escape, false);
  assert.equal(globalsOf(lr).document, undefined);
  assert.equal(typeof lr.escape.esc, 'function');
});
