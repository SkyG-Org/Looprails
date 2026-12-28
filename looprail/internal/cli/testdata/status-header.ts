// The Expert header fits a phone in both themes.
looprailTest.runCheck(async () => {
  const { $, $$, maybe, byTest, until } = looprailTest;
  await until(() => maybe('header.top .pageswitch'), 'the view selector');
  await send(window.statusFed.snapshot);
  await until(() => document.body.dataset.mode === 'line', 'the Line');
  const nav = byTest('view-selector');
  const on = $('.pageswitch [aria-current="page"]');
  for (const theme of ['light', 'dark']) {
    document.documentElement.dataset.theme = theme;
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
  }
});
