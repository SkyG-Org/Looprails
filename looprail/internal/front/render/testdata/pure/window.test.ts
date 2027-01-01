// A test that opens a window, which no pure test may.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadWindow } from '../../../ts/load.ts';

test('a window on the pure path', () => {
  assert.ok(loadWindow('<!doctype html><body></body>', 'common/dom'));
});
