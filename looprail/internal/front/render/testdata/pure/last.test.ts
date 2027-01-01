// A test file whose last case fails.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';

test('the first case passes', () => {
  assert.equal(1, 1);
});

test('the last case fails', () => {
  assert.equal(1, 2, 'the last case fails');
});
