// status-simple-switch.ts feeds the Expert page status --web served the
// snapshot it gave, from window.statusFed, and checks its header: one
// selector of the views, before the Theme button, whose Simple leads to
// simple, with Expert marked on the Line, where the address opens the
// step; its entries in one row, each at least 44px high; Setup and Expert
// change the view in place, with no page load, though the page is not at
// expert, as at <token>/; and nothing of the header past the window's
// right edge, which the test makes a phone's. It runs after
// testdata/live-prelude.js of the render package.
looprailTest.runCheck(async () => {
  const { $, $$, maybe, byTest, click, text, until } = looprailTest;
  const fed = window.statusFed;
  const mode = (): string | undefined => document.body.dataset.mode;

  await until(
    () => document.body.dataset.rail === 'on' && maybe('header.top .pageswitch'),
    'the Line view',
  );
  window.searchRecords = fed.records;
  await send(fed.snapshot);
  const navs = $$('[data-el="view-selector"]');
  looprailTest.check(
    navs.length === 1 && !maybe('.modes'),
    `the page has ${navs.length} selectors of the views, or a nav of modes`,
  );
  const nav = byTest('view-selector');
  const entry = (to: string): HTMLElement => $(`a[data-to="${to}"]`, nav);
  const labels = $$('a', nav)
    .map((a) => text(a))
    .join();
  looprailTest.check(labels === 'Simple,Expert,Setup', `the selector reads ${labels}`);
  const simple = entry('simple');
  looprailTest.check(simple.getAttribute('href') === 'simple', `Simple is ${simple.outerHTML}`);
  looprailTest.check(
    nav.closest('header.top .hdr-right'),
    'the selector is not in the title row',
  );
  looprailTest.check(
    (nav.compareDocumentPosition($('#theme-open')) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    'the selector comes after the Theme button',
  );
  await until(() => mode() === 'line', 'the Line');
  const on = $('.pageswitch [aria-current="page"]');
  looprailTest.check(
    on === entry('expert'),
    `the selector does not mark Expert on the Line: ${nav.outerHTML}`,
  );
  const css = getComputedStyle(on);
  looprailTest.check(
    css.backgroundColor !== css.color,
    `Expert is drawn ${css.color} on ${css.backgroundColor}`,
  );
  const boxes = $$('a', nav).map((a) => a.getBoundingClientRect());
  looprailTest.check(
    boxes.every((b) => b.height >= 44 && Math.abs(b.top - boxes[0].top) < 1),
    `the entries are ${boxes.map((b) => `${b.top}+${b.height}`).join(', ')}`,
  );
  const width = document.documentElement.clientWidth;
  looprailTest.check(
    document.documentElement.scrollWidth <= width,
    `the page is ${document.documentElement.scrollWidth}px wide in a window of ${width}`,
  );
  for (const e of $$('header.top > *, header.top .hdr-right > *, header.top .pageswitch > *')) {
    const box = e.getBoundingClientRect();
    looprailTest.check(
      box.width === 0 || box.right <= width + 0.5,
      `the header's ${e.className} ends at ${box.right}px of ${width}`,
    );
  }

  // Setup and Expert change the view in place: the page does not load.
  window.stayed = true;
  click(entry('setup'));
  await until(() => mode() === 'setup', 'the Setup view');
  looprailTest.check(
    window.stayed && location.hash === '#overview~setup',
    `Setup loaded ${location.href}`,
  );
  looprailTest.check(
    entry('setup').getAttribute('aria-current') === 'page' &&
      !entry('expert').hasAttribute('aria-current'),
    `the selector marks ${nav.outerHTML}`,
  );
  click(entry('expert'));
  await until(() => mode() === 'line', 'the Line view from Expert');
  looprailTest.check(
    window.stayed && entry('expert').getAttribute('aria-current') === 'page',
    'Expert loaded the page, or is not marked',
  );
});
