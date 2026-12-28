// live-state-view.ts checks the State view of the Expert page run --web
// serves, whose selector's State entry the Simple page's changes draw,
// with the count of changes. It runs after live-prelude.ts, on one of
// three runs:
//
//   - a looprail that declares no state (ship.toml): no State entry, and an
//     address that names the State view opens the Line, in jsdom;
//   - the run live-state-run.ts sets on state.toml, in Chromium: the entry
//     and its count, which keeps the focus as it changes, the list of
//     runs, each entry's type, description, value by type and changes, a
//     History, the runs of checks, Show on the line, a value that changes
//     live and flashes its row, a run that starts, the keyboard, light and
//     dark and the narrow layout, and a reload that opens the same run
//     with the same values;
//   - the recorded run status --web serves (window.statusFed, from
//     internal/cli's statusweb_state_pages_test.go), with the views part
//     its server drew (window.statusFed.views), in jsdom: the count it
//     draws the same as the page counts, its three tickets with their
//     checks, ticket 415's 13 changes of errors in its History, and the
//     three runs of its checks.
(() => {
  // get is the element selector finds under root, which the check needs.
  const get = (selector: string, root?: ParentNode | null): HTMLElement => {
    const e = $(selector, root);
    check(e, 'no ' + selector);
    return e;
  };
  const text = (selector: string, root?: ParentNode | null): string => get(selector, root).textContent ?? '';
  const cell = (r: HTMLElement, i: number): string => (r as HTMLTableRowElement).cells[i].textContent ?? '';

  document.addEventListener('DOMContentLoaded', async () => {
    const S = looprail.state;
    const run: TestStateRun | undefined = window.testStateRun;
    const fed: TestStatusFed | undefined = window.statusFed;
    // A reload of the State view's address opens it, not the Line.
    await until(() => looprail.live.design() && (document.body.dataset.rail === 'on' || document.body.dataset.mode === 'state'), 'the page');
    const link = (): HTMLElement | null => $('header.top .pageswitch a[data-to="state"]');
    const theLink = (): HTMLElement => get('header.top .pageswitch a[data-to="state"]');
    // views is the views part the Simple page's changes draw for a run
    // that keeps state and made n changes to it.
    const views = (n: number) => window.testViews.split('987654').join(String(n));
    // counted checks the State entry the server drew says n changes.
    const counted = (n: number) => {
      const l = link();
      return !!l && text('.stcount', l) === String(n) && l.getAttribute('aria-label') === 'State, ' + n + ' changes';
    };
    const view = () => $('.stview');
    const lineNames = () => $$('.stv-line').map((b) => text('.stv-line-n', b));
    const lineOf = (name: string, n = 0): HTMLElement => $$('.stv-line').filter((b) => text('.stv-line-n', b) === name)[n];
    const row = (name: string): HTMLElement => get('.stv-row[data-entry="' + name + '"]');
    const title = () => $('.stv-title')?.textContent ?? '';
    const pressed = () => $('.stv-pick button[aria-pressed="true"]');
    const open = async (b: HTMLElement, want: string) => {
      click(b);
      await until(() => title() === 'State of ' + want, 'the State of ' + want + ', not ' + title());
    };
    const historyOf = async (name: string): Promise<HTMLElement[]> => {
      const b = get('[data-act="history"]', row(name));
      check(b.getAttribute('aria-expanded') === 'false', 'the History of ' + name + ' is open already');
      click(b);
      await until(() => {
        const h = row(name).nextElementSibling;
        return h?.matches('.stv-hist') && $('.stv-story', h);
      }, 'the History of ' + name);
      const h = row(name).nextElementSibling;
      check(h instanceof HTMLElement, 'the History of ' + name + ' is gone');
      const again = get('[data-act="history"]', row(name));
      check(
        again.getAttribute('aria-expanded') === 'true' && again.getAttribute('aria-controls') === h.id && again.textContent === 'Hide history',
        'the History button of ' + name + ' does not say it is open',
      );
      return $$('.stv-story tbody tr', h);
    };
    const total = () => S.views().reduce((n, v) => n + v.changes, 0);

    if (!run && !fed) {
      check(!S.any() && !link(), 'a looprail with no state has a State link');
      location.hash = '#overview~state';
      await until(() => location.hash === '#overview~state' && document.body.dataset.mode === 'line', 'the Line, for a run with no state');
      check(view()?.hidden, 'the State view of a run with no state shows');
      pass();
      return;
    }

    if (fed) {
      // The recorded run: the run, its three tickets by their labels and
      // the checks under each, ticket 415's errors and its three checks.
      window.searchRecords = fed.records;
      await send(fed.snapshot);
      // The server counts the changes the page counts, in the State entry
      // it draws after Setup.
      await sendParts({ views: fed.views });
      const after = link()?.previousElementSibling;
      check(after instanceof HTMLElement && after.dataset.to === 'setup', 'the recorded run has no State entry after Setup');
      check(total() > 0 && counted(total()), 'the server counts ' + theLink().getAttribute('aria-label') + ', the page ' + total());
      location.hash = '#overview~state';
      await until(() => document.body.dataset.mode === 'state' && title() === 'State of ship-tickets', 'the State view on the run');
      check(lineNames().join() === 'ship-tickets,ticket · 412,checks,ticket · 415,checks,ticket · 419,checks', 'the runs with state are ' + lineNames().join());
      check($('.stv-line[aria-current]') === lineOf('ship-tickets'), 'the view does not open on the run');
      check(
        /3 runs/.test(lineOf('checks', 1).textContent ?? '') && /2 runs/.test(lineOf('checks', 2).textContent ?? '') && !/runs/.test(lineOf('checks', 0).textContent ?? ''),
        'the checks say ' + $$('.stv-line').map((b) => b.textContent).join(' | '),
      );
      await open(lineOf('ticket · 415'), 'ticket · 415');
      check(text('.stv-count', row('errors')) === '13 changes', "ticket 415's errors says " + text('.stv-chg', row('errors')));
      const story = await historyOf('errors');
      check(
        story.length === 14 && story[0].matches('.stv-start') && (story[0].textContent ?? '').includes('default'),
        'the History of errors holds ' + story.length + ' rows',
      );
      const changes = story.slice(1);
      const times = changes.map((r) => (get('time', r) as HTMLTimeElement).dateTime);
      check(
        times.every((t, i) => !i || times[i - 1] <= t),
        'the History is not oldest first: ' + times.join(),
      );
      check(
        changes.every((r) => $('.stv-who code', r) && /^(set|append)$/.test(text('.stv-op', r)) && text('.stv-arrow', r).includes('→')),
        'a change lacks its step, op or before and after',
      );
      check(
        changes.some((r) => $('.stv-who .stv-tag', r)),
        'no change of errors names its run or item',
      );
      await open(lineOf('checks', 1), 'checks');
      const picks = $$('.stv-pick button');
      check(
        picks.map((b) => b.textContent).join() === 'run 1,run 2,run 3' && /each run started from the defaults/.test(text('.stv-pick')),
        'the checks of 415 offer ' + picks.map((b) => b.textContent).join(),
      );
      check(picks[2].getAttribute('aria-pressed') === 'true', 'the latest run of checks is not the one shown');
      click(picks[0]);
      await until(
        () => location.hash === '#overview~state~' + encodeURIComponent('ticket@1[1]/checks@1/') && pressed()?.textContent === 'run 1',
        'run 1 of the checks',
      );
      pass();
      return;
    }

    // The fixture's run, in Chromium.
    check(run, 'no run to show');
    check(S.any(), 'state.toml keeps no state');
    const later = 'ticket@1[2]/checks@1/';
    const states = run.states.filter((s) => s.key !== later).map((s) => (s.key === '' ? run.view('', 9.9) : s));
    window.searchRecords = run.records;
    await send({ type: 'snapshot', run: { state: 'running', loop: 'ship-tickets' }, requests: [], steps: run.steps, states });
    await sendParts({ views: views(total()) });
    const setup = theLink().previousElementSibling;
    check(
      setup instanceof HTMLElement && setup.dataset.to === 'setup' && theLink().textContent === 'State' + total() && counted(total()),
      'the State entry is ' + theLink().outerHTML,
    );

    const reloaded = sessionStorage.getItem('stv-reload');
    if (reloaded) {
      // A reload opens the run the address names, with the same values.
      sessionStorage.removeItem('stv-reload');
      await until(() => document.body.dataset.mode === 'state' && pressed(), 'the State view after a reload');
      const was = JSON.parse(reloaded);
      check(pressed()?.textContent === 'run 1' && title() === 'State of checks', 'a reload shows ' + title());
      check(
        $$('.stv-row')
          .map((r) => r.dataset.entry + '=' + text('.stv-val', r))
          .join() === was.values,
        'a reload shows ' + $$('.stv-row').map((r) => text('.stv-val', r)).join(),
      );
      pass();
      return;
    }

    // The view opens on the run.
    click(theLink());
    await until(() => document.body.dataset.mode === 'state' && title() === 'State of ship-tickets', 'the State view on the run');
    check(document.title.startsWith('State - ') && theLink().getAttribute('aria-current') === 'page', 'the tab says ' + document.title);
    check(lineNames().join() === 'ship-tickets,ticket · 412,checks,ticket · 415,checks,ticket · 419', 'the runs with state are ' + lineNames().join());
    check(
      $('.stv-line[aria-current]') === lineOf('ship-tickets') && /state\.toml · 2 changes/.test(lineOf('ship-tickets').textContent ?? ''),
      "the run's line says " + lineOf('ship-tickets').textContent,
    );
    check(
      /state-ticket\.toml · 11 changes/.test(lineOf('ticket · 415').textContent ?? '') && /state-checks\.toml · 5 changes · 2 runs/.test(lineOf('checks', 1).textContent ?? ''),
      'the lines say ' + $$('.stv-line').map((b) => b.textContent).join(' | '),
    );
    check(text('.stv-crumb') === 'ship-tickets' && /Declared by state\.toml/.test(text('.stv-lead')), 'the head says ' + text('.stv-head'));
    check(
      $$('.stv-row')
        .map((r) => r.dataset.entry)
        .join() === 'phase,merged,open_tickets,blocked,summary',
      'the entries are ' + $$('.stv-row').map((r) => r.dataset.entry).join(),
    );

    // Each entry's type, description and value by its type.
    const phase = row('phase');
    check(
      text('.stv-type', phase) === 'enum' &&
        text('.stv-ds', phase) === 'Where the run is.' &&
        $$('.lst-enum .is-on', phase)
          .map((e) => e.textContent)
          .join() === 'build',
      'phase shows ' + phase.textContent,
    );
    check(
      !$('.stv-default', phase) && text('.stv-count', phase) === '1 change' && /last by plan at \d\d:\d\d:\d\d/.test(text('.stv-last', phase)),
      "phase's changes say " + text('.stv-chg', phase),
    );
    check(text('.stv-touch', phase) === 'Written byplanReferenced bydone', 'phase is touched by ' + text('.stv-touch', phase));
    for (const name of ['merged', 'blocked', 'summary']) {
      const r = row(name);
      check($('.stv-default', r) && text('.stv-never', r) === 'Never changed', name + ' does not say default and Never changed: ' + r.textContent);
    }
    check(
      $('.lst-bool', row('blocked')) && !$('.lst-bool.is-on', row('blocked')) && text('.lst-num', row('merged')) === '0' && text('.lst-none', row('summary')) === 'empty',
      'the defaults show as ' + [row('blocked'), row('merged'), row('summary')].map((r) => text('.stv-val', r)).join(),
    );
    check(/the whole state file/.test(text('.stv-touch', row('open_tickets'))), 'done reads open_tickets through the state file, the view says no');
    const tickets = $('details.stv-list', row('open_tickets'));
    check(
      tickets instanceof HTMLDetailsElement && text('summary', tickets) === '3 items' && !tickets.open,
      'open_tickets is ' + get('.stv-val', row('open_tickets')).innerHTML,
    );
    click($('summary', tickets));
    await until(() => tickets.open, 'open_tickets to open');
    check(
      $$('th', tickets)
        .map((e) => e.textContent)
        .join() === 'id,title' &&
        $$(':scope tbody tr', tickets)
          .map((r) => text('td', r))
          .join() === '412,415,419',
      'open_tickets lists ' + text('table', tickets),
    );

    // A value that changes: the row updates and flashes once, and the list
    // stays open.
    await send({ type: 'state', state: run.view('') });
    await until(
      () =>
        $$('.lst-enum .is-on', row('phase'))
          .map((e) => e.textContent)
          .join() === 'merge',
      'phase to change',
    );
    check(
      row('phase').matches('.is-flash') && row('merged').matches('.is-flash') && row('open_tickets').matches('.is-flash') && !row('blocked').matches('.is-flash'),
      'the rows that flash are ' + $$('.stv-row.is-flash').map((r) => r.dataset.entry).join(),
    );
    check(
      text('.lst-num', row('merged')) === '1' && !$('.stv-default', row('merged')) && text('summary', row('open_tickets')) === '2 items',
      'after the change merged is ' + text('.stv-val', row('merged')),
    );
    check((get('details.stv-list', row('open_tickets')) as HTMLDetailsElement).open, 'the list of open_tickets shut when it changed');
    // The count changes in the entry with the focus, which keeps it.
    theLink().focus();
    await sendParts({ views: views(total()) });
    check(
      counted(total()) && document.activeElement === link(),
      'the State entry after the change is ' + theLink().outerHTML + ', the focus on ' + document.activeElement?.outerHTML,
    );
    await until(() => !row('phase').matches('.is-flash'), 'the flash to end');
    const story = await historyOf('phase');
    check(story.length === 3, 'the History of phase holds ' + story.length + ' rows');
    check(
      story[0].textContent === 'startdefaultplan' && text('.stv-who', story[1]) === 'plan' && cell(story[1], 3) === 'plan → build' && cell(story[2], 3) === 'build → merge',
      'phase went ' + story.map((r) => r.textContent).join(' | '),
    );
    check(
      /^\d\d:\d\d:\d\d \+1s$/.test(cell(story[1], 0)) && /\+10s$/.test(cell(story[2], 0)),
      'the times are ' + story.map((r) => cell(r, 0)).join(),
    );

    // A run that starts shows under its ticket.
    await send({ type: 'state', state: run.states.filter((s) => s.key === later)[0] });
    await until(() => lineNames().join() === 'ship-tickets,ticket · 412,checks,ticket · 415,checks,ticket · 419,checks', 'the checks of 419');

    // Ticket 415: its head, and errors with its writers, readers, output
    // and History.
    await open(lineOf('ticket · 415'), 'ticket · 415');
    check(
      location.hash === '#overview~state~' + encodeURIComponent('ticket@1[1]/') && $('.stv-line[aria-current]') === lineOf('ticket · 415'),
      'the address is ' + location.hash,
    );
    check(text('.stv-crumb') === 'ship-tickets › ticket · 415', 'the crumb is ' + text('.stv-crumb'));
    const lead = text('.stv-lead');
    check(
      /state-ticket\.toml/.test(lead) &&
        /own copy, reads none of ship-tickets's/.test(lead) &&
        /hands back errors, passes and pr_url through its \[outputs\]/.test(lead) &&
        !$('.stv-pick'),
      'the lead says ' + lead,
    );
    const errors = row('errors');
    check(
      text('.stv-count', errors) === '7 changes' && /last by fix run 2 at/.test(text('.stv-last', errors)),
      'errors says ' + text('.stv-chg', errors),
    );
    const touch = text('.stv-touch', errors);
    check(
      /Written by\s*pass, collect and fix/.test(touch) && /Referenced by\s*clean \(the whole state file\)/.test(touch) && /Handed back as\s*outputs\.errors/.test(touch),
      'errors is touched by ' + touch,
    );
    check(text('.jv-line', errors) === 'empty list', 'errors is ' + text('.stv-val', errors));
    check(
      (get('a.lst-url', row('pr_url')) as HTMLAnchorElement).href === 'https://github.com/acme/billing/pull/415' && text('.lst-num', row('passes')) === '2',
      'pr_url and passes are ' + text('.stv-val', row('pr_url')) + ', ' + text('.stv-val', row('passes')),
    );
    await until(() => $('.stv-spark', row('passes')), 'the step line of passes');
    check(
      $('.stv-default', row('ci_green')) &&
        $('.stv-never', row('ci_green')) &&
        $$('.lst-enum .is-on', row('mode'))
          .map((e) => e.textContent)
          .join() === 'deep',
      'ci_green and mode show as ' + text('.stv-val', row('ci_green')) + ', ' + text('.stv-val', row('mode')),
    );
    const errs = await historyOf('errors');
    check(errs.length === 8 && errs[0].textContent === 'startdefaultempty list', 'the History of errors holds ' + errs.map((r) => r.textContent).join(' | '));
    const did = errs.slice(1).map((r) => text('.stv-who', r) + ':' + text('.stv-op', r));
    check(
      did.join() ===
        'pass:set,collect webhook.go:append,collect invoice.go:append,fix:set,pass run 2:set,collect run 2 invoice.go:append,fix run 2:set',
      'errors changed ' + did.join(),
    );
    const lintLine = '{"file":"webhook.go","message":"unused variable retries"}';
    check(
      cell(errs[2], 3) === 'empty list → 1 item: ' + lintLine + '+ ' + lintLine &&
        /^2 items: .* → 1 item: .*− \{"file":"webhook\.go","message":"unused variable retries"\}$/.test(cell(errs[4], 3)),
      'the list changes say ' + cell(errs[2], 3) + ' and ' + cell(errs[4], 3),
    );
    click($('[data-act="history"]', row('errors')));
    await until(() => !row('errors').nextElementSibling?.matches('.stv-hist'), 'the History to shut');

    // The checks of 415 ran twice, each run from the defaults.
    await open(lineOf('checks', 1), 'checks');
    const picks = $$('.stv-pick button');
    check(
      picks.map((b) => b.textContent).join() === 'run 1,run 2' &&
        /The step checks ran 2 times, and each run started from the defaults/.test(text('.stv-pick')) &&
        picks[1].getAttribute('aria-pressed') === 'true',
      'the checks offer ' + text('.stv-pick'),
    );
    check(
      text('.stv-crumb') === 'ship-tickets › ticket · 415 › checks' && /hands back failures/.test(text('.stv-lead')),
      "the checks' head says " + text('.stv-head'),
    );
    check(
      /Handed back as\s*outputs\.failures, taken by collect/.test(text('.stv-touch', row('failures'))),
      'failures is touched by ' + text('.stv-touch', row('failures')),
    );
    picks[0].focus();
    click(picks[0]);
    await until(() => pressed()?.textContent === 'run 1' && $('summary', row('failures'))?.textContent === '2 items', 'run 1 of the checks');
    check(document.activeElement?.textContent === 'run 1', 'the focus left run 1 for ' + document.activeElement?.outerHTML);
    check(location.hash === '#overview~state~' + encodeURIComponent('ticket@1[1]/checks@1/'), 'the address of run 1 is ' + location.hash);

    // The keyboard reaches every button and run, and each shows its focus.
    const stops = $$('button, summary, a[href]', view());
    check(
      stops.length > 8 && stops.every((e) => e.tabIndex === 0),
      'a control of the view is out of the tab order',
    );
    for (const e of stops) {
      e.focus();
      check(document.activeElement === e && getComputedStyle(e).outlineStyle !== 'none', 'the focus does not show on ' + e.outerHTML.slice(0, 80));
    }
    // Escape goes back to the Line, as from Setup.
    get('.stv-pick button').focus();
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await until(() => document.body.dataset.mode === 'line', 'Escape to go back to the Line');
    history.back();
    await until(() => document.body.dataset.mode === 'state' && pressed()?.textContent === 'run 1', 'Back to the State view');

    // Light and dark, and the layout: side by side on a desktop, the list
    // over the entries at 820px and narrower, with nothing wider than the
    // window.
    const side = get('.stv-side');
    const main = get('.stv-main');
    const bg = () => getComputedStyle(side).backgroundColor;
    document.documentElement.dataset.theme = 'light';
    const light = bg();
    document.documentElement.dataset.theme = 'dark';
    check(bg() !== light, 'the list is ' + light + ' in light and dark');
    delete document.documentElement.dataset.theme;
    const a = side.getBoundingClientRect();
    const b = main.getBoundingClientRect();
    if (innerWidth <= 820) check(a.bottom <= b.top + 1 && Math.abs(a.width - b.width) < 2, 'at ' + innerWidth + 'px the list is beside the entries');
    else check(a.right <= b.left + 1 && Math.abs(a.top - b.top) < 2, 'at ' + innerWidth + 'px the list is not beside the entries');
    check(
      document.documentElement.scrollWidth <= innerWidth + 1 && main.scrollWidth <= main.clientWidth + 1,
      'at ' + innerWidth + 'px the view is ' + main.scrollWidth + 'px wide',
    );

    // Show on the line asks for the trace of the entry, and opens the Line.
    const traced: (looprail.state.Trace | null)[] = [];
    document.addEventListener('looprail-state-trace', (e) => traced.push(e.detail));
    click($('[data-act="trace"]', row('checked')));
    await until(() => document.body.dataset.mode === 'line', 'the Line');
    const one = traced[0];
    check(
      traced.length === 1 && one?.key === 'ticket@1[1]/checks@1/' && one.entry === 'checked' && S.tracing()?.entry === 'checked',
      'Show on the line asked for ' + JSON.stringify(traced),
    );
    S.trace(null, '');

    // A reload of the address of run 1 shows the same run and values.
    history.back();
    await until(() => document.body.dataset.mode === 'state' && pressed(), 'Back to the State view');
    sessionStorage.setItem(
      'stv-reload',
      JSON.stringify({
        values: $$('.stv-row')
          .map((r) => r.dataset.entry + '=' + text('.stv-val', r))
          .join(),
      }),
    );
    location.reload();
  });
})();
