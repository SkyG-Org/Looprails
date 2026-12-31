// A test that leaves a global on the process's globalThis, which the
// pure batch's other files share.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';

test('a test puts a global on the process', () => {
  Object.assign(globalThis, { looprailLeft: true });
  assert.ok(true);
});
