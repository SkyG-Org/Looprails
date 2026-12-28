// live-state-line-layout.ts checks, on the live page of state.toml fed
// live-state-run.ts, what only a page laid out can say of the state on the
// Line view: a focused chip or Its state button shows its focus; with the
// trace of errors on, the stops it does not light fade, its bar fits the
// window, and the light and the dark theme each draw the pips and the bar
// apart from what is under them. TestLiveStateOnTheLineInTheBrowser runs
// it in Chromium at a phone's width and a desktop's; live-state-line.ts
// checks the rest in jsdom.
(() => {
  document.addEventListener('DOMContentLoaded', async () => {
    const S = looprail.state;
    const run: TestStateRun = window.testStateRun;
    // need is the element selector finds under root, which the check needs.
    const need = (selector: string, root?: ParentNode | null): HTMLElement => {
      const e = $(selector, root);
      check(e, 'no ' + selector);
      return e;
    };
    const stop = (path: string) => need(`.railhost .rl-item[data-path="${path}"]`);
    const rows = () => $$(':scope > .rl-fes .rl-r.is-rail', stop('ticket'));

    await until(() => document.body.dataset.rail === 'on' && $('.railhost .rl-item[data-path="plan"]'), 'the Line view');
    window.searchRecords = run.records;
    await send({ type: 'snapshot', run: { state: 'running', loop: 'ship-tickets' }, requests: [], steps: run.steps, states: run.states });
    await until(() => $$(':scope > .rl-row .lsl-chips .lst-chip', stop('plan')).length, 'the write chips of plan');
    if (!rows().length) {
      const t = $(':scope > .rl-fes .rl-fe-tog', stop('ticket'));
      if (t) click(t);
    }
    await until(() => rows().length === 3, 'the rows of the three tickets');

    // A focused chip or button shows its focus.
    const reach = $$('.railhost .lsl-chips .lst-chip, .railhost .lsl-open');
    check(reach.length > 10, 'the Line has ' + reach.length + ' chips and buttons');
    for (const b of reach.slice(0, 3)) {
      b.focus();
      check(document.activeElement === b && (!b.matches(':focus-visible') || getComputedStyle(b).outlineStyle !== 'none'), 'a focused ' + b.className + ' shows no focus');
    }

    // The trace of errors fades the stops it does not light, and its bar
    // fits the window.
    const chip = $$(':scope > .rl-row .lsl-chips .lst-chip', stop('ticket')).find((b) => b.dataset.kind === 'back' && b.textContent === 'errors');
    click(chip);
    await until(() => S.tracing() && need('.railhost .line').classList.contains('lsl-tracing'), 'the trace of errors');
    check(
      +getComputedStyle(need(':scope > .rl-row', stop('plan'))).opacity < 0.5 && getComputedStyle(need(':scope > .rl-row', stop('ticket'))).opacity === '1',
      'the stops do not fade',
    );
    const bar = need('.railhost .lsl-bar');
    check(!bar.hidden, 'the bar of the trace is hidden');
    const r = bar.getBoundingClientRect();
    check(r.left >= 0 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1, 'the bar is out of the window: ' + JSON.stringify(r));

    // The light and the dark theme each draw the pips and the bar apart
    // from what is under them.
    const pip = need('.rl-r.is-rail .rl-ms[data-node="ticket[1]/fix"] .lsl-pip');
    for (const theme of ['light', 'dark']) {
      document.documentElement.dataset.theme = theme;
      const p = getComputedStyle(pip);
      const b = getComputedStyle(bar);
      check(
        p.backgroundColor !== p.color && b.backgroundColor !== b.color && b.backgroundColor !== 'rgba(0, 0, 0, 0)',
        'the ' + theme + ' theme draws the pip ' + p.color + ' on ' + p.backgroundColor,
      );
    }
    delete document.documentElement.dataset.theme;
    S.trace(null, '');
    pass();
  });
})();
