// The Spec page's script, site/ts/guide/guide.ts: its search, its
// contents, which fold, keep the reader's folds and mark the reader's
// place, its drawer, the copy button of each code block, the link of each
// heading and the regions a wide table or code block becomes. One page
// serves the checks of a part, for the page is big; Chromium keeps what
// needs a layout: the colours of each theme.
import * as assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { $, $$, click, open, type Page, type Win } from './site.ts';

const name = 'guide/index.html';

// type types text into the box as a visitor does, a keystroke's input.
function type(w: Win, box: HTMLInputElement, text: string): void {
  box.focus();
  box.value = text;
  box.dispatchEvent(new w.Event('input', { bubbles: true }));
}

function key(w: Win, el: EventTarget, k: string, more: KeyboardEventInit = {}): boolean {
  return el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }));
}

// options are the search's results, and picked the one aria-selected.
function options(d: Document): HTMLAnchorElement[] {
  return $$<HTMLAnchorElement>(d, '#results a[role=option]');
}
function picked(d: Document): number {
  return options(d).findIndex((a) => a.getAttribute('aria-selected') === 'true');
}

// fold folds or unfolds the group g as a click on its summary does, the
// browser's own toggle included, which jsdom may leave out.
async function fold(p: Page, g: HTMLDetailsElement): Promise<void> {
  const was = g.open;
  click(p.w, $(g, 'summary'));
  if (g.open === was) g.open = !was;
  await p.tick(10);
}

describe('the Spec page', () => {
  let p: Page;
  let d: Document;
  let w: Win;
  let box: HTMLInputElement;
  let results: HTMLElement;
  before(async () => {
    p = await open(name);
    d = p.document;
    w = p.w;
    box = $<HTMLInputElement>(d, '#q');
    results = $(d, '#results');
  });
  after(() => p.close());

  it('finds validate first, its words marked, and nothing for a word it does not hold', async () => {
    type(w, box, 'validate');
    assert.equal(results.hidden, false, 'the results are hidden');
    const found = options(d);
    assert.ok(found.length > 1, 'the search finds one result for validate');
    assert.ok(found.length <= 40, 'the search shows more than 40 results');
    assert.equal($(found[0], '.t').textContent, 'validate');
    assert.equal($(found[0], '.t mark').textContent, 'validate');
    assert.equal($(found[0], '.badge').textContent, 'Section');
    assert.equal(found[0].getAttribute('href'), '#command-validate');
    assert.equal(picked(d), 0, 'the first result is not picked');

    type(w, box, 'zqxjvw');
    assert.equal(results.hidden, false);
    assert.equal(options(d).length, 0);
    assert.equal($(results, 'p.none').textContent, 'Nothing matches.');

    type(w, box, '');
    assert.equal(results.hidden, true, 'an empty box leaves the results shown');
    assert.equal(results.textContent, '');
  });

  it('picks with the arrows and the pointer, goes to the pick with Enter, and closes with Escape or a click elsewhere', async () => {
    type(w, box, 'validate');
    const n = options(d).length;
    assert.equal(key(w, box, 'ArrowDown'), false, 'ArrowDown scrolls the page');
    assert.equal(picked(d), 1);
    key(w, box, 'ArrowUp');
    key(w, box, 'ArrowUp');
    assert.equal(picked(d), n - 1, 'ArrowUp does not wrap to the last result');
    key(w, box, 'ArrowDown');
    assert.equal(picked(d), 0, 'ArrowDown does not wrap to the first result');
    options(d)[2].dispatchEvent(new w.MouseEvent('mousemove', { bubbles: true }));
    assert.equal(picked(d), 2, 'the pointer does not pick');
    key(w, box, 'ArrowUp');
    key(w, box, 'ArrowUp');

    assert.equal(key(w, box, 'Enter'), false, 'Enter submits');
    assert.equal(results.hidden, true, 'Enter leaves the results shown');
    assert.notEqual(d.activeElement, box, 'the box keeps the focus');
    assert.equal(w.location.hash, '#command-validate');
    assert.ok($(d, '#command-validate').classList.contains('flash'), 'the section does not flash');

    // Focus again shows what the box holds, and Escape closes it.
    box.focus();
    assert.equal(results.hidden, false, 'the box does not search again as it takes the focus');
    key(w, box, 'Escape');
    assert.equal(results.hidden, true, 'Escape leaves the results shown');
    assert.notEqual(d.activeElement, box);

    box.focus();
    assert.equal(results.hidden, false);
    click(w, $(results, 'a .t'));
    assert.equal(results.hidden, true, 'a click on a result leaves the results shown');

    box.focus();
    click(w, $(d, '.intro h1'));
    assert.equal(results.hidden, true, 'a click elsewhere leaves the results shown');
    type(w, box, '');
    box.blur();
  });

  it('opens and closes its drawer, and takes the keyboard to the search with / or Ctrl+K', async () => {
    const menu = $(d, '#menu');
    assert.equal(menu.getAttribute('aria-expanded'), 'false');
    click(w, menu);
    assert.ok(d.body.classList.contains('menu-open'), 'the menu button does not open the drawer');
    assert.equal(menu.getAttribute('aria-expanded'), 'true');
    click(w, $(d, "#toc a[href='#command-validate']"));
    assert.ok(!d.body.classList.contains('menu-open'), 'a link of the contents leaves the drawer open');
    assert.equal(menu.getAttribute('aria-expanded'), 'false');
    click(w, menu);
    click(w, menu);
    assert.ok(!d.body.classList.contains('menu-open'), 'the menu button does not close the drawer');

    for (const [k, more] of [
      ['/', {}],
      ['k', { ctrlKey: true }],
      ['k', { metaKey: true }],
    ] as const) {
      box.blur();
      click(w, menu);
      click(w, menu);
      assert.equal(key(w, d.body, k, more), false, k + ' does its default too');
      assert.equal(d.activeElement, box, k + ' does not focus the search');
      assert.ok(d.body.classList.contains('menu-open'), k + ' does not open the drawer');
    }
    // Typed into the box, / is a letter.
    assert.equal(key(w, box, '/'), true, '/ typed into the box is not typed');
    box.blur();
    click(w, menu);
    assert.ok(!d.body.classList.contains('menu-open'));
  });

  it('gives each code block a copy button, which copies its code', async () => {
    const pres = $$(d, '#content pre');
    assert.ok(pres.length > 100, 'the page has few code blocks');
    for (const pre of pres) assert.equal($$(pre, ':scope > button.copy').length, 1, 'a code block has no copy button, or two');
    assert.ok(d.querySelector('#content pre code .tk-s'), 'no code block holds a coloured string');
    const pre = pres.find((x) => x.querySelector('code .tk-s')) || pres[0];
    const b = $<HTMLButtonElement>(pre, '.copy');
    assert.equal(b.type, 'button');
    assert.equal(b.textContent, 'Copy');
    click(w, b);
    await p.tick(0);
    assert.deepEqual(p.copied, [$(pre, 'code').textContent], 'the button copies something else');
    assert.equal(b.textContent, 'Copied');
    await p.tick(1199);
    assert.equal(b.textContent, 'Copied', 'Copied goes before 1.2 s');
    await p.tick(1);
    assert.equal(b.textContent, 'Copy', 'Copied stays after 1.2 s');
  });

  it('links each heading to itself', () => {
    const heads = $$(d, '#content section > h2, #content h3[id], #content h4[id]');
    assert.ok(heads.length > 100);
    for (const h of heads) {
      const id = h.id || h.parentElement?.id;
      const a = $<HTMLAnchorElement>(h, ':scope > a.hash');
      assert.equal(a.getAttribute('href'), '#' + id, h.textContent || '');
      assert.equal(a.textContent, '#');
      assert.equal(a.getAttribute('aria-label'), 'Link to this heading');
    }
  });

  it('has an entry for validate in its contents, and marks the section the reader is in', async () => {
    const entry = $(d, "#toc details.group a[href='#command-validate']");
    const target = $(d, '#command-validate');
    const rect = w.Element.prototype.getBoundingClientRect;
    const tall = Object.getOwnPropertyDescriptor(w.HTMLElement.prototype, 'scrollHeight');
    // The window shows the section validate: what comes before it is above
    // the window, what comes after below it, and the page is long.
    w.Element.prototype.getBoundingClientRect = function (this: Element) {
      const before = this !== target && !!(this.compareDocumentPosition(target) & w.Node.DOCUMENT_POSITION_FOLLOWING);
      const top = this === target ? 50 : before ? -5000 : 5000;
      return { top, bottom: top + 390, left: 0, right: 100, width: 100, height: 390, x: 0, y: top, toJSON() {} } as DOMRect;
    };
    Object.defineProperty(w.HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => 100000 });
    const group = entry.closest('details');
    try {
      if (group) group.open = false;
      w.dispatchEvent(new w.Event('scroll'));
      await p.tick(20);
      assert.deepEqual(
        $$(d, '#toc a.here').map((a) => a.getAttribute('href')),
        ['#command-validate'],
        'the contents mark another place',
      );
      assert.ok(entry.closest('li')?.classList.contains('open'), "the place's entry is not open");
      assert.equal(group?.open, true, "the place's group stays folded");
      assert.equal($$(d, '#toc li.open').length, 1);
    } finally {
      w.Element.prototype.getBoundingClientRect = rect;
      if (tall) Object.defineProperty(w.HTMLElement.prototype, 'scrollHeight', tall);
      else delete (w.HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
    }
  });

  it('makes a table or code block that scrolls sideways a region the keyboard reaches', () => {
    const wrap = $(d, '#content .tablewrap');
    const fig = $(d, '#content figure.code');
    const pre = $(fig, 'pre');
    const label = fig.getAttribute('aria-label');
    assert.ok(label, 'a code figure has no name');
    const wide = (el: Element, on: boolean): void => {
      if (on) Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => 5000 });
      else delete (el as { scrollWidth?: number }).scrollWidth;
    };
    for (const el of [wrap, pre]) {
      assert.equal(el.getAttribute('tabindex'), null, 'a block that does not scroll takes the focus');
      wide(el, true);
    }
    w.dispatchEvent(new w.Event('resize'));
    for (const el of [wrap, pre]) {
      assert.equal(el.getAttribute('tabindex'), '0');
      assert.equal(el.getAttribute('role'), 'region');
    }
    const head = wrap.querySelector('thead tr');
    assert.equal(wrap.getAttribute('aria-label'), 'Table' + (head ? ': ' + (head.textContent || '').replace(/\s+/g, ' ').trim() : ''));
    assert.equal(pre.getAttribute('aria-label'), label);
    assert.equal(fig.getAttribute('aria-label'), null, 'the figure and its code are both named');

    for (const el of [wrap, pre]) wide(el, false);
    w.dispatchEvent(new w.Event('resize'));
    for (const el of [wrap, pre]) {
      for (const attr of ['tabindex', 'role', 'aria-label']) assert.equal(el.getAttribute(attr), null, attr + ' stays');
    }
    assert.equal(fig.getAttribute('aria-label'), label, 'the figure does not get its name back');
  });

  // The groups of the contents fold, and open again as the reader left
  // them: the first opens, the second opens and folds again.
  it('keeps the folds of its contents across a reload', async () => {
    const groups = $$<HTMLDetailsElement>(d, '#toc details.group');
    assert.ok(groups.length > 3);
    const [opened, folded] = groups;
    for (const g of [opened, folded]) {
      g.open = false;
      await fold(p, g);
      assert.equal(g.open, true);
    }
    await fold(p, folded);
    assert.equal(folded.open, false);
    const store = w.localStorage;
    assert.deepEqual(JSON.parse(store.getItem('looprail-guide-toc') || 'null'), { [opened.dataset.group || '']: true, [folded.dataset.group || '']: false });
    const local = Object.fromEntries(Array.from({ length: store.length }, (_, i) => store.key(i) || '').map((k) => [k, store.getItem(k) || '']));

    const again = await open(name, { local });
    try {
      const [first, second] = $$<HTMLDetailsElement>(again.document, '#toc details.group');
      assert.equal(first.dataset.group, opened.dataset.group);
      assert.equal(first.open, true, 'a group opened opens folded again');
      assert.equal(second.open, false, 'a group folded opens open again');
      assert.deepEqual(again.problems, []);
    } finally {
      again.close();
    }
  });

  it('throws and logs nothing', () => {
    assert.deepEqual(p.problems, []);
  });
});
