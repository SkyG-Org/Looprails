// Tests of live-signal-model.ts, which needs no page: what Release… and
// Fail… ask, the message a signal carries, and what the modal says became
// of it.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const S = load('expert/requests/live-signal-model').signalModel;

test('Release and Fail ask in their own words', () => {
  assert.deepEqual(S.ask('go', false), {
    title: 'Release step go?',
    words: 'The step passes, as if its condition held, and the run goes on.',
    yes: 'Release the step',
  });
  assert.deepEqual(S.ask('loop/go', true), {
    title: 'Fail step loop/go?',
    words: 'The step fails, as if its condition failed, and the run goes on as a failure says.',
    yes: 'Fail the step',
  });
});

test('only a failure carries a message, trimmed', () => {
  assert.equal(S.message(true, '  not today \n'), 'not today');
  assert.equal(S.message(true, '   '), '');
  assert.equal(S.message(false, 'kept out'), '', 'a release carries none');
});

test("the modal says the run's words of the signal, its error, or its own", () => {
  assert.deepEqual(S.said(200, { said: 'step go took the release' }), { words: 'step go took the release', refused: false });
  assert.deepEqual(S.said(409, { said: 'the run refused it: it does not take it now', error: 'it does not take it now' }), {
    words: 'the run refused it: it does not take it now',
    refused: true,
  });
  assert.deepEqual(S.said(409, { error: 'no such signal' }), { words: 'no such signal', refused: true });
  assert.deepEqual(S.said(200, {}), { words: 'The run took the signal.', refused: false });
  assert.deepEqual(S.said(0, null), { words: 'The run did not take the signal.', refused: true }, 'no server');
});
