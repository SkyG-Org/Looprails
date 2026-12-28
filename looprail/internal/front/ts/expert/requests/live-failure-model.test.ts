// Tests of live-failure-model.ts, which needs no page: which request is a
// failure, the words, keys and order of its choices, the tabs of What went
// wrong and the output's marked lines, which failure shows next, and what
// each answer posts.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const F = load('expert/requests/live-failure-model').failureModel;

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
