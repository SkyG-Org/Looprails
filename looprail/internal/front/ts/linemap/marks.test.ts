// Tests of marks.ts: the markup of a stop and its words, the nested chip,
// the state chips and the ledger's state marks, the way back's label and
// the step links. The page's theme and definition block are stood in for by
// two stubs: getComputedStyle knows the fills of shell and agent only, and
// the block holds the one child file a nested chip counts.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { globalsOf, load } from '../load.ts';

const lr = load('common/escape', 'common/kit', 'linemap/data', 'linemap/syntax', 'linemap/address', 'linemap/layout', 'linemap/words', 'linemap/marks');
const { marks } = lr.linemap;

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
const file = (path: string, steps: StepDef[]): FileDef => ({ path, name: path, spec_version: '1.3.0', format: 'toml', source: '', steps });
const text = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const child = file('b.toml', [step('one'), step('two')]);
const def: Definition = { version: '1', root: 'a.toml', files: { 'b.toml': child }, hidden: '‹hidden›' };
Object.assign(globalsOf(lr), {
  document: { documentElement: {}, getElementById: (id: string) => (id === 'looprail-definition' ? { textContent: JSON.stringify(def) } : null) },
  getComputedStyle: () => ({ getPropertyValue: (name: string) => (name === '--f-shell' || name === '--f-agent' ? '#123456' : '') }),
});
Object.assign(lr.linemap, { app: { addressOf: (k: string) => '#map&sel=' + k } });

const off = marks.shownOf([]);
const look = (extra?: Partial<looprail.linemap.marks.StopLook>): looprail.linemap.marks.StopLook => ({ narrow: false, fan: 0, disc: '', picked: false, shown: off, ...extra });

const f = file('a.toml', [
  step('build'),
  step('check', { kind: 'shell-gate', gate: true, needs: ['build'], when: "{{ inputs.mode == 'full' }}", on_fail: { step: 'build', max_loops: 2, ahead: false } }),
  step('nest', { kind: 'looprail', needs: ['check'], runs: { file: 'b.toml', path: 'flows/b.toml' }, for_each: { text: '{{ inputs.items }}' } }),
  step('odd', { kind: 'odd-kind', needs: ['nest'] }),
]);

test('the layers a list of ids shows', () => {
  assert.deepEqual(marks.shownOf(['state', 'facts', 'nope']), { cond: false, state: true, life: false, facts: true });
});

test('L1, L2, L3: a stop is one button with its kind, its key and its picture', () => {
  const b = marks.stop(f, ['up'], 'build', look({ picked: true }));
  assert.match(b, /^<button class="st stop k-shell" type="button" data-key="up\/build" data-step="build" aria-pressed="true"><span class="si"><svg class="mini k-shell" width="28"/);
  assert.match(b, /<span class="sl-t"><b class="nm">build<\/b><span class="kd">shell<\/span><\/span><\/button>$/);
  assert.match(marks.stop(f, [], 'inputs', look()), /^<button class="st stop k-inputs term" [^>]*aria-pressed="false"><span class="si"><svg class="mini k-inputs"/);
  const out = marks.stop(f, [], 'outputs', look());
  assert.match(out, /^<button class="st stop k-outputs term" /);
  assert.match(out, /<span class="si"><svg class="end" width="28" height="28"/, 'outputs draws the bullseye');
  assert.match(out, /<span class="kd">\[outputs\.\*\]<\/span>/);
});

test('L1: a kind the theme has no fill for draws in --edge', () => {
  assert.match(marks.stop(f, [], 'odd', look()), / style="--f-odd-kind: var\(--edge\)">/);
  assert.doesNotMatch(marks.stop(f, [], 'build', look()), / style=/);
  assert.equal(marks.tint(f, 'outputs'), '', 'a terminus is never tinted');
});

test('L9, L11, L10: a when rings, a for_each stacks, a looprail nests, a fan is a capsule', () => {
  const cls = (id: string, o = look()): string => marks.stop(f, [], id, o).match(/^<button class="([^"]+)"/)?.[1] || '';
  assert.equal(cls('check'), 'st stop k-shell-gate cond');
  assert.equal(cls('nest'), 'st stop k-looprail each nst');
  assert.equal(cls('build', look({ fan: 3 })), 'st stop k-shell fan');
  assert.equal(cls('build', look({ narrow: true })), 'st stop vrow k-shell');
});

test('X1: with Facts on a step carries its place in the file, a terminus none', () => {
  const facts = marks.shownOf(['facts']);
  const s = f.steps[1];
  assert.ok(marks.stop(f, [], 'check', look({ shown: facts })).includes('<span class="no" title="step ' + s.number + ' of the file">' + s.number + '</span></span>'));
  assert.doesNotMatch(marks.stop(f, [], 'check', look()), /class="no"/);
  assert.doesNotMatch(marks.stop(f, [], 'inputs', look({ shown: facts })), /class="no"/);
});

test('C3: with Conditions on, a step alone in its stage says its when in words', () => {
  const cond = marks.shownOf(['cond']);
  assert.ok(marks.label(f, 'check', false, cond).includes(`<span class="wn" title="when = {{ inputs.mode == 'full' }}">when mode = 'full'</span>`));
  assert.doesNotMatch(marks.label(f, 'check', false, off), /class="wn"/);
  const when = { needs: ['a'], when: '{{ inputs.go }}' };
  const zoned = file('z.toml', [step('a'), step('b', when), step('c', when)]);
  assert.doesNotMatch(marks.label(zoned, 'b', false, cond), /class="wn"/, 'a when its zone states is not said again');
});

test('C5: the way back in words, on the wide map and the narrow one', () => {
  const s = f.steps[1];
  assert.equal(marks.wayBackLabel(s, [10.04, 20.06]), '<span class="lpl" data-a="check" data-b="build" style="left:10px;top:20.1px">on_fail · max_loops 2</span>');
  assert.equal(marks.wayBackLabel(s, null), '<span class="lpn" data-a="check" data-b="build">on_fail: back to <code>build</code> · max_loops 2</span>');
  const ahead = step('vet', { on_fail: { step: 'mend', ahead: true } });
  assert.equal(text(marks.wayBackLabel(ahead, null)), 'on_fail: on to mend', 'max_loops is left out when the step does not set it');
  assert.ok(marks.label(f, 'check', true, marks.shownOf(['cond'])).includes(marks.wayBackLabel(s, null)), 'the narrow map writes it under the name');
});

test('L13: the nested chip names the file it runs, its steps, a for_each, and dives in', () => {
  const chip = marks.nestChip(['up'], f.steps[2]);
  assert.match(chip, /^<button class="nest" type="button" data-nest="up\/nest" title="Dive in: b\.toml, flows\/b\.toml" aria-label="Dive in: b\.toml, b\.toml, 2 steps"><svg class="ic"[^>]*><use href="#icon-looprail"\/><\/svg>/);
  assert.equal(text(chip), 'b.toml2 steps · for each item' + 'Dive in');
  const lost = marks.nestChip([], step('gone', { kind: 'looprail', runs: { file: 'gone.toml', path: 'gone.toml' } }));
  assert.match(lost, /^<span class="nest static" title="gone\.toml">/);
  assert.equal(text(lost), 'gone.tomlfile not found');
});

test('P7, S8, S5: the state chips a step carries, as spans or as buttons', () => {
  const s = step('x', {
    state_update: [
      { name: 'count', how: 'set' },
      { name: 'log', how: 'append' },
    ],
    reads: [
      { scope: 'state', name: 'plan', in: ['run'] },
      { scope: 'state', name: 'plan', in: ['brief'] },
      { scope: 'inputs', name: 'mode', in: ['run'] },
    ],
    reads_state_file: true,
  });
  const spans = marks.stateChips(s, 'span');
  assert.deepEqual([...spans.matchAll(/<span class="sc" data-state="([^"]+)" title="([^"]+)">/g)].map((m) => m[1] + ': ' + m[2]), [
    'count: state_update sets state.count',
    'log: state_update appends to state.log',
    'plan: A template of this step reads state.plan',
  ]);
  assert.deepEqual(text(spans), '=count' + '+log' + 'plan' + '$LOOPRAIL_STATE');
  assert.match(spans, /<span class="sc imp" title="[^"]*">.*\$LOOPRAIL_STATE<\/span>$/);
  const buttons = marks.stateChips(s, 'button');
  assert.equal((buttons.match(/<button type="button" class="sc" data-state=/g) || []).length, 3);
  assert.match(buttons, /<span class="sc imp"/, 'the whole state file names no key, so it stays a span');
  assert.equal(marks.stateChips(step('y'), 'button'), '');
});

test('S2-S6: a state mark is the glyph of how the stop touches the key', () => {
  const m = (how: looprail.linemap.marks.Mark['how']): string => marks.stateMark({ how, x: 12.345, title: 'a "b"' });
  assert.equal(m('set'), '<span class="sm w" data-how="set" style="left:12.3px" title="a &quot;b&quot;"><i>=</i></span>');
  assert.match(m('append'), /^<span class="sm w" data-how="append" .*><i>\+<\/i><\/span>$/);
  assert.match(m('read'), /^<span class="sm r" data-how="read" .*><svg class="ic"/);
  assert.match(m('file'), /^<span class="sm im" data-how="file" .*><svg class="ic"/);
  assert.match(m('output'), /^<span class="sm o" data-how="output" .*><i>→<\/i><\/span>$/);
});

test('a step link puts its stop in the spotlight; a name that is no stop stays code', () => {
  assert.equal(marks.stepLink(['up'], 'build', 'build', 'go'), '<a class="sl" href="#map&amp;sel=up/build" data-key="up/build" data-role="go"><code>build</code></a>');
  assert.equal(marks.stepLinks(f, [], ['build', 'ghost']), '<a class="sl" href="#map&amp;sel=build" data-key="build"><code>build</code></a>, <code>ghost</code>');
});

test('a bend of the track is rounded, and a repeated point dropped', () => {
  assert.equal(
    marks.roundedPath(
      [
        [0, 0],
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      4,
    ),
    'M0 0L6 0Q10 0 10 4L10 10',
  );
});
