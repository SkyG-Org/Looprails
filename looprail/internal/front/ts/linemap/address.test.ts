// Tests of address.ts: the page's address, read against the definition
// document and written back.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { address } = load('linemap/data', 'linemap/address').linemap;

type StepDef = looprail.linemap.data.StepDef;
type FileDef = looprail.linemap.data.FileDef;
type StateDef = looprail.linemap.data.StateDef;
type Definition = looprail.linemap.data.Definition;

const stateDef = (name: string): StateDef => ({ name, set_by: [], appended_by: [], read_by: [], file_read_by: [], outputs: [] });
const step = (name: string, extra?: Partial<StepDef>): StepDef => ({
  name,
  kind: 'shell',
  number: 1,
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
  name: path,
  spec_version: '1.3.0',
  format: 'toml',
  source: '',
  steps,
  ...extra,
});
const doc: Definition = {
  version: 'dev',
  root: 'a.toml',
  hidden: '‹hidden›',
  files: {
    'a.toml': file(
      'a.toml',
      [step('list'), step('each', { kind: 'looprail', runs: { file: 'b.toml', path: 'b.toml' } })],
      {
        state: [stateDef('seen')],
        config: [{ key: 'enable_nix', value: true }],
        tables: [
          { name: 'config', source_span: { start: 1, end: 2 } },
          { name: 'mcp-servers.tracker', source_span: { start: 3, end: 4 } },
        ],
      },
    ),
    'b.toml': file('b.toml', [step('work')], { state: [stateDef('done')] }),
  },
};
const folder: Definition = {
  ...doc,
  root: '',
  folder: {
    path: 'dir',
    entries: [{ path: 'bad.toml', errors: 'no' }, { key: 'a.toml', path: 'a.toml' }, { key: 'b.toml', path: 'b.toml' }],
  },
};

test('a page with no address shows the Line map of the root', () => {
  const p = address.read('', doc);
  assert.deepEqual(p, address.start(doc));
  assert.equal(p.page, 'map');
  assert.equal(p.file, 'a.toml');
  assert.equal(address.write(p, doc), '#map');
});

test('each page opens by its name, and the State page at a key', () => {
  for (const page of ['map', 'state', 'setup']) assert.equal(address.read('#' + page, doc).page, page);
  const p = address.read('#state=seen', doc);
  assert.equal(p.page, 'state');
  assert.equal(p.state, 'seen');
  assert.equal(address.write(p, doc), '#state=seen');
  assert.equal(address.read('#state=nothing', doc).state, null);
  assert.equal(address.read('#nowhere', doc).page, 'map');
});

test('a part that names nothing in the document is dropped', () => {
  const p = address.read('#setup&at=nowhere&layers=facts+none+cond+facts&sel=list/x&touch=nothing&card=1&view=other&block=nowhere&file=b.toml', doc);
  assert.deepEqual(p, { ...address.start(doc), page: 'setup', layers: ['cond', 'facts'] });
  assert.equal(address.write(p, doc), '#setup&layers=cond+facts');
  assert.equal(address.read('#map&at=list', doc).at.length, 0, 'a step that runs no looprail');
  assert.equal(address.read('#map&at=%E0%A4%A', doc).at.length, 0, 'a part that does not decode');
});

test('every part reads back as it was written', () => {
  for (const hash of ['#map&at=each&sel=each/work&card=1&view=toml', '#map&layers=state&touch=seen', '#setup&block=config', '#map&sel=outputs', '#state=done&at=each', '#state=seen&sel=list']) {
    assert.equal(address.write(address.read(hash, doc), doc), hash);
  }
});

test('a view comes only with an open full card or the overview', () => {
  for (const hash of ['#map&sel=list&view=toml', '#state&view=toml', '#setup&view=toml']) {
    const p = address.read(hash, doc);
    assert.equal(p.view, 'card', hash);
    assert.equal(address.write(p, doc), hash.replace('&view=toml', ''));
  }
  const o = address.read('#map&view=toml', doc);
  assert.equal(o.view, 'toml', "the overview's view");
  assert.equal(address.write(o, doc), '#map&view=toml');
  assert.equal(address.write({ ...o, page: 'state' }, doc), '#state');
  const p = address.read('#map&sel=list&card=1&view=toml', doc);
  assert.equal(address.write({ ...p, card: false }, doc), '#map&sel=list');
  assert.equal(address.write({ ...p, sel: null, card: false }, doc), '#map&view=toml');
});

test('the spotlight and the marks of a state key exclude each other', () => {
  const p = address.read('#map&sel=list&touch=seen', doc);
  assert.equal(p.sel, 'list');
  assert.equal(p.touch, null);
});

test('a stop of a looprail dived into dives there, and one beside the dive is dropped', () => {
  assert.deepEqual(address.read('#map&sel=each/work', doc).at, ['each']);
  const p = address.read('#map&at=each&sel=list', doc);
  assert.deepEqual(p.at, ['each']);
  assert.equal(p.sel, null);
  assert.equal(address.read('#map&sel=list&card=0', doc).card, false);
});

test('a folder shows the file it names, else the first that loaded', () => {
  assert.equal(address.read('', folder).file, 'a.toml');
  const p = address.read('#map&file=b.toml', folder);
  assert.equal(p.file, 'b.toml');
  assert.equal(address.write(p, folder), '#map&file=b.toml');
  assert.equal(address.read('#map&file=bad.toml', folder).file, 'a.toml');
});

test('block names a block of the Setup page of the looprail shown', () => {
  for (const block of ['config', 'env', 'mcp-servers.tracker']) assert.equal(address.read('#setup&block=' + encodeURIComponent(block), doc).block, block);
  for (const block of ['metadata', 'inputs', 'config.tmpdirs', 'nowhere']) assert.equal(address.read('#setup&block=' + block, doc).block, null, block);
  assert.equal(address.read('#state&block=env', doc).block, null, 'only the Setup page has blocks');
  assert.equal(address.read('#setup&at=each&block=env', doc).block, 'env');
  assert.equal(address.read('#setup&at=each&block=config', doc).block, null, "the child's Setup page has no Config block");
});

test('each address the shell can open shows its page and writes itself back', () => {
  const cases: [string, string, looprail.linemap.address.Page, string][] = [
    ['map', '#map', 'map', '#map'],
    ['state', '#state', 'state', '#state'],
    ['setup', '#setup', 'setup', '#setup'],
    ['state key', '#state=seen', 'state', '#state=seen'],
    ['a pick', '#state&sel=each&card=1', 'state', '#state&sel=each&card=1'],
    ['dived in', '#setup&at=each', 'setup', '#setup&at=each'],
    ['unknown page', '#nowhere', 'map', '#map'],
  ];
  for (const [name, hash, page, back] of cases) {
    const p = address.read(hash, doc);
    assert.equal(p.page, page, name);
    assert.equal(address.write(p, doc), back, name);
  }
});
