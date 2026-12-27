// operator-control.ts checks the Ask Operator button, unseen update badge,
// switching between Simple and Ask Operator, Close Operator focus return, and
// view-selector links from the Operator view.
(() => {
  const es = looprailTest.installMockEventSource();
  let went: boolean | null = null;
  window.addEventListener('click', (e: MouseEvent) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t?.closest('.pageswitch a[data-to="expert"]')) return;
    went = !e.defaultPrevented;
    e.preventDefault();
  });

  looprailTest.runCheck(async () => {
    const { $, maybe, tick, until } = looprailTest;
    const { later } = looprailSimpleTest.readData<{ later: unknown }>();
    await until(() => es.latest(/^view/)?.onmessage, 'view stream');
    await tick(0);

    let ctl = $('[data-op-open]');
    const simple = $('.pageswitch a[data-to="simple"]');
    const expert = $('.pageswitch a[data-to="expert"]');
    const cta = (): string => $('[data-op-open] .opcta').textContent ?? '';
    const shown = (): boolean =>
      document.body.dataset.mode === 'operator' && location.hash === '#operator';
    const current = (a: Element): boolean => a.getAttribute('aria-current') === 'page';

    looprailTest.check(
      ctl instanceof HTMLButtonElement && ctl.type === 'button' && ctl.tabIndex >= 0,
      'the control is no button a key reaches',
    );
    looprailTest.check(
      !ctl.hasAttribute('aria-pressed') && !ctl.hasAttribute('aria-current'),
      'the control says the view shows',
    );
    looprailTest.check(cta() === 'Ask Operator', `the control reads ${cta()}`);
    looprailTest.check(
      current(simple) && !current(expert),
      `the selector does not mark Simple: ${$('.pageswitch').outerHTML}`,
    );
    looprailTest.check(
      !maybe('dialog:not(#theme-dialog)'),
      'the page holds a dialog but the Theme dialog',
    );
    looprailTest.check(
      es.sources.some((s) => s.url === 'events'),
      "the page does not follow the run's events",
    );
    let badge = $('[data-op-new]', ctl);
    looprailTest.check(
      !badge.hidden && badge.textContent === '1 new',
      `the badge says ${badge.textContent ?? ''}`,
    );
    looprailTest.check(
      document.documentElement.scrollWidth <= window.innerWidth,
      `the page is ${document.documentElement.scrollWidth}px wide`,
    );

    // Simple, then Operator, then Close Operator.
    ctl.focus();
    ctl.click();
    await tick(50);
    looprailTest.check(
      shown(),
      `Ask Operator did not show the view: ${document.body.dataset.mode ?? ''} ${location.hash}`,
    );
    looprailTest.check(
      ctl.getAttribute('aria-current') === 'page' && cta() === 'Close Operator',
      `the control does not say the view shows: ${cta()}`,
    );
    looprailTest.check(
      !current(simple) && !current(expert),
      'the selector marks an entry on the view',
    );
    looprailTest.check(badge.hidden, 'the badge stays once the view shows');
    looprailTest.check(
      !maybe('[data-op-back]'),
      'the view has an exit besides Close Operator',
    );
    const stack = $('[data-part="stack"]');
    looprailTest.check(stack.getClientRects().length === 0, 'the run shows beside the view');

    es.push('message', later, /^view/);
    await tick(50);
    ctl = $('[data-op-open]');
    badge = $('[data-op-new]', ctl);
    looprailTest.check(
      badge.hidden,
      `the badge counts an update the view shows: ${badge.textContent ?? ''}`,
    );
    looprailTest.check(
      ctl.getAttribute('aria-current') === 'page' && cta() === 'Close Operator',
      `the control drawn again does not say the view shows: ${cta()}`,
    );
    const marks = (ctl.dataset.updates ?? '').split(' ');
    const seenKey = `looprail-operator-seen-n:${ctl.dataset.run ?? ''}`;
    looprailTest.check(
      marks.length === 3 && localStorage.getItem(seenKey) === marks[2],
      `the browser keeps ${localStorage.getItem(seenKey) ?? 'null'} of ${marks.join(',')}`,
    );
    looprailTest.check(
      document.documentElement.scrollWidth <= window.innerWidth,
      `the view is ${document.documentElement.scrollWidth}px wide`,
    );

    ctl.click();
    await tick(50);
    looprailTest.check(
      !document.body.dataset.mode && !location.hash,
      `Close Operator left the view for: ${document.body.dataset.mode ?? ''} ${location.hash}`,
    );
    const active = document.activeElement;
    looprailTest.check(
      active === $('[data-op-open]'),
      `the focus went to ${active ? active.outerHTML.slice(0, 120) : 'none'}, not back to the control`,
    );
    looprailTest.check(
      cta() === 'Ask Operator' && !ctl.hasAttribute('aria-current') && current(simple),
      `the run shows, and the control reads ${cta()}`,
    );
    looprailTest.check(stack.getClientRects().length > 0, 'the run does not show again');
    looprailTest.check(
      localStorage.getItem('looprail-mode') === 'simple',
      `the mode last used is ${localStorage.getItem('looprail-mode') ?? 'null'}`,
    );

    // From the view, the selector's Simple shows the run.
    ctl.click();
    await tick(50);
    looprailTest.check(shown(), 'Ask Operator did not show the view again');
    simple.click();
    await tick(50);
    looprailTest.check(
      !document.body.dataset.mode && !location.hash && current(simple),
      `Simple left the view for: ${document.body.dataset.mode ?? ''} ${location.hash}`,
    );
    simple.click();
    await tick(50);
    looprailTest.check(
      !document.body.dataset.mode && !location.hash,
      `Simple on the run changed it: ${document.body.dataset.mode ?? ''} ${location.hash}`,
    );

    // From the view, the selector's Expert leads to the Expert page, at its Line.
    ctl.click();
    await tick(50);
    looprailTest.check(shown(), 'Ask Operator did not show the view a third time');
    expert.click();
    await tick(50);
    looprailTest.check(went === true, `Expert did not lead to the Expert page: ${String(went)}`);
    looprailTest.check(
      expert.getAttribute('href') === 'expert#overview~line',
      `Expert leads to ${expert.getAttribute('href') ?? ''}`,
    );
  });
})();
