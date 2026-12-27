// Tests of mcpapp/model.ts: pure JSON-RPC payload parsing, input coercion,
// draft state preservation and sign-in harness helpers.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { authorize, mcpapp } = load(
  'common/escape',
  'common/values',
  'common/json',
  'common/authorize',
  'mcpapp/model',
);

test('dataOf returns the last text block that parses as a JSON object', () => {
  assert.equal(mcpapp.dataOf(null), null);
  assert.equal(mcpapp.dataOf({}), null);
  assert.equal(mcpapp.dataOf({ content: [{ text: 'plain text' }, { text: '42' }, { text: '[1,2]' }] }), null);
  assert.deepEqual(
    mcpapp.dataOf({
      content: [
        { text: '{"first":true}' },
        { text: 'summary line' },
        { text: '{"run_id":"r-1","state":"running"}' },
        { text: 'not json' },
      ],
    }),
    { run_id: 'r-1', state: 'running' },
  );
});

test('runOf unwraps a single-run status payload and passes through others', () => {
  assert.equal(mcpapp.runOf(null), null);
  assert.equal(mcpapp.runOf('nope'), null);
  assert.deepEqual(mcpapp.runOf({ runs: [{ run_id: 'r-1', state: 'running' }] }), {
    run_id: 'r-1',
    state: 'running',
  });
  const multi = { runs: [{ run_id: 'r-1' }, { run_id: 'r-2' }] };
  assert.deepEqual(mcpapp.runOf(multi), multi);
  const direct = { run_id: 'r-2', state: 'passed' };
  assert.deepEqual(mcpapp.runOf(direct), direct);
});

test('fieldValue coerces ints and floats and omits blank or invalid numbers', () => {
  assert.equal(mcpapp.fieldValue({ type: 'string' }, ''), '');
  assert.equal(mcpapp.fieldValue({ type: 'string' }, 'hello'), 'hello');
  assert.equal(mcpapp.fieldValue({ type: 'int' }, ''), undefined);
  assert.equal(mcpapp.fieldValue({ type: 'int' }, '   '), undefined);
  assert.equal(mcpapp.fieldValue({ type: 'int' }, 'abc'), undefined);
  assert.equal(mcpapp.fieldValue({ type: 'int' }, '42'), 42);
  assert.equal(mcpapp.fieldValue({ type: 'int' }, '-7'), -7);
  assert.equal(mcpapp.fieldValue({ type: 'float' }, ''), undefined);
  assert.equal(mcpapp.fieldValue({ type: 'float' }, 'nope'), undefined);
  assert.equal(mcpapp.fieldValue({ type: 'float' }, '3.25'), 3.25);
});

test('draft state preserves raw text and drops undefined values on clear', () => {
  const store = mcpapp.createDraftStore();
  const d1 = mcpapp.draftOf(store, 'start a.toml');
  assert.equal(mcpapp.hasDraftRaw(d1, 'count'), false);

  mcpapp.setDraftField(d1, 'count', '12', mcpapp.fieldValue({ type: 'int' }, '12'));
  assert.equal(mcpapp.hasDraftRaw(d1, 'count'), true);
  assert.equal(d1.raw.count, '12');
  assert.equal(d1.values.count, 12);

  // Clearing a numeric field keeps raw as "" and deletes values.count.
  mcpapp.setDraftField(d1, 'count', '', mcpapp.fieldValue({ type: 'int' }, ''));
  assert.equal(d1.raw.count, '');
  assert.equal('count' in d1.values, false);

  // Re-reading the same key returns the same preserved draft object.
  assert.equal(mcpapp.draftOf(store, 'start a.toml'), d1);

  // pickedOf initializes multi_choice selections once and keeps subsequent edits.
  const opts = [
    { id: 'a', selected: true },
    { id: 'b', selected: false },
    { id: 'c', selected: true },
  ];
  const picked = mcpapp.pickedOf(d1, opts);
  assert.deepEqual<Record<string, boolean>>(picked, { a: true, c: true });
  picked.a = false;
  picked.b = true;
  assert.deepEqual<Record<string, boolean>>(mcpapp.pickedOf(d1, opts), { a: false, b: true, c: true });
});

test('authorize helpers and harnessActionLabel follow sign-in rules', () => {
  const auth: looprail.authorize.Form = {
    harnesses: [
      { name: 'done', state: 'signed-in' },
      {
        name: 'codex',
        state: 'open',
        redirect: 'http://localhost:9000/cb',
        method: 'term',
        methods: [
          { id: 'browser', name: 'Browser', type: 'browser' },
          { id: 'term', name: 'Terminal', type: 'terminal' },
        ],
        skippable: true,
      },
    ],
  };
  const h = authorize.actingHarness(auth);
  assert.ok(h);
  assert.equal(h.name, 'codex');
  assert.deepEqual(authorize.harnessActions(h), ['paste', 'input', 'skip', 'retry', 'cancel']);
  assert.equal(mcpapp.harnessActionLabel('retry', h), 'Start again');
  assert.equal(mcpapp.harnessActionLabel('retry', { name: 'codex', state: 'failed' }), 'Try again');
  assert.equal(mcpapp.harnessActionLabel('paste'), 'Send the address');
  assert.equal(mcpapp.harnessActionLabel('skip'), 'Skip it');

  assert.deepEqual(
    authorize.harnessActions({
      name: 'claude',
      state: 'failed',
      methods: [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ],
    }),
    ['method', 'retry', 'cancel'],
  );
  // An open harness with an empty method does not offer terminal input.
  assert.deepEqual(
    authorize.harnessActions({
      name: 'claude',
      state: 'open',
      method: '',
      methods: [{ id: '', name: 'Blank', type: 'terminal' }],
    }),
    ['retry', 'cancel'],
  );
});

test('eventID prefers seq, then id, then compact JSON', () => {
  assert.equal(mcpapp.eventID({ seq: 0, id: 'x' }), 'seq:0');
  assert.equal(mcpapp.eventID({ id: 'ev-1' }), 'id:ev-1');
  assert.equal(mcpapp.eventID({ b: 2, a: 1 }), 'v:{"a":1,"b":2}');
});
