// gen.ts checks the Gen view in the frame it loads in: it draws the view
// and its chips, the page is never wider than the frame, and the view fits
// one screen on a desktop and two on a phone.
looprailTest.installMockEventSource();

looprailTest.runCheck(async () => {
  const { $, $$ } = looprailTest;
  await simpleTest.settled();
  const w = document.documentElement.clientWidth;
  const h = window.innerHeight;
  const gen = $('.gen');
  const foot = $('.gn-chips');
  if (document.documentElement.scrollWidth > w) {
    const wide = $$('body *')
      .filter((e) => e.getBoundingClientRect().right > w + 1)
      .slice(0, 4)
      .map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().right)}`);
    throw new Error(`the page is ${document.documentElement.scrollWidth}px wide in ${w}: ${wide.join(', ')}`);
  }
  const tall = foot.getBoundingClientRect().bottom - gen.getBoundingClientRect().top;
  const screens = w < 600 ? 2 : 1;
  looprailTest.check(tall <= screens * h, `the view is ${Math.round(tall)}px tall, over ${screens} screens of ${h}`);
});
