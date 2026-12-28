// live-state-line.ts checks what live-state-line.js draws of a run's state
// on the Line view, after testdata/live-prelude.ts.
//
// On a looprail that declares no state, rows.toml, whose looprail steps
// declare none either, no chip, pip, Its state button or bar shows.
//
// On state.toml, fed live-state-run.js: the chips of each stop before any
// step ran, what it references only; the write chips once the state views
// come; the pips of the small nodes of each item row, a count where that
// run changed the state and a ring where it only reads; the Its state
// buttons of the looprail stop and of each item row, opening the State
// view at that run; the trace of errors, lit and faded in every row, its
// bar, and Clear, the same chip and Esc ending it; Open in State; a trace
// asked for from another view showing the Line; the chips of the line
// opened with Go inside and a trace on it; and the keyboard, the dark
// theme and the width.
{
  const { $, $$, maybe, click, until } = looprailTest;
  const check: typeof looprailTest.check = looprailTest.check;

  looprailTest.runCheck(async () => {
    const S = looprail.state;
    const run = window.testStateRun;
    const line = (): HTMLElement => $('.railhost .line');
    const stop = (path: string): HTMLElement => $(`.railhost .rl-item[data-path="${path}"]`);
    const chipsOf = (path: string): HTMLElement[] => $$(':scope > .rl-row .lsl-chips .lst-chip', stop(path));
    const chips = (path: string): string[] => chipsOf(path).map((b) => `${b.dataset.kind}:${b.textContent}`);
    const chip = (path: string, kind: string, label: string): HTMLElement => {
      const c = chipsOf(path).filter((b) => b.dataset.kind === kind && b.textContent === label)[0];
      check(c, `${path} has no ${kind} chip ${label}`);
      return c;
    };
    const said = (path: string): string => chips(path).join();
    const rows = (): HTMLElement[] => $$(':scope > .rl-fes .rl-r.is-rail', stop('ticket'));
    const local = (n: string): string => n.slice(n.lastIndexOf('/') + 1);
    const nodes = (r: HTMLElement): HTMLElement[] => $$('.rl-ms[data-node]', r);
    const lit = (r: HTMLElement): string =>
      nodes(r)
        .filter((b) => b.classList.contains('lsl-hit'))
        .map((b) => local(b.dataset.node ?? ''))
        .join();
    const faded = (r: HTMLElement): string =>
      nodes(r)
        .filter((b) => !b.classList.contains('lsl-hit'))
        .map((b) => local(b.dataset.node ?? ''))
        .join();
    const ours = (): HTMLElement[] =>
      $$('.lsl-chips, .lsl-pip, .lsl-open, .lst-chip, .lsl-hit').concat($$('.lsl-bar').filter((b) => !b.hidden));
    const bar = (): HTMLElement | null => maybe('.railhost .lsl-bar');
    const frame = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));
    const esc = (): boolean =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const cleared = (what: string): void => {
      const b = bar();
      check(
        !S.tracing() && !line().classList.contains('lsl-tracing') && !maybe('.railhost .lsl-hit') && (!b || b.hidden),
        `${what} did not end the trace`,
      );
      check(!maybe('.lst-chip[aria-pressed="true"]'), `${what} left a chip pressed`);
    };
    // openRows shows the rows of ticket's items, when they are folded.
    const openRows = async (): Promise<void> => {
      if (!rows().length) {
        const t = maybe(':scope > .rl-fes .rl-fe-tog', stop('ticket'));
        if (t) click(t);
      }
      await until(() => rows().length === 3, 'the rows of the three tickets');
    };
    // traceErrors traces errors of single-ticket from ticket's chip and
    // checks the rows and the bar.
    const traceErrors = async (): Promise<void> => {
      click(chip('ticket', 'back', 'errors'));
      const t = await until(() => (line().classList.contains('lsl-tracing') ? S.tracing() : null), 'the trace of errors');
      check(t.entry === 'errors' && t.path === 'ticket', `the chip traced ${JSON.stringify(t)}`);
      rows().forEach((r) => {
        check(
          lit(r) === 'pass,collect,fix,clean' && faded(r) === 'code,checks,pr',
          `${r.dataset.node} lights ${lit(r)} and fades ${faded(r)}`,
        );
      });
      check(
        stop('ticket').classList.contains('lsl-hit') &&
          ['plan', 'merge', 'report', 'done'].every((p) => !stop(p).classList.contains('lsl-hit')),
        'the main line lights the wrong stops',
      );
      check(
        +getComputedStyle($(':scope > .rl-row', stop('plan'))).opacity < 0.5 &&
          getComputedStyle($(':scope > .rl-row', stop('ticket'))).opacity === '1',
        'the stops do not fade',
      );
      const b = bar();
      const text = b ? (b.textContent ?? '') : '';
      check(
        b &&
          !b.hidden &&
          /written by pass, collect and fix/.test(text) &&
          /clean reads the whole state/.test(text) &&
          /handed back as outputs\.errors/.test(text) &&
          /single-ticket/.test(text),
        `the bar says ${text}`,
      );
      check(chip('ticket', 'back', 'errors').getAttribute('aria-pressed') === 'true', 'the chip traced is not pressed');
      const r = b.getBoundingClientRect();
      check(
        r.left >= 0 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1,
        `the bar is out of the window: ${JSON.stringify(r)}`,
      );
    };

    await until(() => document.body.dataset.rail === 'on' && maybe('.railhost .rl-item[data-path="plan"]'), 'the Line view');

    if (!run) {
      check(S && !S.any(), 'rows.toml declares state');
      const at = (s: number): string => new Date(Date.UTC(2026, 10, 25, 1, 0, s)).toISOString();
      const view = (name: string, kind: string, status: string, more?: Partial<LooprailStepView>): LooprailStepView => ({
        name,
        path: name.replace(/\[\d+\]/g, ''),
        kind,
        status,
        loops: 1,
        started: at(0),
        ...(status === 'passed' ? { finished: at(4) } : {}),
        ...more,
      });
      await send({
        type: 'snapshot',
        run: { state: 'running', loop: 'rows' },
        requests: [],
        steps: [
          view('plan', 'shell', 'passed'),
          view('check', 'shell-gate', 'passed', { labels: ['"dns"'], items: [{ index: 0, status: 'passed' }] }),
          view('region', 'looprail', 'running', { labels: ['{"region":"eu"}', '{"region":"us"}'] }),
          view('region[0]/zones', 'shell', 'passed'),
        ],
      });
      await until(() => maybe('.railhost .rl-r.is-rail .rl-ms'), 'the rows of region');
      await frame();
      check(
        ours().length === 0,
        `a run with no state shows ${ours()
          .map((e) => e.className)
          .join()}`,
      );
      return;
    }

    // Before any step ran, a stop shows what it references only.
    check(S.any(), 'state.toml declares no state');
    await until(() => chips('ticket').length, 'the chips of ticket');
    check(said('plan') === '' && said('merge') === '', `a step that has not run has ${said('plan')} | ${said('merge')}`);
    check(said('ticket') === 'read:open_tickets,back:errors,back:passes,back:pr_url', `ticket has ${said('ticket')}`);
    check(
      said('report') === 'read:merged' && said('done') === 'read:phase,file:state file',
      `the gates have ${said('report')} | ${said('done')}`,
    );
    check(
      $(':scope > .rl-row .lsl-chips', stop('ticket')).previousElementSibling?.matches('.rl-ds'),
      'the chips are not after the description',
    );
    check(
      maybe(':scope > .rl-row .lsl-open', stop('ticket')) && !maybe(':scope > .rl-row .lsl-open', stop('plan')),
      'the Its state buttons are on the wrong stops',
    );

    // The views come: the write chips, the rows, their pips and buttons.
    window.searchRecords = run.records;
    await send({
      type: 'snapshot',
      run: { state: 'running', loop: 'ship-tickets' },
      requests: [],
      steps: run.steps,
      states: run.states,
    });
    await until(() => chips('plan').length, 'the write chips of plan');
    check(said('plan') === 'write:phase,write:open_tickets', `plan has ${said('plan')}`);
    check(said('merge') === 'write:phase,write:merged,write:open_tickets', `merge has ${said('merge')}`);
    check(said('report') === 'read:merged', `report, which has not run, has ${said('report')}`);
    await openRows();
    const maybePip = (n: string): HTMLElement | null => maybe(`.rl-r.is-rail .rl-ms[data-node="${n}"] .lsl-pip`);
    const pip = (n: string): HTMLElement => $(`.rl-r.is-rail .rl-ms[data-node="${n}"] .lsl-pip`);
    const fix = maybePip('ticket[1]/fix');
    check(
      fix && fix.matches('.is-w') && fix.textContent === '1' && /errors/.test(fix.title),
      `the pip of fix is ${fix?.outerHTML}`,
    );
    check(
      pip('ticket[1]/pass').textContent === '2' && /passes, errors/.test(pip('ticket[1]/pass').title),
      `the pip of pass is ${pip('ticket[1]/pass').outerHTML}`,
    );
    check(pip('ticket[1]/collect').textContent === '1', `the pip of collect is ${pip('ticket[1]/collect').outerHTML}`);
    check(
      !pip('ticket[1]/code').matches('.is-w') &&
        pip('ticket[1]/code').textContent === '' &&
        /Reads the state: mode/.test(pip('ticket[1]/code').title),
      `the pip of code is ${pip('ticket[1]/code').outerHTML}`,
    );
    const clean = maybePip('ticket[1]/clean');
    check(clean && !clean.matches('.is-w') && !maybePip('ticket[1]/checks'), 'the pips of clean and checks are wrong');
    check(
      /changed the state 1 time: errors/.test($('.rl-r.is-rail .rl-ms[data-node="ticket[1]/fix"]').getAttribute('aria-label') ?? ''),
      'the node of fix does not say what it changed',
    );
    const rowKeys = (): string =>
      rows()
        .map((r) => maybe('.lsl-open', r)?.dataset.key)
        .join();
    check(rowKeys() === 'ticket@1[0]/,ticket@1[1]/,ticket@1[2]/', `the rows open ${rowKeys()}`);
    const ticketOpen = $(':scope > .rl-row .lsl-open', stop('ticket'));
    check(ticketOpen.dataset.key === 'ticket@1[0]/', `the stop of ticket opens ${ticketOpen.dataset.key}`);
    const home = location.hash;

    // Its state opens the State view at that run.
    const opened: looprail.state.Target[] = [];
    document.addEventListener('looprail-state-open', (e) => opened.push(e.detail));
    click($('.lsl-open', rows()[1]));
    check(
      opened.length === 1 && opened[0].key === 'ticket@1[1]/' && /~state~ticket%401%5B1%5D%2F$/.test(location.hash),
      `Its state opened ${JSON.stringify(opened)} at ${location.hash}`,
    );
    // A trace asked for from another view shows the Line.
    S.trace('ticket@1[1]/', 'errors');
    await until(
      () => /~line$/.test(location.hash) && document.body.dataset.mode === 'line',
      'the Line after a trace from the State view',
    );
    await until(
      () => line().classList.contains('lsl-tracing') && maybe('.rl-r.is-rail .rl-ms.lsl-hit'),
      'the trace on the Line',
    );
    esc();
    cleared('Esc');
    if (home) location.hash = home;
    await openRows();

    // The trace of errors, and the three ways it ends.
    await traceErrors();
    click(chip('ticket', 'back', 'errors'));
    cleared('the same chip');
    await traceErrors();
    click($('.lsl-bar-clear'));
    cleared('Clear');
    await traceErrors();
    esc();
    cleared('Esc');

    // Open in State opens the run and entry traced.
    await traceErrors();
    opened.length = 0;
    click($('.lsl-bar-open'));
    const firstOpened = (): looprail.state.Target | undefined => opened[0];
    check(
      opened.length === 1 && firstOpened()?.key === 'ticket@1[0]/' && firstOpened()?.entry === 'errors',
      `Open in State opened ${JSON.stringify(opened)}`,
    );
    S.trace(null, '');
    location.hash = /~line$/.test(home) ? home : '#overview~line';
    await until(() => document.body.dataset.mode === 'line' && maybe('.railhost .rl-item[data-path="ticket"]'), 'the Line again');
    cleared('a trace cleared from the store');

    // The keyboard reaches every chip and button, and each shows its focus.
    const reach = $$('.railhost .lsl-chips .lst-chip, .railhost .lsl-open');
    check(
      reach.length > 10 && reach.every((b) => b instanceof HTMLButtonElement && b.tabIndex === 0 && !b.disabled),
      'a chip or button is out of reach of the keyboard',
    );
    reach.slice(0, 3).forEach((b) => {
      b.focus();
      check(
        document.activeElement === b && (!b.matches(':focus-visible') || getComputedStyle(b).outlineStyle !== 'none'),
        `a focused ${b.className} shows no focus`,
      );
    });
    // The light and the dark theme each draw the pips and the bar apart
    // from what is under them.
    await traceErrors();
    for (const theme of ['light', 'dark']) {
      document.documentElement.dataset.theme = theme;
      const p = getComputedStyle(pip('ticket[1]/fix'));
      const shownBar = bar();
      check(shownBar, 'the trace has no bar');
      const b = getComputedStyle(shownBar);
      check(
        p.backgroundColor !== p.color && b.backgroundColor !== b.color && b.backgroundColor !== 'rgba(0, 0, 0, 0)',
        `the ${theme} theme draws the pip ${p.color} on ${p.backgroundColor}`,
      );
    }
    delete document.documentElement.dataset.theme;
    esc();
    cleared('Esc');

    // The line opened with Go inside has the same kinds of chip, and the
    // trace lights its stops.
    click($('.rl-act[data-act="in"]', stop('ticket')));
    await until(
      () => maybe('.railhost .rl-item[data-path="ticket/pass"]') && chips('ticket/pass').length,
      'the line of single-ticket',
    );
    check(said('ticket/pass') === 'write:passes,write:errors,read:passes', `pass has ${said('ticket/pass')}`);
    check(said('ticket/fix') === 'write:mode,write:errors,read:mode,read:passes', `fix has ${said('ticket/fix')}`);
    check(
      said('ticket/code') === 'read:mode' &&
        said('ticket/clean') === 'file:state file' &&
        said('ticket/pr') === 'write:ci_green,write:pr_url,read:passes',
      `the others have ${said('ticket/code')} | ${said('ticket/clean')} | ${said('ticket/pr')}`,
    );
    check(
      said('ticket/checks') === 'back:failures' && said('ticket/collect') === 'write:errors,back:checks.failures',
      `checks and collect have ${said('ticket/checks')} | ${said('ticket/collect')}`,
    );
    const checksOpen = $(':scope > .rl-row .lsl-open', stop('ticket/checks'));
    check(checksOpen.dataset.key === 'ticket@1[0]/checks@1/', `the checks open ${checksOpen.dataset.key}`);
    click(chip('ticket/pass', 'write', 'errors'));
    await until(() => line().classList.contains('lsl-tracing'), 'the trace on the inner line');
    const inner = ['code', 'pass', 'checks', 'collect', 'fix', 'clean', 'pr'];
    const on = inner.filter((s) => stop(`ticket/${s}`).classList.contains('lsl-hit')).join();
    check(on === 'pass,collect,fix,clean', `the inner line lights ${on}`);
    check(
      chip('ticket/fix', 'write', 'errors').getAttribute('aria-pressed') === 'true' &&
        chip('ticket/pass', 'write', 'passes').getAttribute('aria-pressed') === 'false',
      'the inner line presses the wrong chips',
    );
    click(chip('ticket/collect', 'write', 'errors'));
    cleared('another chip of the entry traced');

    // The trace of an entry of checks lights the step that takes it.
    click(chip('ticket/checks', 'back', 'failures'));
    await until(() => line().classList.contains('lsl-tracing'), 'the trace of failures');
    const takes = inner.filter((s) => stop(`ticket/${s}`).classList.contains('lsl-hit')).join();
    const barText = bar()?.textContent ?? '';
    check(
      takes === 'checks,collect' && /taken|handed back as outputs\.failures to collect/.test(barText),
      `the trace of failures lights ${takes} and says ${barText}`,
    );
    esc();
    cleared('Esc');
  });
}
