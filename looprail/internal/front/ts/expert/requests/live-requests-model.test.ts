// Tests of live-requests-model.ts, which needs no page: which request is a
// failure, what each row and the failure bar say, the tab's title, which
// open request comes next, which a path names, and what each button posts.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const M = load('common/authorize', 'expert/requests/live-requests-model').requestsModel;

const q = (id: string, extra: Partial<LooprailRequestView> = {}): LooprailRequestView => ({ id, kind: 'question', step: 'review', path: 'review', ask: 'Ship it?', ...extra });
const failed = (id: string, extra: Partial<LooprailRequestView> = {}): LooprailRequestView => q(id, { failure: { error: 'it broke' }, ...extra });

test('a failure is a question that carries its failure, about no operator matter', () => {
  assert.ok(M.isFailure(failed('f1')));
  assert.ok(!M.isFailure(q('q1')), 'a question with no failure');
  assert.ok(!M.isFailure(failed('f2', { about: 'operator_queue' })), "the operator's question");
  assert.ok(!M.isFailure({ id: 'c', kind: 'checkpoint', failure: { error: 'x' } }), 'a checkpoint');
  assert.ok(M.isOperatorQueue(q('o', { about: 'operator_queue' })));
  assert.ok(M.isOperatorCommand(q('o', { about: 'operator_command' })));
  assert.ok(!M.isOperatorCommand({ id: 'o', kind: 'confirm', about: 'operator_command' }), 'only a question');
  assert.ok(M.isMigrate({ id: 'm', kind: 'migrate' }));
  assert.ok(M.answerable(q('q')));
  assert.ok(!M.answerable(q('q', { elsewhere: true })));
  assert.equal(M.queueKey('q1'), 'request:q1');
  assert.equal(M.failureKey('q1'), 'failure:q1');
});

test("a question's choices are its words, and its row its first line", () => {
  assert.deepEqual(M.choicesOf(q('q', { choices: ['retry', '', 'skip'] })), ['retry', 'skip']);
  assert.deepEqual(M.choicesOf(q('q')), []);
  assert.equal(M.capital('retry'), 'Retry');
  assert.equal(M.choiceWords('finish'), 'Finish the turns');
  assert.equal(M.choiceWords('close'), 'Close the run');
  assert.equal(M.choiceWords('wait'), 'Wait');
  assert.equal(M.firstLine('\n  \n  first line \nsecond'), 'first line');
  assert.equal(M.firstLine(undefined), '');
});

test('the failure bar says how many steps failed, and where they are answered', () => {
  assert.equal(M.lead([failed('a')]), 'A step failed and the run waits for you');
  assert.equal(M.lead([failed('a'), failed('b')]), '2 steps failed and the run waits for you');
  assert.equal(M.lead([failed('a', { elsewhere: true })]), 'A step failed: it is answered where the run was started');
  assert.equal(M.lead([failed('a', { elsewhere: true }), failed('b', { elsewhere: true })]), '2 steps failed: they are answered where the run was started');
  assert.equal(M.lead([failed('a', { elsewhere: true }), failed('b')]), '2 steps failed and the run waits for you', 'one answered here');
});

test("the tab's title starts with the failures open, once", () => {
  assert.equal(M.titled('ship · looprail', 2), '(2) failed · ship · looprail');
  assert.equal(M.titled('(2) failed · ship · looprail', 1), '(1) failed · ship · looprail');
  assert.equal(M.titled('(3) failed · ship', 0), 'ship');
  assert.equal(M.titled('ship', 0), 'ship');
});

test('a row says who asks, and one line of what', () => {
  const plain = (a: ReturnType<typeof M.asks>) => ({ who: a.who.map((w) => (typeof w === 'string' ? w : '<' + w.code + '>')).join(''), ask: a.ask });
  assert.deepEqual(plain(M.asks(q('q', { prompt: 'Which?' }))), { who: '<review> asks', ask: 'Which?' });
  assert.deepEqual(plain(M.asks(q('q', { item: 2 }))), { who: '<review[2]> asks', ask: 'Ship it?' });
  assert.deepEqual(plain(M.asks(q('q', { about: 'operator_queue', ask: 'Two turns left' }))), { who: 'The operator asks', ask: 'Two turns left' });
  assert.deepEqual(plain(M.asks(q('q', { about: 'operator_command', command: { run: 'make test', cwd: '/w' } }))), { who: 'The operator asks you to run', ask: 'make test' });
  assert.deepEqual(plain(M.asks({ id: 'c', kind: 'confirm', confirm: { file: 'ship.toml', inputs: [], agents: [], limits: [], kinds: [] } })), { who: 'The run waits for you to start it', ask: 'ship.toml' });
  assert.equal(plain(M.asks({ id: 'c', kind: 'confirm', elsewhere: true })).who, 'The run waits to be started');
  assert.deepEqual(plain(M.asks({ id: 'i', kind: 'inputs', fields: [{ name: 'a', describe: '', required: true }, { name: 'b', describe: '', required: false }] })), { who: 'The run needs its inputs', ask: 'a, b' });
  assert.deepEqual(plain(M.asks({ id: 'k', kind: 'checkpoint', dir: '.looprail/runs/1' })), { who: 'A checkpoint to continue from', ask: '.looprail/runs/1' });
  assert.deepEqual(plain(M.asks({ id: 'p', kind: 'proceed', why: 'a step changed' })), { who: 'The checkpoint does not match the looprail', ask: 'a step changed' });
  assert.deepEqual(plain(M.asks({ id: 'x', kind: 'strange' })), { who: 'The run asks', ask: '' });
});

test('a sign-in row names the server, or the harness and its command', () => {
  const server: LooprailAuthorize = { id: 'a', redirect: 'http://localhost/cb', servers: [{ name: 'docs', url: 'https://docs.example', state: 'open' }] };
  assert.deepEqual(M.asks({ id: 'a', kind: 'authorize', authorize: server }).ask, 'docs (https://docs.example)');
  const harness: LooprailAuthorize = { id: 'h', redirect: '', servers: [], harnesses: [{ name: 'claude', command: ['claude-code', '--x'], state: 'choose' }] };
  assert.ok(M.harnessForm(harness));
  assert.ok(!M.harnessForm(server));
  assert.deepEqual(M.asks({ id: 'h', kind: 'authorize', authorize: harness }), { who: ['The run waits for a sign-in'], ask: 'claude (claude-code)' });
  const same: LooprailAuthorize = { ...harness, harnesses: [{ name: 'codex', command: ['codex'], state: 'choose' }] };
  assert.equal(M.asks({ id: 'h', kind: 'authorize', authorize: same }).ask, 'codex', 'a command of its own name');
});

test('a checkpoint says when it was saved and what finished', () => {
  assert.equal(M.checkpointWords({ id: 'k', kind: 'checkpoint', saved: 'not a time', finished: ['code', 'review'] }), 'It was saved not a time. Finished: code, review.');
  assert.equal(M.checkpointWords({ id: 'k', kind: 'checkpoint' }), 'It was saved at an unknown time. No step had finished.');
  assert.match(M.checkpointWords({ id: 'k', kind: 'checkpoint', saved: '2026-11-12T01:00:00Z' }), /^It was saved .*2026.*\. No step had finished\.$/);
});

test("a request's parts are drawn again only when what they show changed", () => {
  const a = q('q');
  assert.equal(M.sigOf(a), M.sigOf({ ...a, errors: [{ field: 'x', msg: 'y' }] }), 'errors are not shown');
  assert.notEqual(M.sigOf(a), M.sigOf({ ...a, ask: 'Ship it now?' }));
  assert.notEqual(M.sigOf(a), M.sigOf({ ...a, elsewhere: true }));
});

test('the next request is the first open one, in arrival order, ready and not marked elsewhere', () => {
  const open = [q('a'), q('b', { elsewhere: true }), q('c'), q('d')];
  const ready = (ids: string[]) => (r: LooprailRequestView) => ids.includes(r.id);
  assert.equal(M.next(open, 'a', ready(['a', 'b', 'c', 'd']))?.id, 'c', 'the answered one and one marked elsewhere are passed');
  assert.equal(M.next(open, 'a', ready(['d']))?.id, 'd', 'one closed, or waiting for its answer, is passed');
  assert.equal(M.next(open, 'c', ready(['a', 'c']))?.id, 'a', 'an earlier one comes first');
  assert.equal(M.next(open, 'a', ready([])), null);
});

test('a path names its request, the one for its item first', () => {
  const open = [q('a', { path: 'loop/x', item: 0 }), failed('b', { path: 'loop/x', item: 1 }), q('c', { path: 'loop/x', item: 1 }), q('d', { path: 'other' })];
  const any = () => true;
  assert.equal(M.at(open, 'loop/x', undefined, any)?.id, 'a');
  assert.equal(M.at(open, 'loop/x', 1, any)?.id, 'b');
  assert.equal(M.at(open, 'loop/x', 1, (r) => !M.isFailure(r))?.id, 'c');
  assert.equal(M.at(open, 'loop/x', 7, any)?.id, 'a', 'an item with none falls back to the path');
  assert.equal(M.at(open, 'nowhere', null, any), null);
});

test('each button posts its body, and the toast says what was sent', () => {
  const r = q('q');
  const cmd = q('o', { about: 'operator_command', command: { run: 'make', cwd: '/w' } });
  const press = (p: Partial<looprail.requestsModel.Press> & { how: string }) => M.answer({ r, words: 'Words', ...p });
  assert.deepEqual(press({ how: 'continue', value: 'true' }), { body: { continue: true }, what: 'Words' });
  assert.deepEqual(press({ how: 'continue', value: 'false' }), { body: { continue: false }, what: 'Words' });
  assert.deepEqual(press({ how: 'send', box: '  yes, ship it  ' }), { body: { text: '  yes, ship it  ' }, what: 'your answer' }, 'an answer goes as typed');
  assert.deepEqual(press({ how: 'send' }), { body: { text: '' }, what: 'your answer' });
  assert.deepEqual(press({ how: 'action', value: 'retry', box: '  once more ' }), { body: { action: 'retry', text: 'once more' }, what: 'Words' }, 'a note goes trimmed');
  assert.deepEqual(press({ how: 'action', value: 'retry', box: '   ' }), { body: { action: 'retry' }, what: 'Words' }, 'no note');
  assert.deepEqual(press({ how: 'action', value: 'skip', box: null }), { body: { action: 'skip' }, what: 'Words' }, 'no box');
  assert.deepEqual(press({ r: cmd, how: 'action', value: 'run', box: 'make edited' }), { body: { action: 'run' }, what: 'Words' }, 'Run it sends no box');
  assert.deepEqual(press({ r: cmd, how: 'action', value: 'run_edited', box: 'make edited' }), { body: { action: 'run_edited', text: 'make edited' }, what: 'Words' });
  assert.deepEqual(press({ r: cmd, how: 'action', value: 'decline', box: 'make edited' }), { body: { action: 'decline' }, what: 'Words' });
  assert.deepEqual(press({ how: 'authorize', value: 'paste', box: ' http://localhost/cb?code=1 ' }), {
    body: { authorize: { action: 'paste', url: 'http://localhost/cb?code=1' } },
    what: 'the address the browser ended on',
  });
  assert.deepEqual(press({ how: 'authorize', value: 'input', secret: ' s3cret ' }), { body: { authorize: { action: 'input', text: ' s3cret ' } }, what: 'your input' }, 'an input goes as typed');
  assert.deepEqual(press({ how: 'authorize', value: 'method', method: 'oauth' }), { body: { authorize: { action: 'method', method: 'oauth' } }, what: 'Words' });
  assert.deepEqual(press({ how: 'authorize', value: 'retry' }), { body: { authorize: { action: 'retry' } }, what: 'Words' });
  assert.equal(press({ how: 'dismiss' }), null);
});
