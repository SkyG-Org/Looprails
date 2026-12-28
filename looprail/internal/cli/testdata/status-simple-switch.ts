// The Expert page served beside Simple has one view selector before
// Theme. Setup and Expert switch views in place at the token root.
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
