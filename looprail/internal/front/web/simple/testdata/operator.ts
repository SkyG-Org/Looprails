// operator.ts checks the operator's control: it is a button that says how
// many updates are new, and Ask Operator shows the Ask Operator view in
// place of the run, which the address names as #operator; there it reads
// Close Operator and is the page current, and the selector's Simple is
// not; the badge counts none of what the view shows, also as a new update
// comes; Close Operator shows the run again, gives the focus back to the
// control and keeps Simple as the mode last used; from the view, the
// selector's Simple shows the run and its Expert leads to the Expert
// page's Line; and nothing is wider than the screen.
{
  const views = looprailTest.installMockEventSource();
  // went is whether a click on the selector's Expert went on to the Expert
  // page: the page left it as a link, and this stops it there.
  window.went = null;
  window.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('.pageswitch a[data-to="expert"]')) return;
    window.went = !e.defaultPrevented;
    e.preventDefault();
  });

  looprailTest.runCheck(async () => {
    const { $, maybe, tick } = looprailTest;
    await simpleTest.settled();
    let ctl = $('[data-op-open]');
    const simple = $('.pageswitch a[data-to="simple"]');
    const expert = $('.pageswitch a[data-to="expert"]');
    const cta = () => $('[data-op-open] .opcta').textContent;
    const shown = () => document.body.dataset.mode === 'operator' && location.hash === '#operator';
    const current = (a: Element) => a.getAttribute('aria-current') === 'page';
    looprailTest.check(ctl instanceof HTMLButtonElement && ctl.type === 'button' && ctl.tabIndex >= 0, 'the control is no button a key reaches');
    looprailTest.check(!ctl.hasAttribute('aria-pressed') && !ctl.hasAttribute('aria-current'), 'the control says the view shows');
    looprailTest.check(cta() === 'Ask Operator', `the control reads ${cta()}`);
    looprailTest.check(current(simple) && !current(expert), `the selector does not mark Simple: ${$('.pageswitch').outerHTML}`);
    looprailTest.check(!maybe('dialog:not(#theme-dialog)'), 'the page holds a dialog but the Theme dialog');
    looprailTest.check(views.sources.some((s) => s.url === 'events'), "the page does not follow the run's events");
    let badge = $('[data-op-new]', ctl);
    looprailTest.check(!badge.hidden && badge.textContent === '1 new', `the badge says ${badge.textContent}`);
    simpleTest.notWide('the page');

    // Simple, then Operator, then Close Operator.
    ctl.focus();
    ctl.click();
    await tick(50);
    looprailTest.check(shown(), `Ask Operator did not show the view: ${document.body.dataset.mode} ${location.hash}`);
    looprailTest.check(ctl.getAttribute('aria-current') === 'page' && cta() === 'Close Operator', `the control does not say the view shows: ${cta()}`);
    looprailTest.check(!current(simple) && !current(expert), 'the selector marks an entry on the view');
    looprailTest.check(badge.hidden, 'the badge stays once the view shows');
    looprailTest.check(!maybe('[data-op-back]'), 'the view has an exit besides Close Operator');
    const stack = $('[data-part="stack"]');
    looprailTest.check(stack.getClientRects().length === 0, 'the run shows beside the view');
    simpleTest.change(views, simpleTest.need(simpleTest.fixture().later, 'later'));
    await tick(50);
    ctl = $('[data-op-open]');
    badge = $('[data-op-new]', ctl);
    looprailTest.check(badge.hidden, `the badge counts an update the view shows: ${badge.textContent}`);
    looprailTest.check(ctl.getAttribute('aria-current') === 'page' && cta() === 'Close Operator', `the control drawn again does not say the view shows: ${cta()}`);
    const marks = (ctl.dataset.updates ?? '').split(' ');
    const seen = localStorage.getItem(`looprail-operator-seen-n:${ctl.dataset.run}`);
    looprailTest.check(marks.length === 3 && seen === marks[2], `the browser keeps ${seen} of ${marks}`);
    simpleTest.notWide('the view');
    ctl.click();
    await tick(50);
    looprailTest.check(!document.body.dataset.mode && !location.hash, `Close Operator left the view for: ${document.body.dataset.mode} ${location.hash}`);
    looprailTest.check(
      document.activeElement === $('[data-op-open]'),
      `the focus went to ${document.activeElement?.outerHTML.slice(0, 120)}, not back to the control`,
    );
    looprailTest.check(cta() === 'Ask Operator' && !ctl.hasAttribute('aria-current') && current(simple), `the run shows, and the control reads ${cta()}`);
    looprailTest.check(stack.getClientRects().length > 0, 'the run does not show again');
    looprailTest.check(localStorage.getItem('looprail-mode') === 'simple', `the mode last used is ${localStorage.getItem('looprail-mode')}`);

    // From the view, the selector's Simple shows the run.
    ctl.click();
    await tick(50);
    looprailTest.check(shown(), 'Ask Operator did not show the view again');
    simple.click();
    await tick(50);
    looprailTest.check(!document.body.dataset.mode && !location.hash && current(simple), `Simple left the view for: ${document.body.dataset.mode} ${location.hash}`);
    simple.click();
    await tick(50);
    looprailTest.check(!document.body.dataset.mode && !location.hash, `Simple on the run changed it: ${document.body.dataset.mode} ${location.hash}`);

    // From the view, the selector's Expert leads to the Expert page, at its Line.
    ctl.click();
    await tick(50);
    looprailTest.check(shown(), 'Ask Operator did not show the view a third time');
    expert.click();
    await tick(50);
    looprailTest.check(window.went === true, `Expert did not lead to the Expert page: ${window.went}`);
    looprailTest.check(expert.getAttribute('href') === 'expert#overview~line', `Expert leads to ${expert.getAttribute('href')}`);
  });
}
