// Tests of theme.ts: the rules of a look, and the Theme dialog it builds
// and wires in a jsdom window, saving in the browser or to the server.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadWindow, run, type Window } from '../load.ts';

const shared = ['common/escape', 'common/markup', 'common/dom', 'common/kit'];

// page is a window of a page with a Theme button, its <html> carrying
// attrs, and theme.js started on it. jsdom has no matchMedia and no modal
// dialogs, so the window gets them first.
async function page(attrs: string, fetch?: (url: string, init: RequestInit) => Promise<Response>): Promise<Window> {
  const w = loadWindow('<!doctype html><html ' + attrs + '><body><header><button id="theme-open" type="button">Theme</button></header></body></html>', ...shared);
  const mq = { matches: true, addEventListener() {} };
  Object.assign(w, { matchMedia: () => mq });
  const dialog = w.HTMLDialogElement.prototype;
  Object.assign(dialog, {
    showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
    close(this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new w.Event('close'));
    },
  });
  if (!('open' in dialog)) {
    Object.defineProperty(dialog, 'open', {
      get(this: HTMLDialogElement) {
        return this.hasAttribute('open');
      },
    });
  }
  if (fetch) Object.assign(w, { fetch });
  run(w, 'common/theme');
  if (w.document.readyState === 'loading') await new Promise((done) => w.document.addEventListener('DOMContentLoaded', () => done(undefined)));
  return w;
}

function parts(w: Window) {
  const d = w.document;
  const dlg = d.querySelector<HTMLDialogElement>('dialog#theme-dialog')!;
  const sel = (c: string): HTMLSelectElement => dlg.querySelector<HTMLSelectElement>('select[data-thm="' + c + '"]')!;
  return {
    dlg,
    opener: d.getElementById('theme-open')!,
    mode: sel('mode'),
    style: sel('style'),
    vision: sel('vision'),
    status: dlg.querySelector<HTMLElement>('[data-thm-status]')!,
    device: dlg.querySelector<HTMLElement>('[data-thm-device]')!,
    reset: dlg.querySelector<HTMLButtonElement>('[data-thm-reset]')!,
    done: Array.from(dlg.querySelectorAll<HTMLButtonElement>('[data-thm-close]')),
  };
}

function change(w: Window, s: HTMLSelectElement, v: string): void {
  s.value = v;
  s.dispatchEvent(new w.Event('change'));
}

test('normal keeps the values it knows, and gives each other its default', async () => {
  const { normal, defaults } = (await page('')).looprail.theme;
  assert.deepEqual({ ...normal({}) }, { ...defaults });
  assert.deepEqual({ ...normal({ mode: 'dark', style: 'moss', vision: 'tritanopia' }) }, { mode: 'dark', style: 'moss', vision: 'tritanopia' });
  assert.deepEqual({ ...normal({ mode: 'dim', style: 7, vision: undefined }) }, { ...defaults });
});

test('hint says what auto shows now, and that any other mode stays', async () => {
  const { hint, refused } = (await page('')).looprail.theme;
  assert.equal(hint('auto', true), 'This device is in dark mode now.');
  assert.equal(hint('auto', false), 'This device is in light mode now.');
  assert.equal(hint('light', true), 'Stays light, whatever the device does.');
  assert.equal(refused('disk full.  '), 'Not saved: disk full. This tab keeps your choice.');
  assert.equal(refused('  '), 'Not saved: the save failed. This tab keeps your choice.');
});

test('apply shows a look on <html>, each default as no attribute, and read reads it back', async () => {
  const w = await page('');
  const { apply, read, defaults } = w.looprail.theme;
  const root = w.document.documentElement;
  apply(root, { mode: 'dark', style: 'plum', vision: 'none' });
  assert.equal(root.dataset.theme, 'dark');
  assert.equal(root.dataset.palette, 'plum');
  assert.equal('vision' in root.dataset, false);
  assert.deepEqual({ ...read(root) }, { mode: 'dark', style: 'plum', vision: 'none' });
  apply(root, { ...defaults });
  assert.equal(root.getAttribute('data-theme'), null);
  assert.equal(root.getAttribute('data-palette'), null);
});

test('the dialog offers every value of each choice, in order, each in its words', async () => {
  const w = await page('');
  const p = parts(w);
  const { values, choices } = w.looprail.theme;
  for (const c of choices) {
    const s = c === 'mode' ? p.mode : c === 'style' ? p.style : p.vision;
    assert.equal(
      Array.from(s.options)
        .map((o) => o.value)
        .join(' '),
      values[c].join(' '),
      c,
    );
    assert.equal(w.document.querySelector('label[for="thm-' + c + '"]')?.textContent !== undefined, true, c + ' has a label');
  }
  assert.equal(p.style.querySelector('option[value="ink-and-cream"]')?.textContent, 'Ink & Cream — higher contrast');
  assert.equal(p.mode.getAttribute('aria-describedby'), 'thm-mode-hint');
  assert.equal(p.style.hasAttribute('aria-describedby'), false);
  assert.equal(p.dlg.getAttribute('aria-labelledby'), 'thm-title');
  assert.equal(w.document.getElementById('thm-title')?.textContent, 'Theme');
  assert.equal(p.status.getAttribute('role'), 'status');
  const sw = Array.from(p.dlg.querySelectorAll<HTMLElement>('.thm-sw i'));
  assert.equal(sw.length, 17);
  assert.equal(sw[0].getAttribute('style'), 'background: var(--bg);');
  assert.equal(sw[5].className, 'k');
  assert.equal(sw[5].getAttribute('style'), 'background: var(--f-shell);');
  assert.equal(p.done.length, 2);
});

test('the Theme button opens the dialog on the look <html> shows', async () => {
  const w = await page('data-theme="dark" data-palette="moss"');
  const p = parts(w);
  assert.equal(p.dlg.open, false);
  assert.equal(p.opener.getAttribute('aria-expanded'), 'false');
  p.opener.click();
  assert.equal(p.dlg.open, true);
  assert.equal(p.opener.getAttribute('aria-expanded'), 'true');
  assert.equal(p.mode.value, 'dark');
  assert.equal(p.style.value, 'moss');
  assert.equal(p.vision.value, 'none');
  assert.equal(p.device.textContent, 'Stays dark, whatever the device does.');
  assert.equal(w.document.activeElement, p.mode);
  p.done[1].click();
  assert.equal(p.dlg.open, false);
  assert.equal(p.opener.getAttribute('aria-expanded'), 'false');
});

test('a change shows at once and is saved in the browser, and Reset brings back the defaults', async () => {
  const w = await page('');
  const p = parts(w);
  const root = w.document.documentElement;
  p.opener.click();
  assert.equal(p.device.textContent, 'This device is in dark mode now.');
  change(w, p.vision, 'protanopia');
  change(w, p.style, 'harbour');
  assert.equal(root.dataset.vision, 'protanopia');
  assert.equal(root.dataset.palette, 'harbour');
  assert.equal(w.localStorage.getItem('looprail-color-vision'), 'protanopia');
  assert.equal(w.localStorage.getItem('looprail-theme-style'), 'harbour');
  assert.equal(p.status.dataset.state, 'saved');
  assert.equal(p.status.textContent, 'Saved in this browser');
  p.reset.click();
  assert.equal(root.getAttribute('data-vision'), null);
  assert.equal(root.getAttribute('data-palette'), null);
  assert.equal(w.localStorage.getItem('looprail-color-vision'), null);
  assert.equal(p.style.value, 'autumn');
});

test('on a page the server serves, a change is a theme reply, and a refusal says why', async () => {
  const sent: unknown[] = [];
  let answer: { status: number; body: object } = { status: 200, body: {} };
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    sent.push([url, JSON.parse(String(init.body))]);
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  };
  const w = await page('data-theme-store="config"', fetch);
  const p = parts(w);
  assert.equal(w.looprail.theme.served(w.document.documentElement), true);
  p.opener.click();
  change(w, p.mode, 'light');
  assert.equal(p.status.dataset.state, 'saving');
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(p.status.textContent, 'Saved to ~/.looprail/config.toml');
  assert.equal(w.localStorage.getItem('looprail-theme'), null);
  answer = { status: 500, body: { error: 'the file is read-only.' } };
  change(w, p.mode, 'dark');
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(p.status.dataset.state, 'error');
  assert.equal(p.status.textContent, 'Not saved: the file is read-only. This tab keeps your choice.');
  answer = { status: 502, body: {} };
  change(w, p.mode, 'auto');
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(p.status.textContent, 'Not saved: the server answered 502. This tab keeps your choice.');
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [
    ['reply', { reply: 'theme', set: { mode: 'light', style: 'autumn', vision: 'none' } }],
    ['reply', { reply: 'theme', set: { mode: 'dark', style: 'autumn', vision: 'none' } }],
    ['reply', { reply: 'theme', set: { mode: 'auto', style: 'autumn', vision: 'none' } }],
  ]);
});
