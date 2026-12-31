// A test file whose load names a script no page builds.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../../ts/load.ts';

const lr = load('common/escape', 'common/no-such-script');

test('never runs', () => {
  assert.ok(lr);
});
