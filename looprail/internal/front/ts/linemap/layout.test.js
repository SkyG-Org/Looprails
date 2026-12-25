// Tests of layout.ts and words.ts: the stages, the needs drawn, the tracks,
// the lanes, the fan count and the glance, from a definition document.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { layout, words } = require('../load.js').load('linemap/data', 'linemap/layout', 'linemap/words').linemap;

let n = 0;
const step = (name, extra) => ({ name, kind: 'shell', number: ++n, needs: [], gate: false, limit_keys: [], keys: [], reads: [], reads_state_file: false, outputs: [], state_update: [], ...extra });
const file = (steps, extra) => ({ path: 'a.toml', name: 'A', spec_version: '1.3.0', format: 'toml', source: '', steps, ...extra });
const tracks = (f) => [...new Set(layout.edges(f).map((e) => e.of.join('>')))].sort();

test('a step sits one stage past the last of its needs', () => {
  const f = file([step('a'), step('b', { needs: ['a'] }), step('c', { needs: ['a', 'b'] }), step('d')]);
  assert.deepEqual(Object.fromEntries(layout.stages(f)), { a: 1, b: 2, c: 3, d: 1 });
  assert.equal(layout.of(f).stages, 3);
});

test('a need another need implies is not drawn', () => {
  const f = file([step('a'), step('b', { needs: ['a'] }), step('c', { needs: ['a', 'b'] })]);
  assert.deepEqual(layout.drawn(f).get('c'), ['b']);
  assert.deepEqual(tracks(f), ['a>b', 'b>c', 'c>outputs', 'inputs>a']);
});

test('every step no step needs is joined to outputs, over lanes of its own', () => {
  const f = file([step('a'), step('b', { needs: ['a'] }), step('c', { needs: ['b'] }), step('side', { needs: ['a'] })]);
  assert.deepEqual(tracks(f), ['a>b', 'a>side', 'b>c', 'c>outputs', 'inputs>a', 'side>outputs']);
  const L = layout.of(f);
  const pieces = L.edges.filter((e) => e.of.join('>') === 'side>outputs');
  assert.equal(pieces.length, 2, 'side is in stage 2 and outputs in stage 4, a lane of its own in stage 3 between');
  assert.ok(pieces.slice(1).every((e) => !L.nodes.get(e.a).real));
  assert.equal(L.nodes.get('a').outs, 2);
  assert.equal(L.nodes.get('outputs').ins, 2);
});

test('the line runs stage by stage, lane by lane, its stages centred', () => {
  const f = file([step('a'), step('b', { needs: ['a'] }), step('c', { needs: ['a'] }), step('d', { needs: ['b', 'c'] })]);
  const L = layout.of(f);
  assert.deepEqual(L.order, ['inputs', 'a', 'b', 'c', 'd', 'outputs']);
  assert.deepEqual([L.nodes.get('b').pos, L.nodes.get('c').pos], [-0.5, 0.5]);
});

test('a looprail with no step joins its termini', () => {
  assert.deepEqual(tracks(file([])), ['inputs>outputs']);
  assert.deepEqual(layout.of(file([])).order, ['inputs', 'outputs']);
});

test('the layout ends on a cycle of needs', () => {
  const f = file([step('a', { needs: ['b'] }), step('b', { needs: ['a'] })]);
  assert.ok(layout.of(f).order.includes('a'));
});

test('a for_each fans into what the file allows at once, or three', () => {
  const limits = [{ key: 'shell', max_parallel: 4, steps: [] }, { key: 'free', max_parallel: 0, steps: [] }];
  const each = (extra) => step('x', { for_each: { text: '{{ inputs.items }}' }, ...extra });
  const fan = (s, extra) => layout.fanCount(file([s], { limits, ...extra }), s);
  assert.equal(fan(each({ limit_keys: ['shell'] })), 4);
  assert.equal(fan(each({ limit_keys: ['shell'], for_each: { text: '', max_items: 2 } })), 2);
  assert.equal(fan(each({ limit_keys: ['free'] })), 3, 'a max_parallel of 0 caps nothing');
  assert.equal(fan(each({ for_each: { text: '', max_items: 1 } })), 2);
  assert.equal(fan(each({ for_each: { text: '', max_items: 30 } })), 8);
  assert.equal(fan(each({})), 3);
  assert.equal(fan(each({ kind: 'looprail', runs: { file: 'b.toml', path: 'b.toml' } })), 0);
  assert.equal(fan(step('y')), 0);
  assert.equal(layout.eachAtOnce(file([each({})]), each({})), null);
});

test('a step unlocks the steps that need it, and starts with the others of its stage', () => {
  const f = file([step('a'), step('b', { needs: ['a'] }), step('c', { needs: ['a'] }), step('d', { needs: ['b', 'c'] }), step('e')]);
  assert.deepEqual(layout.dependents(f, 'a'), ['b', 'c']);
  assert.deepEqual(layout.dependents(f, 'd'), []);
  assert.deepEqual(layout.atOnce(f, 'b'), ['c']);
  assert.deepEqual(layout.atOnce(f, 'a'), ['e']);
  assert.deepEqual(layout.atOnce(f, 'd'), []);
  assert.deepEqual(layout.atOnce(f, 'inputs'), []);
});

test('the glance leaves out what is zero, and states no number the file does not give', () => {
  const f = file([
    step('list'),
    step('spread', { needs: ['list'], for_each: { text: '' } }),
    step('ask', { kind: 'human', needs: ['list'] }),
    step('check', { kind: 'shell-gate', gate: true, needs: ['spread', 'ask'], on_fail: { step: 'list', ahead: false } }),
    step('vet', { kind: 'shell-gate', gate: true, needs: ['check'], on_fail: { step: 'mend', ahead: true } }),
    step('mend', { needs: ['vet'] }),
    step('child', { kind: 'looprail', needs: ['mend'] }),
  ]);
  assert.deepEqual(words.glance(f), ['7 steps in 6 stages', 'up to 2 at once', '2 gates', '1 way back', '1 way on', '1 ask of a person', '1 nested looprail']);
  assert.deepEqual(words.glance(file([step('one', { for_each: { text: '' } })])), ['1 step in 1 stage']);
  assert.deepEqual(words.glance(file([step('one', { for_each: { text: '', max_items: 5 } })])), ['1 step in 1 stage', 'up to 5 at once']);
  assert.deepEqual(words.glance(file([])), ['no steps']);
});

test('an output travels when steps of two or more later stages read it', () => {
  const reads = (from, name, key) => [{ scope: 'steps', step: from, field: 'outputs', name, in: [key] }];
  const out = (name, read_by) => ({ name, own: true, read_by });
  const f = file([
    step('make', { outputs: [out('plan', ['near', 'far']), out('note', ['near', 'twin'])] }),
    step('near', { needs: ['make'], reads: [...reads('make', 'plan', 'brief'), ...reads('make', 'note', 'ask')] }),
    step('twin', { needs: ['make'], reads: reads('make', 'note', 'run') }),
    step('far', { needs: ['near'], reads: [{ scope: 'steps', step: 'make', field: 'outputs', name: '', in: ['url'] }] }),
  ]);
  assert.deepEqual(layout.lives(f), [{ step: 'make', output: 'plan', kind: 'shell', readers: [{ step: 'near', in: ['brief'] }, { step: 'far', in: ['url'] }] }]);
});
