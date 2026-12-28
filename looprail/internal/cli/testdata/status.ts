// status.ts feeds the live page status --web served the snapshot and
// the records it gave for a run that asks, from window.statusFed, and
// checks the page draws the run as run --web's does: an episode per step
// run in the trail, a settled step's rows fetched through search, the
// notes beside the nodes, the for_each items by name, and the question as
// one to answer on this page: a row in #requests, and the request modal,
// which opens by itself and from the row, with its box and its button,
// and its stop's button. It posts no answer. It runs after
// testdata/checks/live-prelude.ts of the render package.
looprailTest.runCheck(async () => {
  const { $, $$, maybe, click, text, until, frame } = looprailTest;
  const R = looprail.records;
  const fed = window.statusFed;

  const maybeNode = (k: string, sel = ''): HTMLElement | null =>
    $$(`.railhost .line ${sel}[data-node="${k}"]`).find((e) => !e.closest('[hidden]')) ?? null;
  const node = (k: string, sel = ''): HTMLElement => {
    const el = maybeNode(k, sel);
    looprailTest.check(el, `missing visible node ${k}`);
    return el;
  };
  const noteOf = (el: HTMLElement | null): HTMLElement | null =>
    el
      ? maybe(
          el.matches('.rl-item') ? ':scope > .rl-row > .rl-tx > .ln-note' : ':scope > .ln-note',
          el,
        )
      : null;
  const said = (el: HTMLElement | null): string => {
    const n = noteOf(el);
    return n ? $$('.ln-l', n).map((l) => l.textContent ?? '').join(' | ') : '';
  };

  await until(
    () => document.body.dataset.rail === 'on' && maybe('.rl-item[data-path="approve"]'),
    'the Line view',
  );
  window.searchRecords = fed.records;
  await send(fed.snapshot);
  // The question opens by itself in the request modal; Esc closes it, and
  // its row stays.
  const esc = (): void => {
    const target = document.activeElement ?? document.body;
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  };
  await until(() => !$('.lrc-ov').hidden, 'the question in the request modal');
  esc();
  await until(() => maybe('.lp .tr-h'), 'the episodes');
  await frame();

  // ---- the trail: an episode per step run, and a quiet one's rows from search ----
  const ep = (key: string, loop: number): HTMLElement => $(`.tr-h[data-ep="${key}~${loop}"]`);
  const sec = (key: string, loop: number): HTMLElement => {
    const parent = ep(key, loop).parentElement;
    looprailTest.check(parent, `missing section for ${key}~${loop}`);
    return parent;
  };
  const tops = $$('.tr-host > section > .tr-h')
    .map((h) => h.dataset.ep ?? '')
    .sort();
  looprailTest.check(
    tops.join() === 'approve~1,checks~1,each~1,list~1,think~1',
    `the top episodes are ${tops.join(',')}`,
  );
  const listEp = ep('list', 1);
  looprailTest.check(
    text('.tr-name', listEp) === 'list' && listEp.classList.contains('is-settled'),
    `the list episode says ${text(listEp)}`,
  );
  await until(
    () =>
      $$('.tr-h.is-settled').every(
        (e) => text('.tr-sum', e) === R.summary(e.dataset.key ?? '', Number(e.dataset.loop)),
      ),
    'the summaries of the data layer',
  );
  click($('[data-act="fold"]', ep('list', 1)));
  await until(() => $$('.tr-r', sec('list', 1)).length === 2, 'the rows of list');
  const rows = $$('.tr-r', sec('list', 1)).map((e) => $('.tr-x', e).textContent ?? '');
  looprailTest.check(
    rows[0] === 'echo listing' && /LOOPRAIL_OUTPUTS/.test(rows[1] ?? ''),
    `list shows ${JSON.stringify(rows)}`,
  );

  // ---- the notes beside the nodes ----
  for (const k of ['list', 'think', 'checks', 'each']) {
    const stop = node(k, '.rl-item');
    await until(() => noteOf(stop) && said(stop), `the note of ${k}`);
  }
  const summed = (el: HTMLElement): string => {
    const note = noteOf(el);
    if (!note) return '';
    const ls = $$('.ln-l', note);
    return ls.length === 1 && ls[0].classList.contains('is-sum') ? text('.ln-tx', ls[0]) : '';
  };
  looprailTest.check(
    summed(node('list', '.rl-item')) === R.summary('list', 1) &&
      R.summary('list', 1).includes('✓'),
    `the list note is ${said(node('list', '.rl-item'))}`,
  );
  looprailTest.check(
    summed(node('think', '.rl-item')) === R.summary('think', 1),
    `the think note is ${said(node('think', '.rl-item'))}`,
  );

  // ---- the for_each items, by the names of their list ----
  click($('.rl-fe-tog', node('each', '.rl-item')));
  await until(
    () => $$('.rl-r.is-rail', node('each', '.rl-item')).length === 2,
    'the rows of the each items',
  );
  const names = $$('.rl-r.is-rail .rl-r-name', node('each', '.rl-item')).map((e) => text(e));
  looprailTest.check(names.join() === 'a,b', `the each items are named ${JSON.stringify(names)}`);
  await until(
    () => noteOf(maybeNode('each[0]', '.rl-r.is-rail')),
    'the note of the item a',
  );

  // ---- the question, as run --web shows it, to answer here ----
  const row = $('#requests .lrq-qrow[data-kind="question"]');
  looprailTest.check(
    !$('#requests').hidden && text('.lrq-rowopen', row) === 'Open',
    `the question is shown as one asked elsewhere: ${row.outerHTML.slice(0, 300)}`,
  );
  looprailTest.check(
    !maybe('#requests :is(form, textarea, .lrq-acts)'),
    'the question shows as a card in #requests',
  );
  click(row);
  const sheet = $('.lrc-sheet');
  looprailTest.check(
    !$('.lrc-ov').hidden && sheet.dataset.lrqId === row.dataset.lrqReq,
    'the row did not open the question',
  );
  const sheetText = sheet.textContent ?? '';
  looprailTest.check(
    text('.lrq-ask', sheet) === 'Ship it?' && !/where the run was started/.test(sheetText),
    `the question says ${sheetText}`,
  );
  looprailTest.check(
    maybe('textarea', sheet) && maybe('.lrc-foot .lrq-acts button', sheet),
    `the question offers no way to answer it: ${sheet.outerHTML.slice(0, 300)}`,
  );
  esc();
  const stop = node('approve', '.rl-item');
  await until(() => maybe('.rl-answer', stop), 'the button of the approve stop');
  looprailTest.check(
    text('.rl-answer', stop) === 'Answer',
    `the approve stop offers ${text('.rl-answer', stop)}`,
  );
  looprailTest.check(posted().length === 0, 'the page posted an answer');
});
