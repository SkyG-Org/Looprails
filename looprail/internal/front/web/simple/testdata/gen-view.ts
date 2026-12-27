// gen-view.ts checks a single Gen view frame for horizontal overflow and
// vertical screen budget (1 screen on desktop, 2 on phone).
(() => {
  looprailTest.installMockEventSource();

  looprailTest.runCheck(async () => {
    const { $$, maybe, tick } = looprailTest;
    await tick(0);
    const w = document.documentElement.clientWidth;
    const h = window.innerHeight;
    for (const sel of ['.gen', '.gn-chips']) {
      looprailTest.check(maybe(sel), `no ${sel}`);
    }
    if (document.documentElement.scrollWidth > w) {
      const wide = $$('body *')
        .filter((e) => e.getBoundingClientRect().right > w + 1)
        .slice(0, 4)
        .map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().right)}`);
      looprailTest.check(
        false,
        `the page is ${document.documentElement.scrollWidth}px wide in ${w}: ${wide.join(', ')}`,
      );
    }
    const gen = maybe('.gen');
    const foot = maybe('.gn-chips');
    if (gen && foot) {
      const tall = foot.getBoundingClientRect().bottom - gen.getBoundingClientRect().top;
      const screens = w < 600 ? 2 : 1;
      looprailTest.check(
        tall <= screens * h,
        `the view is ${Math.round(tall)}px tall, over ${screens} screens of ${h}`,
      );
    }
  });
})();
