// Tests of map-wide.ts: the width of each stage, the gap between lanes,
// the stops in their boxes, the tracks with their dots, fans and gate bars
// (L1-L13), and the ledger under the line (S1-S7, F1-F4). The page's theme
// and its definition block are stood in for by stubs: every kind has a
// fill, and the block holds the one child file a nested chip counts.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { globalsOf, load } from '../load.ts';

const lr = load('common/escape', 'common/kit', 'linemap/data', 'linemap/syntax', 'linemap/source', 'linemap/address', 'linemap/layout', 'linemap/words', 'linemap/marks', 'linemap/card', 'linemap/spotlight', 'linemap/map-wide');
const { wide, marks } = lr.linemap;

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
const file = (steps: StepDef[], extra?: Partial<FileDef>): FileDef => ({ path: 'a.toml', name: 'A', spec_version: '1.3.0', format: 'toml', source: '', steps, ...extra });
const all = (html: string, re: RegExp): string[] => [...html.matchAll(re)].map((m) => m.slice(1).join(' '));

const child = file([step('one'), step('two')], { path: 'b.toml', name: 'B' });
const def: Definition = { version: '1', root: 'a.toml', files: { 'b.toml': child }, hidden: '‹hidden›' };
Object.assign(globalsOf(lr), {
  document: { documentElement: {}, getElementById: (id: string) => (id === 'looprail-definition' ? { textContent: JSON.stringify(def) } : null) },
  getComputedStyle: () => ({ getPropertyValue: () => '#123456' }),
});

// a forks to b and c, which the gate d joins; e fans out, capped at 4 by
// its limit.
const f = file(
  [
    step('a'),
    step('b', { needs: ['a'] }),
    step('c', { needs: ['a'] }),
    step('d', { kind: 'shell-gate', gate: true, needs: ['b', 'c'] }),
    step('e', { needs: ['d'], limit_keys: ['shell'], for_each: { text: '{{ inputs.items }}' } }),
  ],
  { limits: [{ key: 'shell', max_parallel: 4, steps: ['e'] }] },
);
const off = marks.shownOf([]);

test('a stage is 100 px, 110 with two lanes, 126 with more, 238 with a fan, 188 with a nested chip', () => {
  assert.deepEqual(wide.columns(f).w, [100, 100, 110, 100, 238, 100]);
  const three = file([step('a'), step('b', { needs: ['a'] }), step('c', { needs: ['a'] }), step('x', { needs: ['a'] })]);
  assert.equal(wide.columns(three).w[2], 126);
  const nest = file([step('n', { kind: 'looprail', runs: { file: 'b.toml', path: 'b.toml' } })]);
  assert.deepEqual(wide.columns(nest).w, [100, 188, 100]);
});

test('the stages sit side by side, and move right for the names of the ledger', () => {
  const line = file([step('a'), step('b', { needs: ['a'] })]);
  assert.deepEqual(wide.columns(line), { w: [100, 100, 100, 100], x: [50, 150, 250, 350], W: 400 });
  assert.deepEqual(wide.columns(line, 200).x, [100, 200, 300, 400], 'the first stage sits past room');
  assert.deepEqual(wide.columns(line, 100).x, [50, 150, 250, 350], 'room that fits moves nothing');
});

test('the lanes are 88 px apart, 168 where a nested chip shares its stage', () => {
  assert.equal(wide.laneGap(f), wide.geo.gap);
  const shared = file([step('a'), step('n', { kind: 'looprail', needs: ['a'], runs: { file: 'b.toml', path: 'b.toml' } }), step('m', { needs: ['a'] })]);
  assert.equal(wide.laneGap(shared), wide.geo.nestGap);
  assert.equal(wide.laneGap(file([step('n', { kind: 'looprail', runs: { file: 'b.toml', path: 'b.toml' } })])), wide.geo.gap, 'alone in its stage');
});

test('L1, L10, L13: one box per stop in line order, at its stage and lane', () => {
  const C = wide.columns(f);
  const h = wide.stops(f, ['up'], C, 88, 'up/d', off);
  assert.deepEqual(all(h, /data-step="([^"]*)"/g), ['inputs', 'a', 'b', 'c', 'd', 'e', 'outputs']);
  assert.deepEqual(all(h, /<div class="sw([^"]*)" style="([^"]*)">/g), [
    ' left:50px;top:-21px',
    ' left:150px;top:-21px',
    ' up left:255px;bottom:23px',
    ' left:255px;top:23px',
    ' left:360px;top:-21px',
    ' fanw left:529px;top:-28.5px',
    ' left:698px;top:-21px',
  ]);
  assert.ok(h.includes('data-key="up/d" data-step="d" aria-pressed="true"'), 'the stop picked is pressed');
  assert.ok(h.includes('<span class="si" style="height:57px">'), 'a fan of 4 is a capsule');
  const nest = file([step('n', { kind: 'looprail', runs: { file: 'b.toml', path: 'flows/b.toml' } })]);
  const nh = wide.stops(nest, [], wide.columns(nest), 88, null, off);
  assert.match(nh, /<div class="sw nestw" style="left:194px;top:-21px"><button class="st stop k-looprail nst"[^]*<\/button><button class="nest" type="button" data-nest="n"/);
  assert.ok(nh.includes('<span>2 steps</span>'));
});

test('L4, L6, L7: one track per edge, one fork dot where tracks leave a stop, one join dot where they meet', () => {
  const { tracks, top } = wide.lines(f, wide.columns(f), 88);
  assert.deepEqual(all(tracks, /<path class="e main" data-a="([^"]*)" data-b="([^"]*)"/g), ['inputs a', 'a b', 'a c', 'b d', 'c d', 'd e', 'e outputs']);
  assert.deepEqual(all(top, /<circle class="jn (fork|join)" data-step="([^"]*)"/g), ['fork a', 'join d']);
  assert.ok(tracks.includes('data-a="inputs" data-b="a" d="M50 0L150 0"'), 'a straight track');
  assert.ok(tracks.includes('data-a="a" data-b="b" d="M150 0L175 0Q187 0 195.4 -8.6L221.6 -35.4Q230 -44 242 -44L255 -44"'), 'a track bends into its lane, half a gap up');
});

test('L8, L10: a gate has its bar, a fan its thin tracks and the dots where they part and meet', () => {
  const { tracks, top } = wide.lines(f, wide.columns(f), 88);
  assert.deepEqual(all(top, /<path class="gate" data-step="([^"]*)" d="([^"]*)"/g), ['d M388 -11L388 11']);
  assert.equal(all(tracks, /<path class="e thin" data-a="e" data-b="e"/g).length, 4, 'as many as its limit lets run at once');
  assert.deepEqual(all(top, /<circle class="jn( join)?" data-fan="e" cx="([^"]*)"/g), [' 447', ' join 611']);
  const free = file([step('e', { for_each: { text: '{{ inputs.items }}' } })]);
  assert.equal(all(wide.lines(free, wide.columns(free), 88).tracks, /class="e thin"/g).length, 3, 'three when the file says nothing');
});

test('S1-S7: no ledger with no layer on; with State one row per key with its marks', () => {
  const g = file([step('a', { number: 1 }), step('b', { number: 2, needs: ['a'] }), step('c', { number: 3, needs: ['a'] }), step('d', { number: 4, needs: ['b', 'c'] })], {
    state: [
      { name: 'notes', set_by: ['a'], appended_by: ['b'], read_by: ['d'], file_read_by: ['c', 'd'], outputs: ['summary'] },
      { name: 'idle', set_by: [], appended_by: [], read_by: [], file_read_by: [], outputs: [] },
    ],
  });
  const C = wide.columns(g);
  assert.deepEqual(wide.ledger(g, off, C, 40), { html: '', svg: '', bottom: 40 });
  const led = wide.ledger(g, marks.shownOf(['state']), C, 40);
  assert.ok(led.html.includes('<span class="cap lc" style="top:62px">State · <code>[state.*]</code></span>'));
  assert.deepEqual(all(led.html, /<button class="srow" type="button" data-state="([^"]*)" aria-pressed="false"[^>]* aria-label="([^"]*)">/g), [
    'notes state.notes: a sets state.notes; b appends to state.notes; a template of d reads state.notes; c reads the whole state file; becomes outputs.summary',
    'idle state.idle: no step touches it',
  ]);
  const notes = led.html.match(/data-state="notes"[^]*?<\/button>/)![0];
  assert.deepEqual(all(notes, /<span class="sm (\w+)" data-how="(\w+)" style="left:([^"]*)px"/g), ['w set 150', 'w append 245', 'r read 360', 'im file 265', 'o output 460'], 'b and c share a stage, 20 px apart');
  assert.deepEqual(all(led.svg, /<path class="sln" data-state="([^"]*)" d="([^"]*)"/g), ['notes M150 86H460'], 'a line joins two or more marks only');
  assert.deepEqual(all(led.html, /<span class="rn" data-g="(\d)"[^>]*>([^<]*)</g), ['1 ·', '2 ·', '3 ·']);
  assert.deepEqual(all(led.svg, /<path class="gd" data-g="(\d)"/g), ['1', '2', '3']);
  assert.deepEqual(all(wide.ledger(g, marks.shownOf(['state', 'facts']), C, 40).html, /<span class="rn" data-g="\d"[^>]*>([^<]*)</g), ['1', '2·3', '4'], 'with Facts on, the numbers of the steps');
  assert.equal(led.bottom, 62 + 24 + 22 + 22 + 4 + 2);
});

test('F1-F4: with Lifetimes on one row per thing that lives across stops', () => {
  const reads = (name: string): StepDef['reads'] => [{ scope: 'steps', step: 'a', field: 'outputs', name, in: [name === 'o' ? 'run' : 'brief'] }];
  const g = file(
    [
      step('a', { agent: 'once', outputs: [{ name: 'o', own: true, read_by: ['b', 'c'] }] }),
      step('b', { needs: ['a'], agent: 'once', reads: reads('o') }),
      step('c', { needs: ['b'], reads: reads('o') }),
    ],
    {
      tmpdirs: ['WORK'],
      agents: [
        { name: 'once', lifetime: 'step', llm: [], steps: ['a', 'b'], operator: false },
        { name: 'boss', lifetime: 'run', llm: [], steps: [], operator: true },
      ],
    },
  );
  const led = wide.ledger(g, marks.shownOf(['life']), wide.columns(g), 0);
  assert.ok(led.html.includes('<span class="cap lc" style="top:22px">Lives for</span>'));
  assert.deepEqual(all(led.html, /<span class="ll lmap-lname" data-life="(\d)"[^>]*>([^<]*)</g), ['0 WORK', '1 once', '2 boss', '3 a.o']);
  assert.deepEqual(all(led.html, /<div class="lf( chain)?" data-life="(\d)"/g), [' 0', ' 1', ' 1', ' 2', ' chain 3'], 'one bar along the line, one per step of a lifetime "step", one from maker to last reader');
  assert.ok(led.html.includes('<code>[config.tmpdirs]</code> · a temp folder of the run'));
  assert.ok(led.html.includes("<code>lifetime = &quot;run&quot;</code> · one session for the whole run; the run's operator"));
  assert.deepEqual(all(led.html, /<span class="lw" style="left:[^"]*">([^<]*)</g), ['made', 'run', 'run']);
});
