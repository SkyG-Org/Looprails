// live-state-line.ts checks what live-state-line.js draws of a run's state
// on the Line view, after testdata/live-prelude.js.
//
// On a looprail that declares no state, rows.toml, whose looprail steps
// declare none either, no chip, pip, Its state button or bar shows.
//
// On state.toml, fed live-state-run.ts: the chips of each stop before any
// step ran, what it references only; the write chips once the state views
// come; the pips of the small nodes of each item row, a count where that
// run changed the state and a ring where it only reads; the Its state
// buttons of the looprail stop and of each item row, opening the State
// view at that run; the trace of errors, lit and faded in every row, its
// bar, and Clear, the same chip and Esc ending it; Open in State; a trace
// asked for from another view showing the Line; the chips of the line
// opened with Go inside and a trace on it; and the keyboard.
//
// TestLiveStateOnTheLine and TestLiveStateOnTheLineOfALooprailWithNone run
// it in jsdom. What only a page laid out can say, that the stops not
// traced fade, that the bar fits the window, that a focused chip shows its
// focus and that each theme draws the pips and the bar apart from what is
// under them, runs where the page is laid out, in Chromium, which
// TestLiveStateOnTheLineInTheBrowser does at a phone's width and a
// desktop's.
(() => {
  document.addEventListener('DOMContentLoaded', async () => {
    const S = looprail.state;
    const run: TestStateRun | undefined = window.testStateRun;
    // drawn says the page is laid out, as in Chromium, and not in jsdom.
    const drawn = !document.documentElement.hasAttribute('data-component');
    // need is the element selector finds under root, which the check needs.
    const need = (selector: string, root?: ParentNode | null): HTMLElement => {
      const e = $(selector, root);
      check(e, 'no ' + selector);
      return e;
    };
    const line = () => need('.railhost .line');
    const stop = (path: string) => need(`.railhost .rl-item[data-path="${path}"]`);
    const chipsOf = (path: string) => $$(':scope > .rl-row .lsl-chips .lst-chip', stop(path));
    const chips = (path: string) => chipsOf(path).map((b) => b.dataset.kind + ':' + b.textContent);
    const chip = (path: string, kind: string, label: string): HTMLElement => {
      const b = chipsOf(path).find((c) => c.dataset.kind === kind && c.textContent === label);
      check(b, path + ' has no ' + kind + ' chip ' + label);
      return b;
    };
    const said = (path: string) => chips(path).join();
    const rows = () => $$(':scope > .rl-fes .rl-r.is-rail', stop('ticket'));
    const local = (n: string) => n.slice(n.lastIndexOf('/') + 1);
    const nodes = (r: HTMLElement) => $$('.rl-ms[data-node]', r);
    const lit = (r: HTMLElement) =>
      nodes(r)
        .filter((b) => b.classList.contains('lsl-hit'))
        .map((b) => local(b.dataset.node ?? ''))
        .join();
    const faded = (r: HTMLElement) =>
      nodes(r)
        .filter((b) => !b.classList.contains('lsl-hit'))
        .map((b) => local(b.dataset.node ?? ''))
        .join();
    const ours = () => $$('.lsl-chips, .lsl-pip, .lsl-open, .lst-chip, .lsl-hit').concat($$('.lsl-bar').filter((b) => !b.hidden));
    const bar = () => $('.railhost .lsl-bar');
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
    const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const tracing = (): looprail.state.Trace => {
      const t = S.tracing();
      check(t, 'nothing is traced');
      return t;
    };
    const cleared = (what: string) => {
      const b = bar();
      check(!S.tracing() && !line().classList.contains('lsl-tracing') && !$('.railhost .lsl-hit') && (!b || b.hidden), what + ' did not end the trace');
      check(!$('.lst-chip[aria-pressed="true"]'), what + ' left a chip pressed');
    };
    const html = (e: Element | null) => (e ? e.outerHTML : 'nothing');
    // openRows shows the rows of ticket's items, when they are folded.
    const openRows = async () => {
      if (!rows().length) {
        const t = $(':scope > .rl-fes .rl-fe-tog', stop('ticket'));
        if (t) click(t);
      }
      await until(() => rows().length === 3, 'the rows of the three tickets');
    };
    // traceErrors traces errors of single-ticket from ticket's chip and
    // checks the rows and the bar.
    const traceErrors = async () => {
      click(chip('ticket', 'back', 'errors'));
      await until(() => S.tracing() && line().classList.contains('lsl-tracing'), 'the trace of errors');
      check(tracing().entry === 'errors' && tracing().path === 'ticket', 'the chip traced ' + JSON.stringify(S.tracing()));
      for (const r of rows()) {
        check(lit(r) === 'pass,collect,fix,clean' && faded(r) === 'code,checks,pr', r.dataset.node + ' lights ' + lit(r) + ' and fades ' + faded(r));
      }
      check(
        stop('ticket').classList.contains('lsl-hit') && ['plan', 'merge', 'report', 'done'].every((p) => !stop(p).classList.contains('lsl-hit')),
        'the main line lights the wrong stops',
      );
      const b = bar();
      const text = b?.textContent ?? '';
      check(
        b &&
          !b.hidden &&
          /written by pass, collect and fix/.test(text) &&
          /clean reads the whole state/.test(text) &&
          /handed back as outputs\.errors/.test(text) &&
          /single-ticket/.test(text),
        'the bar says ' + text,
      );
      check(chip('ticket', 'back', 'errors').getAttribute('aria-pressed') === 'true', 'the chip traced is not pressed');
      if (drawn) {
        check(
          +getComputedStyle(need(':scope > .rl-row', stop('plan'))).opacity < 0.5 && getComputedStyle(need(':scope > .rl-row', stop('ticket'))).opacity === '1',
          'the stops do not fade',
        );
        const r = b.getBoundingClientRect();
        check(r.left >= 0 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1, 'the bar is out of the window: ' + JSON.stringify(r));
      }
    };

    await until(() => document.body.dataset.rail === 'on' && $('.railhost .rl-item[data-path="plan"]'), 'the Line view');

    if (!run) {
      check(S && !S.any(), 'rows.toml declares state');
      const at = (s: number) => new Date(Date.UTC(2026, 10, 25, 1, 0, s)).toISOString();
      const view = (name: string, kind: string, status: string, more?: object) => ({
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
      await until(() => $('.railhost .rl-r.is-rail .rl-ms'), 'the rows of region');
      await frame();
      check(ours().length === 0, 'a run with no state shows ' + ours().map((e) => e.className));
      pass();
      return;
    }

    // Before any step ran, a stop shows what it references only.
    check(S.any(), 'state.toml declares no state');
    await until(() => chips('ticket').length, 'the chips of ticket');
    check(said('plan') === '' && said('merge') === '', 'a step that has not run has ' + said('plan') + ' | ' + said('merge'));
    check(said('ticket') === 'read:open_tickets,back:errors,back:passes,back:pr_url', 'ticket has ' + said('ticket'));
    check(said('report') === 'read:merged' && said('done') === 'read:phase,file:state file', 'the gates have ' + said('report') + ' | ' + said('done'));
    check(need(':scope > .rl-row .lsl-chips', stop('ticket')).previousElementSibling?.matches('.rl-ds'), 'the chips are not after the description');
    check($(':scope > .rl-row .lsl-open', stop('ticket')) && !$(':scope > .rl-row .lsl-open', stop('plan')), 'the Its state buttons are on the wrong stops');

    // The views come: the write chips, the rows, their pips and buttons.
    window.searchRecords = run.records;
    await send({ type: 'snapshot', run: { state: 'running', loop: 'ship-tickets' }, requests: [], steps: run.steps, states: run.states });
    await until(() => chips('plan').length, 'the write chips of plan');
    check(said('plan') === 'write:phase,write:open_tickets', 'plan has ' + said('plan'));
    check(said('merge') === 'write:phase,write:merged,write:open_tickets', 'merge has ' + said('merge'));
    check(said('report') === 'read:merged', 'report, which has not run, has ' + said('report'));
    await openRows();
    const pipOf = (n: string) => $(`.rl-r.is-rail .rl-ms[data-node="${n}"] .lsl-pip`);
    const pip = (n: string): HTMLElement => {
      const p = pipOf(n);
      check(p, n + ' has no pip');
      return p;
    };
    const fix = pip('ticket[1]/fix');
    check(fix.matches('.is-w') && fix.textContent === '1' && /errors/.test(fix.title), 'the pip of fix is ' + html(fix));
    check(pip('ticket[1]/pass').textContent === '2' && /passes, errors/.test(pip('ticket[1]/pass').title), 'the pip of pass is ' + html(pipOf('ticket[1]/pass')));
    check(pip('ticket[1]/collect').textContent === '1', 'the pip of collect is ' + html(pipOf('ticket[1]/collect')));
    const code = pip('ticket[1]/code');
    check(!code.matches('.is-w') && code.textContent === '' && /Reads the state: mode/.test(code.title), 'the pip of code is ' + html(code));
    check(!pip('ticket[1]/clean').matches('.is-w') && !pipOf('ticket[1]/checks'), 'the pips of clean and checks are wrong');
    check(
      /changed the state 1 time: errors/.test(need('.rl-r.is-rail .rl-ms[data-node="ticket[1]/fix"]').getAttribute('aria-label') ?? ''),
      'the node of fix does not say what it changed',
    );
    const opens = rows().map((r) => $('.lsl-open', r)?.dataset.key);
    check(opens.join() === 'ticket@1[0]/,ticket@1[1]/,ticket@1[2]/', 'the rows open ' + opens.join());
    const ticketOpens = need(':scope > .rl-row .lsl-open', stop('ticket')).dataset.key;
    check(ticketOpens === 'ticket@1[0]/', 'the stop of ticket opens ' + ticketOpens);
    const home = location.hash;

    // Its state opens the State view at that run.
    const opened: looprail.state.Target[] = [];
    document.addEventListener('looprail-state-open', (e) => opened.push(e.detail));
    // first is the first State view opened since opened was emptied.
    const first = (): looprail.state.Target | undefined => opened[0];
    click(need('.lsl-open', rows()[1]));
    check(
      opened.length === 1 && first()?.key === 'ticket@1[1]/' && /~state~ticket%401%5B1%5D%2F$/.test(location.hash),
      'Its state opened ' + JSON.stringify(opened) + ' at ' + location.hash,
    );
    // A trace asked for from another view shows the Line.
    S.trace('ticket@1[1]/', 'errors');
    await until(() => /~line$/.test(location.hash) && document.body.dataset.mode === 'line', 'the Line after a trace from the State view');
    await until(() => line().classList.contains('lsl-tracing') && $('.rl-r.is-rail .rl-ms.lsl-hit'), 'the trace on the Line');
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
    check(opened.length === 1 && first()?.key === 'ticket@1[0]/' && first()?.entry === 'errors', 'Open in State opened ' + JSON.stringify(opened));
    S.trace(null, '');
    location.hash = /~line$/.test(home) ? home : '#overview~line';
    await until(() => document.body.dataset.mode === 'line' && $('.railhost .rl-item[data-path="ticket"]'), 'the Line again');
    cleared('a trace cleared from the store');

    // The keyboard reaches every chip and button, and each shows its focus.
    const reach = $$('.railhost .lsl-chips .lst-chip, .railhost .lsl-open');
    check(
      reach.length > 10 && reach.every((b) => b instanceof HTMLButtonElement && b.tabIndex === 0 && !b.disabled),
      'a chip or button is out of reach of the keyboard',
    );
    for (const b of reach.slice(0, 3)) {
      b.focus();
      check(document.activeElement === b, 'a ' + b.className + ' takes no focus');
      if (drawn) check(!b.matches(':focus-visible') || getComputedStyle(b).outlineStyle !== 'none', 'a focused ' + b.className + ' shows no focus');
    }
    // The light and the dark theme each draw the pips and the bar apart
    // from what is under them.
    await traceErrors();
    if (drawn) {
      for (const theme of ['light', 'dark']) {
        document.documentElement.dataset.theme = theme;
        const p = getComputedStyle(pip('ticket[1]/fix'));
        const b = getComputedStyle(need('.railhost .lsl-bar'));
        check(
          p.backgroundColor !== p.color && b.backgroundColor !== b.color && b.backgroundColor !== 'rgba(0, 0, 0, 0)',
          'the ' + theme + ' theme draws the pip ' + p.color + ' on ' + p.backgroundColor,
        );
      }
      delete document.documentElement.dataset.theme;
    }
    esc();
    cleared('Esc');

    // The line opened with Go inside has the same kinds of chip, and the
    // trace lights its stops.
    click(need('.rl-act[data-act="in"]', stop('ticket')));
    await until(() => $('.railhost .rl-item[data-path="ticket/pass"]') && chips('ticket/pass').length, 'the line of single-ticket');
    check(said('ticket/pass') === 'write:passes,write:errors,read:passes', 'pass has ' + said('ticket/pass'));
    check(said('ticket/fix') === 'write:mode,write:errors,read:mode,read:passes', 'fix has ' + said('ticket/fix'));
    check(
      said('ticket/code') === 'read:mode' && said('ticket/clean') === 'file:state file' && said('ticket/pr') === 'write:ci_green,write:pr_url,read:passes',
      'the others have ' + said('ticket/code') + ' | ' + said('ticket/clean') + ' | ' + said('ticket/pr'),
    );
    check(
      said('ticket/checks') === 'back:failures' && said('ticket/collect') === 'write:errors,back:checks.failures',
      'checks and collect have ' + said('ticket/checks') + ' | ' + said('ticket/collect'),
    );
    const checksOpen = need(':scope > .rl-row .lsl-open', stop('ticket/checks')).dataset.key;
    check(checksOpen === 'ticket@1[0]/checks@1/', 'the checks open ' + checksOpen);
    const inner = ['code', 'pass', 'checks', 'collect', 'fix', 'clean', 'pr'];
    const litInner = () => inner.filter((s) => stop('ticket/' + s).classList.contains('lsl-hit')).join();
    click(chip('ticket/pass', 'write', 'errors'));
    await until(() => line().classList.contains('lsl-tracing'), 'the trace on the inner line');
    check(litInner() === 'pass,collect,fix,clean', 'the inner line lights ' + litInner());
    check(
      chip('ticket/fix', 'write', 'errors').getAttribute('aria-pressed') === 'true' && chip('ticket/pass', 'write', 'passes').getAttribute('aria-pressed') === 'false',
      'the inner line presses the wrong chips',
    );
    click(chip('ticket/collect', 'write', 'errors'));
    cleared('another chip of the entry traced');

    // The trace of an entry of checks lights the step that takes it.
    click(chip('ticket/checks', 'back', 'failures'));
    await until(() => line().classList.contains('lsl-tracing'), 'the trace of failures');
    const says = bar()?.textContent ?? '';
    check(litInner() === 'checks,collect' && /taken|handed back as outputs\.failures to collect/.test(says), 'the trace of failures lights ' + litInner() + ' and says ' + says);
    esc();
    cleared('Esc');
    pass();
  });
})();
