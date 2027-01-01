// Tests of live-ask-model.ts, which needs no page: which question is a
// typed one, how its head, files and proposal read, its options under
// their groups and the ones that start checked, what a form's field gives,
// and the answer each kind posts, or why it posts nothing.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const A = load('expert/requests/live-ask-model').askModel;

const ask = (extra: Partial<LooprailRequestView> = {}): LooprailRequestView => ({ id: 'q1', kind: 'question', step: 'approve', path: 'approve', ask: 'The legacy ask', ...extra });
const human = (extra: Partial<LooprailRequestView> = {}) => ask({ question_kind: 'text', ...extra });
const agent = (extra: Partial<LooprailRequestView> = {}) => ask({ source: 'agent', ...extra });

test("a typed question is an agent's, or a human step's with a kind, answered here", () => {
  assert.ok(A.is(agent()));
  assert.ok(A.is(human()));
  assert.ok(!A.is(ask()), 'a plain question is live-requests.js own');
  assert.ok(!A.is(agent({ failure: { error: 'x' } })), 'a failure');
  assert.ok(!A.is(human({ elsewhere: true })), 'marked elsewhere');
  assert.ok(!A.is({ id: 'c', kind: 'confirm', question_kind: 'text' }));
  assert.ok(!A.is(null));
  assert.equal(A.kindOf(agent()), 'text');
  assert.equal(A.kindOf(human({ question_kind: 'form' })), 'form');
});

test("a human step's question is worded for the step, an agent's for its agent", () => {
  assert.equal(A.sub(human()), 'The step asks, and the run waits for your answer.');
  assert.equal(A.sub(agent()), 'Its agent asks, and the run waits for your answer.');
  assert.equal(A.filesLabel(human()), 'Files the question shows');
  assert.equal(A.filesLabel(agent()), 'Files the agent shows');
  assert.ok(!A.agents(human()));
  assert.ok(A.agents(agent()));
});

test("a file is fetched by the question's id and index, and said with its name, type and size", () => {
  assert.equal(A.attachmentURL(ask({ id: 'h 1' }), 2), 'content?of=attachment&id=h+1&index=2');
  assert.equal(A.about({ name: 'tickets.md', label: 'The tickets', type: 'text/markdown; charset=utf-8', size: 2048 }), 'tickets.md · text/markdown · 2 KB');
  assert.equal(A.about({ name: 'a.png' }), '', 'a name shown as the link');
  assert.deepEqual(
    [undefined, 0, 512, 1536, 3 * 1024 * 1024].map(A.size),
    ['', '', '512 B', '2 KB', '3.0 MB'],
  );
});

test('the options go under their groups, those with none first, each group where its first option comes', () => {
  const r = human({
    question_kind: 'multi_choice',
    options: [{ id: 'a', group: 'Now' }, { id: 'b', label: 'Bee', group: 'Later', selected: true }, { id: 'c' }, { id: 'd', group: 'Now', selected: true }],
  });
  assert.deepEqual(
    A.groupsOf(r).map((g) => [g.name, g.options.map((o) => o.id).join(' ')]),
    [
      ['', 'c'],
      ['Now', 'a d'],
      ['Later', 'b'],
    ],
  );
  assert.deepEqual(A.groupsOf(human({ options: [{ id: 'x', group: 'G' }] })).map((g) => g.name), ['G'], 'no empty group');
  assert.deepEqual(A.picks(r), ['b', 'd'], 'the options selected');
  assert.deepEqual(A.picks({ ...r, default: ['d'] }), ['d'], 'the default first');
  assert.deepEqual(A.picks(human({ question_kind: 'choice', default: 'next' })), ['next']);
  assert.deepEqual(A.picks(human()), []);
  assert.equal(A.optionWords({ id: 'b', label: 'Bee' }), 'Bee');
  assert.equal(A.optionWords({ id: 'c' }), 'c');
});

test("the operator's proposal reads in the question's words, and Use this answer posts it", () => {
  const multi = human({ question_kind: 'multi_choice', options: [{ id: 'a', label: 'Alpha' }, { id: 'b' }] });
  assert.equal(A.valueWords(multi, ['a', 'b']), 'Alpha, b');
  assert.equal(A.valueWords(multi, []), 'None of them');
  assert.equal(A.valueWords(human({ question_kind: 'choice', options: [{ id: 'a', label: 'Alpha' }] }), 'a'), 'Alpha');
  assert.equal(A.valueWords(human({ question_kind: 'confirm' }), true), 'Yes');
  assert.equal(A.valueWords(human({ question_kind: 'confirm' }), false), 'No');
  assert.equal(A.valueWords(human(), 'as is'), 'as is');
  assert.equal(A.valueWords(human({ question_kind: 'form' }), { a: 1 }), '{"a":1}');
  assert.ok(!A.proposed(human()));
  assert.ok(!A.proposed(human({ proposal: { evidence: 'why' } })), 'evidence alone');
  assert.ok(A.proposed(human({ proposal: { value: false } })), 'a value of false');
  assert.ok(A.proposed(human({ proposal: { text: 'ship it' } })));
  assert.deepEqual(A.proposalBody(human({ proposal: { value: ['a'], text: 'because' } })), { values: ['a'], text: 'because' });
  assert.deepEqual(A.proposalBody(human({ proposal: { value: 0 } })), { values: 0 });
  assert.deepEqual(A.proposalBody(human({ proposal: { text: 'ship it' } })), { values: 'ship it' }, 'a text question with no value');
});

test("a form's field gives true or false, or its text, and nothing when left empty", () => {
  const f = (type: string): LooprailFormField => ({ name: 'x', type });
  assert.equal(A.formValue(f('boolean'), 'true'), true);
  assert.equal(A.formValue(f('boolean'), 'false'), false);
  assert.equal(A.formValue(f('boolean'), ''), undefined);
  assert.equal(A.formValue(f('integer'), ' 4 '), ' 4 ', 'the server reads the text by its type');
  assert.equal(A.formValue(f('integer'), '  '), undefined);
  assert.equal(A.formValue(f('string'), '  '), '  ', 'a string of spaces is a string');
  assert.equal(A.formValue(f('string'), ''), undefined);
});

test('a form goes with each field given, and not while a field is required or a grid flags a problem', () => {
  const field = (name: string, required = false): LooprailFormField => ({ name, type: 'string', required });
  assert.deepEqual(
    A.formAnswer([
      { f: field('a', true), value: 'x', problems: 0 },
      { f: field('b'), value: undefined, problems: 0 },
      { f: field('c'), value: [1, 2], problems: 0 },
      { f: field('d'), value: false, problems: 0 },
    ]),
    { answer: { values: { a: 'x', c: [1, 2], d: false } } },
  );
  assert.deepEqual(
    A.formAnswer([
      { f: field('a', true), value: undefined, problems: 0 },
      { f: field('g'), value: [], problems: 1 },
      { f: field('h', true), value: undefined, problems: 3 },
    ]),
    {
      errors: [
        { field: 'a', msg: 'is required' },
        { field: 'g', msg: 'has a problem to fix, listed under it' },
        { field: 'h', msg: 'has 3 problems to fix, listed under it' },
      ],
    },
  );
});

test('a choice and a text answer go as picked or typed, and say why they do not when empty', () => {
  const choice = human({ question_kind: 'choice' });
  assert.deepEqual(A.choiceAnswer(choice, 'next'), { answer: { values: 'next' } });
  assert.deepEqual(A.choiceAnswer(choice, null), { error: 'Pick an option first.' });
  assert.deepEqual(A.choiceAnswer({ ...choice, default: 'main' }, null), { answer: { values: '' } }, 'the default answers');
  assert.deepEqual(A.textAnswer(human(), 'It is ready.'), { answer: { values: 'It is ready.' } });
  assert.deepEqual(A.textAnswer(human(), '   '), { error: 'Write an answer first.' }, 'a human step names no agent');
  assert.deepEqual(A.textAnswer(agent(), ''), { error: 'Write an answer first, or let the agent decide.' });
  assert.deepEqual(A.textAnswer(human({ default: 'later' }), ''), { answer: { values: '' } });
  assert.equal(A.sending(1), 'Sending 1 file…');
  assert.equal(A.sending(3), 'Sending 3 files…');
});

test('a question taken again with the same shape keeps its controls', () => {
  const r = human({ question_kind: 'choice', options: [{ id: 'a' }] });
  assert.equal(A.shape(r), A.shape({ ...r, proposal: { text: 'x' }, uploads: ['f'], errors: [] }));
  assert.notEqual(A.shape(r), A.shape({ ...r, options: [{ id: 'a' }, { id: 'b' }] }));
  assert.notEqual(A.shape(r), A.shape({ ...r, default: 'a' }));
});

test('what was entered stays through a refusal, a proposal that comes or changes keeps it, and Use this answer posts the proposal of now', () => {
  type Entered = Record<string, string>;
  let k = A.kept<Entered>();
  const r = human({ question_kind: 'form', form: [{ name: 'name', type: 'string', required: true }] });
  k = A.keep(k, { type: 'entered', entered: { name: 'v1' } });
  k = A.keep(k, { type: 'entered', entered: { name: 'v2' } });
  // The run refuses it: the errors show, and what was entered stays.
  const errors = [{ field: 'name', msg: 'taken' }];
  k = A.keep(k, { type: 'errors', errors });
  k = A.keep(k, { type: 'said', msg: 'check the name' });
  assert.deepEqual(k, { entered: { name: 'v2' }, errors, msg: 'check the name' });
  // A proposal comes while the person answers: only it is drawn anew.
  const proposed = { ...r, proposal: { value: { name: 'ops' }, text: 'the usual' } };
  assert.equal(A.taking(r, proposed), 'proposal');
  assert.equal(A.taking(proposed, { ...proposed, proposal: { value: { name: 'db' } } }), 'proposal', 'an edit of the proposal');
  assert.equal(A.taking(proposed, { ...proposed, uploads: ['f'] }), null);
  assert.equal(A.taking(proposed, { ...proposed, prompt: 'Name it again.' }), 'fill');
  assert.deepEqual(k.entered, { name: 'v2' }, 'the proposal lost what was entered');
  assert.deepEqual(A.proposalBody({ ...proposed, proposal: { value: { name: 'db' } } }), { values: { name: 'db' } });
  // Starting to send clears the message alone; the run taking it forgets all.
  k = A.keep(k, { type: 'said', msg: '' });
  assert.deepEqual(k.entered, { name: 'v2' });
  k = A.keep(k, { type: 'errors', errors: [] });
  assert.equal(k.errors, null);
  assert.deepEqual(A.keep(k, { type: 'taken' }), { entered: null, errors: null, msg: '' });
});
