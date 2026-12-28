// Tests of trail.ts: Back and the trail of the looprails dived through,
// each level "step · file" and a link to its level but the last, and the
// head of a child's Line map, which says which step runs it and how often.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { trail } = load('common/escape', 'common/kit', 'linemap/data', 'linemap/syntax', 'linemap/address', 'linemap/layout', 'linemap/words', 'linemap/trail').linemap;

type StepDef = looprail.linemap.data.StepDef;
type FileDef = looprail.linemap.data.FileDef;
type Definition = looprail.linemap.data.Definition;
type Place = looprail.linemap.address.Place;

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
const file = (path: string, name: string, steps: StepDef[], extra?: Partial<FileDef>): FileDef => ({ path, name, spec_version: '1.3.0', format: 'toml', source: '', steps, ...extra });
const text = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const leaf = file('c.toml', 'Leaf', [step('one'), step('two')], {
  inputs: [
    { name: 'x', group: 'static', read_by: [] },
    { name: 'y', group: 'derived', read_by: [] },
  ],
});
const mid = file('b.toml', 'Middle', [step('deeper', { kind: 'looprail', runs: { file: 'c.toml', path: 'sub/c.toml' }, for_each: { text: '{{ inputs.items }}', max_items: 4 } })]);
const root = file('a.toml', 'Root & co', [step('child', { kind: 'looprail', runs: { file: 'b.toml', path: 'flows/b.toml' } })]);
const d: Definition = { version: '1', root: 'a.toml', files: { 'a.toml': root, 'b.toml': mid, 'c.toml': leaf }, hidden: '‹hidden›' };
const place = (at: string[]): Place => ({ page: 'map', file: 'a.toml', at, layers: [], sel: null, touch: null, state: null, card: false, view: 'card', block: null });

test('T1: at the root there is no bar', () => {
  assert.equal(trail.bar(d, place([])), '');
});

test('T1: Back goes up one level, named for the file there', () => {
  const one = trail.bar(d, place(['child']));
  assert.match(one, /^<button class="lmap-btn lmap-back" type="button" data-at="" aria-label="Back to Root &amp; co">/);
  assert.equal(text(one.slice(0, one.indexOf('</button>'))), 'Back');
  const two = trail.bar(d, place(['child', 'deeper']));
  assert.match(two, /^<button [^>]*data-at="child" aria-label="Back to b\.toml">/, "two levels down, Back names the base name of the file one level up");
  assert.ok(two.endsWith(trail.trail(d, place(['child', 'deeper']))), 'the trail follows Back');
});

test('T2: the trail is the root, then "step · file" per level, the last bold and current', () => {
  const html = trail.trail(d, place(['child', 'deeper']));
  assert.match(html, /^<nav class="trail" aria-label="The looprails you dived through">/);
  const crumbs = html.replace(/^<nav[^>]*>|<\/nav>$/g, '').split(/(?=<a class="crumb root"|<span class="crumb">)/);
  assert.equal(crumbs.length, 3);
  assert.match(crumbs[0], /^<a class="crumb root" href="#map" data-at="">Root &amp; co<\/a>$/);
  assert.match(crumbs[1], /^<span class="crumb"><span class="sep" aria-hidden="true">›<\/span><a href="#map&amp;at=child" data-at="child"><span class="tr-s">child<\/span><span class="tr-f">b\.toml<\/span><\/a><\/span>$/);
  assert.match(crumbs[2], /^<span class="crumb"><span class="sep" aria-hidden="true">›<\/span><b aria-current="location"><span class="tr-s">deeper<\/span><span class="tr-f">c\.toml<\/span><\/b><\/span>$/);
  assert.equal((html.match(/aria-current/g) || []).length, 1);
});

test('T3: the root has no child head', () => {
  assert.equal(trail.childHead(d, 'a.toml', []), '');
  assert.equal(trail.childHead(d, 'a.toml', ['nope']), '', 'nor a path through no looprail step');
});

test('T3: a child run once names the step, the child, its path, steps and inputs', () => {
  const html = trail.childHead(d, 'a.toml', ['child']);
  assert.match(html, /^<div class="lmap-child"><p class="lmap-child-t"><svg class="mini k-looprail" width="22" height="22"/);
  assert.equal(text(html), 'child runs Middle once' + 'b.toml · 1 step · 0 inputs');
});

test('T3: a child run for each item says how many at most, all at once', () => {
  const html = trail.childHead(d, 'a.toml', ['child', 'deeper']);
  assert.equal(text(html), 'deeper runs Leaf once for each item of {{ inputs.items }} (at most 4), all at once' + 'c.toml · 2 steps · 1 input');
  const loose = { ...d, files: { ...d.files, 'b.toml': { ...mid, steps: [{ ...mid.steps[0], for_each: { text: '{{ inputs.items }}' } }] } } };
  assert.match(text(trail.childHead(loose, 'a.toml', ['child', 'deeper'])), /of \{\{ inputs\.items \}\}, all at once/, 'no "at most" when the file gives no max_items');
});
