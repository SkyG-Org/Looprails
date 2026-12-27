// Tests of dom.ts: typed element builder el(), DocumentFragment builder frag(),
// type-narrowing helpers, and typed document event emit/on.
import * as assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { test } from 'node:test';
import { load } from '../load.ts';

interface JSDOMWindow {
  document: Document;
  Node: typeof Node;
  Element: typeof Element;
  HTMLElement: typeof HTMLElement;
  HTMLInputElement: typeof HTMLInputElement;
  HTMLButtonElement: typeof HTMLButtonElement;
  HTMLSelectElement: typeof HTMLSelectElement;
  HTMLTextAreaElement: typeof HTMLTextAreaElement;
  HTMLDetailsElement: typeof HTMLDetailsElement;
  HTMLDialogElement: typeof HTMLDialogElement;
  HTMLOptionElement: typeof HTMLOptionElement;
  Event: typeof Event;
  CustomEvent: typeof CustomEvent;
}

interface JSDOMConstructor {
  new (html: string, options?: { url?: string }): { window: JSDOMWindow };
}

function installDOM(): JSDOMWindow {
  const modules = process.env.LOOPRAIL_PAGE_MODULES;
  if (!modules) throw new Error('LOOPRAIL_PAGE_MODULES is required to run DOM unit tests');
  const require = createRequire(import.meta.url);
  const { JSDOM } = require(path.join(modules, 'jsdom')) as { JSDOM: JSDOMConstructor };
  const w = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://page.invalid/' }).window;
  Object.assign(globalThis, {
    window: w,
    document: w.document,
    Node: w.Node,
    Element: w.Element,
    HTMLElement: w.HTMLElement,
    HTMLInputElement: w.HTMLInputElement,
    HTMLButtonElement: w.HTMLButtonElement,
    HTMLSelectElement: w.HTMLSelectElement,
    HTMLTextAreaElement: w.HTMLTextAreaElement,
    HTMLDetailsElement: w.HTMLDetailsElement,
    HTMLDialogElement: w.HTMLDialogElement,
    HTMLOptionElement: w.HTMLOptionElement,
    Event: w.Event,
    CustomEvent: w.CustomEvent,
  });
  return w;
}

installDOM();
const D = load('common/dom').dom;

test('el creates typed elements with attributes, classes, dataset, styles, and escaped text children', () => {
  const clicked: string[] = [];
  const btn = D.el(
    'button',
    {
      id: 'go',
      type: 'button',
      class: ['btn', null, false, 'primary'],
      title: 'Run <now>',
      'aria-label': 'Start & run',
      dataset: { step: 'plan', skipped: false, flag: true },
      style: { color: 'red', '--accent': 'blue' },
      on: {
        click: (ev) => {
          clicked.push(ev.type);
        },
      },
    },
    'Go ',
    42,
    null,
    false,
    undefined,
    ['<b>safe</b>'],
  );
  assert.equal(btn.tagName, 'BUTTON');
  assert.equal(btn.id, 'go');
  assert.equal(btn.type, 'button');
  assert.equal(btn.className, 'btn primary');
  assert.equal(btn.title, 'Run <now>');
  assert.equal(btn.getAttribute('aria-label'), 'Start & run');
  assert.equal(btn.dataset.step, 'plan');
  assert.equal(btn.dataset.skipped, undefined);
  assert.equal(btn.dataset.flag, '');
  assert.equal(btn.style.color, 'red');
  assert.equal(btn.style.getPropertyValue('--accent'), 'blue');
  // Text children must never be interpreted as HTML.
  assert.equal(btn.textContent, 'Go 42<b>safe</b>');
  assert.equal(btn.children.length, 0);
  btn.click();
  assert.deepEqual(clicked, ['click']);
});

test('el sets boolean properties and attributes for details, input, option, and hidden elements', () => {
  const details = D.el('details', { open: true }, D.el('summary', null, 'More'));
  assert.equal(details.open, true);
  const closed = D.el('details', { open: false });
  assert.equal(closed.open, false);

  const input = D.el('input', { type: 'checkbox', checked: true, disabled: true, readonly: true, value: 'yes' });
  assert.equal(input.checked, true);
  assert.equal(input.disabled, true);
  assert.equal(input.readOnly, true);
  assert.equal(input.value, 'yes');

  const box = D.el('div', { hidden: true, tabIndex: -1, role: 'status' });
  assert.equal(box.hidden, true);
  assert.equal(box.tabIndex, -1);
  assert.equal(box.getAttribute('role'), 'status');
});

test('frag builds a DocumentFragment with nested children and skips falsy values', () => {
  const host = D.el('ul');
  const f = D.frag(
    D.el('li', null, 'one'),
    null,
    false,
    undefined,
    [D.el('li', null, 'two'), D.el('li', null, 3)],
  );
  assert.equal(f.childNodes.length, 3);
  host.replaceChildren(f);
  assert.deepEqual(
    D.childrenOf(host).map((c) => c.textContent),
    ['one', 'two', '3'],
  );
});

test('narrowing helpers safely narrow DOM nodes and plain objects', () => {
  const div = D.el('div', { class: 'wrap' });
  const input = D.el('input', { type: 'text' });
  const btn = D.el('button', { type: 'button', class: 'hit' }, 'Click');
  const sel = D.el('select');
  const ta = D.el('textarea');
  const det = D.el('details');
  const dlg = D.el('dialog');
  const text = document.createTextNode('hi');
  div.append(input, btn, sel, ta, det, dlg, text);
  document.body.replaceChildren(div);

  assert.equal(D.asElement(div), div);
  assert.equal(D.asElement(text), null);
  assert.equal(D.asNode(text), text);
  assert.equal(D.asNode({}), null);
  assert.equal(D.asInput(input), input);
  assert.equal(D.asInput(div), null);
  assert.equal(D.asButton(btn), btn);
  assert.equal(D.asButton(div), null);
  assert.equal(D.asSelect(sel), sel);
  assert.equal(D.asTextArea(ta), ta);
  assert.equal(D.asDetails(det), det);
  assert.equal(D.asDialog(dlg), dlg);

  assert.equal(D.closestEl(btn, '.wrap'), div);
  assert.equal(D.closestEl(null, '.wrap'), null);
  assert.equal(D.closestButton(btn, '.hit'), btn);
  assert.equal(D.closestButton(div, '.wrap'), null);
  assert.equal(D.must('.hit', div), btn);
  assert.throws(() => D.must('.missing', div), /missing element/);
  assert.equal(D.mustInput('input', div), input);
  assert.throws(() => D.mustInput('.hit', div), /missing input/);

  div.id = 'root-box';
  assert.equal(D.mustById('root-box'), div);
  assert.throws(() => D.mustById('no-such-id'), /missing element #no-such-id/);

  assert.equal(D.isRecord({ a: 1 }), true);
  assert.equal(D.isRecord(null), false);
  assert.equal(D.isRecord([1, 2]), false);
  assert.equal(D.isRecord('str'), false);
});

test('emit and on dispatch and subscribe to typed custom events and plain events', () => {
  const seen: string[] = [];
  const offFold = D.on('looprail-fold', (ev) => {
    seen.push('fold:' + ev.detail);
  });
  const offNav = D.on('looprail-navigation', () => {
    seen.push('nav');
  });
  assert.equal(D.emit('looprail-fold', 'inputs'), true);
  assert.equal(D.emit('looprail-navigation'), true);
  offFold();
  offNav();
  assert.equal(D.emit('looprail-fold', 'now'), true);
  assert.deepEqual(seen, ['fold:inputs', 'nav']);

  const offCancel = D.on('looprail-answer', (ev) => {
    if (ev.detail.path === 'plan') ev.preventDefault();
  });
  assert.equal(D.emit('looprail-answer', { path: 'plan', item: null }, { cancelable: true }), false);
  assert.equal(D.emit('looprail-answer', { path: 'other', item: 1 }, { cancelable: true }), true);
  offCancel();
});
