// Tests of live-control-model.ts, run by TestPageModulesInNode with
// node --test: the run's controls with no page, no fetch and no timer.
// Each case gives the replies itself, and keeps the actions posted, so a
// wrong action, a second kill or a missing guard while one is sent shows.
// control.component.ts holds what only a page holds: where the controls
// sit, the modal, the real focus and the posts' bodies.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const M = load('expert/shell/live-control-model').controlModel;
type Action = looprail.controlModel.Action;
type Effects = looprail.controlModel.Effects;

// Session is the controls driven by a case: posted are the actions sent,
// modal the modal's moves and focus the focus's, oldest first.
function session() {
  let state = M.start();
  const posted: string[] = [];
  const modal: string[] = [];
  const focus: string[] = [];
  const act = (a: Action): Effects => {
    const { state: next, effects } = M.step(state, a);
    state = next;
    if (effects.post) posted.push(effects.post);
    if (effects.modal) modal.push(effects.modal);
    if (effects.focus) focus.push(effects.focus);
    return effects;
  };
  return { act, posted, modal, focus, state: () => state };
}

const offered = { controls: true, control_note: 'Kill asks the process to end the run.' };

test('Pause posts pause and Resume resume, one at a time, and the toggle waits for the reply', () => {
  const s = session();
  s.act({ type: 'toggle', paused: false });
  assert.deepEqual(s.posted, ['pause']);
  assert.equal(M.view(s.state(), offered, false).toggle.disabled, true);
  // A second click, on either control, while pause is sent posts nothing.
  s.act({ type: 'toggle', paused: false });
  s.act({ type: 'toggle', paused: true });
  s.act({ type: 'stop' });
  assert.deepEqual(s.posted, ['pause']);
  assert.deepEqual(s.modal, []);
  s.act({ type: 'reply', action: 'pause', status: 200 });
  assert.equal(M.view(s.state(), { ...offered, pause: 'paused' }, false).toggle.text, 'Resume');
  assert.equal(M.view(s.state(), { ...offered, pause: 'paused' }, false).toggle.disabled, false);
  s.act({ type: 'toggle', paused: true });
  s.act({ type: 'reply', action: 'resume', status: 200 });
  assert.deepEqual(s.posted, ['pause', 'resume']);
  const v = M.view(s.state(), offered, false);
  assert.equal(v.toggle.text, 'Pause');
  assert.equal(v.toggle.title, 'Let the running steps finish, and start no new one');
  assert.deepEqual(v.note, { text: offered.control_note, refused: false });
});

test('Stop… asks first: Keep running, Esc and the scrim post nothing, and the focus goes back to Stop…', () => {
  const s = session();
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(s.act({ type: 'stop' }), { post: null, modal: 'open', focus: 'keep' });
    // Stop… again while it asks opens nothing more.
    assert.deepEqual(s.act({ type: 'stop' }), { post: null, modal: null, focus: null });
    assert.deepEqual(s.act({ type: 'cancel' }), { post: null, modal: 'close', focus: 'kill' });
    // The modal's own close, heard after, changes nothing.
    assert.deepEqual(s.act({ type: 'cancel' }), { post: null, modal: null, focus: null });
  }
  assert.deepEqual(s.posted, []);
  assert.deepEqual(s.modal, ['open', 'close', 'open', 'close', 'open', 'close']);
  // Stop the run with no modal open is no kill.
  s.act({ type: 'confirm' });
  assert.deepEqual(s.posted, []);
});

test('Stop the run posts kill exactly once, keeps the focus on Stop…, marked busy, and Stop… takes no click until the reply', () => {
  const s = session();
  s.act({ type: 'stop' });
  assert.deepEqual(s.act({ type: 'confirm' }), { post: 'kill', modal: 'close', focus: 'kill' });
  // A double click on Stop the run, and the modal's close heard after it.
  s.act({ type: 'confirm' });
  s.act({ type: 'cancel' });
  assert.deepEqual(s.posted, ['kill']);
  const busy = M.view(s.state(), offered, false);
  assert.equal(busy.busy, true);
  assert.equal(busy.toggle.disabled, true);
  // Pending: Stop… opens nothing, and Pause posts nothing.
  assert.deepEqual(s.act({ type: 'stop' }), { post: null, modal: null, focus: null });
  s.act({ type: 'toggle', paused: false });
  assert.deepEqual(s.posted, ['kill']);
  assert.deepEqual(s.modal, ['open', 'close']);
  s.act({ type: 'reply', action: 'kill', status: 200 });
  assert.equal(M.view(s.state(), offered, false).busy, false);
  assert.deepEqual(s.focus, ['keep', 'kill']);
});

test("a refusal shows the server's reason, or says the run did not take the action, and the next action clears it", () => {
  const s = session();
  s.act({ type: 'toggle', paused: false });
  s.act({ type: 'reply', action: 'pause', status: 409, error: 'the run is already paused' });
  assert.deepEqual(M.view(s.state(), offered, false).note, { text: 'the run is already paused', refused: true });
  s.act({ type: 'stop' });
  s.act({ type: 'confirm' });
  assert.deepEqual(M.view(s.state(), offered, false).note, { text: offered.control_note, refused: false });
  s.act({ type: 'reply', action: 'kill', status: 500 });
  assert.deepEqual(M.view(s.state(), {}, false).note, { text: 'The run did not take the kill.', refused: true });
});

test('a stale reply, to no action or to another, changes nothing', () => {
  const s = session();
  s.act({ type: 'reply', action: 'pause', status: 409, error: 'late' });
  assert.deepEqual(s.state(), M.start());
  s.act({ type: 'toggle', paused: false });
  s.act({ type: 'reply', action: 'resume', status: 200 });
  assert.equal(s.state().sending, 'pause');
  s.act({ type: 'reply', action: 'pause', status: 200 });
  s.act({ type: 'reply', action: 'pause', status: 409, error: 'twice' });
  assert.deepEqual(s.state(), M.start());
});

test('the controls show while the run goes and the server offers them, and the modal closes quietly when they leave', () => {
  assert.equal(M.view(M.start(), {}, false).hidden, true);
  assert.equal(M.view(M.start(), offered, false).hidden, false);
  assert.equal(M.view(M.start(), offered, true).hidden, true, 'the run is over');
  const s = session();
  s.act({ type: 'stop' });
  assert.deepEqual(s.act({ type: 'shown', shown: true }), { post: null, modal: null, focus: null });
  assert.deepEqual(s.act({ type: 'shown', shown: false }), { post: null, modal: 'quiet', focus: null });
  s.act({ type: 'confirm' });
  assert.deepEqual(s.posted, [], 'the run ended while it asked');
  assert.deepEqual(s.act({ type: 'shown', shown: false }), { post: null, modal: null, focus: null });
});
