// Tests of spotlight.ts: the stop a key names, its neighbours and state
// keys, the strip over the map (B3-B5) and the spotlight card (P1-P8). The
// page's theme, its definition block and the app's addresses are stood in
// for by stubs: every kind has a fill, the block holds only hidden, and a
// step link's address is its key.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { globalsOf, load } from '../load.ts';

const lr = load('common/escape', 'common/kit', 'linemap/data', 'linemap/syntax', 'linemap/source', 'linemap/address', 'linemap/layout', 'linemap/words', 'linemap/marks', 'linemap/card', 'linemap/spotlight');
const { spotlight, words } = lr.linemap;

type StepDef = looprail.linemap.data.StepDef;
type FileDef = looprail.linemap.data.FileDef;
type Definition = looprail.linemap.data.Definition;

const def: Definition = { version: '1', root: 'a.toml', files: {}, hidden: '‹hidden›' };
Object.assign(globalsOf(lr), {
  document: { documentElement: {}, getElementById: (id: string) => (id === 'looprail-definition' ? { textContent: JSON.stringify(def) } : null) },
  getComputedStyle: () => ({ getPropertyValue: () => '#123456' }),
});
Object.assign(lr.linemap, { app: { addressOf: (k: string) => '#sel=' + k } });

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
const text = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// a forks to b and c, which d joins; d's on_fail goes back to a. a sets
// state.notes, c's command reads the whole state file, d's template reads
// it, and an output is taken from it.
const f: FileDef = {
  path: 'a.toml',
  name: 'A',
  spec_version: '1.3.0',
  format: 'toml',
  source: '',
  steps: [
    step('a', { description: 'Builds it.', state_update: [{ name: 'notes', how: 'set' }] }),
    step('b', { needs: ['a'] }),
    step('c', { needs: ['a'], reads_state_file: true }),
    step('d', { needs: ['b', 'c'], on_fail: { step: 'a', max_loops: 2, ahead: false }, reads: [{ scope: 'state', name: 'notes', in: ['run'] }] }),
  ],
  state: [{ name: 'notes', set_by: ['a'], appended_by: [], read_by: ['d'], file_read_by: ['c'], outputs: ['summary'] }],
};

test('a key names the stop at the end of its dive, or nothing', () => {
  assert.equal(spotlight.idOf(f, [], 'b'), 'b');
  assert.equal(spotlight.idOf(f, ['up'], 'up/b'), 'b');
  assert.equal(spotlight.idOf(f, ['up'], 'up/outputs'), 'outputs');
  assert.equal(spotlight.idOf(f, ['up'], 'b'), null);
  assert.equal(spotlight.idOf(f, [], 'nope'), null);
  assert.equal(spotlight.idOf(f, [], null), null);
});

test('L14: the neighbours are one track or one on_fail away, both ways', () => {
  assert.deepEqual([...spotlight.neighbours(f, 'a')].sort(), ['b', 'c', 'd', 'inputs']);
  assert.deepEqual([...spotlight.neighbours(f, 'd')].sort(), ['a', 'b', 'c', 'outputs']);
  assert.deepEqual([...spotlight.neighbours(f, 'b')].sort(), ['a', 'd']);
});

test('SP3, S1: a state key touches the steps that set, append or read it', () => {
  assert.deepEqual([...spotlight.touched(f, 'notes')].sort(), ['a', 'c', 'd']);
  assert.equal(spotlight.touched(f, 'nope').size, 0);
  assert.deepEqual([...spotlight.mine(f, 'a')], ['notes']);
  assert.deepEqual([...spotlight.mine(f, 'outputs')], ['notes'], 'an output is taken from it');
  assert.equal(spotlight.mine(f, 'b').size, 0);
});

test('B3: with nothing picked the strip is the glance', () => {
  const s = spotlight.strip(f, [], null);
  assert.equal(s.className, 'lmap-strip lmap-glance');
  assert.equal(text(s.html), words.glance(f).join(' · '));
  assert.match(text(s.html), /^4 steps in 3 stages · up to 2 at once · 1 way back$/);
});

test('B4: the spotlight strip names the stop, where it sits, and ← → ✕', () => {
  const s = spotlight.strip(f, ['up'], 'a');
  assert.equal(s.className, 'lmap-strip lmap-now k-shell');
  assert.match(s.html, /<span class="cap">Spotlight<\/span><span class="pk-i"><svg class="mini k-shell" width="20"/);
  assert.match(s.html, /<b class="nm">a<\/b><span class="pk-w">step 1 of 4<\/span>/);
  assert.ok(s.html.includes('<button class="lmap-btn" type="button" data-role="prev" data-key="up/inputs" title="The stop before: inputs" aria-label="The stop before: inputs">←</button>'));
  assert.ok(s.html.includes('<button class="lmap-btn" type="button" data-role="next" data-key="up/b" title="The stop after: b" aria-label="The stop after: b">→</button>'));
  assert.ok(s.html.endsWith('<button class="lmap-btn" type="button" data-role="clear" data-clear aria-label="End the spotlight" title="End the spotlight (Esc)">✕</button></div>'));
});

test('B4: at the ends of the line there is no stop before or after', () => {
  const first = spotlight.strip(f, [], 'inputs');
  assert.equal(first.className, 'lmap-strip lmap-now k-inputs');
  assert.ok(text(first.html).includes('where the line starts'));
  assert.ok(first.html.includes('data-role="prev" disabled aria-label="The stop before">'));
  const last = spotlight.strip(f, [], 'outputs');
  assert.ok(text(last.html).includes('where the line ends'));
  assert.ok(last.html.includes('data-role="next" disabled aria-label="The stop after">'));
  assert.ok(last.html.includes('<svg class="end" width="20"'), 'the outputs terminus draws its bullseye');
});

test('B5: with a state key marked and no stop picked the strip is "Marked"', () => {
  const s = spotlight.strip(f, [], null, 'no<tes');
  assert.equal(s.className, 'lmap-strip lmap-now lmap-marked');
  assert.equal(text(s.html), 'Markedthe steps that set, append or read state.no<tes✕');
  assert.ok(s.html.includes('<code>state.no&lt;tes</code>'));
  assert.ok(s.html.includes('data-role="clear" data-clear aria-label="Clear the marks" title="Clear the marks (Esc)"'));
  assert.equal(spotlight.strip(f, [], 'a', 'notes').className, 'lmap-strip lmap-now k-shell', 'a pick wins over the marks');
});

test('P1, P3, P8: the card is a group of its stop, with ✕, Full card and TOML', () => {
  const c = spotlight.card(f, ['up'], 'd', false);
  assert.ok(c.startsWith('<div class="spot" data-spot="up/d" role="group" aria-label="d, in the spotlight">'));
  assert.ok(c.includes('<button class="lmap-btn sp-x" type="button" data-clear aria-label="End the spotlight" title="End the spotlight (Esc)">✕</button>'));
  assert.ok(
    c.endsWith('<p class="sp-b"><button class="lmap-btn" type="button" data-card="up/d">Full card</button><button class="lmap-btn" type="button" data-card="up/d" data-view="toml">TOML</button></p></div>'),
  );
});

test('P2: only the named card has the head row of shape, name and pill', () => {
  const named = spotlight.card(f, [], 'a', true);
  assert.match(named, /<p class="sp-h k-shell"><span class="pk-i"><svg class="mini k-shell" width="22"[^]*<\/span><b class="nm">a<\/b><span class="pill k-shell">/);
  assert.ok(!spotlight.card(f, [], 'a', false).includes('sp-h'));
});

test('P4: the description, or what a terminus is', () => {
  assert.ok(spotlight.card(f, [], 'a', false).includes('<p class="sp-d">Builds it.</p>'));
  assert.ok(spotlight.card(f, [], 'inputs', false).includes('<p class="sp-d">What A takes in.</p>'));
  assert.ok(spotlight.card(f, [], 'outputs', false).includes('<p class="sp-d">What a run gives back.</p>'));
});

test('P5, P6: needs, unlocks, at once with, then the remarks; none on a terminus', () => {
  const rows = (id: string): string[] => [...spotlight.card(f, [], id, false).matchAll(/<dt>([^<]*)<\/dt><dd>(.*?)<\/dd>/g)].map((m) => m[1] + ': ' + text(m[2]));
  assert.deepEqual(rows('a'), ['needs: nothing', 'unlocks: b, c']);
  assert.deepEqual(rows('b'), ['needs: a', 'unlocks: d', 'at once with: c']);
  assert.deepEqual(rows('d'), ['needs: b, c', 'unlocks: nothing', 'on_fail: a · max_loops 2']);
  assert.deepEqual(rows('inputs'), []);
  assert.ok(!spotlight.card(f, [], 'outputs', false).includes('<dl'));
  assert.ok(spotlight.card(f, ['up'], 'b', false).includes('<a class="sl" href="#sel=up/a" data-key="up/a"><code>a</code></a>'), 'each step is a link that moves the spotlight');
});

test('P7: the state chips are buttons, the whole state file a dashed span', () => {
  assert.ok(spotlight.card(f, [], 'a', false).includes('<p class="chips"><button type="button" class="sc" data-state="notes" title="state_update sets state.notes"><i>=</i>notes</button></p>'));
  assert.match(spotlight.card(f, [], 'd', false), /<p class="chips"><button type="button" class="sc" data-state="notes" title="A template of this step reads state\.notes">/);
  assert.match(spotlight.card(f, [], 'c', false), /<p class="chips"><span class="sc imp" title="Its command reads the whole state file, \$LOOPRAIL_STATE">/);
  assert.ok(!spotlight.card(f, [], 'b', false).includes('class="chips"'));
});
