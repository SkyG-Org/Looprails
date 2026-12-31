// A test that changes what its load gave, the namespace and its globals,
// which fresh.test.ts must not see in the same process.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { globalsOf, load } from '../../../ts/load.ts';

const lr = load('common/escape');

test('a load can change its own namespace and globals', () => {
  Object.assign(lr.escape, { poisoned: true });
  globalsOf(lr).document = { poisoned: true };
  assert.equal((lr.escape as unknown as { poisoned: boolean }).poisoned, true);
});
