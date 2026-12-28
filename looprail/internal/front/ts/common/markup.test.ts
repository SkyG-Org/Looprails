// Tests of markup.ts: the one place a string of HTML a script built
// crosses into the page, in a jsdom window.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadWindow } from '../load.ts';

const w = loadWindow('<!doctype html><body><div id="box"><i>old</i></div></body>', 'common/markup');
const lr = w.looprail;
const box = (): HTMLElement => w.document.getElementById('box')!;

test('put sets the content of an element to the HTML it is given, as it is', () => {
  lr.markup.put(box(), '<b class="x">bold</b> &amp; text');
  assert.equal(box().innerHTML, '<b class="x">bold</b> &amp; text');
  assert.equal(box().querySelector('b.x')?.textContent, 'bold');
  lr.markup.put(box(), '');
  assert.equal(box().childNodes.length, 0);
});

test('add inserts the HTML at where, and keeps what is there', () => {
  lr.markup.put(box(), '<i>mid</i>');
  lr.markup.add(box(), 'afterbegin', '<b>first</b>');
  lr.markup.add(box(), 'beforeend', '<u>last</u>');
  assert.equal(box().innerHTML, '<b>first</b><i>mid</i><u>last</u>');
  const mid = box().querySelector('i')!;
  lr.markup.add(mid, 'beforebegin', '<s>before</s>');
  lr.markup.add(mid, 'afterend', '<em>after</em>');
  assert.equal(box().innerHTML, '<b>first</b><s>before</s><i>mid</i><em>after</em><u>last</u>');
});

test('markup escapes nothing: the caller escapes what it passes', () => {
  lr.markup.put(box(), '&lt;b&gt;');
  assert.equal(box().textContent, '<b>');
  assert.equal(box().querySelector('b'), null);
});
