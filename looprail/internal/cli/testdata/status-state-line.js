// The recorded run's chips and trace. Render's checks/live-state-line.ts
// covers the trace's opacity and position in a browser.
document.addEventListener('DOMContentLoaded', async () => {
  const S = looprail.state;
  const stop = path => $(`.railhost .rl-item[data-path="${path}"]`);
  const chips = path => $$(':scope > .rl-row .lsl-chips .lst-chip', stop(path));
  const kinds = path => chips(path).map(b => b.dataset.kind + ':' + b.textContent);
  const expect = (path, ...entries) => {
    const got = kinds(path);
    for (const entry of entries) check(got.includes(entry), path + ' lacks ' + entry + ': ' + got);
  };
  const rows = () => $$(':scope > .rl-fes .rl-r.is-rail', stop('ticket'));
  await until(() => document.body.dataset.rail === 'on' && stop('plan'), 'the Line view');
  window.searchRecords = window.statusFed.records;
  await send(window.statusFed.snapshot);
  await until(() => chips('plan').length, 'the chips of plan');
  expect('plan', 'write:open_tickets', 'write:blocked', 'write:phase');
  expect('ticket', 'read:open_tickets', 'back:errors', 'back:pr_url', 'back:passes');
  if (!rows().length) click($('.rl-fe-tog', stop('ticket')));
  await until(() => rows().length === 3, 'the rows of the three tickets');
  check(rows().every(r => $('.lsl-open', r)) && $('.rl-r.is-rail .lsl-pip.is-w'), 'missing Its state or pips');

  const errors = () => chips('ticket').find(b => b.dataset.kind === 'back' && b.textContent === 'errors');
  const tracing = () => $('.railhost .line.lsl-tracing');
  const bar = () => $('.railhost .lsl-bar:not([hidden])');
  const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  for (const clear of [() => click(errors()), () => click($('.lsl-bar-clear')), esc]) {
    click(errors());
    await until(() => S.tracing() && tracing(), 'the trace of errors');
    check(S.tracing().entry === 'errors' && S.tracing().path === 'ticket', 'wrong trace');
    for (const row of rows()) {
      const names = selector => $$('.rl-ms[data-node]' + selector, row).map(b => b.dataset.node.split('/').pop()).join();
      check(names('.lsl-hit') === 'pass,collect,fix,clean' && names(':not(.lsl-hit)') === 'code,checks,pr', 'wrong trace on ' + row.dataset.node);
    }
    check(stop('ticket').matches('.lsl-hit') && ['plan', 'merge', 'report', 'done'].every(p => !stop(p).matches('.lsl-hit')), 'wrong stops lit');
    const text = bar()?.textContent || '';
    check(/written by pass, collect and fix/.test(text) && /clean reads the whole state/.test(text) && /handed back as outputs\.errors/.test(text) && /single-ticket/.test(text), 'the bar says ' + text);
    check(errors().getAttribute('aria-pressed') === 'true', 'errors is not pressed');
    clear();
    check(!S.tracing() && !tracing() && !bar() && !$('.railhost .lsl-hit, .lst-chip[aria-pressed="true"]'), 'trace did not clear');
  }
  click($('.rl-act[data-act="in"]', stop('ticket')));
  await until(() => stop('ticket/pass') && chips('ticket/pass').length, 'the line of single-ticket');
  check(kinds('ticket/pass').some(c => c.startsWith('write:')), 'pass has no write chip');
  expect('ticket/code', 'read:mode');
  expect('ticket/clean', 'file:state file');
  expect('ticket/checks', 'back:failures');
  expect('ticket/collect', 'back:checks.failures');
  pass();
});
