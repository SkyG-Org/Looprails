// The cheat sheet's script, site/ts/cheatsheet/cheatsheet.ts: the box finds
// a word, the chips show one part, a click copies a command or a snippet
// and says so, and the print button prints. Chromium keeps what needs a
// layout: whether a snippet's first line clears its button.
import * as assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { $, $$, click, open, type Page, type Win } from './site.ts';

const name = 'cheatsheet/index.html';

// Sheet is what the page's script gives a test: how it words the line
// under the box.
interface Sheet {
  found(asked: number, hits: number): string;
}

function sheet(w: Win): Sheet {
  return (w as unknown as { looprail: { site: { cheatsheet: Sheet } } }).looprail.site.cheatsheet;
}

function type(w: Win, box: HTMLInputElement, text: string): void {
  box.focus();
  box.value = text;
  box.dispatchEvent(new w.Event('input', { bubbles: true }));
}

function key(w: Win, el: EventTarget, k: string): boolean {
  return el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}

// said is what the page last read out to a screen reader.
function said(d: Document): string {
  return $(d, 'body > .vh[aria-live]').textContent || '';
}

// hits are the rows the box found in the parts shown: each element marked,
// but a command's line, which is marked with its command.
function hits(d: Document): Element[] {
  return $$(d, '.cs:not([hidden]) .hit:not(dd)');
}

describe('the cheat sheet', () => {
  let p: Page;
  let d: Document;
  let w: Win;
  let box: HTMLInputElement;
  let printed = 0;
  before(async () => {
    p = await open(name, {
      before(w) {
        w.print = () => {
          printed++;
        };
      },
    });
    d = p.document;
    w = p.w;
    box = $<HTMLInputElement>(d, '#sq');
  });
  after(() => p.close());

  it('finds a word, marking the rows that hold it and fading the parts that do not', () => {
    const secs = $$(d, '.cs');
    type(w, box, 'Validate');
    const found = hits(d);
    assert.ok(found.length > 0, 'the box finds no row for validate');
    for (const el of found) {
      const row = el.tagName === 'DT' ? [el, el.nextElementSibling] : [el];
      assert.match(row.map((x) => x?.textContent || '').join(' ').toLowerCase(), /validate/);
    }
    for (const dt of $$(d, 'dt.hit')) assert.ok(dt.nextElementSibling?.classList.contains('hit'), "a command's line is not marked with it");
    assert.equal($(d, '#found').textContent, sheet(w).found(1, found.length));
    assert.match($(d, '#found').textContent || '', /^\d+ match(es)?\. Enter goes to the first\.$/);
    const missed = secs.filter((s) => s.classList.contains('miss'));
    assert.ok(missed.length > 0 && missed.length < secs.length, 'the box fades every part, or none');
    for (const s of missed) assert.equal(s.querySelector('.hit'), null, 'a part with a row found fades');

    // Every word must be in the row.
    type(w, box, 'validate zqxjvw');
    assert.equal(hits(d).length, 0);
    assert.equal($(d, '#found').textContent, 'Nothing matches.');
    assert.ok(secs.every((s) => s.classList.contains('miss')));

    // Enter goes to the first command found.
    type(w, box, 'validate');
    assert.equal(key(w, box, 'Enter'), true);
    assert.ok(d.activeElement?.classList.contains('cmd'), 'Enter does not focus the first command');
    assert.match(d.activeElement?.textContent || '', /validate/);

    // Escape empties the box.
    key(w, box, 'Escape');
    assert.equal(box.value, '');
    assert.equal($(d, '#found').textContent, '');
    assert.equal(d.querySelector('.hit, .cs.miss'), null, 'an empty box leaves a row marked');

    // / takes the keyboard to the box, but not from a field.
    box.blur();
    assert.equal(key(w, d.body, '/'), false);
    assert.equal(d.activeElement, box);
    assert.equal(key(w, box, '/'), true, '/ typed into the box is not typed');
    box.blur();
  });

  it('shows one part with its chip, and counts only what it shows', () => {
    const chips = $$(d, '.find .chips .btn[data-g]');
    assert.deepEqual(
      chips.map((b) => b.dataset.g),
      ['', 'run', 'cfg', 'tune', 'ref'],
    );
    const secs = $$(d, '.cs');
    for (const chip of chips.slice(1)) {
      click(w, chip);
      const g = chip.dataset.g;
      assert.deepEqual(
        chips.map((b) => b.getAttribute('aria-pressed')),
        chips.map((b) => String(b === chip)),
      );
      const shown = secs.filter((s) => !s.hidden);
      assert.ok(shown.length > 0, 'the chip ' + g + ' shows nothing');
      assert.ok(
        secs.every((s) => s.hidden === (s.dataset.g !== g)),
        'the chip ' + g + ' shows another part',
      );
    }
    click(w, chips[2]);
    type(w, box, 'validate');
    assert.equal($(d, '#found').textContent, sheet(w).found(1, hits(d).length));
    const all = $$(d, '.hit:not(dd)').length;
    assert.ok(hits(d).length < all, 'the count holds rows of the parts hidden');
    click(w, chips[0]);
    assert.ok(
      secs.every((s) => !s.hidden),
      'All leaves a part hidden',
    );
    assert.equal($(d, '#found').textContent, sheet(w).found(1, all));
    key(w, box, 'Escape');
    box.blur();
  });

  it('copies a command on a click, and says so', async () => {
    const cmd = $(d, '#grid .cmd');
    const text = (cmd.textContent || '').trim().replace(/\s+/g, ' ');
    const toast = $(d, '#toast');
    click(w, cmd);
    await p.tick(0);
    assert.deepEqual(p.copied, [text]);
    assert.ok(cmd.classList.contains('copied'));
    assert.ok(toast.classList.contains('on'), 'the toast does not show');
    assert.equal(toast.textContent, 'Copied: ' + text);
    await p.tick(30);
    assert.equal(said(d), 'Copied ' + text);
    await p.tick(1469);
    assert.ok(toast.classList.contains('on'), 'the toast goes before 1.5 s');
    await p.tick(1);
    assert.ok(!toast.classList.contains('on'), 'the toast stays after 1.5 s');
    assert.ok(!cmd.classList.contains('copied'));
  });

  it("copies a snippet with its button, its text ending in one newline, and confirms on the button for 1.5 s", async () => {
    const snip = $(d, '.snip');
    const b = $(snip, '.copy');
    const was = b.textContent;
    click(w, b);
    await p.tick(0);
    assert.equal(p.copied.at(-1), ($(snip, 'pre').textContent || '').replace(/\s+$/, '') + '\n');
    assert.match(p.copied.at(-1) || '', /[^\s]\n$/);
    assert.equal(b.textContent, 'Copied');
    assert.ok(b.classList.contains('copied'));
    await p.tick(30);
    assert.equal(said(d), 'Copied the snippet');
    await p.tick(1469);
    assert.equal(b.textContent, 'Copied', 'Copied goes before 1.5 s');
    await p.tick(1);
    assert.equal(b.textContent, was, 'Copied stays after 1.5 s');
    assert.ok(!b.classList.contains('copied'));
  });

  it('lets a long name of a table break after _ . or /', () => {
    const code = $$(d, 'td code').find((c) => c.textContent === 'get_looprail_status');
    assert.ok(code, 'no table names get_looprail_status');
    assert.equal(code.querySelectorAll('wbr').length, 2);
    assert.deepEqual(
      [...code.childNodes].filter((n) => n.nodeType === w.Node.TEXT_NODE).map((n) => n.textContent),
      ['get_', 'looprail_', 'status'],
    );
  });

  it('prints with its print button', () => {
    click(w, $(d, '#print'));
    assert.equal(printed, 1);
  });

  it('throws and logs nothing', () => {
    assert.deepEqual(p.problems, []);
  });
});

// When the clipboard refuses, the sheet says it could not copy.
it('says when it cannot copy', async () => {
  const p = await open(name, {
    before(w) {
      Object.defineProperty(w.navigator, 'clipboard', {
        configurable: true,
        get: () => ({ writeText: () => Promise.reject(new Error('refused')) }),
      });
    },
  });
  try {
    const d = p.document;
    const cmd = $(d, '#grid .cmd');
    click(p.w, cmd);
    await p.tick(30);
    assert.equal($(d, '#toast').textContent, 'Could not copy');
    assert.ok(!cmd.classList.contains('copied'));
    assert.equal(said(d), 'Could not copy');
    const b = $(d, '.snip .copy');
    click(p.w, b);
    await p.tick(0);
    assert.equal(b.textContent, 'Not copied');
    assert.ok(b.classList.contains('uncopied'));
    await p.tick(1500);
    assert.ok(!b.classList.contains('uncopied'));
    assert.deepEqual(p.problems, []);
  } finally {
    p.close();
  }
});
