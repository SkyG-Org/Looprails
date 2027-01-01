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

type SignalAction = looprail.signalModel.Action;
type SignalPost = looprail.signalModel.Post;

// session is the modal driven by a case: posted are the signals sent and
// modal the modal's moves, oldest first.
function session() {
  let state = S.start();
  const posted: SignalPost[] = [];
  const modal: string[] = [];
  const act = (a: SignalAction) => {
    const { state: next, effects } = S.step(state, a);
    state = next;
    if (effects.post) posted.push(effects.post);
    if (effects.modal) modal.push(effects.modal);
    return effects;
  };
  return { act, posted, modal, state: () => state };
}

test('Fail… posts its step, the failure and the message trimmed, once, and the modal says what the run said', () => {
  const s = session();
  assert.deepEqual(s.act({ type: 'ask', place: 'loop/go', fail: true }), { modal: 'open', post: null, busy: null, focus: 'input' });
  assert.deepEqual(S.view(s.state()), { ...S.ask('loop/go', true), field: true, send: true, said: null, no: 'Keep waiting' });
  assert.deepEqual(s.act({ type: 'send', text: ' not today ' }).busy, true);
  // A second press, or Enter, while it is on its way posts nothing.
  s.act({ type: 'send', text: 'again' });
  assert.deepEqual(s.posted, [{ place: 'loop/go', fail: true, message: 'not today', token: 1 }]);
  assert.deepEqual(s.act({ type: 'reply', token: 1, status: 409, body: { error: 'no such signal' } }), { modal: null, post: null, busy: false, focus: 'no' });
  const v = S.view(s.state());
  assert.deepEqual([v.said, v.field, v.send, v.no], [{ words: 'no such signal', refused: true }, false, false, 'Close']);
  // Once the run answered, the modal sends nothing more: it says Close.
  s.act({ type: 'send', text: 'not today' });
  assert.equal(s.posted.length, 1, 'a press after the reply posts again');
  s.act({ type: 'close' });
  assert.deepEqual(s.modal, ['open', 'close']);
});

test('Release… posts no message, and a reply to a signal the modal no longer waits for is stale', () => {
  const s = session();
  s.act({ type: 'ask', place: 'go', fail: false });
  s.act({ type: 'send', text: 'typed before a release' });
  assert.deepEqual(s.posted, [{ place: 'go', fail: false, message: '', token: 1 }]);
  // Esc while it is on its way, then Fail… on another step.
  assert.equal(s.act({ type: 'close' }).busy, false);
  s.act({ type: 'ask', place: 'ci', fail: true });
  s.act({ type: 'send', text: 'flaky' });
  assert.deepEqual(s.posted[1], { place: 'ci', fail: true, message: 'flaky', token: 2 });
  // The reply to the release comes while the failure of ci is on its way.
  assert.deepEqual(s.act({ type: 'reply', token: 1, status: 200, body: { said: 'step go took the release' } }), { modal: null, post: null, busy: null, focus: null });
  assert.deepEqual(S.view(s.state()).said, null, 'the stale reply spoke in the modal of ci');
  s.act({ type: 'reply', token: 2, status: 200, body: { said: 'step ci took the failure' } });
  assert.deepEqual(S.view(s.state()).said, { words: 'step ci took the failure', refused: false });
  // A press on another step's button while the modal is open asks nothing.
  s.act({ type: 'ask', place: 'go', fail: false });
  assert.equal(s.state().place, 'ci');
  assert.deepEqual(s.modal, ['open', 'close', 'open']);
});
