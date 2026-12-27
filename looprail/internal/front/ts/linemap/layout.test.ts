// Tests of layout.ts and words.ts: the stages, the needs drawn, the tracks,
// the lanes, the fan count and the glance, from a definition document.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { layout, words } = load('linemap/data', 'linemap/layout', 'linemap/words').linemap;

type StepDef = looprail.linemap.data.StepDef;
type FileDef = looprail.linemap.data.FileDef;
type AgentDef = looprail.linemap.data.AgentDef;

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
const file = (steps: StepDef[], extra?: Partial<FileDef>): FileDef => ({
  path: 'a.toml',
  name: 'A',
  spec_version: '1.3.0',
  format: 'toml',
  source: '',
  steps,
  ...extra,
});
const tracks = (f: FileDef): string[] => [...new Set(layout.edges(f).map((e) => e.of.join('>')))].sort();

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
  assert.ok(pieces.slice(1).every((e) => !L.nodes.get(e.a)?.real));
  assert.equal(L.nodes.get('a')?.outs, 2);
  assert.equal(L.nodes.get('outputs')?.ins, 2);
});

test('the line runs stage by stage, lane by lane, its stages centred', () => {
  const f = file([step('a'), step('b', { needs: ['a'] }), step('c', { needs: ['a'] }), step('d', { needs: ['b', 'c'] })]);
  const L = layout.of(f);
  assert.deepEqual(L.order, ['inputs', 'a', 'b', 'c', 'd', 'outputs']);
  assert.deepEqual([L.nodes.get('b')?.pos, L.nodes.get('c')?.pos], [-0.5, 0.5]);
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
  const each = (extra: Partial<StepDef>): StepDef => step('x', { for_each: { text: '{{ inputs.items }}' }, ...extra });
  const fan = (s: StepDef, extra?: Partial<FileDef>): number => layout.fanCount(file([s], { limits, ...extra }), s);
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
  const reads = (from: string, name: string, key: string): StepDef['reads'] => [{ scope: 'steps', step: from, field: 'outputs', name, in: [key] }];
  const out = (name: string, read_by: string[]): StepDef['outputs'][number] => ({ name, own: true, read_by });
  const f = file([
    step('make', { outputs: [out('plan', ['near', 'far']), out('note', ['near', 'twin'])] }),
    step('near', { needs: ['make'], reads: [...reads('make', 'plan', 'brief'), ...reads('make', 'note', 'ask')] }),
    step('twin', { needs: ['make'], reads: reads('make', 'note', 'run') }),
    step('far', { needs: ['near'], reads: [{ scope: 'steps', step: 'make', field: 'outputs', name: '', in: ['url'] }] }),
  ]);
  const [life, ...rest] = layout.lives(f);
  assert.deepEqual(rest, []);
  assert.deepEqual(
    { what: life.what, name: life.name, colour: life.colour, source: life.source, whole: life.whole, spots: life.spots, steps: life.steps },
    { what: 'output', name: 'make.plan', colour: '--f-shell', source: 'steps.make.outputs.plan', whole: false, spots: false, steps: ['make', 'near', 'far'] },
  );
  assert.deepEqual([life.step, life.output, life.kind, life.readers], ['make', 'plan', 'shell', [{ step: 'near', in: ['brief'] }, { step: 'far', in: ['url'] }]]);
});

test('the temp folders and each agent a step uses or the operator is live across the line', () => {
  const agent = (name: string, lifetime: string, operator = false): AgentDef => ({ name, lifetime, llm: [], steps: [], operator });
  const f = file([step('a', { agent: 'once' }), step('b', { needs: ['a'], agent: 'each' }), step('c', { needs: ['b'], agent: 'odd' })], {
    tmpdirs: ['SCRATCH', 'CACHE'],
    agents: [agent('once', 'run'), agent('each', 'item'), agent('odd', 'forever'), agent('idle', 'step'), agent('boss', 'run', true)],
  });
  const got = layout.lives(f).map((l) => [l.what, l.name, l.colour, l.source, l.text, l.whole, l.spots, l.steps.join()]);
  assert.deepEqual(got, [
    ['tmpdirs', 'SCRATCH · CACHE', '--edge', '[config.tmpdirs]', "2 temp folders of the run's own, made before the first step and removed when the run ends", true, false, ''],
    ['agent', 'once', '--f-agent', 'lifetime = "run"', 'one session for the whole run', true, false, 'a'],
    ['agent', 'each', '--f-agent', 'lifetime = "item"', 'a new session for each for_each item', false, true, 'b'],
    ['agent', 'odd', '--f-agent', 'lifetime = "forever"', 'lifetime forever', false, true, 'c'],
    ['agent', 'boss', '--f-agent', 'lifetime = "run"', "one session for the whole run; the run's operator", true, false, ''],
  ]);
  assert.deepEqual(layout.lives(file([], { tmpdirs: ['SCRATCH'] })), [], 'a looprail with no step has no line to live along');
});

test('the zones of the Conditions layer', () => {
  const when = (w: string, extra?: Partial<StepDef>): Partial<StepDef> => ({ needs: ['a'], when: w, ...extra });
  const zones = (f: FileDef): [number, string, string | null, string, string, string | null][] =>
    layout.groups(f).map((g) => [g.stage, g.steps.join(), g.fan, g.top, g.bottom, g.skip && g.skip.join('>')]);
  const shared = file([step('a'), step('b', when('{{ inputs.mode == "x" }}')), step('c', when('{{ inputs.mode == "x" }}')), step('d', { needs: ['b', 'c'] })]);
  assert.deepEqual(zones(shared), [[2, 'b,c', null, 'when mode = "x" · 2 at once', 'all 2 join · or all skipped', 'a>d']]);
  const free = file([step('a'), step('b', { needs: ['a'] }), step('c', { needs: ['a'] }), step('d', { needs: ['b'] })]);
  assert.deepEqual(zones(free), [[2, 'b,c', null, '2 at once', '', null]], 'no step needs both, so none joins them');
  const one = file([
    step('a'),
    step('b', when('{{ state.x == 1 }}', { one_of: ['c'] })),
    step('c', when('{{ state.x == 2 }}', { one_of: ['b'] })),
    step('d', { needs: ['b', 'c'] }),
  ]);
  assert.deepEqual(zones(one), [[2, 'b,c', null, 'one of 2', '', null]]);
  const half = file([step('a'), step('b', when('{{ state.x == 1 }}', { one_of: ['c'] })), step('c', when('{{ state.x == 2 }}')), step('d', { needs: ['b', 'c'] })]);
  assert.deepEqual(zones(half), [[2, 'b,c', null, '2 at once', 'all 2 join', null]], 'one_of must name every other step of the stage');
  const limits = [{ key: 'shell', max_parallel: 3, steps: [] }];
  const fans = file([step('a', { for_each: { text: '' }, limit_keys: ['shell'] }), step('b', { needs: ['a'], for_each: { text: '' } })], { limits });
  assert.deepEqual(zones(fans), [
    [1, 'a', 'a', 'for each item · up to 3 at once', 'all join', null],
    [2, 'b', 'b', 'for each item', 'all join', null],
  ]);
});

test('a when in a few words', () => {
  for (const [w, want] of [
    ["{{ steps.review.outputs.verdict == 'ok' }}", "verdict = 'ok'"],
    ['{{ inputs.mode != "quick" && state.count }}', 'mode ≠ "quick" and count'],
    ['{{ a || b }}', 'a or b'],
    ['plain', 'plain'],
  ])
    assert.equal(words.whenWords(w), want, w);
});

test('the short facts of a stop', () => {
  const out = (name: string): StepDef['outputs'][number] => ({ name, own: true, read_by: [] });
  const f = file(
    [
      step('wait', { kind: 'wait', until: { condition: 'signal', text: '' }, timeout: '1h' }),
      step('gate', { kind: 'shell-gate', keys: [{ key: 'accept_exit', role: 'toml', text: 'accept_exit = [0, 1]' }, { key: 'cwd', role: 'path', text: 'work' }] }),
      step('ask', { kind: 'human', keys: [{ key: 'input', role: 'toml', text: 'input = { kind = "confirm" }' }] }),
      step('code', { kind: 'agent', agent: 'coder', brief: { path: 'briefs/code.md', text: '' }, for_each: { text: '', max_items: 1 } }),
      step('sort', { kind: 'decision-model', keys: [{ key: 'decision-model', role: 'toml', text: 'decision-model = { name = "sorter" }' }] }),
      step('post', { kind: 'api', keys: [{ key: 'method', role: 'template', text: 'POST' }] }),
      step('make', { outputs: [out('a'), out('b'), out('c'), out('d')] }),
      step('quiet'),
    ],
    { inputs: [{ name: 'x', group: '', read_by: [] }], outputs: [] },
  );
  const facts = Object.fromEntries(['inputs', 'outputs', ...f.steps.map((s) => s.name)].map((id) => [id, words.facts(f, id)]));
  assert.deepEqual(facts, {
    inputs: ['x'],
    outputs: ['gives nothing back'],
    wait: ['until signal', 'timeout 1h'],
    gate: ['accept_exit 0, 1', 'cwd work'],
    ask: ['confirm'],
    code: ['coder', 'brief code.md', 'for_each · at most 1 item'],
    sort: ['sorter'],
    post: ['POST'],
    make: ['gives a, b, c, …'],
    quiet: [],
  });
  assert.deepEqual(words.facts(file([]), 'inputs'), ['takes no input']);
});
