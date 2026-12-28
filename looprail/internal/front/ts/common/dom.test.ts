// Tests of dom.ts: the elements el builds, the fragments of frag, the
// narrowing helpers and the typed events, in a jsdom window.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadWindow } from '../load.ts';

const w = loadWindow('<!doctype html><body><div id="root"><p class="a">one</p><span class="a">two</span><svg class="a"></svg></div></body>', 'common/dom');
const { el, frag, svg, isRecord, asElement, asInput, target, closest, one, all, data, emit, on } = w.looprail.dom;
const root = w.document.getElementById('root')!;

test('el sets the properties, classes, data, attributes and style it is given', () => {
  const b = el('button', {
    type: 'button',
    id: 'go',
    title: 'Go <now>',
    disabled: true,
    class: ['btn', false, null, undefined, 'primary'],
    dataset: { to: 'line', n: 3, on: true, off: false, gone: null },
    attrs: { 'aria-label': 'Go', 'aria-pressed': true, hidden: false, role: undefined },
    style: { '--x': '4px', color: 'red', margin: null },
  });
  assert.equal(b.outerHTML, '<button type="button" id="go" title="Go <now>" disabled="" class="btn primary" data-to="line" data-n="3" data-on="" aria-label="Go" aria-pressed="" style="--x: 4px; color: red;"></button>');
  assert.equal(b.disabled, true);
});

test('el writes every string child as text, never as markup', () => {
  const p = el('p', null, '<b>bold</b> & ', 7, null, false, undefined, ['x', ['y']], el('i', null, 'z'));
  assert.equal(p.outerHTML, '<p>&lt;b&gt;bold&lt;/b&gt; &amp; 7xy<i>z</i></p>');
  assert.equal(p.querySelector('b'), null);
});

test('el refuses the properties that parse markup', () => {
  // A caller typed loosely still cannot reach innerHTML through el.
  const loose: Record<string, unknown> = { innerHTML: '<b>x</b>' };
  assert.throws(() => el('div', loose), /sets no innerHTML/);
});

test('el wires the listeners of on, with the element as this', () => {
  const heard: string[] = [];
  const b = el('button', {
    on: {
      click(e) {
        heard.push(e.type + ':' + this.tagName);
      },
    },
  });
  b.click();
  assert.deepEqual(heard, ['click:BUTTON']);
});

test('frag holds its children in order, and leaves nothing behind once placed', () => {
  const f = frag('a', el('b', null, 'b'), null, ['c', 1]);
  assert.equal(f.childNodes.length, 4);
  const box = el('div');
  box.replaceChildren(f);
  assert.equal(box.innerHTML, 'a<b>b</b>c1');
  assert.equal(f.childNodes.length, 0);
});

test('svg makes SVG elements, its attributes in order and its text as text', () => {
  const s = svg('svg', { class: 'ic', viewBox: '0 0 16 16', 'aria-hidden': true, hidden: false, gone: null, none: undefined }, svg('use', { href: '#icon-<x>' }), '<b>t</b>');
  assert.equal(s.namespaceURI, 'http://www.w3.org/2000/svg');
  assert.equal(s.firstElementChild?.namespaceURI, 'http://www.w3.org/2000/svg');
  assert.equal(s.outerHTML, '<svg class="ic" viewBox="0 0 16 16" aria-hidden=""><use href="#icon-<x>"></use>&lt;b&gt;t&lt;/b&gt;</svg>');
  assert.equal(s.firstElementChild?.getAttribute('href'), '#icon-<x>');
  assert.equal(s.querySelector('b'), null);
});

test('isRecord is true for a plain object only', () => {
  assert.equal(isRecord({}), true);
  assert.equal(isRecord({ a: 1 }), true);
  for (const v of [null, undefined, [], 'x', 1, true]) assert.equal(isRecord(v), false, String(v));
});

test('asElement and asInput give an element of the type asked, else null', () => {
  const p = root.querySelector('p');
  const svg = root.querySelector('svg');
  const input = el('input');
  assert.equal(asElement(p), p);
  assert.equal(asElement(svg), null);
  assert.equal(asElement(svg, w.Element), svg);
  assert.equal(asElement(p, w.HTMLButtonElement), null);
  assert.equal(asElement(null), null);
  assert.equal(asElement(w.document.createTextNode('t')), null);
  assert.equal(asInput(input), input);
  assert.equal(asInput(p), null);
});

test('target is the element an event happened on', () => {
  const p = root.querySelector('p')!;
  let got: unknown = 'unset';
  p.addEventListener('click', (e) => {
    got = target(e);
  });
  p.click();
  assert.equal(got, p);
});

test('closest, one and all find elements of the type asked', () => {
  const span = root.querySelector('span')!;
  assert.equal(closest(span, '#root'), root);
  assert.equal(closest(span, '.none'), null);
  assert.equal(closest('not an element', '#root'), null);
  assert.equal(one(root, '.a'), root.querySelector('p'));
  assert.equal(one(root, 'svg'), null);
  assert.equal(one(root, 'svg', w.Element), root.querySelector('svg'));
  // The window's lists are of its own realm: compare their text.
  assert.equal(
    all(root, '.a')
      .map((e) => e.tagName)
      .join(' '),
    'P SPAN',
  );
  assert.equal(all(root, '.a', w.Element).length, 3);
});

test('data is a data- attribute, or nothing when it is not set', () => {
  const d = el('div', { dataset: { id: 'x' } });
  assert.equal(data(d, 'id'), 'x');
  assert.equal(data(d, 'path'), '');
});

test('emit sends an event with its detail, and on hears it until stopped', () => {
  const heard: string[] = [];
  const stop = on('looprail-fold', (name, e) => {
    heard.push(name);
    e.preventDefault();
  });
  assert.equal(emit('looprail-fold', 'inputs'), true, 'an event not cancelable is never cancelled');
  assert.equal(emit('looprail-fold', 'slots', { cancelable: true }), false);
  stop();
  emit('looprail-fold', 'now');
  assert.deepEqual(heard, ['inputs', 'slots']);
});

test('emit and on take another target than the document', () => {
  const box = el('div');
  const heard: string[] = [];
  on('looprail-header', (name) => heard.push(name), box);
  emit('looprail-header', 'views', { at: box });
  emit('looprail-header', 'other');
  assert.deepEqual(heard, ['views']);
});
