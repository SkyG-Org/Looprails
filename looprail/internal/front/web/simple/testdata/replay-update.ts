// replay-update.ts is the browser check the component test of a first
// update replaced, which LOOPRAIL_BROWSER_REPLAY=updates runs again: a
// first change that draws the page the same swaps no part, and a change of
// now swaps only now.
{
  const views = simpleTest.streams();

  looprailTest.runCheck(async () => {
    const { $$, maybe, tick } = looprailTest;
    await simpleTest.settled();
    const same = simpleTest.need(simpleTest.fixture().same, 'same');
    const swapped: string[] = [];
    const watch = new MutationObserver((ms) => {
      for (const m of ms) if (m.target instanceof HTMLElement) swapped.push(m.target.dataset.part ?? '');
    });
    const parts = $$('[data-part]');
    looprailTest.check(parts.length >= 8, `the page draws ${parts.length} parts`);
    for (const p of parts) watch.observe(p, { childList: true });
    const first = maybe('[data-part="now"]')?.firstElementChild;
    simpleTest.change(views, same);
    await tick(50);
    looprailTest.check(swapped.length === 0, `the first change swapped ${swapped.join(', ')}`);
    simpleTest.change(views, { ...same, parts: { ...same.parts, now: '<p>swapped in</p>' } });
    await tick(50);
    looprailTest.check(
      maybe('[data-part="now"]')?.firstElementChild !== first && swapped.join() === 'now',
      `the change swapped ${swapped.join(', ')}`,
    );
    watch.disconnect();
  });
}
