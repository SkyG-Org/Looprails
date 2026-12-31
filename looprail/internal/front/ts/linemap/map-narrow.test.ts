// Tests of map-narrow.ts: the gutter the line runs down, the rows of the
// stops with the spotlight card, nested chips and zones (L1, L13, P1, C1,
// C2), the tracks with their dots, fans, gate bars, skip tracks and ways
// back (L4-L12, C4) through where the rows put the discs, and the rails of
// lives and their key (F1-F5). The page's theme, its definition block
// and the app's addresses are stood in for by stubs: every kind has a
// fill, the block holds the one child file a nested chip counts, and a
// step link's address is its key.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { globalsOf, load } from '../load.ts';

const lr = load('common/escape', 'common/kit', 'linemap/data', 'linemap/syntax', 'linemap/source', 'linemap/address', 'linemap/layout', 'linemap/words', 'linemap/marks', 'linemap/card', 'linemap/spotlight', 'linemap/map-narrow');
const { narrow, marks, layout } = lr.linemap;

type StepDef = looprail.linemap.data.StepDef;
type FileDef = looprail.linemap.data.FileDef;
type Definition = looprail.linemap.data.Definition;
type Point = looprail.linemap.narrow.Point;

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
Object.assign(lr.linemap, { app: { addressOf: (k: string) => '#sel=' + k } });

// discs is where the rows of f would put each disc and each lane a track
// passes through: across the gutter at its lane, 100 px a stage down.
function discs(f: FileDef): Map<string, Point> {
  const g = narrow.gutter(f);
  return new Map([...layout.of(f).nodes.values()].map((nd) => [nd.id, { x: g.w / 2 + nd.pos * g.lane, y: nd.stage * 100 }]));
}

// a forks to b and c, which share a when, and the gate d joins them and
// sends a rejection back to a; e fans out, capped at 4.
const f = file(
  [
    step('a'),
    step('b', { needs: ['a'], when: '{{ inputs.go }}' }),
    step('c', { needs: ['a'], when: '{{ inputs.go }}' }),
    step('d', { kind: 'shell-gate', gate: true, needs: ['b', 'c'], on_fail: { step: 'a', ahead: false } }),
    step('e', { needs: ['d'], limit_keys: ['shell'], for_each: { text: '{{ inputs.items }}' } }),
  ],
  { limits: [{ key: 'shell', max_parallel: 4, steps: ['e'] }] },
);
const off = marks.shownOf([]);
const cond = marks.shownOf(['cond']);

test('the gutter is 92 px, 30 px wider per lane beyond two, up to 136, its lanes at most 44 px apart', () => {
  const wide = (k: number): FileDef => file([step('a'), ...Array.from({ length: k }, (_, i) => step('x' + i, { needs: ['a'] }))]);
  assert.deepEqual(narrow.gutter(file([step('a')])), { w: 92, lane: 0 });
  assert.deepEqual(narrow.gutter(wide(2)), { w: 92, lane: 42 });
  assert.deepEqual(narrow.gutter(wide(3)), { w: 122, lane: 36 });
  assert.deepEqual(narrow.gutter(wide(5)), { w: 136, lane: 21.5 });
});

test('L1, L10: one row per stop in line order, its disc at its lane, a fan as a capsule', () => {
  const h = narrow.rows(f, ['up'], null, off);
  assert.deepEqual(all(h, /data-step="([^"]*)"/g), ['inputs', 'a', 'b', 'c', 'd', 'e', 'outputs']);
  assert.deepEqual(all(h, /<div class="vw([^"]*)">/g), ['', '', '', '', '', ' fanrow', '']);
  assert.deepEqual(all(h, /<span class="si" style="([^"]*)">/g), [
    'margin-left:25px',
    'margin-left:25px',
    'margin-left:4px',
    'margin-left:46px',
    'margin-left:25px',
    'margin-left:17.5px;width:57px',
    'margin-left:25px',
  ]);
  assert.ok(h.includes('<button class="st stop vrow k-shell" type="button" data-key="up/a" data-step="a" aria-pressed="false">'));
  assert.ok(!h.includes('vzone'), 'no zone with Conditions off');
});

test('P1: the stop picked is pressed, its spotlight card right after it in its row', () => {
  const h = narrow.rows(f, [], 'b', off);
  assert.match(h, /<div class="vw spotted"><button class="st stop vrow k-shell cond" type="button" data-key="b" data-step="b" aria-pressed="true">[^]*?<\/button><div class="spot" data-spot="b" role="group" aria-label="b, in the spotlight">/);
  assert.equal(all(h, /class="spot"/g).length, 1);
  assert.ok(!h.includes('sp-h'), 'the narrow card has no head row');
});

test('L13: a looprail step has its nested chip under its row', () => {
  const g = file([step('n', { kind: 'looprail', runs: { file: 'b.toml', path: 'flows/b.toml' }, for_each: { text: '{{ inputs.items }}' } })]);
  assert.match(narrow.rows(g, [], null, off), /<div class="vw"><button class="st stop vrow k-looprail each nst"[^]*?<\/button><div class="vnest"><button class="nest" type="button" data-nest="n"[^]*<span>2 steps · for each item<\/span>/);
});

test('C1, C2: with Conditions on, each stage that runs steps at once is a zone with its captions', () => {
  const h = narrow.rows(f, [], null, cond);
  assert.deepEqual(all(h, /<div class="vzone" data-g="(\d)" title="([^"]*)"><p class="cap">([^<]*)<\/p>/g), ['2 when {{ inputs.go }} · 2 at once · all 2 join · or all skipped when go · 2 at once', '4 for each item · up to 4 at once · all join for each item · up to 4 at once']);
  assert.deepEqual(all(h, /<p class="cap">([^<]*)<\/p><\/div>/g), ['all 2 join · or all skipped', 'all join']);
});

test('L4, L6, L7: one track per edge, and one fork dot and one join dot per stop, not one per track', () => {
  const { tracks, top } = narrow.lines(f, discs(f), off);
  assert.deepEqual(all(tracks, /<path class="e main" data-a="([^"]*)" data-b="([^"]*)"/g), ['inputs a', 'a b', 'a c', 'b d', 'c d', 'd e', 'e outputs']);
  assert.deepEqual(all(top, /<circle class="jn (fork|join)" data-step="([^"]*)"/g), ['fork a', 'join d']);
  assert.ok(tracks.includes('data-a="inputs" data-b="a" d="M46 0L46 100"'), 'a straight track down the gutter');
});

test('L8, L10: a gate has its bar under its disc, a fan its thin tracks and the dots where they part and meet', () => {
  const { tracks, top } = narrow.lines(f, discs(f), off);
  assert.deepEqual(all(top, /<path class="gate" data-step="([^"]*)" d="([^"]*)"/g), ['d M35 328L57 328']);
  assert.equal(all(tracks, /<path class="e thin" data-a="e" data-b="e"/g).length, 4);
  assert.deepEqual(all(top, /<circle class="jn( join)?" data-fan="e" cx="46" cy="([^"]*)"/g), [' 348', ' join 452']);
});

test('L12, C4: a way back runs down the left edge; with Conditions on the skip track runs down the right', () => {
  const plain = narrow.lines(f, discs(f), off);
  assert.deepEqual(all(plain.tracks, /<path class="e fail" data-a="([^"]*)" data-b="([^"]*)" marker-end="url\(#lmap-arrow-fail\)" d="M(\S+) /g), ['d a 23']);
  assert.ok(!plain.tracks.includes('e skip'));
  const skip = all(narrow.lines(f, discs(f), cond).tracks, /<path class="e skip" data-g="(\d)" d="([^"]*)"/g);
  assert.equal(skip.length, 1);
  assert.match(skip[0], /^2 M46 \S+.*L89 /, 'b and c sit in its way, so it takes the gutter edge');
});

test('F1-F4: a rail per life down the right edge, each numbered over its top', () => {
  const reads: StepDef['reads'] = [{ scope: 'steps', step: 'a', field: 'outputs', name: 'o', in: ['run'] }];
  const g = file(
    [
      step('a', { agent: 'once', outputs: [{ name: 'o', own: true, read_by: ['b', 'c'] }] }),
      step('b', { needs: ['a'], agent: 'once', reads }),
      step('c', { needs: ['b'], reads }),
    ],
    { tmpdirs: ['WORK'], agents: [{ name: 'once', lifetime: 'step', llm: [], steps: ['a', 'b'], operator: false }] },
  );
  const p = narrow.rails(layout.lives(g), discs(g), 100);
  assert.deepEqual(all(p, /<path class="rail" data-life="(\d)" style="([^"]*)" d="([^"]*)"/g), [
    '0 stroke:var(--edge, var(--edge)) M112 0V400',
    '1 stroke:var(--f-agent, var(--edge)) M121 80V120',
    '1 stroke:var(--f-agent, var(--edge)) M121 180V220',
    '2 stroke:var(--f-shell, var(--edge)) M130 100V300',
  ]);
  assert.deepEqual(all(p, /<text class="rno" data-life="(\d)" x="[^"]*" y="([^"]*)">(\d)</g), ['0 -9 1', '1 71 2', '2 91 3']);
  assert.equal(narrow.rails([], discs(g), 100), '');
});

test('F5: the key lists every life, numbered, with where the file says it and how long it lives', () => {
  assert.equal(narrow.lifeKey([]), '');
  const reads: StepDef['reads'] = [{ scope: 'steps', step: 'a', field: 'outputs', name: 'o', in: ['run', 'brief'] }];
  const g = file(
    [step('a', { outputs: [{ name: 'o', description: 'The plan.', own: true, read_by: ['b', 'c'] }] }), step('b', { needs: ['a'], reads }), step('c', { needs: ['b'], reads })],
    { tmpdirs: ['WORK', 'LOGS'] },
  );
  const key = narrow.lifeKey(layout.lives(g));
  assert.ok(key.startsWith('<div class="lkey"><p class="cap">Lives for</p><ol>'));
  assert.deepEqual(all(key, /<li data-life="(\d)" style="[^"]*"><b>([^<]*)<\/b> <code>([^<]*)<\/code><span>([^<]*)<\/span><\/li>/g), [
    "0 WORK · LOGS [config.tmpdirs] 2 temp folders of the run's own, made before the first step and removed when the run ends",
    '1 a.o steps.a.outputs.o The plan.: a (made), b (run, brief), c (run, brief)',
  ]);
});
