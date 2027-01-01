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

type DeskAction = looprail.requestsModel.Action;
type DeskPost = looprail.requestsModel.Post;
type DeskEffects = looprail.requestsModel.Effects;

// desk is the request modal's desk driven by a case: posted are the answers
// sent, sent what each toast said, and said the words each put in a foot,
// oldest first.
function desk() {
  let d = M.desk();
  const posted: DeskPost[] = [];
  const sent: string[] = [];
  const act = (a: DeskAction): DeskEffects => {
    const { state, effects } = M.step(d, a);
    d = state;
    if (effects.post) posted.push(effects.post);
    if (effects.sent !== null) sent.push(effects.sent);
    return effects;
  };
  return { act, posted, sent, d: () => d };
}

test("a question's draft stays across a refusal, a retry goes with it, and only the run taking it forgets it", () => {
  const s = desk();
  const r = q('q1');
  s.act({ type: 'typed', id: 'q1', text: 'ship' });
  s.act({ type: 'typed', id: 'q1', text: 'ship it' });
  assert.equal(s.d().drafts.q1, 'ship it');
  const press = { r, how: 'send', words: 'Send the answer', box: s.d().drafts.q1 };
  assert.deepEqual(s.act({ type: 'press', press }), { post: { id: 'q1', token: 1, body: { text: 'ship it' } }, say: '', errors: null, busy: true, sent: null, focus: null, modal: null });
  assert.deepEqual(s.act({ type: 'reply', id: 'q1', token: 1, status: 409, error: 'the step moved on' }), {
    post: null,
    say: 'the step moved on',
    errors: null,
    busy: false,
    sent: null,
    focus: 'first',
    modal: null,
  });
  assert.equal(s.d().drafts.q1, 'ship it', 'the refusal lost the draft');
  assert.equal(s.d().kept.q1, 'the step moved on');
  // The person closes it, and it opens no more by itself; its row opens it
  // again as it was.
  s.act({ type: 'closed', id: 'q1' });
  assert.deepEqual([s.d().shut, s.d().drafts.q1, s.d().kept.q1], [['q1'], 'ship it', 'the step moved on']);
  s.act({ type: 'press', press });
  assert.equal(s.d().kept.q1, undefined, 'a retry clears the error it showed');
  assert.deepEqual(s.act({ type: 'reply', id: 'q1', token: 2, status: 200 }).sent, 'your answer');
  assert.deepEqual([s.d().drafts.q1, s.d().kept.q1, s.d().sending.q1], [undefined, undefined, undefined]);
  assert.deepEqual(
    s.posted.map((p) => p.body),
    [{ text: 'ship it' }, { text: 'ship it' }],
  );
});

test('a second press while an answer is on its way posts nothing, and a stale reply changes nothing', () => {
  const s = desk();
  const r = q('q2', { choices: ['retry', 'skip'] });
  s.act({ type: 'press', press: { r, how: 'action', value: 'retry', words: 'Retry', box: ' once more ' } });
  s.act({ type: 'press', press: { r, how: 'action', value: 'skip', words: 'Skip', box: '' } });
  assert.deepEqual(s.posted, [{ id: 'q2', token: 1, body: { action: 'retry', text: 'once more' } }]);
  // A reply to no answer on its way, to another request, or an older token.
  const none = { post: null, say: null, errors: null, busy: null, sent: null, focus: null, modal: null };
  assert.deepEqual(s.act({ type: 'reply', id: 'q9', token: 1, status: 200 }), none);
  assert.deepEqual(s.act({ type: 'reply', id: 'q2', token: 0, status: 500, error: 'old' }), none);
  assert.equal(s.d().sending.q2?.token, 1, 'a stale reply ended the answer on its way');
  s.act({ type: 'reply', id: 'q2', token: 1, status: 200 });
  assert.deepEqual(s.act({ type: 'reply', id: 'q2', token: 1, status: 200 }), none, 'the same reply twice');
  assert.deepEqual(s.sent, ['Retry']);
  // A request answered elsewhere posts nothing.
  s.act({ type: 'press', press: { r: q('q3', { elsewhere: true }), how: 'send', words: '', box: 'x' } });
  assert.equal(s.posted.length, 1);
});

test('a request that leaves while its answer is on its way moves the modal on, and one that leaves unanswered closes it', () => {
  const s = desk();
  s.act({ type: 'typed', id: 'q1', text: 'draft' });
  s.act({ type: 'typed', id: 'q2', text: 'other' });
  s.act({ type: 'closed', id: 'q2' });
  s.act({ type: 'press', press: { r: q('q1'), how: 'send', words: '', box: 'draft' } });
  assert.equal(s.act({ type: 'left', open: ['q1', 'q2'], shown: 'q1' }).modal, null, 'the modal left a request still open');
  assert.equal(s.act({ type: 'left', open: ['q2'], shown: 'q1' }).modal, 'move');
  // What the run took then only toasts.
  assert.equal(s.act({ type: 'reply', id: 'q1', token: 1, status: 200 }).sent, 'your answer');
  assert.equal(s.act({ type: 'left', open: [], shown: 'q2' }).modal, 'close');
  // One that comes again with the same id, as around a snapshot, finds
  // what was typed, and a request closed stays closed.
  assert.deepEqual([s.d().drafts, s.d().shut], [{ q2: 'other' }, ['q2']], 'what was kept for requests that left is lost');
  assert.equal(M.handoff([q('q2')], 'q1', s.d(), [], ['q2']), null, 'a request closed opens again when it comes back');
  assert.equal(s.act({ type: 'left', open: [], shown: 'q3', posting: true }).modal, 'move', "another drawer's answer on its way");
});

test('the modal moves on in arrival order, past requests closed, busy, undrawn or answered elsewhere, and routes by kind', () => {
  const open = [failed('f1'), q('q1'), q('q2'), q('q3', { elsewhere: true }), q('q4'), failed('f2'), q('q5')];
  let d = M.step(M.desk(), { type: 'closed', id: 'q2' }).state;
  d = M.step(d, { type: 'press', press: { r: q('q4'), how: 'send', words: '', box: 'x' } }).state;
  const drawn = ['q1', 'q2', 'q3', 'q4', 'q5'];
  assert.equal(M.handoff(open, 'f1', d, [], drawn)?.id, 'q1');
  assert.equal(M.handoff(open, 'q1', d, [], drawn)?.id, 'f1', 'the first open, a failure, comes first');
  assert.equal(M.handoff(open, 'q1', d, ['f1'], drawn)?.id, 'f2', 'past a closed one, one answered elsewhere and one on its way');
  assert.equal(M.handoff(open, 'q1', d, ['f1', 'f2'], drawn)?.id, 'q5');
  assert.equal(M.handoff(open, 'q1', d, ['f1', 'f2'], ['q1', 'q2', 'q3', 'q4']), null, 'an undrawn request');
  assert.equal(M.route('requests', null), 'close');
  assert.equal(M.route('failure', failed('f2')), 'failure');
  assert.equal(M.route('requests', failed('f2')), 'to-failure');
  assert.equal(M.route('requests', q('q5')), 'request');
  assert.equal(M.route('failure', q('q5')), 'to-request');
});

test("an Ask or Confirm answer goes once, waits for the files picked, and a refusal hands back its errors by field, exactly", () => {
  const s = desk();
  const values = { values: { name: 'v2', count: '3', env: 'dev', ok: true, tags: ['x'] } };
  // Files still on their way keep the answer back.
  assert.equal(s.act({ type: 'submit', id: 'a4', body: values, what: 'your answer', uploading: true }).post, null);
  s.act({ type: 'submit', id: 'a4', body: values, what: 'your answer' });
  s.act({ type: 'submit', id: 'a4', body: values, what: 'your answer' });
  assert.deepEqual(s.posted, [{ id: 'a4', token: 1, body: values }], 'a second Submit posted again');
  const errors = [{ field: 'count', msg: '3 is too many' }];
  assert.deepEqual(s.act({ type: 'reply', id: 'a4', token: 1, status: 422, error: 'bad values', errors }), {
    post: null,
    say: 'bad values',
    errors,
    busy: false,
    sent: null,
    focus: 'first',
    modal: null,
  });
  // A retry goes, and the review's Start, refused before, goes on its own.
  const start = { confirm: { start: true, inputs: { task: 'fix login' } } };
  s.act({ type: 'submit', id: 'c1', body: start, what: 'Start the run' });
  s.act({ type: 'submit', id: 'a4', body: values, what: 'your answer' });
  assert.deepEqual(
    s.posted.map((p) => [p.id, p.token]),
    [
      ['a4', 1],
      ['c1', 2],
      ['a4', 3],
    ],
  );
  // The reply to the first Submit, late, changes nothing.
  assert.equal(s.act({ type: 'reply', id: 'a4', token: 1, status: 200 }).sent, null, 'a stale reply was taken');
  assert.equal(s.act({ type: 'reply', id: 'c1', token: 2, status: 200 }).sent, 'Start the run');
  assert.equal(s.act({ type: 'reply', id: 'a4', token: 3, status: 200 }).sent, 'your answer');
});
