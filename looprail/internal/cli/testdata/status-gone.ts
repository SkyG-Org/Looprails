// status-gone.ts feeds the live page status --web served for a run whose
// looprail file was deleted the snapshot it gave, from window.statusFed,
// and checks the page draws the run's Line and its Setup from the design
// event. It runs after testdata/checks/live-prelude.ts of the render package.
looprailTest.runCheck(async () => {
  const { $, $$, maybe, text, until } = looprailTest;
  const fed = window.statusFed;

  await until(
    () => document.body.dataset.rail === 'on' && maybe('.rl-item[data-path="ask"]'),
    'the Line view',
  );
  const paths = $$('.railhost .rl-item').map((e) => e.dataset.path ?? '');
  looprailTest.check(paths.join() === 'first,ask', `the Line draws ${paths.join(',')}`);
  looprailTest.check(
    text('.top .lrname') === 'gone' && text('.top .runtitle') === 'gone',
    `the header names ${text('.top .lrname')}`,
  );
  window.searchRecords = fed.records;
  await send(fed.snapshot);
  location.hash = '#overview~setup';
  await until(() => document.body.dataset.mode === 'setup', 'the Setup view');
  const shell = $('.setup tr[data-limit="shell"]');
  looprailTest.check(
    text('td.lmax', shell) === '3',
    `the Setup has no shell limit of 3: ${text(shell)}`,
  );
});
