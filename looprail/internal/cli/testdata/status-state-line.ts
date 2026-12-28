// The recorded run's chips and trace. Render's checks/live-state-line.ts
// covers the trace's opacity and position in a browser. It runs after
// testdata/checks/live-prelude.ts of the render package.
looprailTest.runCheck(async () => {
  const { $, $$, click, maybe, until } = looprailTest;
  const S = looprail.state;
  const stopAt = (path: string): string => `.railhost .rl-item[data-path="${path}"]`;
  const stop = (path: string): HTMLElement => $(stopAt(path));
  const chips = (path: string): HTMLElement[] => $$(':scope > .rl-row .lsl-chips .lst-chip', stop(path));
  const kinds = (path: string): string[] => chips(path).map((b) => b.dataset.kind + ':' + b.textContent);
  const expect = (path: string, ...entries: string[]): void => {
    const got = kinds(path);
    for (const entry of entries) looprailTest.check(got.includes(entry), path + ' lacks ' + entry + ': ' + got);
  };
  const rows = (): HTMLElement[] => $$(':scope > .rl-fes .rl-r.is-rail', stop('ticket'));
  await until(() => document.body.dataset.rail === 'on' && maybe(stopAt('plan')), 'the Line view');
  window.searchRecords = window.statusFed.records;
  await send(window.statusFed.snapshot);
  await until(() => chips('plan').length, 'the chips of plan');
  expect('plan', 'write:open_tickets', 'write:blocked', 'write:phase');
  expect('ticket', 'read:open_tickets', 'back:errors', 'back:pr_url', 'back:passes');
  if (!rows().length) click('.rl-fe-tog', stop('ticket'));
  await until(() => rows().length === 3, 'the rows of the three tickets');
  looprailTest.check(rows().every((r) => maybe('.lsl-open', r)) && maybe('.rl-r.is-rail .lsl-pip.is-w'), 'missing Its state or pips');

  const errors = (): HTMLElement => {
    const chip = chips('ticket').find((b) => b.dataset.kind === 'back' && b.textContent === 'errors');
    looprailTest.check(chip, 'ticket has no errors chip');
    return chip;
  };
  const tracing = (): HTMLElement | null => maybe('.railhost .line.lsl-tracing');
  const bar = (): HTMLElement | null => maybe('.railhost .lsl-bar:not([hidden])');
  const esc = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  for (const clear of [() => click(errors()), () => click('.lsl-bar-clear'), esc]) {
    click(errors());
    await until(() => S.tracing() && tracing(), 'the trace of errors');
    const trace = S.tracing();
    looprailTest.check(trace?.entry === 'errors' && trace.path === 'ticket', 'wrong trace');
    for (const row of rows()) {
      const names = (selector: string): string => $$('.rl-ms[data-node]' + selector, row)
        .map((b) => (b.dataset.node ?? '').split('/').pop())
        .join();
      looprailTest.check(names('.lsl-hit') === 'pass,collect,fix,clean' && names(':not(.lsl-hit)') === 'code,checks,pr', 'wrong trace on ' + row.dataset.node);
    }
    looprailTest.check(stop('ticket').matches('.lsl-hit') && ['plan', 'merge', 'report', 'done'].every((p) => !stop(p).matches('.lsl-hit')), 'wrong stops lit');
    const text = bar()?.textContent || '';
    looprailTest.check(
      /written by pass, collect and fix/.test(text) && /clean reads the whole state/.test(text) && /handed back as outputs\.errors/.test(text) && /single-ticket/.test(text),
      'the bar says ' + text,
    );
    looprailTest.check(errors().getAttribute('aria-pressed') === 'true', 'errors is not pressed');
    clear();
    looprailTest.check(!S.tracing() && !tracing() && !bar() && !maybe('.railhost .lsl-hit, .lst-chip[aria-pressed="true"]'), 'trace did not clear');
  }
  click('.rl-act[data-act="in"]', stop('ticket'));
  await until(() => maybe(stopAt('ticket/pass')) && chips('ticket/pass').length, 'the line of single-ticket');
  looprailTest.check(
    kinds('ticket/pass').some((c) => c.startsWith('write:')),
    'pass has no write chip',
  );
  expect('ticket/code', 'read:mode');
  expect('ticket/clean', 'file:state file');
  expect('ticket/checks', 'back:failures');
  expect('ticket/collect', 'back:checks.failures');
});
