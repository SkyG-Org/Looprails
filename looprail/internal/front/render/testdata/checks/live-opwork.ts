// live-opwork.ts feeds the live page of ship.toml a run with a title whose
// operator investigates a failure, and checks what of the operator and the
// title needs a real browser: the title is the larger text, with the
// looprail's name on the line under it; on a desktop the failure modal
// shows the operator's column beside the evidence; and the Ask Operator
// view scrolls on its own, as the page itself does not on a desktop. What
// the page shows of the operator, its title and the tab's text are the
// jsdom tests of expert/op/op.component.ts and
// expert/shell/retitle.component.ts.
{
  const { $, $$, until, click } = looprailTest;
  const visible = (e: Element | null | undefined): boolean => !!e && e.getClientRects().length > 0;
  const box = (e: Element): DOMRect => e.getBoundingClientRect();
  const size = (e: Element): number => parseFloat(getComputedStyle(e).fontSize);

  looprailTest.runCheck(async () => {
    await until(() => document.body.dataset.rail === 'on', 'the Line view');
    const head = await until(() => $$('.vtitle').find(visible), 'the header');
    const title = 'Fix flaky trail test';
    const started = new Date(Date.now() - 42000).toISOString();
    const turn = { id: 't1', kind: 'investigation', step: 'code', queued: started, started, n: 5, lines: [{ n: 0, kind: 'thought', text: 'Looking at the log first.' }] };
    const run = { state: 'running', loop: 'ship', title, dir: '/tmp/runs/ship-1', operator: { state: 'running', ask: true, stop: true } };
    await send({ type: 'snapshot', run, steps: [{ name: 'code', path: 'code', kind: 'agent', status: 'failed' }], requests: [], limits: {}, work: { current: turn } });

    // The title is the larger text, and the name stays on the line under it.
    const shown = $('.runtitle', head);
    const name = $('.top .lrname');
    looprailTest.check(visible(shown) && shown.textContent === title, `the title does not show: ${shown.textContent}`);
    looprailTest.check(visible(name) && name.textContent === 'ship', `the name is gone under the title: ${name.textContent}`);
    looprailTest.check(box(name).top >= box(shown).bottom - 1, 'the name is not under the title');
    looprailTest.check(size(shown) > size(name), `the title is not the larger text: ${size(shown)}px over ${size(name)}px`);

    // On a desktop the operator's column sits beside the evidence.
    await send({
      type: 'request',
      request: { id: 'f1', kind: 'question', step: 'code', path: 'code', ask: 'Step code failed.', choices: ['retry', 'skip', 'stop'], failure: { error: 'exit 137' } },
    });
    const col = $('.lrq-opcol');
    looprailTest.check(!$('.lrq-ov').hidden && visible(col), "the modal does not show the operator's column");
    looprailTest.check(innerWidth < 900 || box(col).left > box($('.lrq-ev')).left, 'the operator is not beside the evidence');
    click($('.lrq-sheet .lrq-x'));
    await until(() => $('.lrq-ov').hidden, 'the modal to close');

    // On a desktop the page itself does not scroll, so the view does.
    location.hash = '#overview~operator';
    const view = $('.opview');
    await until(() => visible(view), 'the Ask Operator view');
    looprailTest.check(
      getComputedStyle(view).overflowY === 'auto' && (innerWidth < 900 || box(view).bottom <= innerHeight + 1),
      `the Ask Operator view cannot scroll: ${getComputedStyle(view).overflowY}, down to ${box(view).bottom} of ${innerHeight}`,
    );
  });
}
