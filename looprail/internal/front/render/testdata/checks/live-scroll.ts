// live-scroll.ts feeds the Expert page run --web serves a run that is
// over, with outputs, and checks the header as panes scroll: scrolling the
// Outputs modal's body past 24px and back leaves the header whole, with
// its run bar and row of inputs, the modal where it is and its body
// scrolled; once the modal is closed, scrolling the line past 24px drops
// the parts of the header that scroll away, and scrolling it back to the
// top brings them back.
//
// The header drops only on a person's own scroll, one within 800ms of a
// trusted wheel, swipe or key, which a page cannot make: Date.now stands
// at the start of time while a pane scrolls, as if a person had just
// turned the wheel.
{
  const { $, click, until, frame } = looprailTest;
  // check is the testkit's, typed so that it narrows what it asserts.
  const check: (ok: unknown, message: string) => asserts ok = looprailTest.check;

  looprailTest.runCheck(async () => {
    const visible = (e: Element | null): boolean => !!e && e.getClientRects().length > 0;
    const header = (): HTMLElement => $('header.top.blend');
    const ov = (): HTMLElement => $('.lm-ov[data-el="run-outputs"]');
    const body = (): HTMLElement => $('.lm-body', ov());
    const sheet = (): HTMLElement => $('.lm-sheet', ov());
    const kept = (): boolean => ['.runbar', '.inrow', '.lrwrap'].every((s) => visible(header().querySelector(s)));
    // scroll scrolls pane to y as a person's wheel would, as the browser
    // tells of it, and waits two frames for what follows.
    const scroll = async (pane: HTMLElement, y: number): Promise<void> => {
      const now = Date.now;
      Date.now = () => 1;
      try {
        pane.scrollTop = y;
        check(pane.scrollTop === y, `the pane is at ${pane.scrollTop}, not ${y}`);
        pane.dispatchEvent(new Event('scroll'));
      } finally {
        Date.now = now;
      }
      await frame();
    };
    const steps = [{ name: 'code', path: 'code', kind: 'agent', status: 'passed' }];
    const outputs = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`out_${String(i).padStart(2, '0')}`, `value ${i}`]));
    const inputs =
      '<span class="foldsum inputs">1 <span class="sw">set</span></span><p class="inchips" role="group" aria-label="The run\'s inputs">' +
      '<span class="inchip" title="slug=fix-login"><b>slug</b>=<span class="jv jv-line">fix-login</span></span></p>';

    await send({ type: 'snapshot', run: { state: 'done', loop: 'ship', dir: '/tmp/runs/ship-1', exit: 0, verdict: 'every step passed', outputs }, steps, requests: [], limits: {} });
    await sendParts({ inputs });
    check(!header().classList.contains('inner') && kept(), 'the header is not whole before any scroll');

    // The Outputs modal's body scrolls, and the header and the modal stay.
    click($('#runbar .runouts-open'));
    await until(() => looprail.modal.openName() === 'run-outputs' && visible(sheet()), 'the Outputs modal');
    for (const a of ov().getAnimations({ subtree: true })) if (Number.isFinite(Number(a.effect?.getComputedTiming().endTime))) a.finish();
    await frame();
    check(body().scrollHeight > body().clientHeight + 100, `the Outputs body does not overflow: ${body().scrollHeight} in ${body().clientHeight}`);
    const changes: string[] = [];
    const watch = new MutationObserver(() => changes.push(header().className));
    watch.observe(header(), { attributes: true, attributeFilter: ['class'] });
    const top = ov().style.getPropertyValue('--lm-top');
    const at = JSON.stringify(sheet().getBoundingClientRect());
    check(top !== '', 'the Outputs modal leaves no room for the row of inputs');
    for (const y of [40, 80, 0, 60, 0]) {
      await scroll(body(), y);
      check(!header().classList.contains('inner') && kept(), `scrolling the Outputs body to ${y} dropped the header`);
      check(ov().style.getPropertyValue('--lm-top') === top, `the modal's room for the inputs went from ${top} to ${ov().style.getPropertyValue('--lm-top')}`);
      check(JSON.stringify(sheet().getBoundingClientRect()) === at, `the Outputs modal moved: ${at} to ${JSON.stringify(sheet().getBoundingClientRect())}`);
    }
    watch.disconnect();
    check(changes.length === 0, `the header changed while the Outputs modal scrolled: ${changes.join(' | ')}`);
    looprail.modal.open()?.close();
    check(!looprail.modal.open(), 'the Outputs modal did not close');

    // With no modal open, the line drops the header past 24px, and brings
    // it back at its top. On a phone the page scrolls as a whole, and the
    // header stays.
    if (innerWidth < 900) return;
    const line = $('.railhost .rl-scroll');
    line.style.paddingBottom = '200vh';
    await until(() => line.scrollHeight > line.clientHeight + 200, 'a line taller than its screen');
    const page = document.scrollingElement || document.documentElement;
    check(page.scrollHeight <= innerHeight + 1, `the page scrolls: ${page.scrollHeight} in ${innerHeight}`);
    await scroll(line, 60);
    check(
      header().classList.contains('inner') && !visible(header().querySelector('.runbar')) && !visible(header().querySelector('.inrow')),
      'scrolling the line did not drop the header',
    );
    await scroll(line, 0);
    check(!header().classList.contains('inner') && kept(), 'the line back at its top did not bring the header back');
  });
}
