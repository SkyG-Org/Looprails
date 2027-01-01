// Tests of live-grid-model.ts, which needs no page: how a cell's text is read as its
// column's type, the list rows give and its problems, a list given as JSON,
// the rows that show a list, a pasted block and where a server's error is.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const G = load('expert/requests/live-jsonedit', 'expert/requests/live-grid-model').grid;

const ints: looprail.grid.Spec = { type: 'integer', unique: true, min: 2, max: 3 };
const envs = G.specOf({ name: 'envs', type: 'array', enum: ['dev', 'prod'], items: { type: 'string', enum: ['dev', 'prod'] }, unique_items: true });
const hosts: looprail.grid.Spec = {
  type: 'object',
  columns: [
    { name: 'name', type: 'string', title: 'Host', required: true },
    { name: 'port', type: 'integer' },
    { name: 'tls', type: 'boolean' },
    { name: 'env', type: 'string', enum: ['dev', 'prod'] },
  ],
};
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

test("a cell's text is read as its column's type", () => {
  const cases: [looprail.grid.Value, string, unknown][] = [
    [{ type: 'number' }, ' 3 ', { v: 3 }],
    [{ type: 'number' }, '-2.5e1', { v: -25 }],
    [{ type: 'number' }, 'three', { err: '"three" is not a number' }],
    [{ type: 'number' }, '0x10', { err: '"0x10" is not a number' }],
    [{ type: 'integer' }, '4', { v: 4 }],
    [{ type: 'integer' }, '4.5', { err: '4.5 is not a whole number' }],
    [{ type: 'boolean' }, 'Yes', { v: true }],
    [{ type: 'boolean' }, 'false', { v: false }],
    [{ type: 'boolean' }, 'maybe', { err: '"maybe" is not yes or no' }],
    [{ type: 'string' }, ' a b ', { v: ' a b ' }],
    [{ type: 'string', enum: ['dev', 'prod'] }, 'qa', { err: '"qa" is not one of "dev", "prod"' }],
    [{ type: 'string' }, '  ', { blank: true }],
  ];
  for (const [col, text, want] of cases) assert.deepEqual(plain(G.cell(text, col)), want, text);
  assert.deepEqual(
    G.columns(hosts).map(G.typeOf),
    ['Text', 'Whole number', 'Yes/No', 'Choice'],
    'each column says its type',
  );
});

test('the rows give the list, blank rows left out, and flag each problem in place', () => {
  assert.deepEqual(plain(G.read(ints, [['1'], [''], ['2']])), { value: [1, 2], problems: [] });
  assert.deepEqual(plain(G.read(ints, [['1'], ['x'], ['1']])).problems, [
    { row: 1, col: 0, msg: '"x" is not a number' },
    { row: 2, col: -1, msg: 'repeats item 1: the items must be unique' },
  ]);
  assert.deepEqual(plain(G.read(ints, [['1']])).problems, [{ row: -1, col: -1, msg: 'needs at least 2 items, and has 1' }]);
  assert.deepEqual(plain(G.read(ints, [['1'], ['2'], ['3'], ['4']])).problems, [{ row: -1, col: -1, msg: 'takes at most 3 items, and has 4' }]);
  assert.deepEqual(plain(G.read(ints, [[''], ['']])), { problems: [] }, 'an empty grid gives no list, and no problem');
  assert.deepEqual(plain(G.read(envs, [['dev'], ['qa'], ['dev']])).problems, [
    { row: 1, col: 0, msg: '"qa" is not one of "dev", "prod"' },
    { row: 2, col: -1, msg: 'repeats item 1: the items must be unique' },
  ]);
  const r = plain(G.read(hosts, [['a', '22', 'yes', 'dev'], ['', '', '', ''], ['', 'x', '', 'qa']]));
  assert.deepEqual(r.value, [{ name: 'a', port: 22, tls: true, env: 'dev' }, {}]);
  assert.deepEqual(r.problems, [
    { row: 2, col: 0, msg: 'needs Host' },
    { row: 2, col: 1, msg: '"x" is not a number' },
    { row: 2, col: 3, msg: '"qa" is not one of "dev", "prod"' },
  ]);
});

test('a list given as JSON is checked as the grid checks it', () => {
  assert.deepEqual(plain(G.checkList(hosts, [{ name: 'a', port: 2 }])), []);
  assert.deepEqual(plain(G.checkList(hosts, { name: 'a' })), [{ row: -1, col: -1, msg: 'must be a list, in [ ]' }]);
  assert.deepEqual(plain(G.checkList(hosts, [{ name: 'a', port: 2.5, more: {} }, 'b', { port: 1 }])), [
    { row: 0, col: -1, msg: 'has "more", which is not one of its properties' },
    { row: 0, col: 1, msg: '2.5 is not a whole number' },
    { row: 1, col: -1, msg: '"b" is not an object' },
    { row: 2, col: 0, msg: 'needs Host' },
  ]);
  assert.deepEqual(plain(G.checkList(ints, [1, '2', 1])), [
    { row: 1, col: 0, msg: '"2" is not a whole number' },
    { row: 2, col: -1, msg: 'repeats item 1: the items must be unique' },
  ]);
});

test('the grid shows a list of its shape, and nothing else', () => {
  const rows = (spec: looprail.grid.Spec, v: unknown): string[][] | null => {
    const l = G.layout(spec, v);
    return l && l.rows;
  };
  assert.deepEqual(rows(hosts, [{ name: 'a', tls: false }]), [['a', '', 'false', '']]);
  assert.deepEqual(rows(ints, [1, 2]), [['1'], ['2']]);
  assert.deepEqual(rows(ints, undefined), []);
  assert.equal(rows(hosts, [{ name: { first: 'a' } }]), null, 'an object in a cell');
  assert.equal(rows(hosts, [{ name: 'a', more: 1 }]), null, 'a property with no column');
  assert.equal(rows(ints, [[1]]), null, 'a list in a cell');
  assert.equal(rows(ints, 'a'), null, 'not a list');
  assert.equal(rows({ type: 'string' }, ['']), null, 'an empty text, which a blank cell cannot hold');
});

// tags is a list of objects of any keys, and limits one whose other keys
// hold whole numbers from 0, as additionalProperties says.
const tags = G.specOf({ name: 'tags', type: 'array', items: { type: 'object', extra: { type: '' } } });
const limits = G.specOf({ name: 'limits', type: 'array', items: { type: 'object', columns: [{ name: 'name', type: 'string' }], extra: { type: 'integer', minimum: 0 } } });

test('a column the schema leaves open reads its type from what is typed, or the type the person gives it', () => {
  const auto: looprail.grid.Column = { name: 'k', type: 'auto', free: true };
  assert.deepEqual(plain(G.cell('3', auto)), { v: 3 });
  assert.deepEqual(plain(G.cell('true', auto)), { v: true });
  assert.deepEqual(plain(G.cell('dev', auto)), { v: 'dev' });
  assert.deepEqual(plain(G.cell('3', { type: 'string' })), { v: '3' }, 'a Text column keeps 3 as text');
  assert.deepEqual(plain(G.cell('{"a": [1]}', { type: 'json' })), { v: { a: [1] } });
  assert.deepEqual(plain(G.cell('null', { type: 'json' })), { v: null });
  assert.deepEqual(plain(G.cell('{"a": }', { type: 'json' })), { err: 'is not valid JSON: line 1, column 7: Expected a value, not "}"' });
  assert.deepEqual(plain(G.cell('qa', { type: 'string', enum: ['dev'] })), { err: '"qa" is not one of "dev"' }, 'a Choice column keeps to its values');
  assert.deepEqual(plain(G.cell('qa', { type: 'string', enum: [] })), { v: 'qa' }, 'a Choice column with no value yet takes any');
  assert.deepEqual(
    [
      { name: 'a', type: 'auto', free: true },
      { name: 'b', type: 'json', free: true },
      { name: 'c', type: 'string', enum: [], free: true },
      { name: 'd', type: '', free: true },
    ].map(G.typeOf),
    ['Auto', 'JSON', 'Choice', 'Any'],
  );
  assert.deepEqual(plain(G.columns(tags)), [{ name: '', type: 'auto', free: true }], 'an object of any keys starts with one key to name');
  assert.deepEqual(plain(G.columns(limits)), [{ name: 'name', type: 'string' }]);
});

test('the columns the person added give their keys, and flag a key left out or repeated', () => {
  const cols: looprail.grid.Column[] = [
    { name: 'env', type: 'auto', free: true },
    { name: 'n', type: 'number', free: true },
    { name: 'deep', type: 'json', free: true },
    { name: '', type: 'auto', free: true },
  ];
  assert.deepEqual(plain(G.read(tags, [['dev', '3', '{"x":1}', '']], cols)), { value: [{ env: 'dev', n: 3, deep: { x: 1 } }], problems: [] });
  assert.deepEqual(plain(G.read(tags, [['dev', 'x', '', 'y']], cols)).problems, [
    { row: -1, col: 3, msg: 'needs a key' },
    { row: 0, col: 1, msg: '"x" is not a number' },
  ]);
  cols[3].name = 'env';
  assert.deepEqual(plain(G.read(tags, [['dev', '', '', 'prod']], cols)).problems, [{ row: -1, col: 3, msg: 'repeats the key "env" of column 1' }]);
  const typed: looprail.grid.Column[] = [{ name: 'name', type: 'string' }, { name: 'cpu', type: 'integer', minimum: 0, free: true }];
  assert.deepEqual(plain(G.read(limits, [['a', '-1']], typed)).problems, [{ row: 0, col: 1, msg: '-1 is below minimum 0' }]);
});

test("a list's other keys take the columns they need, keeping the person's", () => {
  const l = plain(G.layout(tags, [{ env: 'dev', n: 3 }, { n: 4, ok: true, deep: { x: 1 } }, { env: '3' }]));
  assert.ok(l);
  assert.deepEqual(
    l.cols.map((c) => c.name + ':' + c.type),
    ['env:string', 'n:number', 'ok:boolean', 'deep:json'],
    'each key typed as its values are, text that reads as a number as Text',
  );
  assert.deepEqual(l.rows, [
    ['dev', '3', '', ''],
    ['', '4', 'true', '{"x":1}'],
    ['3', '', '', ''],
  ]);
  const mine: looprail.grid.Column[] = [
    { name: 'env', type: 'string', enum: ['dev', 'prod'], free: true },
    { name: 'empty', type: 'auto', free: true },
  ];
  const kept = plain(G.layout(tags, [{ env: 'dev' }], mine));
  assert.ok(kept);
  assert.deepEqual(kept.cols, mine, 'the Choice column and the empty one stay');
  const retyped = plain(G.layout(tags, [{ env: 3 }], mine));
  assert.ok(retyped);
  assert.deepEqual(retyped.cols[0].type, 'number', 'a column whose values no longer fit is typed again');
  const limLayout = plain(G.layout(limits, [{ name: 'a', cpu: 2 }]));
  assert.ok(limLayout);
  assert.deepEqual(limLayout.cols[1], { name: 'cpu', type: 'integer', minimum: 0, free: true });
  assert.equal(G.layout(limits, [{ name: 'a', cpu: 'two' }]), null, 'a value of the wrong type for the other keys');
  const emptyTags = plain(G.layout(tags, []));
  assert.ok(emptyTags);
  assert.deepEqual(emptyTags.cols, [{ name: '', type: 'auto', free: true }]);
});

test("the page checks the schema's bounds of an item as the server does", () => {
  const port: looprail.grid.Column = { name: 'port', type: 'integer', minimum: 1, exclusive_maximum: 65536 };
  const ratio: looprail.grid.Value = { type: 'number', exclusive_minimum: 0, maximum: 1 };
  const code: looprail.grid.Value = { type: 'string', min_length: 2, max_length: 3, pattern: '^[a-z]+$' };
  const cases: [looprail.grid.Value, string, string][] = [
    [port, '0', '0 is below minimum 1'],
    [port, '65536', '65536 is not below 65536'],
    [ratio, '0', '0 is not above 0'],
    [ratio, '1.5', '1.5 is above maximum 1'],
    [code, 'a', '"a" is 1 characters, below minLength 2'],
    [code, 'abcd', '"abcd" is 4 characters, above maxLength 3'],
    [code, 'ab1', '"ab1" does not match pattern "^[a-z]+$"'],
  ];
  for (const [col, text, err] of cases) assert.deepEqual(plain(G.cell(text, col)), { err }, text);
  assert.deepEqual(plain(G.cell('22', port)), { v: 22 });
  assert.deepEqual(plain(G.cell('ab', { type: 'string', pattern: '(?i)ab' })), { v: 'ab' }, 'a pattern this browser cannot read is left to the server');
  for (const p of ['[[:alpha:]]+', '^\\s$', '[^\\S]', '^\\p{Greek}$', '\\Aab\\z']) {
    assert.deepEqual(plain(G.cell('ab', { type: 'string', pattern: p })), { v: 'ab' }, p + ', which RE2 reads otherwise, is left to the server');
  }
  assert.equal(G.asJS('^a.b[.^]\\.$'), '^a[^\\n]b[.^]\\.$', "RE2's . is given as JavaScript's");
  // Run in the browser these would backtrack for seconds per keystroke on a
  // value such as 30 a's and a !: only the server, with RE2, checks them.
  for (const p of ['^(a+)+$', '(a|a)*$', '^(a*)*$', '^(a|b){30}$', '^((a)+)*$', '^([a-z]+-)*$']) {
    assert.equal(G.shape(p), null, p + ' has a repeat that holds a choice');
    assert.deepEqual(plain(G.cell('aaa!', { type: 'string', pattern: p })), { v: 'aaa!' }, p + ' is left to the server');
  }
  const shapes: [string, looprail.grid.Shape][] = [
    ['^[a-z]+$', { repeats: 1, bars: 0 }],
    ['^(ab)+(-x)?$', { repeats: 2, bars: 0 }],
    ['^a{3}b{2,}c{1,4}d{2,2}e*?$', { repeats: 3, bars: 0 }],
    ['^[(+|)]*\\(\\+$', { repeats: 1, bars: 0 }],
    ['^(dev|prod)$', { repeats: 0, bars: 1 }],
  ];
  for (const [p, want] of shapes) assert.deepEqual(G.shape(p), want, p);
  // A pattern the page may run is tested only while its tries on the value
  // stay in the budget: \d*\d*\d*x on 300 digits would take a second.
  const digits: looprail.grid.Value = { type: 'string', pattern: '\\d*\\d*\\d*x' };
  assert.deepEqual(plain(G.cell('12!', digits)), { err: '"12!" does not match pattern "\\\\d*\\\\d*\\\\d*x"' });
  assert.deepEqual(plain(G.cell('1'.repeat(300) + '!', digits)), { v: '1'.repeat(300) + '!' }, 'a long value is left to the server');
  assert.equal(G.tries({ repeats: 1, bars: 0 }, 9), 100);
  assert.equal(G.tries({ repeats: 3, bars: 0 }, 20), 21 * 1771);
  assert.equal(G.tries({ repeats: 3, bars: 0 }, 60), Infinity);
  assert.equal(G.tries({ repeats: 0, bars: 40 }, 1), Infinity);
  // A check of the whole list shares one budget of 1e6 tries, however many
  // rows it has: 25 digits and a ! cost 98,658 tries each, so only the
  // first ten of 200 such rows are tested, and the server checks the rest.
  const near = '1'.repeat(25) + '!';
  assert.equal(G.tries({ repeats: 3, bars: 0 }, 26), 98658);
  const many = G.specOf({ name: 'codes', type: 'array', items: digits });
  const rows = Array.from({ length: 200 }, () => [near]);
  assert.deepEqual(G.read(many, rows).problems.map((p) => p.row), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(G.checkList(many, rows.map((r) => r[0])).map((p) => p.row), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(plain(G.cell('a\rb', { type: 'string', pattern: '^a.b$' })), { v: 'a\rb' }, "RE2's . matches \\r");
  const spec = G.specOf({ name: 'codes', type: 'array', items: { type: 'string', max_length: 3, pattern: '^[a-z]+$' } });
  assert.deepEqual(plain(G.read(spec, [['abc'], ['ABC']])).problems, [{ row: 1, col: 0, msg: '"ABC" does not match pattern "^[a-z]+$"' }]);
  assert.deepEqual(plain(G.checkList(spec, ['abcd'])), [{ row: 0, col: 0, msg: '"abcd" is 4 characters, above maxLength 3' }]);
  assert.deepEqual(plain(G.checkList(limits, [{ name: 'a', cpu: -1, mem: 'x' }])), [
    { row: 0, col: -1, msg: '"cpu": -1 is below minimum 0' },
    { row: 0, col: -1, msg: '"mem": "x" is not a whole number' },
  ]);
  assert.deepEqual(plain(G.checkList(tags, [{ any: { x: [1] } }])), [], 'any value for keys left open');
});

test('a pasted block is split by tabs and new lines', () => {
  assert.deepEqual(G.pasted('a\t1\r\nb\t2\n\n'), [
    ['a', '1'],
    ['b', '2'],
  ]);
});

test("a server's error names its item and property", () => {
  assert.deepEqual(G.placed('[2].port: "x" is not a whole number'), { item: 2, prop: 'port', msg: '"x" is not a whole number' });
  assert.deepEqual(G.placed('[0]: "qa" is not one of "dev", "prod"'), { item: 0, prop: '', msg: '"qa" is not one of "dev", "prod"' });
  assert.equal(G.placed('items 0 and 1 are equal'), null);
});

test('a field gives the spec of its grid', () => {
  assert.deepEqual(plain(G.specOf({ name: 'p', type: 'array', items: { type: 'integer' }, min_items: 1, max_items: 4, unique_items: true })), { type: 'integer', unique: true, min: 1, max: 4 });
  assert.deepEqual(plain(G.specOf({ name: 'p', type: 'array', items: { type: 'integer', minimum: 1, maximum: 9 } })), { type: 'integer', minimum: 1, maximum: 9 }, 'the bounds of an item');
  assert.deepEqual(plain(G.columns(G.specOf({ name: 'p', type: 'array', items: { type: 'string', pattern: '^a' } }))), [{ name: '', type: 'string', pattern: '^a' }]);
  assert.deepEqual(plain(envs), { type: 'string', enum: ['dev', 'prod'], unique: true });
  assert.deepEqual(plain(G.specOf({ name: 'old', type: 'array', enum: ['x'] })), { type: 'string', enum: ['x'] }, 'a field of an older server');
});

test('a column a person adds takes the type of its values, and offers the values it may hold', () => {
  const open: looprail.grid.Spec = { type: 'object', extra: { type: '' } };
  assert.deepEqual(plain(G.freeColumn(open, 'n', [1, 2.5])), { name: 'n', type: 'number', free: true });
  assert.deepEqual(plain(G.freeColumn(open, 'b', [true, false])), { name: 'b', type: 'boolean', free: true });
  assert.deepEqual(plain(G.freeColumn(open, 'm', [1, 'x'])), { name: 'm', type: 'json', free: true }, 'values of two types');
  assert.deepEqual(plain(G.freeColumn(open, 'e')), { name: 'e', type: 'auto', free: true }, 'no values');
  assert.deepEqual(plain(G.freeColumn({ type: 'object', extra: { type: 'integer', minimum: 0 } }, 'k', ['x'])), { type: 'integer', minimum: 0, name: 'k', free: true }, "the schema's type of the other keys");
  assert.deepEqual(plain(G.columns(open)), [{ name: '', type: 'auto', free: true }], 'an object of open keys starts with one column');

  assert.equal(G.kindOf({ name: 'a', type: 'string', enum: ['x'] }), 'choice');
  assert.equal(G.kindOf({ name: 'a', type: 'number' }), 'number');
  assert.deepEqual(G.choices({ name: 'a', type: 'string', enum: ['x', 'y'] }), ['x', 'y']);
  assert.deepEqual(G.choices({ name: 'a', type: 'boolean' }), ['true', 'false']);
  assert.deepEqual(G.choices({ name: 'a', type: 'string' }), []);
  assert.deepEqual(
    G.kinds.map(([k]) => k),
    ['auto', 'string', 'number', 'boolean', 'json', 'choice'],
  );
  assert.equal(G.quoted('a"b'), '"a\\"b"');
  assert.ok(G.blankRow(['', '  ', '\t']));
  assert.ok(!G.blankRow(['', 'x']));
});

test('edits take the sheet to the list the answer posts: a paste adds items, the last row is emptied, and no sheet given is changed', () => {
  const cols = G.columns(hosts);
  let sheet: looprail.grid.Sheet = { cols, rows: [cols.map(() => '')] };
  const given = sheet;
  let e = G.edit(hosts, sheet, { type: 'paste', row: 0, col: 0, text: 'db\t5432\ncache\t6379\n' });
  assert.deepEqual([e.focus, e.note], [{ row: 1, col: 0 }, 'Pasted 2 rows.']);
  sheet = e.sheet;
  assert.deepEqual(given.rows, [cols.map(() => '')], 'the edit changed the sheet it was given');
  sheet = G.edit(hosts, sheet, { type: 'cell', row: 1, col: 1, text: '6380' }).sheet;
  e = G.edit(hosts, sheet, { type: 'addRow', after: 1, col: 1 });
  assert.deepEqual(e.focus, { row: 2, col: 1 });
  sheet = G.edit(hosts, e.sheet, { type: 'cell', row: 2, col: 0, text: 'queue' }).sheet;
  sheet = G.edit(hosts, sheet, { type: 'removeRow', row: 0, col: 0 }).sheet;
  assert.deepEqual(G.read(hosts, sheet.rows, sheet.cols).value, [{ name: 'cache', port: 6380 }, { name: 'queue' }]);
  // The only row left is emptied, never removed.
  let one: looprail.grid.Sheet = { cols, rows: [['x', '1', '', '']] };
  one = G.edit(hosts, one, { type: 'removeRow', row: 0, col: 2 }).sheet;
  assert.deepEqual(one.rows, [cols.map(() => '')]);
});

test('a column added or removed keeps every row in step, and Add from list keeps the items typed', () => {
  const free: looprail.grid.Spec = { type: 'object', columns: [], extra: { type: '' } };
  let sheet: looprail.grid.Sheet = { cols: G.columns(free), rows: [['a'], ['b']] };
  let e = G.edit(free, sheet, { type: 'addColumn' });
  assert.deepEqual([e.focus, e.note, e.sheet.rows], [{ row: -1, col: sheet.cols.length }, 'Added column ' + (sheet.cols.length + 1) + ': name its key.', sheet.rows.map((r) => r.concat(''))]);
  sheet = e.sheet;
  e = G.edit(free, sheet, { type: 'removeColumn', col: 0 });
  assert.equal(e.sheet.cols.length, sheet.cols.length - 1);
  assert.ok(e.sheet.rows.every((r) => r.length === e.sheet.cols.length));
  const picked = G.edit(envs, { cols: G.columns(envs), rows: [['dev'], ['']] }, { type: 'pick', values: ['prod'] });
  assert.deepEqual([picked.sheet.rows, picked.note, picked.focus], [[['dev'], ['prod']], 'Added 1 item.', { row: 1, col: 0 }]);
});
