// status-failure.ts feeds the live page status --web served the
// snapshot of a run that stops on its failed step ci, from
// window.statusFed, and checks the page shows the failure as run --web
// does, to answer here: a row of the failure bar that says the run waits
// for an answer, and the failure modal, opened on its own, with the
// failure whole, its error, its output and its log, and the choices that
// answer it; and that the stop's button opens the same modal. It posts no
// answer. It runs after testdata/checks/live-prelude.ts of the render package.
looprailTest.runCheck(async () => {
  const { $, $$, maybe, click, text, until } = looprailTest;
  const fed = window.statusFed;
  const key = (target: Element, k: string): void => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  };

  await until(
    () => document.body.dataset.rail === 'on' && maybe('.rl-item[data-path="ci"]'),
    'the Line view',
  );
  window.searchRecords = fed.records;
  await send(fed.snapshot);

  // ---- the bar: a row, and the modal it opens on its own ----
  // The bar shows and hides with its hidden attribute, which the page sets.
  // That a shown row has a box, from render's requests.css that status
  // --web serves too, is TestLiveRequests' check in Chromium.
  const row = $('#requests .lrq-row');
  const bar = $('#requests .lrq-bar');
  const ov = $('.lrq-ov');
  const sheet = $('.lrq-sheet');
  looprailTest.check(
    bar.contains(row) && !bar.hidden && !row.closest('[hidden]') && !maybe('#requests [data-kind="question"]'),
    `the failure is not a row of the bar: ${$('#requests').outerHTML.slice(0, 300)}`,
  );
  looprailTest.check(
    /exited 1/.test(text('.lrq-rowerr', row)) && text('.lrq-rowopen', row) === 'Open',
    `the row says ${text(row)}`,
  );
  looprailTest.check(
    text('.lrq-lead') === 'A step failed and the run waits for you',
    `the bar says ${text('.lrq-lead')}`,
  );

  // ---- the modal: the whole failure, and its choices ----
  const sheetText = sheet.textContent ?? '';
  looprailTest.check(
    !ov.hidden && /exited 1/.test(text('#lrq-error', sheet)),
    `the failure did not open the modal: ${sheetText}`,
  );
  looprailTest.check(
    $$('.lrq-lnt', sheet).some((e) => text(e) === 'FAIL TestLogin'),
    `the modal shows no output: ${sheetText}`,
  );
  const log = fed.snapshot.requests?.[0]?.failure?.log ?? '';
  looprailTest.check(
    log !== '' && text('.lrq-logp', sheet) === log,
    `the modal shows no log folder: ${sheetText}`,
  );
  const labels = $$('.lrq-foot .lrq-btn', sheet).map((b) =>
    text(':scope > span:not(.lrq-star)', b),
  );
  looprailTest.check(
    labels.length === 3 && !/where the run was started/.test(sheetText),
    `the modal offers ${JSON.stringify(labels)}`,
  );
  key(document.activeElement ?? document.body, 'Escape');
  looprailTest.check(ov.hidden, 'Esc did not close the modal');

  // ---- the stop's button opens the same modal ----
  const stop = $('.railhost .line .rl-item[data-node="ci"]');
  await until(() => maybe('.rl-answer', stop), 'the button of the ci stop');
  looprailTest.check(
    text('.rl-answer', stop) === 'Answer',
    `the ci stop offers ${text('.rl-answer', stop)}`,
  );
  click($('.rl-answer', stop));
  looprailTest.check(
    !ov.hidden && $$('.lrq-foot .lrq-btn', sheet).length === 3,
    'the stop did not open the modal',
  );
  looprailTest.check(posted().length === 0, 'the page posted an answer');
});
