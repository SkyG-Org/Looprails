// ask.ts runs on the live page of ship.toml after live-prelude.js and
// checks in Chromium what only a browser does with a typed question's
// modal: it shows, laid out, and a proposal's value opens the value viewer
// above it, a native modal dialog out of the shell's queue, with the keys
// inside, where Esc closes the viewer alone and Close closes nothing more.
// What a typed question shows, answers and posts is checked in jsdom, by
// ts/expert/requests/ask.component.ts.
looprailTest.runCheck(async () => {
  const { $, maybe, until } = looprailTest;
  const visible = (e: Element | null): boolean => !!e && e.getClientRects().length > 0;
  const rov = () => $('.lrc-ov');
  const viewer = (): HTMLDialogElement | null => {
    const v = maybe('dialog.jv-dlg[open]');
    return v instanceof HTMLDialogElement ? v : null;
  };
  const key = (k: string): void => {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  };

  await until(() => document.body.dataset.rail === 'on', 'the Line view');
  await send({
    type: 'snapshot',
    run: { state: 'running', loop: 'ship' },
    steps: [{ name: 'review', path: 'review', kind: 'agent', status: 'running', started: '2026-11-12T01:00:00Z' }],
    requests: [],
    limits: {},
  });
  await send({
    type: 'request',
    request: {
      id: 'a7',
      kind: 'question',
      step: 'review',
      path: 'review',
      source: 'agent',
      question_kind: 'form',
      prompt: 'Configure it.',
      form: [{ name: 'name', type: 'string' }],
      proposal: { value: { db: { host: 'db.internal', ports: [5432, 5433] }, api_key: 'sk-1' } },
    },
  });
  await until(() => !rov().hidden && visible($('.lrc-sheet')), 'the request modal');
  const prop = $('.lra-proposal');
  looprailTest.check(visible(prop), 'the proposal does not show');
  $('.lra-pvalue .jv-chip', prop).click();
  const open = await until(viewer, 'the value viewer');
  looprailTest.check(open.matches(':modal'), 'the viewer is not a modal dialog');
  looprailTest.check(open.contains(document.activeElement), 'the keys are not in the viewer');
  looprailTest.check(looprail.modal.openName() === 'requests' && !looprail.modal.queue.has('jv'), 'the viewer took the place of the request modal, or joined its queue');
  looprailTest.check(open.innerText.includes('db.internal') && !open.innerText.includes('sk-1'), `the viewer shows ${open.innerText}`);
  key('Escape');
  looprailTest.check(looprail.modal.openName() === 'requests' && !rov().hidden, 'Esc in the viewer closed the request modal');
  const still = viewer();
  if (still) $('.jv-close', still).click();
  await until(() => !viewer(), 'the viewer to close');
  looprailTest.check(looprail.modal.openName() === 'requests' && !rov().hidden, 'closing the viewer closed the request modal');
  key('Escape');
  await until(() => rov().hidden, 'the request modal to close');
  await send({ type: 'closed', id: 'a7' });
});
