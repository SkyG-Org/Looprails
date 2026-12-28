// Tests of data.ts: the files a page starts from, the dive through looprail
// steps, the stops of a file, the blocks of its Setup page and its state
// keys, from a definition document.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { data } = load('linemap/data').linemap;

type StepDef = looprail.linemap.data.StepDef;
type FileDef = looprail.linemap.data.FileDef;
type Definition = looprail.linemap.data.Definition;

let n = 0;
const step = (name: string, extra?: Partial<StepDef>): StepDef => ({
  name,
  kind: 'shell',
  number: ++n,
  needs: [],
  gate: false,
  limit_keys: [],
  keys: [],
  reads: [],
  reads_state_file: false,
  outputs: [],
  state_update: [],
  ...extra,
});
const file = (path: string, steps: StepDef[], extra?: Partial<FileDef>): FileDef => ({
  path,
  name: path.replace(/\.toml$/, ''),
  spec_version: '1.3.0',
  format: 'toml',
  source: '',
  steps,
  ...extra,
});
const doc = (files: FileDef[], extra?: Partial<Definition>): Definition => ({
  version: '1',
  root: files[0]?.path || '',
  files: Object.fromEntries(files.map((f) => [f.path, f])),
  hidden: '‹hidden›',
  ...extra,
});

test('parse reads the block as the document', () => {
  const d = doc([file('a.toml', [step('x')])]);
  assert.deepEqual(data.parse(JSON.stringify(d)), d);
});

test('a page starts from the root, or from each file of the folder that loaded, once each', () => {
  const a = file('a.toml', []);
  const b = file('b.toml', []);
  assert.deepEqual(data.keys(doc([a, b])), ['a.toml']);
  assert.deepEqual(data.keys(doc([a], { root: 'gone.toml' })), []);
  const entries = [{ key: 'b.toml', path: 'b.toml' }, { path: 'bad.toml', errors: 'no' }, { key: 'a.toml', path: 'a.toml' }, { key: 'b.toml', path: 'again/b.toml' }, { key: 'x.toml', path: 'x.toml' }];
  assert.deepEqual(data.keys(doc([a, b], { root: '', folder: { path: '.', entries } })), ['b.toml', 'a.toml']);
});

test('a dive follows the looprail steps of the path, and ends on one that runs no file', () => {
  const c = file('c.toml', [step('leaf')]);
  const b = file('b.toml', [step('deeper', { kind: 'looprail', runs: { file: 'c.toml', path: 'sub/c.toml' } }), step('plain')]);
  const a = file('a.toml', [step('child', { kind: 'looprail', runs: { file: 'b.toml', path: 'b.toml' } }), step('lost', { kind: 'looprail', runs: { file: 'gone.toml', path: 'gone.toml' } })]);
  const d = doc([a, b, c]);
  assert.equal(data.at(d, 'a.toml', []), a);
  assert.equal(data.at(d, 'a.toml', ['child']), b);
  assert.equal(data.at(d, 'a.toml', ['child', 'deeper']), c);
  assert.equal(data.at(d, 'a.toml', ['child', 'plain']), null, 'a step that runs no looprail');
  assert.equal(data.at(d, 'a.toml', ['lost']), null, 'a file the document does not hold');
  assert.equal(data.at(d, 'a.toml', ['nope']), null);
  assert.equal(data.at(d, 'gone.toml', []), null);
  assert.equal(data.keyOf(d, c), 'c.toml');
  assert.equal(data.keyOf(d, file('c.toml', [])), '', 'keyOf finds the file itself, not one like it');
});

test('the stops of a file are its steps and the two termini', () => {
  const f = file('a.toml', [step('x')]);
  assert.equal(data.step(f, 'x')?.name, 'x');
  assert.equal(data.step(f, 'y'), undefined);
  assert.equal(data.step(null, 'x'), undefined);
  assert.deepEqual(
    ['x', 'inputs', 'outputs', 'y'].map((id) => data.isStop(f, id)),
    [true, true, true, false],
  );
});

test('the Setup page blocks a link can go to, env always among them', () => {
  const span = { start: 1, end: 2 };
  assert.deepEqual(data.blocks(file('a.toml', [])), ['env']);
  const f = file('a.toml', [], {
    tmpdirs: ['SCRATCH'],
    config: [{ key: 'harness', value: 'x' }],
    inputs: [{ name: 'i', group: 'static', read_by: [] }],
    limits: [{ key: 'k', max_parallel: 1, steps: [] }],
    agents: [{ name: 'g', lifetime: 'run', llm: [], steps: [], operator: false }],
    operator: { agent: 'g' },
    outputs: [{ name: 'o', from: '' }],
    tables: [{ name: 'metadata', source_span: span }, { name: 'config', source_span: span }, { name: 'extra', source_span: span }],
  });
  assert.deepEqual(data.otherTables(f).map((t) => t.name), ['extra'], '[metadata] and [config] show as fields');
  assert.deepEqual(data.blocks(f), ['config.tmpdirs', 'config', 'env', 'inputs', 'limits', 'agents', 'operator', 'outputs', 'extra']);
});

test('a state key is one the file declares', () => {
  const k = { name: 'count', set_by: [], appended_by: [], read_by: [], file_read_by: [], outputs: [] };
  assert.equal(data.isState(file('a.toml', [], { state: [k] }), 'count'), true);
  assert.equal(data.isState(file('a.toml', [], { state: [k] }), 'other'), false);
  assert.equal(data.isState(file('a.toml', []), 'count'), false);
});
