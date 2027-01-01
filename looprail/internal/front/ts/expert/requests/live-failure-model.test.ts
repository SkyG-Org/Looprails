// Tests of live-failure-model.ts, which needs no page: which request is a
// failure, the words, keys and order of its choices, the tabs of What went
// wrong and the output's marked lines, which failure shows next, and what
// each answer posts.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const F = load('expert/requests/live-requests-model', 'expert/requests/live-failure-model').failureModel;

const failed = (id: string, extra: Partial<LooprailRequestView> = {}): LooprailRequestView => ({
  id,
  kind: 'question',
  step: 'review',
  path: 'review',
  ask: 'Step review failed: an old wording.',
  choices: ['retry', 'skip', 'fix', 'stop', 'feedback', 'ask'],
  failure: { error: 'exit 1: the tests failed' },
  ...extra,
});
const advised = (choice: string, fix?: number): LooprailRequestView =>
  failed('f', {
    failure: {
      error: 'exit 1',
      operator: {
        verdict: 'fixable',
        what_happened: 'a test broke',
        recommended: { choice },
        ...(fix ? { fix: { number: fix, kind: 'commands', description: 'reset the cache' } } : {}),
      },
    },
  });

test('a failure is a question that carries its failure, about no operator matter', () => {
  assert.ok(F.isFailure(failed('f')));
  assert.ok(!F.isFailure(failed('f', { failure: undefined })));
  assert.ok(!F.isFailure(failed('f', { about: 'operator_queue' })));
  assert.ok(!F.isFailure({ id: 'c', kind: 'checkpoint', failure: { error: 'x' } }));
  assert.equal(F.errorOf(failed('f')), 'exit 1: the tests failed');
  assert.equal(F.errorOf(failed('f', { failure: {} })), 'Step review failed: an old wording.', 'no error falls back to the ask');
  assert.equal(F.errorOf(failed('f', { failure: {}, ask: undefined })), '');
});

test('each choice says what it does, without its ellipsis as a label, and has its key', () => {
  const r = failed('f', { item: 2 });
  assert.deepEqual(
    ['retry', 'skip', 'fix', 'stop', 'feedback', 'ask', 'continue', 'wait'].map((c) => F.words(c, r)),
    ['Retry review[2]', 'Skip', 'Run fix-1', 'Stop the run', 'Feedback…', 'Ask the agent…', 'Continue', 'Wait'],
  );
  assert.equal(F.label('feedback', r), 'Feedback');
  assert.equal(F.words('fix', advised('fix', 3)), 'Run fix-3');
  assert.deepEqual(
    F.choicesOf(r).map(F.keyOf),
    ['r', 's', 'f', '', 'b', 'a'],
  );
  assert.equal(F.keyOf({ c: 'stop', how: 'say' }), '');
});

test('the usable choices are offered, the one the operator recommends first, else Continue and Stop the run', () => {
  assert.deepEqual(F.choicesOf(failed('f', { choices: ['', 'retry', 'skip'] })), [
    { c: 'retry', how: 'action' },
    { c: 'skip', how: 'action' },
  ]);
  assert.deepEqual(F.choicesOf(failed('f', { choices: [] })), [
    { c: 'continue', how: 'say' },
    { c: 'stop', how: 'say' },
  ]);
  assert.equal(F.recommended(failed('f')), '');
  assert.equal(F.recommended(advised('skip')), 'skip');
  assert.deepEqual(
    F.ordered(advised('fix', 2)).map((x) => x.c),
    ['fix', 'retry', 'skip', 'stop', 'feedback', 'ask'],
  );
  assert.deepEqual(
    F.ordered(advised('nope')).map((x) => x.c),
    ['retry', 'skip', 'fix', 'stop', 'feedback', 'ask'],
    'a recommendation it does not offer moves nothing',
  );
});

test('What went wrong has a tab for each part the failure carries, the one picked shown', () => {
  const r = failed('f', { failure: { error: 'x', output: 'ok\nFAIL: TestLogin\n', session_error: 'disconnected', reply: 'I tried.', summary: 'It broke.' } });
  const all = F.evidence(r);
  assert.deepEqual(
    all.map((e) => [e.k, e.t, e.n]),
    [
      ['output', 'Output', 2],
      ['session', 'Session error', undefined],
      ['reply', "Agent's last reply", undefined],
      ['summary', 'Explanation', undefined],
    ],
  );
  assert.equal(F.tab(all, 'summary')?.body, 'It broke.');
  assert.equal(F.tab(all, 'gone')?.k, 'output', 'a tab it no longer has falls back to the first');
  assert.equal(F.tab([], undefined), null);
  assert.deepEqual(F.evidence(failed('f', { failure: { error: 'x', output: '' } })), []);
});

test("the output's lines are numbered and those that tell of the failure marked", () => {
  assert.deepEqual(F.lines('ok  pkg/a\n--- FAIL: TestLogin (0.01s)\nexit status 2\nexit status 0\npanic: nil map\n\n'), [
    { n: 1, text: 'ok  pkg/a', hot: false },
    { n: 2, text: '--- FAIL: TestLogin (0.01s)', hot: true },
    { n: 3, text: 'exit status 2', hot: true },
    { n: 4, text: 'exit status 0', hot: false },
    { n: 5, text: 'panic: nil map', hot: true },
    { n: 6, text: '', hot: false },
  ]);
});

test('once the failure shown closed, the next is one answered here and not sent, else one marked elsewhere', () => {
  const a = failed('a');
  const b = failed('b', { elsewhere: true });
  const c = failed('c');
  assert.equal(F.next([a, b, c], new Set())?.id, 'a');
  assert.equal(F.next([a, b, c], new Set(['a']))?.id, 'c');
  assert.equal(F.next([a, b, c], new Set(['a', 'c'])), null, 'one marked elsewhere waits while others are answered here');
  assert.equal(F.next([b], new Set())?.id, 'b');
  assert.equal(F.next([], new Set()), null);
});

test('each answer posts its body, and the toast says what was sent', () => {
  const r = failed('f');
  assert.deepEqual(F.act('retry', r), { body: { action: 'retry' }, what: 'Retry review' });
  assert.deepEqual(F.act('fix', r, { orig: 'make reset', value: 'make reset' }), { body: { action: 'fix' }, what: 'Run fix-1' }, 'an unedited fix');
  assert.deepEqual(F.act('fix', r, { orig: 'make reset', value: '   ' }), { body: { action: 'fix' }, what: 'Run fix-1' }, 'an emptied fix');
  assert.deepEqual(F.act('fix', r, { orig: 'make reset', value: 'make reset -v' }), { body: { action: 'fix', text: 'make reset -v' }, what: 'Run fix-1, with your edit' });
  assert.deepEqual(F.act('skip', r, { orig: 'a', value: 'b' }), { body: { action: 'skip' }, what: 'Skip' }, 'only a fix takes the edit');
  assert.deepEqual(F.say('continue', r), { body: { text: 'continue' }, what: 'Continue' });
  assert.deepEqual(F.say('stop', r), { body: { text: 'stop' }, what: 'Stop the run' });
  assert.deepEqual(F.compose('feedback', ' Fix the flaky test first. '), { body: { action: 'feedback', text: ' Fix the flaky test first. ' }, what: 'Feedback' });
  assert.deepEqual(F.compose('ask', 'Why?'), { body: { action: 'ask', text: 'Why?' }, what: 'Ask the agent' });
  assert.deepEqual(F.compose('feedback', ' \n '), { error: 'Write something first: the agent gets exactly this text.' });
});

type FailureAction = looprail.failureModel.Action;
type FailurePost = looprail.failureModel.Post;
type FailureEffects = looprail.failureModel.Effects;

// desk is the failure modal's desk driven by a case: posted are the
// answers sent and toasts what each toast said, oldest first.
function desk() {
  let d = F.desk();
  const posted: FailurePost[] = [];
  const toasts: string[] = [];
  const act = (a: FailureAction): FailureEffects => {
    const { state, effects } = F.step(d, a);
    d = state;
    if (effects.post) posted.push(effects.post);
    if (effects.toast) toasts.push(effects.toast);
    return effects;
  };
  return { act, posted, toasts, d: () => d };
}

test('Feedback keeps its box and its text across a refusal, a retry posts the text again, and the run taking it forgets both', () => {
  const s = desk();
  const r = failed('f1', { choices: ['retry', 'feedback', 'skip'] });
  s.act({ type: 'compose', id: 'f1', mode: 'feedback' });
  s.act({ type: 'typed', id: 'f1', text: 'use the cache' });
  assert.deepEqual(s.act({ type: 'send', r, mode: 'feedback', text: '  ' }), { post: null, changed: false, say: 'Write something first: the agent gets exactly this text.', toast: null, moveOn: false, focus: 'text' });
  s.act({ type: 'send', r, mode: 'feedback', text: 'use the cache' });
  assert.ok(F.sending(s.d(), 'f1'));
  // Retry, Skip or Send again while it is on its way posts nothing.
  s.act({ type: 'choose', r, c: 'retry' });
  s.act({ type: 'send', r, mode: 'feedback', text: 'use the cache' });
  assert.deepEqual(s.posted, [{ id: 'f1', token: 1, body: { action: 'feedback', text: 'use the cache' } }]);
  assert.deepEqual(s.act({ type: 'reply', id: 'f1', token: 1, status: 409, error: 'the step moved on' }), { post: null, changed: true, say: 'the step moved on', toast: null, moveOn: false, focus: 'first' });
  assert.ok(!F.sending(s.d(), 'f1'));
  assert.deepEqual([s.d().composer.f1, s.d().drafts.f1], ['feedback', 'use the cache'], 'the refusal lost the box or its text');
  s.act({ type: 'send', r, mode: 'feedback', text: s.d().drafts.f1 });
  assert.deepEqual(s.act({ type: 'reply', id: 'f1', token: 2, status: 200 }), { post: null, changed: false, say: null, toast: 'Sent: Feedback.', moveOn: true, focus: null });
  assert.deepEqual([s.d().composer.f1, s.d().drafts.f1], [undefined, undefined]);
  assert.ok(F.sending(s.d(), 'f1'), 'a failure the run took stays sent until it closes');
  s.act({ type: 'reply', id: 'f1', token: 2, status: 200 });
  assert.deepEqual(s.toasts, ['Sent: Feedback.'], 'the same reply twice toasted twice');
  assert.deepEqual(s.act({ type: 'left', open: [] }).changed, true);
  assert.ok(!F.sending(s.d(), 'f1'));
});

test("an edited fix goes with Run fix, Undo puts it back, and a failure answered elsewhere posts nothing", () => {
  const s = desk();
  const r = advised('fix', 2);
  s.act({ type: 'fixed', id: r.id, fix: { orig: 'a', value: 'b' } });
  assert.deepEqual(s.d().fixes[r.id], { orig: 'a', value: 'b' });
  s.act({ type: 'undo', id: r.id });
  assert.equal(s.d().fixes[r.id], undefined);
  s.act({ type: 'choose', r: { ...r, elsewhere: true }, c: 'fix', fix: { orig: 'a', value: 'b' } });
  assert.deepEqual(s.posted, []);
  s.act({ type: 'choose', r, c: 'fix', fix: { orig: 'a', value: 'b' } });
  assert.deepEqual(s.posted, [{ id: r.id, token: 1, body: { action: 'fix', text: 'b' } }]);
  s.act({ type: 'reply', id: r.id, token: 1, status: 200 });
  assert.deepEqual(s.toasts, ['Sent: Run fix-2, with your edit.']);
});

test('a failure that closes before its reply is done at once: its late reply only toasts, and a stale one changes nothing', () => {
  const s = desk();
  const one = failed('f1');
  const two = failed('f2', { choices: ['retry', 'skip'] });
  s.act({ type: 'say', r: one, c: 'continue' });
  s.act({ type: 'choose', r: two, c: 'skip' });
  assert.deepEqual(
    s.posted.map((p) => [p.id, p.token, p.body]),
    [
      ['f1', 1, { text: 'continue' }],
      ['f2', 2, { action: 'skip' }],
    ],
  );
  s.act({ type: 'left', open: ['f2'] });
  assert.ok(!F.sending(s.d(), 'f1'));
  assert.deepEqual(F.next([one, two], new Set(Object.keys(s.d().sent).filter((id) => F.sending(s.d(), id)))), one, 'the next failure to show');
  const none = { post: null, changed: false, say: null, toast: null, moveOn: false, focus: null };
  assert.deepEqual(s.act({ type: 'reply', id: 'f2', token: 1, status: 200 }), none, 'a reply with the token of another answer');
  assert.deepEqual(s.act({ type: 'reply', id: 'f1', token: 1, status: 200 }), { ...none, toast: 'Sent: Continue.' });
  assert.deepEqual(s.act({ type: 'reply', id: 'f2', token: 2, status: 500, error: 'no' }).say, 'no');
  s.act({ type: 'left', open: [] });
  assert.deepEqual(s.act({ type: 'reply', id: 'f2', token: 2, status: 200 }), none, 'a reply after the refusal');
});
