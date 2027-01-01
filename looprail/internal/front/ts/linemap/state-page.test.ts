// Tests of state-page.ts: the State page of a looprail, its sentence, one
// card per [state.*] key with its schema and default, "Steps on the map",
// its description, who writes and reads it, its outputs and its folded
// lines, and the key the address names ringed. Each is given the document
// and the place it draws from.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const lr = load(
  'common/escape',
  'common/kit',
  'linemap/data',
  'linemap/syntax',
  'linemap/source',
  'linemap/address',
  'linemap/layout',
  'linemap/words',
  'linemap/marks',
  'linemap/card',
  'linemap/state-page',
);
const { statePage } = lr.linemap;

type StepDef = looprail.linemap.data.StepDef;
type FileDef = looprail.linemap.data.FileDef;
type StateDef = looprail.linemap.data.StateDef;

let n = 0;
const step = (name: string): StepDef => ({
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
});
const key = (name: string, extra?: Partial<StateDef>): StateDef => ({ name, set_by: [], appended_by: [], read_by: [], file_read_by: [], outputs: [], ...extra });
const file = (state?: StateDef[]): FileDef => ({
  path: 'a.toml',
  name: 'Tally <A>',
  spec_version: '1.3.0',
  format: 'toml',
  source: 'name = "x"\n[state.count]\nschema = { type = "integer" }\ndefault = 0\n',
  steps: ['init', 'bump', 'note', 'show', 'dump'].map(step),
  state,
});
const text = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const row = (html: string, name: string): string | undefined => html.match(new RegExp('<div data-row="' + name + '"><dt>[^<]*</dt><dd>(.*?)</dd></div>'))?.[1];
const linked = (html: string): string[] => [...html.matchAll(/<a class="sl" [^>]*data-key="([^"]+)"/g)].map((m) => m[1]);

const count = key('count', {
  description: 'How many times it ran.',
  schema: { type: 'integer' },
  default: 0,
  source_span: { start: 2, end: 4 },
  set_by: ['init'],
  appended_by: ['bump'],
  read_by: ['show'],
  file_read_by: ['dump'],
  outputs: ['total'],
});
const idle = key('idle');
const f = file([count, idle]);
// here is the page of f, at the State page's place: on, the key it is at.
const here = (g: FileDef, on: string | null = null): looprail.linemap.address.Here => {
  const d = { version: '1', root: 'a.toml', files: { 'a.toml': g }, hidden: '‹hidden›' };
  return { d, place: { ...lr.linemap.address.start(d), page: 'state', state: on } };
};

test('SP1: the heading and the sentence that names the looprail, or says it keeps no state', () => {
  const page = statePage.page(here(f), f);
  assert.match(page, /^<div class="lmap-pg lmap-state"><div class="lmap-phead" data-head="state"><h2>State<\/h2><p>/);
  assert.equal(text(page.match(/<p>(.*?)<\/p>/)?.[1] || ''), 'The [state.*] keys Tally <A> keeps across its steps, and the steps that touch each.');
  const none = statePage.page(here(file()), file());
  assert.equal(none, '<div class="lmap-pg lmap-state"><div class="lmap-phead" data-head="state"><h2>State</h2><p><b>Tally &lt;A&gt;</b> keeps no state.</p></div></div>', 'no state, no list');
});

test('SP1, SP9: one card per key in file order, the key named ringed', () => {
  const cards = (on: string | null): string[] => [...statePage.page(here(f, on), f).matchAll(/<li class="(skey[^"]*)" data-state="([^"]+)"/g)].map((m) => m[2] + ':' + m[1]);
  assert.deepEqual(cards(null), ['count:skey', 'idle:skey']);
  assert.deepEqual(cards('idle'), ['count:skey', 'idle:skey on']);
  assert.deepEqual(cards('gone'), ['count:skey', 'idle:skey']);
});

test('SP2, SP3, SP4: the name with its schema and default, Steps on the map, the description', () => {
  const card = statePage.key(here(f), f, [], count, false);
  const head = card.match(/<div class="inhead">(.*?)<\/div>/)?.[1] || '';
  assert.match(head, /^<code class="inname">state\.count<\/code> <span class="type">/);
  assert.match(head, /<span class="t-type">integer<\/span>/);
  assert.match(text(head), / default 0Steps on the map$/);
  assert.match(head, /<button type="button" class="lmap-btn chip" data-touch="count" title="Go to the Line map, with the steps that set, append or read state\.count marked">Steps on the map<\/button>$/);
  assert.match(card, /<p class="idesc">How many times it ran\.<\/p>/);
  const bare = statePage.key(here(f), f, [], idle, false);
  assert.doesNotMatch(bare, /class="idesc"|default/, 'no description, no default');
  assert.doesNotMatch(bare.match(/<div class="inhead">(.*?)<\/div>/)?.[1] || '', /class="type"/, 'no schema, no words for it');
});

test('SP5, SP6, SP7: who writes it, who reads it, and the outputs taken from it', () => {
  const card = statePage.key(here(f), f, ['up'], count, false);
  const written = row(card, 'written') || '';
  assert.deepEqual(linked(written), ['up/init', 'up/bump']);
  assert.equal(text(written), 'init set, bump append');
  const read = row(card, 'read') || '';
  assert.deepEqual(linked(read), ['up/show', 'up/dump']);
  assert.equal(text(read), 'show in a template; dump read the whole state file');
  const out = row(card, 'output') || '';
  assert.deepEqual(linked(out), ['up/outputs']);
  assert.equal(text(out), 'outputs.total');
});

test('SP5, SP6, SP7: a key no step touches says so, and has no output row', () => {
  const card = statePage.key(here(f), f, [], idle, false);
  assert.equal(text(row(card, 'written') || ''), ' no step');
  assert.equal(text(row(card, 'read') || ''), ' no step');
  assert.equal(row(card, 'output'), undefined);
});

test('SP8: the key lines of the file, folded under the format', () => {
  const card = statePage.key(here(f), f, [], count, false);
  const fold = card.match(/<details class="sch"><summary>([^<]*)<\/summary>([\s\S]*)<\/details><\/li>$/);
  assert.equal(fold?.[1], 'TOML');
  assert.match(fold?.[2] || '', /<figure class="srcf"/);
  assert.match(text(fold?.[2] || ''), /\[state\.count\]/);
  assert.match(statePage.key(here(f), { ...f, format: 'json' }, [], idle, false), /<summary>JSON<\/summary><p class="empty">The key has no table of its own in the file\.<\/p><\/details>/);
});
