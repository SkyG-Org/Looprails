// The Theme button and its dialog, render's common/theme.ts, and the head
// script that applies the saved look, render's theme-head.ts, as the site's
// pages carry them: each choice shows at once on <html> and is saved in the
// browser under the run pages' keys, Reset forgets them, Escape and a click
// on the backdrop close the dialog and give the focus back, and a page
// opened with a saved look has it on <html>. The head script runs before
// the body is read, so it runs here in each page's head alone (head), and
// Home is opened whole once with a saved look: look_test.go holds that
// every page's head carries render's script before its style.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { $, $$, click, fixtures, head, open } from './site.ts';

const keys = ['looprail-theme', 'looprail-theme-style', 'looprail-color-vision'];

for (const dark of [false, true]) {
  test('the Theme dialog shows and saves each choice, ' + (dark ? 'on a dark device' : 'on a light device'), async () => {
    const p = await open('index.html', { dark });
    try {
      const { w, document: d } = p;
      const root = d.documentElement;
      const opener = $(d, '#theme-open');
      const dialog = $<HTMLDialogElement>(d, '#theme-dialog');
      const status = $(dialog, '[data-thm-status]');
      assert.equal(opener.getAttribute('aria-label'), 'Theme');
      assert.equal(opener.getAttribute('aria-haspopup'), 'dialog');
      assert.equal(opener.getAttribute('aria-expanded'), 'false');
      assert.equal(opener.getAttribute('aria-controls'), 'theme-dialog');
      assert.deepEqual({ ...root.dataset }, {}, 'a look is set with no choice saved');
      assert.ok(!dialog.open);

      opener.focus();
      click(w, opener);
      assert.ok(dialog.open, 'the dialog did not open');
      assert.equal(d.activeElement?.id, 'thm-mode', 'the focus is not on Mode');
      assert.equal(opener.getAttribute('aria-expanded'), 'true');
      assert.deepEqual(
        [$$(d, '#thm-mode option').length, $$(d, '#thm-style option').length, $$(d, '#thm-vision option').length],
        [3, 11, 4],
      );
      assert.equal(status.textContent, '');
      assert.equal($(d, '#thm-mode-hint').textContent, 'This device is in ' + (dark ? 'dark' : 'light') + ' mode now.');

      const pick = (choice: string, value: string): void => {
        const s = $<HTMLSelectElement>(d, '#thm-' + choice);
        s.value = value;
        s.dispatchEvent(new w.Event('change', { bubbles: true }));
      };
      pick('mode', 'dark');
      assert.equal(root.dataset.theme, 'dark');
      assert.equal(w.localStorage.getItem('looprail-theme'), 'dark');
      assert.equal($(d, '#thm-mode-hint').textContent, 'Stays dark, whatever the device does.');
      pick('style', 'moss');
      assert.equal(root.dataset.palette, 'moss');
      assert.equal(w.localStorage.getItem('looprail-theme-style'), 'moss');
      pick('vision', 'deuteranopia');
      assert.equal(root.dataset.vision, 'deuteranopia');
      assert.equal(w.localStorage.getItem('looprail-color-vision'), 'deuteranopia');
      assert.equal(status.textContent, 'Saved in this browser');

      // A page's script cannot press Escape; requestClose takes its path.
      (dialog as HTMLDialogElement & { requestClose(): void }).requestClose();
      assert.ok(!dialog.open, 'Escape did not close the dialog');
      assert.equal(d.activeElement, opener, 'the focus is not back on the button');
      assert.equal(opener.getAttribute('aria-expanded'), 'false');

      click(w, opener);
      assert.ok(dialog.open);
      assert.equal($<HTMLSelectElement>(d, '#thm-style').value, 'moss', 'the dialog did not open on the look chosen');
      click(w, $(dialog, '[data-thm-reset]'));
      assert.deepEqual({ ...root.dataset }, {}, 'Reset did not return to the defaults');
      assert.equal($<HTMLSelectElement>(d, '#thm-style').value, 'autumn');
      assert.deepEqual(
        keys.map((k) => w.localStorage.getItem(k)),
        [null, null, null],
        'Reset kept a choice',
      );
      // A click on the dialog outside its box is on the backdrop.
      dialog.getBoundingClientRect = () => ({ left: 10, right: 300, top: 50, bottom: 400, width: 290, height: 350, x: 10, y: 50, toJSON() {} }) as DOMRect;
      dialog.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, clientX: 12, clientY: 20 }));
      assert.ok(!dialog.open, 'a click on the backdrop did not close the dialog');
      assert.equal(d.activeElement, opener);
      click(w, $(d, '#theme-open'));
      click(w, $(dialog, '[data-thm-close]'));
      assert.ok(!dialog.open, 'Done did not close the dialog');
      assert.deepEqual(p.problems, []);
    } finally {
      p.close();
    }
  });
}

test('a saved look is on <html> on every page', async () => {
  const local = { 'looprail-theme': 'dark', 'looprail-theme-style': 'moss', 'looprail-color-vision': 'deuteranopia' };
  const look = { theme: 'dark', palette: 'moss', vision: 'deuteranopia' };
  assert.deepEqual(
    fixtures.pages.map((f) => f.file),
    ['index.html', 'docs/index.html', 'cheatsheet/index.html', 'guide/index.html'],
  );
  for (const { file } of fixtures.pages) {
    const p = await head(file, { local });
    try {
      assert.deepEqual({ ...p.document.documentElement.dataset }, look, file);
      assert.deepEqual(p.problems, []);
    } finally {
      p.close();
    }
  }
  const p = await open('index.html', { local });
  try {
    assert.deepEqual({ ...p.document.documentElement.dataset }, look, 'Home opened whole');
    assert.deepEqual(p.problems, []);
  } finally {
    p.close();
  }
});

test('the head script ignores a look it does not know, and a page with no storage', async () => {
  for (const { file } of fixtures.pages) {
    const p = await head(file, { local: { 'looprail-theme': 'purple', 'looprail-theme-style': 'Bad Style!', 'looprail-color-vision': 'x' } });
    try {
      assert.deepEqual({ ...p.document.documentElement.dataset }, {}, file);
    } finally {
      p.close();
    }
  }
  const disk = await open('index.html', { url: 'file:///home/someone/site/index.html' });
  try {
    assert.deepEqual({ ...disk.document.documentElement.dataset }, {});
    assert.deepEqual(disk.problems, []);
  } finally {
    disk.close();
  }
});
