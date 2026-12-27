// Tests of common/authorize.ts: signIn, signInHarness, actingHarness and
// harnessActions mirroring protocol/events/authorize.go.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const auth = load('common/authorize').authorize;

test('signIn picks the active server or first not signed in', () => {
  const form = (...states: string[]): { servers: looprail.authorize.Server[] } => ({
    servers: states.map((state, i) => ({ name: 's' + i, url: 'https://s' + i + '.example.com', state })),
  });
  assert.equal(auth.signIn(form('signed-in', 'failed', 'pending')).index, 1);
  assert.equal(auth.signIn(form('signed-in', 'pending')).index, 1);
  assert.equal(auth.signIn(form('signed-in')).server, null);
  assert.equal(auth.signIn(null).total, 0);
});

test('signInHarness and actingHarness pick the active or unsettled harness', () => {
  const form = (...states: string[]): { harnesses: looprail.authorize.Harness[] } => ({
    harnesses: states.map((state, i) => ({ name: 'h' + i, state })),
  });
  assert.equal(auth.signInHarness(form('signed-in', 'choose', 'pending')).index, 1);
  assert.equal(auth.actingHarness(form('signed-in', 'skipped', 'pending'))?.name, 'h2');
  assert.equal(auth.actingHarness(form('signed-in', 'skipped')), null);
  assert.equal(auth.actingHarness(undefined), null);
});

test('harnessActions requires non-empty method for terminal input and follows protocol rules', () => {
  const methods: looprail.authorize.Method[] = [
    { id: '', name: 'Blank', type: 'terminal' },
    { id: 'browser', name: 'Browser', type: 'agent' },
    { id: 'login', name: 'Login', type: 'terminal' },
  ];
  assert.deepEqual(auth.harnessActions({ name: 'h', state: 'open', methods, method: '' }), ['retry', 'cancel']);
  assert.deepEqual(auth.harnessActions({ name: 'h', state: 'open', methods }), ['retry', 'cancel']);
  assert.deepEqual(auth.harnessActions({ name: 'h', state: 'open', methods, method: 'login', skippable: true }), [
    'input',
    'skip',
    'retry',
    'cancel',
  ]);
  assert.deepEqual(
    auth.harnessActions({ name: 'h', state: 'open', methods, method: 'browser', redirect: 'http://127.0.0.1:9/cb' }),
    ['paste', 'retry', 'cancel'],
  );
  assert.deepEqual(auth.harnessActions({ name: 'h', state: 'failed', methods }), ['method', 'retry', 'cancel']);
  assert.deepEqual(auth.harnessActions({ name: 'h', state: 'failed', methods: methods.slice(0, 1) }), [
    'retry',
    'cancel',
  ]);
});
