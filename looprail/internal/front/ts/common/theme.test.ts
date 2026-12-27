// Tests of theme.ts: pure look normalization/hints/refusal formatting, dataset
// read/apply, served detection, and Theme dialog DOM construction and wiring.
import * as assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { test } from 'node:test';
import { load } from '../load.ts';

interface JSDOMWindow {
  document: Document;
  location: Location;
  localStorage: Storage;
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
  matchMedia: (query: string) => MediaQueryList;
  addEventListener: Window['addEventListener'];
  removeEventListener: Window['removeEventListener'];
}

interface JSDOMConstructor {
  new (html: string, options?: { url?: string }): { window: JSDOMWindow };
}

const modules = process.env.LOOPRAIL_PAGE_MODULES;
if (!modules) throw new Error('LOOPRAIL_PAGE_MODULES is required to run theme unit tests');
const require = createRequire(import.meta.url);
const { JSDOM } = require(path.join(modules, 'jsdom')) as { JSDOM: JSDOMConstructor };

const dom = new JSDOM('<!doctype html><html><body><button id="theme-open" type="button">Theme</button></body></html>', {
  url: 'https://page.invalid/',
});
const w = dom.window;

// jsdom does not implement HTMLDialogElement.showModal/close natively.
const proto = w.HTMLDialogElement.prototype as unknown as {
  open: boolean;
  showModal: () => void;
  close: () => void;
};
proto.showModal = function showModal(this: HTMLDialogElement): void {
  this.setAttribute('open', '');
};
proto.close = function close(this: HTMLDialogElement): void {
  this.removeAttribute('open');
  this.dispatchEvent(new w.Event('close'));
};

let darkMedia = false;
const mediaListeners: (() => void)[] = [];
w.matchMedia = (media: string): MediaQueryList =>
  ({
    media,
    get matches(): boolean {
      return darkMedia;
    },
    addEventListener: (_type: string, fn: () => void) => {
      mediaListeners.push(fn);
    },
  }) as unknown as MediaQueryList;

Object.assign(globalThis, {
  window: w,
  document: w.document,
  location: w.location,
  localStorage: w.localStorage,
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

const T = load('common/escape', 'common/dom', 'common/kit', 'common/theme').theme;

test('normal replaces unknown or non-string choices with defaults', () => {
  assert.deepEqual(T.normal({}), T.defaults);
  assert.deepEqual(T.normal({ mode: 'dark', style: 'moss', vision: 'tritanopia' }), {
    mode: 'dark',
    style: 'moss',
    vision: 'tritanopia',
  });
  assert.deepEqual(T.normal({ mode: 'bogus', style: 42, vision: null }), T.defaults);
});

test('hint describes auto mode using device state and fixed modes directly', () => {
  assert.equal(T.hint('auto', true), 'This device is in dark mode now.');
  assert.equal(T.hint('auto', false), 'This device is in light mode now.');
  assert.equal(T.hint('dark', false), 'Stays dark, whatever the device does.');
  assert.equal(T.hint('light', true), 'Stays light, whatever the device does.');
});

test('refused strips trailing punctuation and falls back on empty reason', () => {
  assert.equal(T.refused('disk full. '), 'Not saved: disk full. This tab keeps your choice.');
  assert.equal(T.refused('   '), 'Not saved: the save failed. This tab keeps your choice.');
});

test('apply and read round-trip dataset attributes and omit defaults', () => {
  const root = w.document.documentElement;
  T.apply(root, { mode: 'dark', style: 'plum', vision: 'deuteranopia' });
  assert.equal(root.dataset.theme, 'dark');
  assert.equal(root.dataset.palette, 'plum');
  assert.equal(root.dataset.vision, 'deuteranopia');
  assert.deepEqual(T.read(root), { mode: 'dark', style: 'plum', vision: 'deuteranopia' });

  T.apply(root, T.defaults);
  assert.equal(root.dataset.theme, undefined);
  assert.equal(root.dataset.palette, undefined);
  assert.equal(root.dataset.vision, undefined);
  assert.deepEqual(T.read(root), T.defaults);
});

test('served requires data-theme-store="config" over http(s)', () => {
  const root = w.document.documentElement;
  delete root.dataset.themeStore;
  assert.equal(T.served(root), false);
  root.dataset.themeStore = 'config';
  assert.equal(T.served(root), true);
  delete root.dataset.themeStore;
});

test('start builds the Theme dialog via looprail.dom and persists changes to localStorage', () => {
  const dlg = w.document.getElementById('theme-dialog');
  assert.ok(dlg instanceof w.HTMLDialogElement);
  assert.equal(dlg.className, 'thm');
  assert.equal(dlg.getAttribute('aria-labelledby'), 'thm-title');

  const mode = dlg.querySelector<HTMLSelectElement>('#thm-mode');
  const style = dlg.querySelector<HTMLSelectElement>('#thm-style');
  const vision = dlg.querySelector<HTMLSelectElement>('#thm-vision');
  assert.ok(mode && style && vision);
  assert.deepEqual(
    Array.from(mode.options).map((o) => o.value),
    T.values.mode,
  );
  assert.deepEqual(
    Array.from(style.options).map((o) => o.value),
    T.values.style,
  );
  assert.deepEqual(
    Array.from(vision.options).map((o) => o.value),
    T.values.vision,
  );

  // Open dialog and change mode + style.
  const opener = w.document.getElementById('theme-open');
  assert.ok(opener);
  opener.click();
  assert.equal(dlg.hasAttribute('open'), true);

  mode.value = 'dark';
  mode.dispatchEvent(new w.Event('change'));
  assert.equal(w.document.documentElement.dataset.theme, 'dark');
  assert.equal(w.localStorage.getItem(T.stores.mode), 'dark');
  assert.equal(dlg.querySelector('[data-thm-status]')?.textContent, 'Saved in this browser');

  // Reset returns to defaults and clears localStorage.
  const reset = dlg.querySelector<HTMLButtonElement>('[data-thm-reset]');
  assert.ok(reset);
  reset.click();
  assert.equal(w.document.documentElement.dataset.theme, undefined);
  assert.equal(w.localStorage.getItem(T.stores.mode), null);

  // Device preference change updates the hint when in auto mode.
  darkMedia = true;
  for (const fn of mediaListeners) fn();
  assert.equal(dlg.querySelector('[data-thm-device]')?.textContent, 'This device is in dark mode now.');

  // Done closes the dialog.
  const done = dlg.querySelectorAll<HTMLButtonElement>('[data-thm-close]')[1];
  assert.ok(done);
  done.click();
  assert.equal(dlg.hasAttribute('open'), false);
});
