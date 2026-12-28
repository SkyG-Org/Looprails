// Tests of legend.ts: the key to the map, folded unless it was open, with
// the shape of inputs and of each kind the looprail uses, the tracks, the
// marks and the state marks, each in its own words.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { legend } = load('common/escape', 'common/kit', 'linemap/data', 'linemap/marks', 'linemap/legend').linemap;

type StepDef = looprail.linemap.data.StepDef;
type FileDef = looprail.linemap.data.FileDef;

let n = 0;
const step = (name: string, kind: string): StepDef => ({
  name,
  kind,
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
const file = (steps: StepDef[]): FileDef => ({ path: 'a.toml', name: 'A', spec_version: '1.3.0', format: 'toml', source: '', steps });
const text = (html: string): string => html.replace(/<[^>]+>/g, '').trim();

// group is the markup of each item of the key's group name.
const group = (html: string, name: string): string[] => {
  const g = html.split('<div class="lg" data-group="' + name + '">')[1]?.split('</div>')[0] || '';
  return g.split('<span class="lgi">').slice(1);
};
const items = (html: string, name: string): string[] => group(html, name).map(text);

const f = file([step('a', 'shell'), step('b', 'agent'), step('c', 'shell'), step('d', 'shell-gate')]);

test('G1: the key is folded under "Key to the map" unless it was open', () => {
  assert.match(legend.html(f, false), /^<details><summary>Key to the map<\/summary>.*<\/details>$/);
  assert.match(legend.html(f, true), /^<details open><summary>Key to the map<\/summary>/);
  assert.deepEqual([...legend.html(f, false).matchAll(/data-group="([^"]+)"/g)].map((m) => m[1]), ['Kinds', 'Tracks', 'Marks', 'State']);
});

test('G2: the kinds are inputs, then each kind the looprail uses once, each with its shape', () => {
  const html = legend.html(f, false);
  assert.deepEqual(items(html, 'Kinds'), ['inputs', 'shell', 'agent', 'shell-gate']);
  for (const item of group(html, 'Kinds')) assert.match(item, /^<span class="k-[\w-]+"><svg class="mini k-[\w-]+" width="20" height="20"/);
  assert.deepEqual(items(legend.html(file([]), false), 'Kinds'), ['inputs'], 'a looprail with no step still has the shape of inputs');
});

test('G3: the tracks are needs, a slot of a for_each, the way past and on_fail, each a line', () => {
  const html = legend.html(f, false);
  assert.deepEqual(items(html, 'Tracks'), ['needs', 'one slot of a for_each', 'the way past, when when is false', 'on_fail, the way back']);
  assert.deepEqual(
    group(html, 'Tracks').map((x) => x.match(/<svg class="ln"[^>]*><path class="(e [a-z]+)"/)?.[1]),
    ['e main', 'e thin', 'e skip', 'e fail'],
  );
  assert.doesNotMatch(html, /signal/);
});

test('G4: the marks are fork, join, gate, the dashed ring and the number badge', () => {
  assert.deepEqual(items(legend.html(f, false), 'Marks'), [
    'fork: start together',
    'join: needs all',
    'gate: passes on what it accepts',
    'dashed ring: has a when',
    "1the step's place in the file",
  ]);
});

test('G5: the state marks are sets, appends, a template reads, the whole state file and an output', () => {
  const marks = group(legend.html(f, false), 'State');
  assert.deepEqual(marks.map(text), ['=sets', '+appends', 'a template reads', 'reads the whole state file', '→becomes an output']);
  assert.deepEqual(
    marks.map((x) => x.match(/^<span class="sm ([a-z]+)">/)?.[1]),
    ['w', 'w', 'r', 'im', 'o'],
  );
});
