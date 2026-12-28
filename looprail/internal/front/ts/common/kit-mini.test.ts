// Tests of kit.ts's picture, in a jsdom window: the picture of a kind as
// data, built as elements, is the one mini writes as markup.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadWindow } from '../load.ts';

const w = loadWindow('<!doctype html><body><div id="box"></div></body>', 'common/escape', 'common/markup', 'common/kit');
const lr = w.looprail;

// parsed is what the page makes of mini's markup.
const parsed = (kind: string, px?: number): Element => {
  const box = w.document.getElementById('box')!;
  lr.markup.put(box, lr.kit.mini(kind, px));
  return box.firstElementChild!;
};

// built is the picture of kind as SVG elements, its attributes set as
// they are.
const built = (kind: string, px?: number): Element => {
  const ns = 'http://www.w3.org/2000/svg';
  const p = lr.kit.picture(kind, px);
  const svg = w.document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries(p.svg)) svg.setAttribute(k, v);
  for (const [t, a] of p.shapes) {
    const e = w.document.createElementNS(ns, t);
    for (const [k, v] of Object.entries(a)) e.setAttribute(k, v);
    svg.appendChild(e);
  }
  return svg;
};

test('picture is each kind as mini draws it', () => {
  for (const kind of ['agent', 'shell-gate', 'script-gate', 'inputs', 'looprail', 'shell', 'api']) {
    for (const px of [undefined, 18]) assert.ok(built(kind, px).isEqualNode(parsed(kind, px)), kind + ' at ' + px + ': ' + built(kind, px).outerHTML);
  }
});

test('picture holds the kind as it is, which mini escapes', () => {
  const p = lr.kit.picture('a"><b');
  assert.equal(p.svg.class, 'mini k-a"><b');
  assert.ok(p.shapes.some(([t, a]) => t === 'use' && a.href === '#icon-a"><b'));
  assert.ok(built('a"><b').isEqualNode(parsed('a"><b')));
});
