// modals.ts runs on the Simple page after render's live-prelude.ts, which
// stands in for the server, and checks in a browser what the Expert
// page's modals the page carries do there that only a browser lays out: a
// long value in an open request modal is a chip that opens the value
// viewer above it, a native modal out of the modal queue, and Esc closes
// the viewer alone; the header's inputs stay pressable above an open
// failure modal, which starts below them, and their +N chip opens every
// input above it, in a modal of its own; a group's heading of a step's
// question is as large, as bold and as dark as its options; and a tall
// modal, of the default size or the bottom one, starts below the inputs
// and keeps its head and foot in the window. The jsdom tests of
// ts/simple/page.component.ts check what these modals answer and post.
looprailTest.runCheck(async () => {
  const { $, $$, maybe, until } = looprailTest;
  const { box, shown } = simpleTest;
  const named = (root: ParentNode, words: string): HTMLElement => {
    const b = $$('button', root).find((e) => e.textContent === words);
    looprailTest.check(b, `no button ${words}`);
    return b;
  };
  const key = (target: Element | null, k: string): void => {
    target?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  };
  const rov = () => $('.lrc-ov');
  const rsheet = () => $('.lrc-sheet');
  const fov = () => $('.lm-ov[data-el="failure"]');
  const viewer = () => maybe('dialog.jv-dlg[open]') as HTMLDialogElement | null;
  const open = (): HTMLDialogElement => {
    const v = viewer();
    looprailTest.check(v, 'no viewer is open');
    return v;
  };
  const queued = () => looprail.modal.queue.has('jv');
  // fits checks that sheet, open over the header's inputs with a body
  // taller than its room, starts below the inputs, keeps its head on top
  // and its foot in the window, and scrolls its body.
  const fits = (sheet: HTMLElement, what: string): void => {
    const inrow = $('header.top .inrow');
    const body = $('.lm-body', sheet);
    looprailTest.check(shown(inrow), `the header's inputs are hidden under ${what}`);
    looprailTest.check(body.scrollHeight > body.clientHeight, `${what} fits its content, so it checks no tall sheet`);
    for (const a of sheet.getAnimations()) a.finish();
    looprailTest.check(
      box(sheet).top >= box(inrow).bottom - 1,
      `${what} starts at ${box(sheet).top}, over the inputs, which end at ${box(inrow).bottom}`,
    );
    const fb = box($('.lm-foot', sheet));
    const hb = box($('.lm-head', sheet));
    looprailTest.check(fb.bottom <= window.innerHeight && fb.height > 0, `${what}'s foot ends at ${fb.bottom} in a window ${window.innerHeight} high`);
    const top = document.elementFromPoint(hb.left + hb.width / 2, hb.top + hb.height / 2);
    looprailTest.check(top && sheet.contains(top), `${what}'s head is under ${top?.outerHTML.slice(0, 120)}`);
  };
  const many = (group: string, ids: string[]) =>
    ids.map((id) => ({ id, group, description: `what ${id} means, at some length, so the option takes two lines on a narrow sheet` }));

  await send({ type: 'snapshot', run: { state: 'running', loop: 'demo', controls: true }, steps: [
    { name: 'build', path: 'build', kind: 'shell', status: 'failed', started: '2026-11-12T01:00:00Z', finished: '2026-11-12T01:00:42Z' },
    { name: 'ask', path: 'ask', kind: 'agent', status: 'running', started: '2026-11-12T01:00:00Z' },
  ], requests: [], limits: {} });

  // A long value in the request modal is a chip that opens the viewer above it.
  await send({ type: 'request', request: { id: 'q1', kind: 'question', source: 'agent', question_kind: 'text', step: 'ask', path: 'ask', ask: 'Which way?',
    proposal: { value: { plan: 'the long way round, through every town on the coast and back again by the hills', steps: [1, 2, 3] }, text: 'it is safer' } } });
  await until(() => !rov().hidden, 'the request modal');
  $('.jv-chip', rsheet()).click();
  looprailTest.check(open().matches(':modal'), 'the chip opened no modal viewer');
  looprailTest.check(!rov().hidden && looprail.modal.openName() === 'requests' && !queued(), 'the viewer took the place of the modal, or joined its queue');
  looprailTest.check((open().textContent ?? '').includes('through every town'), `the viewer shows ${open().textContent}`);
  looprailTest.check(open().contains(document.activeElement), 'the focus is not in the viewer');
  key(document.activeElement, 'Escape');
  looprailTest.check(!rov().hidden, 'Esc in the viewer closed the request modal');
  $('.jv-close', open()).click();
  await until(() => !viewer(), 'the viewer to close');
  looprailTest.check(!rov().hidden, 'closing the viewer closed the request modal');
  await send({ type: 'closed', id: 'q1' });
  await until(() => rov().hidden, 'the request modal to close');

  // The header's inputs stay pressable above the failure modal, which
  // starts below them, and the +N chip opens every input above it, out of
  // the queue; Esc closes that alone.
  await send({ type: 'request', request: { id: 'f1', kind: 'question', step: 'build', path: 'build', ask: 'Step build failed.', choices: ['retry', 'skip', 'stop'], failure: { error: 'exit 1' } } });
  await until(() => !fov().hidden, 'the failure modal by itself');
  const more = $('header.top [data-inputs-all-open]');
  looprailTest.check(!more.closest('[inert]'), 'the +N chip is inert under the failure modal');
  if (!shown(more)) $('header.top .fold[data-fold="inputs"]').click();
  await until(() => shown(more), 'the +N chip shown over the failure modal');
  await until(() => box($('.lm-sheet', fov())).top >= box('header.top .inrow').bottom - 1, 'the failure modal below the inputs');
  const at = box(more);
  const hit = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
  looprailTest.check(hit && more.contains(hit), `the +N chip is under ${hit?.outerHTML.slice(0, 120)}`);
  more.click();
  looprailTest.check(
    $$('dt', open()).length === 5 && (open().textContent ?? '').includes('••••') && !(open().textContent ?? '').includes('hunter2'),
    `the +N chip shows ${open().textContent}`,
  );
  looprailTest.check(open().matches(':modal'), 'the inputs are in no modal');
  looprailTest.check(!fov().hidden && looprail.modal.openName() === 'failure' && !queued(), 'the inputs modal took the place of the failure modal, or joined its queue');
  key(document.activeElement, 'Escape');
  looprailTest.check(!fov().hidden, 'Esc in the inputs modal closed the failure modal');
  $('.jv-close', open()).click();
  await until(() => !viewer(), 'the inputs modal to close');
  looprailTest.check(!fov().hidden, 'closing the inputs modal closed the failure modal');
  looprail.modal.open()?.close();
  await send({ type: 'closed', id: 'f1' });

  // A group's heading of a step's question is at least as large, as bold
  // and as dark as its options, and a question taller than the room below
  // the inputs keeps the modal's head and foot in the window.
  await send({ type: 'request', request: { id: 'q3', kind: 'question', question_kind: 'multi_choice', step: 'build', path: 'build', ask: 'Which ship?', default: ['b'],
    options: many('Now', ['a', 'c', 'd', 'e', 'f', 'g', 'h', 'i']).concat(many('Later', ['b', 'j', 'k', 'l', 'm', 'n', 'o', 'p'])) } });
  await until(() => !rov().hidden && maybe('.lra-choices', rsheet()), "the step's question in the request modal");
  const muted = document.createElement('span');
  muted.style.color = 'var(--muted)';
  rsheet().append(muted);
  const dim = getComputedStyle(muted).color;
  muted.remove();
  for (const g of $$('.lra-glabel', rsheet())) {
    const gs = getComputedStyle(g);
    const os = getComputedStyle($('.lra-olabel', g.parentElement ?? document));
    looprailTest.check(
      parseFloat(gs.fontSize) >= parseFloat(os.fontSize) && parseFloat(gs.fontWeight) >= parseFloat(os.fontWeight) && gs.color === os.color && gs.color !== dim,
      `the group heading ${g.textContent} is ${gs.fontSize} ${gs.fontWeight} ${gs.color} over options ${os.fontSize} ${os.fontWeight} ${os.color}`,
    );
  }
  fits(rsheet(), 'the tall request modal');
  named(rsheet(), 'Send the answer').click();
  await until(() => posted().length === 1, "the step's answer posted");
  await send({ type: 'closed', id: 'q3' });
  await until(() => rov().hidden, 'the request modal to close');

  // A tall modal of the bottom size, as In and out, fits below the inputs
  // as the default size does.
  const tall = looprail.modal.make({ el: 'tall', size: 'bottom' });
  looprailTest.check(tall, 'no tall bottom modal');
  const heading = document.createElement('h2');
  heading.textContent = 'tall';
  tall.head.append(heading);
  for (const o of many('Tall', 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUV'.split(''))) {
    const p = document.createElement('p');
    p.textContent = o.description;
    tall.body.append(p);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Close';
  tall.foot.append(close);
  looprailTest.check(tall.open() && !tall.ov.hidden, 'the tall bottom modal did not open');
  fits(tall.sheet, 'the tall bottom modal');
  tall.close();
  await until(() => tall.ov.hidden, 'the tall bottom modal to close');
  tall.ov.remove();
});
