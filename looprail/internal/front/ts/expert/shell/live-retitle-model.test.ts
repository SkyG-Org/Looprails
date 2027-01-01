// Tests of live-retitle-model.ts, run by TestPageModulesInNode with
// node --test: the run's title field with no page, no fetch and no timer.
// Each case gives the replies itself and keeps the titles posted, so a
// refusal that closes the field, a title posted twice, a stale reply or a
// same title that posts shows. retitle.component.ts holds what only a page
// holds: where the pencil sits, the keys and clicks that open and close the
// field, its focus, the tab's text and the posts' bodies.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const M = load('expert/shell/live-retitle-model').retitleModel;
type Action = looprail.retitleModel.Action;
type Effects = looprail.retitleModel.Effects;

// session is the field driven by a case: posted are the titles sent and
// filled the values put in the field, oldest first.
function session() {
  let state = M.start();
  const posted: string[] = [];
  const filled: string[] = [];
  const act = (a: Action): Effects => {
    const { state: next, effects } = M.step(state, a);
    state = next;
    if (effects.post !== null) posted.push(effects.post);
    if (effects.fill !== null) filled.push(effects.fill);
    return effects;
  };
  return { act, posted, filled, state: () => state };
}

const offer = (title = '') => ({ type: 'open' as const, title, offered: true, gone: false });

test('the field opens with the run title only while the server offers it and looprail serves the page', () => {
  const s = session();
  s.act({ type: 'open', title: '', offered: false, gone: false });
  assert.equal(s.state().editing, false, 'it opened while the server offers no title');
  s.act({ type: 'open', title: 'x', offered: true, gone: true });
  assert.equal(s.state().editing, false, 'it opened once looprail left');
  assert.deepEqual(s.act(offer('Ship it')), { post: null, fill: 'Ship it' });
  assert.equal(s.state().editing, true);
  const v = M.view(s.state(), true, false, true);
  assert.deepEqual(v, {
    open: true,
    disabled: false,
    note: { text: '', hidden: true },
    pen: { hidden: true, disabled: false, title: M.SET },
    title: { hidden: true, editable: true, tip: M.CHANGE },
  });
  // Another header shows its title, not the field.
  assert.equal(M.view(s.state(), true, false, false).open, false);
  // Escape closes it and posts nothing.
  s.act({ type: 'cancel' });
  assert.equal(s.state().editing, false);
  assert.deepEqual(s.posted, []);
});

test('Enter posts the title trimmed, once, and the field closes when it is taken', () => {
  const s = session();
  s.act(offer());
  assert.deepEqual(s.act({ type: 'submit', value: '  Ship the title  ', title: '' }), { post: 'Ship the title', fill: null });
  assert.equal(M.view(s.state(), true, false, true).disabled, true, 'the field takes input while the title is sent');
  // A second Enter, and a click on the title, while it is sent do nothing.
  s.act({ type: 'submit', value: 'Ship the title', title: '' });
  s.act(offer());
  assert.deepEqual(s.posted, ['Ship the title']);
  assert.deepEqual(s.filled, ['']);
  s.act({ type: 'reply', title: 'Ship the title', status: 200 });
  assert.deepEqual(s.state(), { editing: false, sending: null, refused: '' }, 'the field stays open once the title was taken');
});

test('the title it shows now posts nothing and closes the field, and an empty one posts as empty', () => {
  const s = session();
  s.act(offer('Ship the title'));
  assert.deepEqual(s.act({ type: 'submit', value: ' Ship the title ', title: 'Ship the title' }), { post: null, fill: null });
  assert.equal(s.state().editing, false, 'the same title leaves the field open');
  assert.deepEqual(s.posted, [], 'the same title posted');
  s.act(offer('Ship the title'));
  s.act({ type: 'submit', value: '   ', title: 'Ship the title' });
  assert.deepEqual(s.posted, ['']);
  s.act({ type: 'reply', title: '', status: 200 });
  assert.equal(s.state().editing, false);
});

test('a refusal keeps the field open with its reason, or says the run did not take the title, until the next open or Enter', () => {
  const s = session();
  s.act(offer('Ship the title'));
  s.act({ type: 'submit', value: 'Another title', title: 'Ship the title' });
  s.act({ type: 'reply', title: 'Another title', status: 409, error: 'the run takes no title now' });
  assert.equal(s.state().editing, true, 'a refusal closed the field');
  let v = M.view(s.state(), true, false, true);
  assert.deepEqual(v.note, { text: 'the run takes no title now', hidden: false }, 'the refusal is not shown beside the field');
  assert.equal(v.disabled, false);
  assert.equal(M.view(s.state(), true, false, false).note.hidden, true, 'the refusal shows in a header whose field is shut');
  // Enter again clears the reason while the title is sent.
  s.act({ type: 'submit', value: 'Another title', title: 'Ship the title' });
  assert.equal(M.view(s.state(), true, false, true).note.text, '');
  s.act({ type: 'reply', title: 'Another title', status: 500 });
  assert.equal(M.view(s.state(), true, false, true).note.text, M.REFUSED);
  s.act({ type: 'cancel' });
  s.act(offer('Ship the title'));
  v = M.view(s.state(), true, false, true);
  assert.deepEqual(v.note, { text: '', hidden: true }, 'a reopened field says an old refusal');
  assert.deepEqual(s.posted, ['Another title', 'Another title']);
});

test('a reply to no title, or to another, is stale, and a reply that finds looprail gone closes the field', () => {
  const s = session();
  s.act({ type: 'reply', title: 'x', status: 409, error: 'stale' });
  assert.deepEqual(s.state(), M.start(), 'a reply with none sent was taken');
  s.act(offer());
  s.act({ type: 'submit', value: 'One', title: '' });
  s.act({ type: 'reply', title: 'Two', status: 409, error: 'stale' });
  assert.deepEqual(s.state(), { editing: true, sending: 'One', refused: '' }, 'a reply to another title was taken');
  s.act({ type: 'reply', title: 'One', status: 0, gone: true, error: 'looprail is gone' });
  assert.deepEqual(s.state(), { editing: false, sending: null, refused: '' });
});

test('the field closes once the server stops offering the title or looprail leaves, and the pencil then says why', () => {
  const s = session();
  s.act(offer());
  s.act({ type: 'shown', offered: true, gone: false });
  assert.equal(s.state().editing, true, 'a paint that changed nothing closed the field');
  s.act({ type: 'shown', offered: false, gone: false });
  assert.equal(s.state().editing, false);
  assert.deepEqual(M.view(s.state(), false, false, true), {
    open: false,
    disabled: false,
    note: { text: '', hidden: true },
    pen: { hidden: true, disabled: false, title: M.SET },
    title: { hidden: false, editable: false, tip: null },
  });
  s.act(offer());
  s.act({ type: 'shown', offered: true, gone: true });
  assert.equal(s.state().editing, false);
  assert.deepEqual(M.view(s.state(), true, true, true), {
    open: false,
    disabled: false,
    note: { text: '', hidden: true },
    pen: { hidden: false, disabled: true, title: M.GONE },
    title: { hidden: false, editable: false, tip: M.GONE },
  });
});
