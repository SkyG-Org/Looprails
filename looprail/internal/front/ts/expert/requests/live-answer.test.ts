// Tests of live-answer.ts that need no page: which server or harness of a
// sign-in form the page shows, and what a person may do with a harness.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const lr = load('common/escape', 'common/kit', 'common/authorize', 'expert/requests/live-answer');
const req = lr.answer;

test('signIn shows the server a person acts on, else the next not signed in, of all the servers', () => {
  const form = (...states: string[]): LooprailAuthorize => ({
    id: 'authorize-1',
    redirect: 'http://127.0.0.1:33418/callback',
    servers: states.map((state, i) => ({ name: 's' + i, url: 'https://s' + i + '.example.com/mcp', state })),
  });
  assert.equal(req.signIn(form('signed-in', 'failed', 'pending')).index, 1);
  assert.equal(req.signIn(form('signed-in', 'failed', 'pending')).total, 3);
  assert.equal(req.signIn(form('signed-in', 'pending', 'pending')).index, 1);
  assert.equal(req.signIn(form('pending', 'waiting')).index, 1);
  const done = req.signIn(form('signed-in'));
  assert.equal(done.server, null);
  assert.equal(done.index, -1);
  assert.equal(req.signIn(undefined).total, 0);
});

test('signInHarness shows the harness a person acts on, else the next not settled', () => {
  const form = (...states: string[]): LooprailAuthorize => ({
    id: 'authorize-harness-1',
    redirect: '',
    servers: [],
    harnesses: states.map((state, i) => ({ name: 'h' + i, command: ['h' + i], state })),
  });
  assert.equal(req.signInHarness(form('signed-in', 'choose', 'pending')).index, 1);
  assert.equal(req.signInHarness(form('signed-in', 'skipped', 'pending')).index, 2);
  assert.equal(req.signInHarness(form('pending', 'waiting')).index, 1);
  assert.equal(req.signInHarness(form('pending', 'open')).total, 2);
  const done = req.signInHarness(form('signed-in', 'skipped'));
  assert.equal(done.harness, null);
  assert.equal(done.index, -1);
  assert.equal(req.signInHarness(undefined).total, 0);
});

test('harnessActions offers what HarnessActions does in protocol/events', () => {
  const methods: LooprailAuthorizeMethod[] = [
    { id: 'browser', name: 'Browser', type: 'agent' },
    { id: 'login', name: 'Login', type: 'terminal', args: ['login'] },
  ];
  assert.deepEqual(req.harnessActions({ name: 'h', command: ['h'], state: 'choose', methods }), ['method', 'retry', 'cancel']);
  assert.deepEqual(req.harnessActions({ name: 'h', command: ['h'], state: 'failed', methods }), ['method', 'retry', 'cancel']);
  assert.deepEqual(req.harnessActions({ name: 'h', command: ['h'], state: 'failed', methods: methods.slice(0, 1) }), ['retry', 'cancel']);
  assert.deepEqual(req.harnessActions({ name: 'h', command: ['h'], state: 'open', methods, method: 'browser', redirect: 'http://127.0.0.1:9/cb' }), ['paste', 'retry', 'cancel']);
  assert.deepEqual(req.harnessActions({ name: 'h', command: ['h'], state: 'open', methods, method: 'login', skippable: true }), ['input', 'skip', 'retry', 'cancel']);
  assert.deepEqual(req.harnessActions({ name: 'h', command: ['h'], state: 'pending', skippable: true }), ['skip', 'retry', 'cancel']);
});
