// Tests of live-modal.ts: modal creation, open/close lifecycle, inerting,
// busy state, Escape/scrim dismissal, queue ordering, hold(), onFree(), and toast().
import * as assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { test } from 'node:test';
import { load } from '../load.ts';

interface JSDOMWindow {
  document: Document;
  innerHeight: number;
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
  KeyboardEvent: typeof KeyboardEvent;
  MutationObserver: typeof MutationObserver;
  addEventListener: Window['addEventListener'];
  removeEventListener: Window['removeEventListener'];
}

interface JSDOMConstructor {
  new (html: string, options?: { url?: string }): { window: JSDOMWindow };
}

const modules = process.env.LOOPRAIL_PAGE_MODULES;
if (!modules) throw new Error('LOOPRAIL_PAGE_MODULES is required to run live-modal unit tests');
const require = createRequire(import.meta.url);
const { JSDOM } = require(path.join(modules, 'jsdom')) as { JSDOM: JSDOMConstructor };

const dom = new JSDOM('<!doctype html><html><body><main id="app"><button id="trigger" type="button">Open</button></main></body></html>', {
  url: 'https://page.invalid/',
});
const w = dom.window;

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
  KeyboardEvent: w.KeyboardEvent,
  MutationObserver: w.MutationObserver,
});

const lr = load('common/dom', 'common/live-modal');
const M = lr.modal;
const D = lr.dom;

test('make returns null without a non-empty el name', () => {
  assert.equal(M.make({ el: '' }), null);
});

test('make creates parts with data attributes, ARIA roles, and open/close lifecycle', () => {
  const events: string[] = [];
  const main = w.document.getElementById('app') as HTMLElement;
  const trigger = w.document.getElementById('trigger') as HTMLButtonElement;

  const m = M.make({
    el: 'sample',
    size: 'wide',
    tint: 'ask',
    label: 'sample-h',
    close: '.close-btn',
    onOpen: () => events.push('open'),
    onClose: (why) => events.push('close:' + why),
  });
  assert.ok(m);
  assert.equal(m.ov.dataset.el, 'sample');
  assert.equal(m.ov.dataset.size, 'wide');
  assert.equal(m.ov.dataset.tint, 'ask');
  assert.equal(m.ov.hidden, true);
  assert.equal(m.sheet.getAttribute('role'), 'dialog');
  assert.equal(m.sheet.getAttribute('aria-modal'), 'true');
  assert.equal(m.sheet.getAttribute('aria-labelledby'), 'sample-h');

  const closeBtn = D.el('button', { type: 'button', class: 'close-btn' }, 'Close');
  const sendBtn = D.el('button', { type: 'button', 'data-answer': true }, 'Send');
  m.head.append(D.el('h2', { id: 'sample-h' }, 'Title'), closeBtn);
  m.foot.append(sendBtn);

  assert.equal(M.open(), null);
  assert.equal(M.openName(), '');
  assert.equal(M.busy(), false);

  assert.equal(m.open(trigger), true);
  assert.equal(m.isOpen(), true);
  assert.equal(M.open(), m);
  assert.equal(M.openName(), 'sample');
  assert.equal(M.busy(), true);
  assert.equal(m.ov.hidden, false);
  assert.equal(main.inert, true);
  assert.equal(w.document.body.classList.contains('lm-open'), true);

  // Busy disables [data-answer] controls and restores them when cleared.
  m.busy(true);
  assert.equal(m.sheet.getAttribute('aria-busy'), 'true');
  assert.equal(sendBtn.disabled, true);
  m.busy(false);
  assert.equal(m.sheet.getAttribute('aria-busy'), null);
  assert.equal(sendBtn.disabled, false);

  // Scrim click closes with reason 'scrim'.
  m.scrim.click();
  assert.equal(m.isOpen(), false);
  assert.equal(M.open(), null);
  assert.equal(main.inert, false);
  assert.equal(w.document.body.classList.contains('lm-open'), false);
  assert.deepEqual(events, ['open', 'close:scrim']);

  // Escape key closes with reason 'esc'.
  assert.equal(m.open(trigger), true);
  m.ov.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(m.isOpen(), false);
  assert.deepEqual(events, ['open', 'close:scrim', 'open', 'close:esc']);
});

test('only one modal opens at a time; queue and onFree drain once the page is free', () => {
  const order: string[] = [];
  const a = M.make({ el: 'first' });
  const b = M.make({ el: 'second' });
  assert.ok(a && b);

  const unsub = M.onFree(() => {
    order.push('free');
  });

  assert.equal(a.open(), true);
  assert.equal(b.open(), false);

  M.queue.add('b', () => {
    order.push('b-open');
    b.open();
  });
  M.queue.add('c', () => {
    order.push('c-ran');
  });
  assert.equal(M.queue.has('b'), true);
  assert.equal(M.queue.has('c'), true);
  M.queue.remove('c');
  assert.equal(M.queue.has('c'), false);

  // Closing a lets queued b open before onFree fires.
  a.close();
  assert.equal(b.isOpen(), true);
  assert.deepEqual(order, ['b-open']);

  // Closing b with an empty queue triggers onFree.
  b.close();
  assert.deepEqual(order, ['b-open', 'free']);
  unsub();
});

test('hold prevents queued modals from opening between close and open handoff', () => {
  const log: string[] = [];
  const a = M.make({ el: 'hold-a' });
  const b = M.make({ el: 'hold-b' });
  assert.ok(a && b);

  assert.equal(a.open(), true);
  M.queue.add('later', () => {
    log.push('queued');
  });

  M.hold(() => {
    a.close();
    log.push('between');
    b.open();
  });
  assert.equal(b.isOpen(), true);
  assert.deepEqual(log, ['between']);

  b.close();
  assert.deepEqual(log, ['between', 'queued']);
});

test('toast creates a live status element and updates its text', () => {
  M.toast('Saved');
  const el = w.document.querySelector('.lm-toast');
  assert.ok(el);
  assert.equal(el.getAttribute('role'), 'status');
  assert.equal(el.textContent, 'Saved');
  assert.equal(el.classList.contains('is-on'), true);

  M.toast('Updated');
  assert.equal(el.textContent, 'Updated');
});
