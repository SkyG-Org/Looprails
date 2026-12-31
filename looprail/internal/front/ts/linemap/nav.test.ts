// Tests of nav.ts: the reader's moves on the Line map, with no window and
// no page. Each outcome is written out by hand for a small document whose
// leaf is reached by two routes; line/line.component.ts holds the same
// rules on every route of every looprail the page tests draw.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { address, nav } = load('linemap/data', 'linemap/address', 'linemap/nav').linemap;

type StepDef = looprail.linemap.data.StepDef;
type FileDef = looprail.linemap.data.FileDef;
type Definition = looprail.linemap.data.Definition;
type Place = looprail.linemap.address.Place;
type Action = looprail.linemap.nav.Action;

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
const file = (path: string, steps: StepDef[], extra?: Partial<FileDef>): FileDef => ({ path, name: path, spec_version: '1.3.0', format: 'toml', source: '', steps, ...extra });
const runs = (f: string): StepDef['runs'] => ({ file: f, path: f });

// doc is root.toml, whose steps one and two both run mid.toml, whose step
// down runs leaf.toml: the leaf is at one/down and at two/down. root keeps
// the state key count and has an env block.
const doc: Definition = {
  version: 'dev',
  root: 'root.toml',
  hidden: '••••',
  files: {
    'root.toml': file('root.toml', [step('plan'), step('one', { kind: 'looprail', runs: runs('mid.toml') }), step('two', { kind: 'looprail', runs: runs('mid.toml') })], {
      state: [{ name: 'count', set_by: ['plan'], appended_by: [], read_by: [], file_read_by: [], outputs: [] }],
    }),
    'mid.toml': file('mid.toml', [step('down', { kind: 'looprail', runs: runs('leaf.toml') })]),
    'leaf.toml': file('leaf.toml', [step('a'), step('b')]),
  },
};

// The orders are the lines as a reader reads them, by hand.
const orders: Record<string, string[]> = {
  '': ['inputs', 'plan', 'one', 'two', 'outputs'],
  one: ['inputs', 'down', 'outputs'],
  two: ['inputs', 'down', 'outputs'],
  'one/down': ['inputs', 'a', 'b', 'outputs'],
  'two/down': ['inputs', 'a', 'b', 'outputs'],
};

const at = (path: string): string[] => (path ? path.split('/') : []);
const place = (more: Partial<Place> = {}): Place => ({ ...address.start(doc), ...more });
const go = (p: Place, a: Action): looprail.linemap.nav.Move | null => nav.step(doc, p, orders[p.at.join('/')], a);
const key = (from: string, k: string, more: Partial<Extract<Action, { type: 'key' }>> = {}): Action => ({ type: 'key', key: k, from, ...more });

test('the arrows walk the line one stop at a time, held at both termini, and Home and End go to them', () => {
  // [from, key, to] on the leaf at two/down.
  const cases: [string, string, string][] = [
    ['inputs', 'ArrowRight', 'a'],
    ['inputs', 'ArrowDown', 'a'],
    ['a', 'ArrowRight', 'b'],
    ['b', 'ArrowDown', 'outputs'],
    ['outputs', 'ArrowRight', 'outputs'],
    ['outputs', 'ArrowDown', 'outputs'],
    ['outputs', 'ArrowLeft', 'b'],
    ['b', 'ArrowUp', 'a'],
    ['inputs', 'ArrowLeft', 'inputs'],
    ['inputs', 'ArrowUp', 'inputs'],
    ['b', 'Home', 'inputs'],
    ['a', 'End', 'outputs'],
    ['inputs', 'Home', 'inputs'],
    ['outputs', 'End', 'outputs'],
  ];
  const p = place({ at: at('two/down') });
  for (const [from, k, to] of cases) {
    const m = go(p, key(from, k));
    assert.ok(m, from + ' ' + k);
    assert.deepEqual(m.focus, { to: 'stop', key: 'two/down/' + to }, from + ' ' + k);
    // With nothing picked, a key moves the focus alone.
    assert.equal(m.draw, false, from + ' ' + k);
    assert.equal(m.history, 'none');
    assert.equal(m.place, p);
  }
});

test('a key with a modifier, another key, or a step off the line is no move', () => {
  const p = place();
  for (const mod of ['alt', 'ctrl', 'meta', 'shift'] as const) assert.equal(go(p, key('plan', 'ArrowRight', { [mod]: true })), null, mod);
  for (const k of ['Enter', ' ', 'Tab', 'PageDown', 'a']) assert.equal(go(p, key('plan', k)), null, k);
  assert.equal(go(p, key('nothing', 'ArrowRight')), null);
});

test('while a stop is picked the spotlight moves with the focus, in place in the address, and leaves the scroll', () => {
  const p = place({ at: at('one/down'), sel: 'one/down/a', layers: ['cond'] });
  const m = go(p, key('a', 'ArrowRight'));
  assert.ok(m);
  assert.equal(m.place.sel, 'one/down/b');
  assert.deepEqual(m.place.at, at('one/down'));
  assert.deepEqual(m.place.layers, ['cond']);
  assert.deepEqual(m.focus, { to: 'stop', key: 'one/down/b' });
  assert.equal(m.draw, true);
  assert.equal(m.history, 'replace');
  assert.equal(m.scroll, 'none');
  assert.equal(address.write(m.place, doc), '#map&at=one/down&layers=cond&sel=one/down/b');
  // The place it came from is left as it was.
  assert.equal(p.sel, 'one/down/a');
  const end = go(p, key('a', 'End'));
  assert.equal(end?.place.sel, 'one/down/outputs');
});

test('Escape yields to a dialog and to the other pages, then closes the card, then ends the spotlight, then clears a state key', () => {
  const picked = place({ sel: 'plan', card: true, view: 'toml' });
  assert.equal(go(picked, { type: 'escape', dialog: true }), null, 'a dialog is open');
  assert.equal(go({ ...picked, page: 'state' }, { type: 'escape', dialog: false }), null, 'on the State page');
  assert.equal(go(place(), { type: 'escape', dialog: false }), null, 'nothing to end');

  const card = go(picked, { type: 'escape', dialog: false });
  assert.ok(card);
  assert.equal(card.place.sel, 'plan', 'the card closes first');
  assert.equal(card.place.card, false);
  assert.equal(card.place.view, 'card');
  assert.deepEqual(card.focus, { to: 'card' });
  assert.equal(card.history, 'replace');

  const spot = go(card.place, { type: 'escape', dialog: false });
  assert.ok(spot);
  assert.equal(spot.place.sel, null, 'then the spotlight ends');
  assert.deepEqual(spot.focus, { to: 'stop', key: 'plan' });
  assert.equal(spot.scroll, 'none');

  const touched = place({ touch: 'count' });
  const clear = go(touched, { type: 'escape', dialog: false });
  assert.ok(clear);
  assert.equal(clear.place.touch, null, 'then the marks of a state key');
  assert.equal(clear.focus, null);
  assert.equal(clear.history, 'replace');
});

test('a press picks a stop, and a press on the picked stop ends the pick with the focus left on it', () => {
  const p = place({ at: at('two/down') });
  const pick = go(p, { type: 'press', key: 'two/down/a' });
  assert.ok(pick);
  assert.equal(pick.place.sel, 'two/down/a');
  assert.equal(pick.scroll, 'spot');
  assert.equal(pick.history, 'replace');
  const again = go(pick.place, { type: 'press', key: 'two/down/a' });
  assert.equal(again?.place.sel, null);
  assert.deepEqual(again?.focus, { to: 'stop', key: 'two/down/a' });
  // A pick ends the marks of a state key.
  assert.equal(go(place({ touch: 'count' }), { type: 'press', key: 'plan' })?.place.touch, null);
});

test('a pick of a stop of another looprail dives there as a new entry from the top, and a key naming no stop ends the spotlight', () => {
  const p = place({ at: at('one'), sel: 'one/down' });
  const m = go(p, { type: 'select', key: 'two/down/b', card: true, view: 'toml' });
  assert.ok(m);
  assert.deepEqual(m.place.at, at('two/down'));
  assert.equal(m.place.sel, 'two/down/b');
  assert.equal(m.place.card, true);
  assert.equal(m.place.view, 'toml');
  assert.equal(m.history, 'push');
  assert.equal(m.scroll, 'top');
  for (const bad of ['two/down/nothing', 'nowhere/a', 'one/b']) {
    const none = go(p, { type: 'select', key: bad });
    assert.equal(none?.place.sel, null, bad);
    assert.deepEqual(none?.place.at, at('one'), bad);
  }
  // From another page the pick is a new entry from the top.
  const from = go(place({ page: 'setup', block: 'env' }), { type: 'select', key: 'plan' });
  assert.equal(from?.place.page, 'map');
  assert.equal(from?.history, 'push');
  assert.equal(from?.scroll, 'top');
});

test('a dive ends what was picked, is a new entry from the top, and puts the focus on Back; Back at the root gives it to the chip it came out of', () => {
  // Every route, and the leaf by both: in from the root, then Back up.
  for (const route of ['one', 'one/down', 'two', 'two/down']) {
    const from = place({ at: at(route).slice(0, -1), sel: [...at(route).slice(0, -1), 'inputs'].join('/'), touch: null, layers: ['state'] });
    const m = go(from, { type: 'dive', at: at(route) });
    assert.ok(m, route);
    assert.deepEqual(m.place.at, at(route), route);
    assert.equal(m.place.sel, null, route);
    assert.deepEqual(m.place.layers, ['state'], route);
    assert.equal(m.history, 'push', route);
    assert.equal(m.scroll, 'top', route);
    assert.deepEqual(m.focus, { to: 'back' }, route);
    assert.equal(address.write(m.place, doc), '#map&at=' + route + '&layers=state', route);
    const back = go(m.place, { type: 'dive', at: at(route).slice(0, -1) });
    assert.ok(back, route);
    assert.deepEqual(back.place.at, at(route).slice(0, -1));
    assert.deepEqual(back.focus, at(route).length > 1 ? { to: 'back' } : { to: 'nest', key: route }, route);
  }
  // Out of the leaf to the root, by a crumb: the chip of the step it left.
  assert.deepEqual(go(place({ at: at('two/down') }), { type: 'dive', at: [] })?.focus, { to: 'nest', key: 'two' });
  // A dive to nowhere shows the root, focus on the first stop.
  const none = go(place(), { type: 'dive', at: at('one/nothing') });
  assert.deepEqual(none?.place.at, []);
  assert.deepEqual(none?.focus, { to: 'first' });
  // With a block of the looprail dived into, its Setup page at the block.
  const block = go(place(), { type: 'dive', at: [], block: 'env' });
  assert.equal(block?.place.page, 'setup');
  assert.equal(block?.place.block, 'env');
  assert.deepEqual(block?.focus, { to: 'block' });
  assert.equal(go(place(), { type: 'dive', at: [], block: 'nothing' })?.place.page, 'map');
});

test('a layer toggles in place in the order of the chips, and a state key marks from any page', () => {
  let p = place({ sel: 'plan', card: true });
  for (const [id, want] of [
    ['facts', ['facts']],
    ['cond', ['cond', 'facts']],
    ['facts', ['cond']],
  ] as [string, string[]][]) {
    const m = go(p, { type: 'layer', id });
    assert.ok(m);
    assert.deepEqual(m.place.layers, want, id);
    assert.equal(m.place.sel, 'plan');
    assert.equal(m.place.card, true);
    assert.equal(m.history, 'replace');
    assert.equal(m.scroll, 'spot');
    p = m.place;
  }
  assert.equal(go(p, { type: 'layer', id: 'nothing' }), null);

  const t = go(place({ sel: 'plan', card: true }), { type: 'touch', key: 'count' });
  assert.equal(t?.place.touch, 'count');
  assert.equal(t?.place.sel, null);
  assert.equal(t?.history, 'replace');
  const fromState = go(place({ page: 'state', state: 'count' }), { type: 'touch', key: 'count' });
  assert.equal(fromState?.place.page, 'map');
  assert.equal(fromState?.place.state, null);
  assert.equal(fromState?.history, 'push');
  assert.equal(fromState?.scroll, 'top');
  assert.equal(go(place(), { type: 'touch', key: 'nothing' })?.place.touch, null);
});
