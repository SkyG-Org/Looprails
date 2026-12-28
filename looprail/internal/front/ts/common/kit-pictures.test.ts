// Tests of kit.ts's pictures as elements: miniEl, iconEl and defsEl draw
// what mini, icon and defs write as markup, node for node, in a jsdom
// window.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadWindow } from '../load.ts';

const w = loadWindow('<!doctype html><body></body>', 'common/escape', 'common/dom', 'common/kit');
const { mini, miniEl, icon, iconEl, defs, defsEl } = w.looprail.kit;

// parsed is the element the markup html stands for, inside an <svg> when
// it is not one, as a page parses it.
function parsed(html: string): Element {
  const svg = html.startsWith('<svg');
  const body = new w.DOMParser().parseFromString('<!doctype html><body>' + (svg ? html : '<svg>' + html + '</svg>'), 'text/html').body;
  const e = svg ? body.firstElementChild : body.firstElementChild?.firstElementChild;
  assert.ok(e, 'nothing parsed of ' + html);
  return e;
}

const kinds = ['agent', 'shell-gate', 'script-gate', 'inputs', 'looprail', 'shell', 'decision-model', 'a"><b&\'c'];

test('miniEl is the picture mini writes, for every kind, at its size', () => {
  for (const kind of kinds) {
    for (const px of [undefined, 18]) {
      const e = miniEl(kind, px);
      assert.equal(e.namespaceURI, 'http://www.w3.org/2000/svg', kind);
      assert.equal(e.outerHTML, parsed(mini(kind, px)).outerHTML, kind + ' at ' + px);
    }
  }
});

test('miniEl writes an odd kind as it is, never as markup', () => {
  const e = miniEl('a"><b');
  assert.equal(e.getAttribute('class'), 'mini k-a"><b');
  assert.equal(e.querySelector('b'), null);
  assert.equal(e.querySelector('use')?.getAttribute('href'), '#icon-a"><b');
});

test('iconEl and defsEl are what icon and defs write', () => {
  for (const kind of kinds) assert.equal(iconEl(kind).outerHTML, parsed(icon(kind)).outerHTML, kind);
  for (const prefix of ['rail', 'rl-t']) {
    const e = defsEl(prefix);
    assert.equal(e.outerHTML, parsed(defs(prefix)).outerHTML, prefix);
    assert.deepEqual(
      [...e.querySelectorAll('marker')].map((m) => m.id),
      [prefix + '-arrow', prefix + '-arrow-fail', prefix + '-arrow-hot'],
    );
  }
});
