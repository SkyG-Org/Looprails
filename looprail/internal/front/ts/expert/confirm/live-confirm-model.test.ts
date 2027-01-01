// Tests of live-confirm-model.ts, which needs no page: what is wrong with a
// limit's text. The cases are front/confirm/testdata/limits.json, which the
// confirmation's Draft.Check runs too, so the page and the terminal say the
// same of the same text.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, load } from '../../load.ts';

const C = load('common/escape', 'common/kit', 'expert/confirm/live-confirm-model').confirmModel;

type LimitCase = {
  text: string;
  capped: boolean;
  error: string;
};

const cases = fixture<LimitCase[]>(new URL('../../../confirm/testdata/limits.json', import.meta.url));

test("a limit's text is checked by the confirmation's cases", () => {
  assert.ok(cases.length > 0);
  for (const c of cases) {
    assert.equal(C.limitProblem(c.text, c.capped), c.error, JSON.stringify(c));
  }
});

const input = (name: string, extra: Partial<LooprailConfirmInput> = {}): LooprailConfirmInput => ({ name, describe: '', required: false, value: '', source: '', ...extra });
const review: LooprailRequestView = {
  id: 'c1',
  kind: 'confirm',
  confirm: {
    file: 'ship.toml',
    inputs: [input('ticket', { required: true, value: '42', source: 'given', schema: { type: 'integer' } }), input('note', { default: 'none', schema: { type: 'string' } })],
    agents: [
      { name: 'coder', models: ['opus', 'sonnet'], pinned: null },
      { name: 'one', models: ['haiku'] },
      { name: 'pinned', models: ['a', 'b', 'c'], pinned: 2 },
    ],
    limits: [
      { key: 'agent', max: 3, source: 'file' },
      { key: 'shell', source: 'none' },
    ],
    kinds: [{ key: 'agent', max: 8, source: 'default' }],
  },
};
const ins = C.inputsOf(review);
const start = C.initial(review, ins);

test('each field starts with the text the run showed, by the name its errors give', () => {
  assert.deepEqual(start, { ticket: '42', note: '', 'models.coder': '', 'models.one': '', 'models.pinned': '2', 'limits.agent': '3', 'limits.shell': '', 'kinds.agent': '8' });
  assert.equal(C.sectionOf('ticket'), 'inputs');
  assert.equal(C.sectionOf('models.coder'), 'models');
  assert.equal(C.sectionOf('limits.agent'), 'limits');
  assert.equal(C.sectionOf('kinds.agent'), 'limits');
  assert.deepEqual(
    C.sections(review).map((s) => s.title),
    ['Inputs', 'Models', 'Limits'],
  );
  assert.deepEqual(
    C.sections({ id: 'i', kind: 'inputs' }).map((s) => s.key),
    ['inputs'],
  );
});

test("an inputs request's fields are its inputs, what was given their value", () => {
  const r: LooprailRequestView = {
    id: 'i1',
    kind: 'inputs',
    fields: [
      { name: 'a', describe: 'text', required: true, given: 'x' },
      { name: 'b', describe: '', required: false, default: 'd' },
      { name: 'c', describe: '', required: true },
      { name: 'e', describe: '', required: false },
    ],
  };
  assert.deepEqual(
    C.inputsOf(r).map((f) => [f.name, f.value, f.default, f.source]),
    [
      ['a', 'x', '', 'given'],
      ['b', '', 'd', 'default'],
      ['c', '', '', 'required'],
      ['e', '', '', ''],
    ],
  );
  assert.deepEqual(C.confOf(r), {}, 'an inputs request has no models and no limits');
  assert.deepEqual(C.cancel(r), { cancel: true });
  assert.deepEqual(C.start(r, C.inputsOf(r), { a: 'x', c: 'y' }), { values: { a: 'x', b: '', c: 'y', e: '' } });
});

test('the summary says what each field holds, and where it comes from', () => {
  const words = (v: Record<string, string>, name: string) => C.words(review, ins, { ...start, ...v }, name);
  assert.equal(words({}, 'ticket'), '42');
  assert.equal(words({}, 'note'), 'none', 'an empty input says its default');
  assert.equal(C.words(review, [input('x')], {}, 'x'), '—', 'no text and no default');
  assert.equal(words({}, 'models.coder'), 'Failover: opus → sonnet');
  assert.equal(words({ 'models.coder': '1' }, 'models.coder'), 'Pin model: sonnet');
  assert.equal(words({}, 'models.one'), 'haiku (one model)');
  assert.equal(words({ 'limits.agent': ' 5 ' }, 'limits.agent'), '5');
  assert.equal(words({}, 'limits.shell'), 'no cap');
  assert.equal(C.tag(ins, start, 'ticket'), 'given');
  assert.equal(C.tag(ins, start, 'note'), 'default');
  assert.equal(C.tag(ins, { note: 'yes' }, 'note'), '');
  assert.deepEqual(
    ['given', 'default', 'required', 'file', 'nested', 'flag', 'none', 'odd'].map(C.sourceWords),
    ['given', 'default', 'required', 'from the looprail', 'from a looprail it runs', 'from the command line', 'not capped', ''],
  );
  assert.equal(C.limitSource({ key: 'k', source: 'default' }), 'built in');
  assert.equal(C.limitSource({ key: 'k', source: 'flag' }), 'from the command line');
  assert.ok(C.edited('limits.agent', ' 3 ', '3') === false, "a limit's spaces do not count");
  assert.ok(C.edited('note', ' ', ''), "an input's do");
});

test('only a required input left empty, and a wrong limit, keep Start from sending', () => {
  assert.deepEqual(C.problems(review, ins, start), {});
  assert.deepEqual(C.problems(review, ins, { ...start, ticket: '  ', 'limits.agent': '', 'limits.shell': '', 'kinds.agent': '-1' }), {
    ticket: 'is required',
    'limits.agent': 'needs a whole number of at least 1',
    'kinds.agent': '"-1" is not a whole number of at least 1',
  });
  assert.equal(C.problem(input('s', { required: true, schema: { type: 'string' } }), '  '), 'is required', 'a string of spaces holds nothing');
  assert.equal(C.problem(input('n', { schema: { type: 'integer', minimum: 5 } }), '1'), '', "the schema's rules are the server's");
});

test('Start posts the text of every field, a model as its row, and Cancel posts start alone', () => {
  assert.deepEqual(C.start(review, ins, { ...start, note: 'hi', 'models.coder': '1' }), {
    confirm: {
      start: true,
      inputs: { ticket: '42', note: 'hi' },
      models: { coder: 1, pinned: 2 },
      limits: { agent: '3', shell: '' },
      kinds: { agent: '8' },
    },
  });
  const failover = C.start(review, ins, { ...start, 'models.pinned': '' });
  assert.ok('confirm' in failover);
  assert.deepEqual(failover.confirm.models, { coder: null, pinned: null }, 'Failover is null');
  assert.deepEqual(C.cancel(review), { confirm: { start: false } });
});

test('the command line starts the run with the inputs, the limits changed and each model pinned', () => {
  assert.equal(C.command(review, ins, start), "looprail run ship.toml '{\"ticket\":42}' --set @pinned llm=2");
  assert.equal(
    C.command(review, ins, { ...start, note: "it's", 'limits.agent': '5', 'kinds.agent': '8', 'models.coder': '1' }),
    "looprail run ship.toml '{\"ticket\":42,\"note\":\"it'\\''s\"}' --limit agent=5 --set @coder llm=1 --set @pinned llm=2",
  );
  assert.equal(C.command(review, ins, { ...start, ticket: '12345678901234567890', 'models.pinned': '' }), "looprail run ship.toml '{\"ticket\":12345678901234567890}'", 'a number keeps its digits');
  const flagged: LooprailRequestView = { id: 'c', kind: 'confirm', confirm: { file: '-', inputs: [], limits: [{ key: 'agent', max: 3, source: 'flag' }] } };
  assert.equal(C.command(flagged, [], { 'limits.agent': '3' }), 'looprail run path/to/looprail.toml --limit agent=3', 'stdin is a placeholder, and a limit the command line gave stays');
  assert.equal(C.quote('plain-word_1.toml'), 'plain-word_1.toml');
  assert.equal(C.quote(''), "''");
  assert.equal(C.quote('a b'), "'a b'");
});

test('the errors that name no field say their field, one a line', () => {
  assert.equal(
    C.told([
      { field: '', msg: 'the run refused it' },
      { field: 'odd', msg: 'is unknown' },
    ]),
    'the run refused it\nodd: is unknown',
  );
});

test('the edits kept for a review survive a refusal and a redraw, Start posts them, and the run taking it forgets them', () => {
  let k = C.kept();
  const edit = (name: string, text: string) => {
    k = C.keep(k, { type: 'edit', name, text, was: start[name] });
  };
  edit('note', 'hi');
  edit('models.coder', '1');
  edit('limits.agent', '0');
  // An edit back to the run's text is no edit.
  edit('ticket', '43');
  edit('ticket', '42');
  assert.deepEqual(k.values, { note: 'hi', 'models.coder': '1', 'limits.agent': '0' });
  const problems = C.problems(review, ins, C.draft(start, k, true));
  assert.deepEqual(Object.keys(problems), ['limits.agent'], 'a wrong limit keeps Start from sending');
  edit('limits.agent', '4');
  // The run refuses Start: its errors stay with the edits.
  const refused = [{ field: 'note', msg: 'too short' }, { field: '', msg: 'the file changed' }];
  k = C.keep(k, { type: 'errors', errors: refused });
  // Closed, reopened and drawn again, the review holds the same text.
  const again = C.draft(start, k, true);
  assert.deepEqual(again, { ...start, note: 'hi', 'models.coder': '1', 'limits.agent': '4' });
  assert.deepEqual(k.errors, refused);
  assert.deepEqual(C.start(review, ins, again), {
    confirm: { start: true, inputs: { ticket: '42', note: 'hi' }, models: { coder: 1, pinned: 2 }, limits: { agent: '4', shell: '' }, kinds: { agent: '8' } },
  });
  assert.deepEqual(C.draft(start, k, false), start, 'a review answered elsewhere shows the run’s text');
  k = C.keep(k, { type: 'taken' });
  assert.deepEqual([C.draft(start, k, true), k.errors], [start, null]);
});
