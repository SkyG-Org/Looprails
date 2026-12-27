// simple-modals.ts runs on the Simple page after render's live-prelude.js,
// which stands in for the server: it feeds the run's events to the Expert
// page's scripts the page carries and checks that they answer the run on it as
// on the Expert page.
looprailTest.runCheck(async () => {
  const { $, $$, maybe, click, until } = looprailTest;
  const visible = (e: HTMLElement | null): boolean => !!e && e.getClientRects().length > 0;
  const named = (root: ParentNode, words: string): HTMLElement | undefined =>
    $$('button', root).find((b) => b.textContent === words);
  const key = (target: EventTarget | null, k: string): void => {
    looprailTest.check(target, 'missing key target');
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  };
  const shut = (dlg: HTMLElement): void => click($('.jv-close', dlg));
  const rov = (): HTMLElement => $('.lrc-ov');
  const rsheet = (): HTMLElement => $('.lrc-sheet');
  const fov = (): HTMLElement | null => maybe('.lm-ov[data-el="failure"]');
  const viewer = (): HTMLElement | null => maybe('dialog.jv-dlg[open]');

  // fits checks that sheet, open over the header's inputs with a body taller
  // than its room, starts below the inputs, keeps its head on top and its foot
  // in the window, and scrolls its body.
  const fits = (sheet: HTMLElement, what: string): void => {
    const inrow = $('header.top .inrow');
    const body = $('.lm-body', sheet);
    const head = $('.lm-head', sheet);
    const foot = $('.lm-foot', sheet);
    looprailTest.check(visible(inrow), `the header's inputs are hidden under ${what}`);
    looprailTest.check(
      body.scrollHeight > body.clientHeight,
      `${what} fits its content, so it checks no tall sheet`,
    );
    sheet.getAnimations().forEach((a) => a.finish());
    looprailTest.check(
      sheet.getBoundingClientRect().top >= inrow.getBoundingClientRect().bottom - 1,
      `${what} starts at ${sheet.getBoundingClientRect().top}, over the inputs, which end at ${inrow.getBoundingClientRect().bottom}`,
    );
    const fb = foot.getBoundingClientRect();
    const hb = head.getBoundingClientRect();
    looprailTest.check(
      fb.bottom <= window.innerHeight && fb.height > 0,
      `${what}'s foot ends at ${fb.bottom} in a window ${window.innerHeight} high`,
    );
    const top = document.elementFromPoint(hb.left + hb.width / 2, hb.top + hb.height / 2);
    looprailTest.check(
      top && sheet.contains(top),
      `${what}'s head is under ${top ? top.outerHTML.slice(0, 120) : 'none'}`,
    );
  };

  looprailTest.check(
    !maybe('form[data-reply-form]') &&
      !maybe('dialog[data-op-sheet]') &&
      !maybe('dialog[data-stop-dialog]') &&
      !maybe('dialog[data-value-dialog]'),
    'the page still draws a card or a dialog of its own',
  );
  const reqs = maybe('#requests');
  looprailTest.check(
    reqs && reqs.hidden,
    'the page has no #requests, or shows it with nothing open',
  );

  // The run's controls are the Expert page's, in the status bar.
  await send({
    type: 'snapshot',
    run: { state: 'running', loop: 'demo', controls: true },
    steps: [
      {
        name: 'build',
        path: 'build',
        kind: 'shell',
        status: 'failed',
        started: '2026-11-12T01:00:00Z',
        finished: '2026-11-12T01:00:42Z',
      },
      {
        name: 'ask',
        path: 'ask',
        kind: 'agent',
        status: 'running',
        started: '2026-11-12T01:00:00Z',
      },
    ],
    requests: [],
    limits: {},
  });
  const kill = (): HTMLElement | null => maybe('header.top .nowbox .runcontrols .runkill');
  await until(() => visible(kill()), 'Stop… in the status bar');
  const killBtn = kill();
  looprailTest.check(killBtn, 'Stop… button missing');
  click(killBtn);
  const cov = $('.lm-ov[data-el="controls"]');
  looprailTest.check(!cov.hidden, 'Stop… opened no Stop modal');
  const stopBtn = named(cov, 'Stop the run');
  looprailTest.check(stopBtn, 'missing Stop the run button');
  click(stopBtn);
  await until(() => controls.length === 1, 'the kill posted');
  looprailTest.check(
    JSON.stringify(controls[0]) === JSON.stringify({ action: 'kill' }),
    `Stop posted ${JSON.stringify(controls[0])}`,
  );

  // A question opens by itself in the request modal, and leaves a row.
  await send({
    type: 'request',
    request: {
      id: 'q1',
      kind: 'question',
      source: 'agent',
      question_kind: 'text',
      step: 'ask',
      path: 'ask',
      ask: 'Which way?',
      proposal: {
        value: {
          plan: 'the long way round, through every town on the coast and back again by the hills',
          steps: [1, 2, 3],
        },
        text: 'it is safer',
      },
    },
  });
  await until(() => !rov().hidden, 'the request modal');
  looprailTest.check(
    visible(maybe('#requests .lrq-qrow[data-lrq-req="q1"]')),
    'the question left no row in #requests',
  );

  // A long value in the modal is a chip that opens the viewer above it.
  const chip = maybe('.jv-chip', rsheet());
  looprailTest.check(chip, `the proposal shows no chip: ${rsheet().textContent ?? ''}`);
  click(chip);
  const openViewer = viewer();
  looprailTest.check(openViewer && openViewer.matches(':modal'), 'the chip opened no viewer');
  looprailTest.check(
    !rov().hidden && looprail.modal.openName() === 'requests' && !looprail.modal.queue.has('jv'),
    'the viewer took the place of the modal, or joined its queue',
  );
  looprailTest.check(
    (openViewer.textContent ?? '').includes('through every town'),
    `the viewer shows ${openViewer.textContent ?? ''}`,
  );
  looprailTest.check(
    openViewer.contains(document.activeElement),
    'the focus is not in the viewer',
  );
  key(document.activeElement, 'Escape');
  looprailTest.check(!rov().hidden, 'Esc in the viewer closed the request modal');
  shut(openViewer);
  await until(() => !viewer(), 'the viewer to close');
  looprailTest.check(!rov().hidden, 'closing the viewer closed the request modal');
  const useAnswer = named(rsheet(), 'Use this answer');
  looprailTest.check(useAnswer, 'missing Use this answer button');
  click(useAnswer);
  await until(() => posted().length === 1, 'the proposal posted');
  await send({ type: 'closed', id: 'q1' });
  await until(() => rov().hidden, 'the request modal to close');

  // A failure opens from the Steps panel's row.
  await send({
    type: 'request',
    request: {
      id: 'f1',
      kind: 'question',
      step: 'build',
      path: 'build',
      ask: 'Step build failed.',
      choices: ['retry', 'skip', 'stop'],
      failure: { error: 'exit 1' },
    },
  });
  const failureOv = await until(() => {
    const el = fov();
    return el && !el.hidden ? el : null;
  }, 'the failure modal by itself');
  looprail.modal.open()?.close();
  await until(() => failureOv.hidden, 'the failure modal to close');
  const row = maybe('#steps .lv-answer');
  looprailTest.check(row, 'the Steps panel has no row for the failure');
  click(row);
  looprailTest.check(!failureOv.hidden, "the Steps panel's row opened no failure modal");

  // The header's inputs stay pressable above the open modal, which starts below
  // them, and the +N chip opens every input above it, out of the queue; Esc
  // closes that alone.
  const more = maybe('header.top [data-inputs-all-open]');
  looprailTest.check(
    more && !more.closest('[inert]'),
    'the header has no +N chip, or it is inert under the failure modal',
  );
  if (!visible(more)) click($('header.top .fold[data-fold="inputs"]'));
  await until(() => visible(more), 'the +N chip shown over the failure modal');
  await until(
    () =>
      $('.lm-sheet', failureOv).getBoundingClientRect().top >=
      $('header.top .inrow').getBoundingClientRect().bottom - 1,
    'the failure modal below the inputs',
  );
  const at = more.getBoundingClientRect();
  const hit = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
  looprailTest.check(
    hit && more.contains(hit),
    `the +N chip is under ${hit ? hit.outerHTML.slice(0, 120) : 'none'}`,
  );
  click(more);
  const inputsViewer = viewer();
  looprailTest.check(
    inputsViewer &&
      $$('dt', inputsViewer).length === 5 &&
      (inputsViewer.textContent ?? '').includes('••••') &&
      !(inputsViewer.textContent ?? '').includes('hunter2'),
    `the +N chip shows ${inputsViewer ? inputsViewer.textContent ?? '' : 'none'}`,
  );
  looprailTest.check(
    !failureOv.hidden &&
      looprail.modal.openName() === 'failure' &&
      !looprail.modal.queue.has('jv'),
    'the inputs modal took the place of the failure modal, or joined its queue',
  );
  key(document.activeElement, 'Escape');
  looprailTest.check(!failureOv.hidden, 'Esc in the inputs modal closed the failure modal');
  shut(inputsViewer);
  await until(() => !viewer(), 'the inputs modal to close');
  looprailTest.check(!failureOv.hidden, 'closing the inputs modal closed the failure modal');
  looprail.modal.open()?.close();
  await send({ type: 'closed', id: 'f1' });

  // A form's list is the Expert page's grid, with its JSON editor: a wrong type
  // is flagged on its cell and holds the answer back.
  await send({
    type: 'request',
    request: {
      id: 'q2',
      kind: 'question',
      source: 'agent',
      question_kind: 'form',
      step: 'ask',
      path: 'ask',
      ask: 'Which ports?',
      form: [{ name: 'ports', type: 'array', items: { type: 'integer' } }],
    },
  });
  await until(() => !rov().hidden && maybe('.lrg', rsheet()), 'the grid in the request modal');
  const cell = (): HTMLInputElement => $('.lrg-in', rsheet()) as HTMLInputElement;
  looprailTest.check(
    visible(cell()) && document.activeElement === cell(),
    "the grid's first cell is hidden or has no focus",
  );
  cell().value = 'x';
  cell().dispatchEvent(new Event('input', { bubbles: true }));
  const sendAnswer1 = named(rsheet(), 'Send the answer');
  looprailTest.check(sendAnswer1, 'missing Send the answer button');
  click(sendAnswer1);
  looprailTest.check(
    posted().length === 1 && cell().getAttribute('aria-invalid') === 'true',
    'a wrong type sent, or is not flagged',
  );
  const editJson = named(rsheet(), 'Edit as JSON');
  looprailTest.check(editJson, 'missing Edit as JSON button');
  click(editJson);
  const area = $('.lje-area', rsheet()) as HTMLTextAreaElement;
  looprailTest.check(
    visible(area) &&
      $('.lje-badge', rsheet()).textContent === 'Valid JSON' &&
      area.value === '[\n  "x"\n]',
    `Edit as JSON shows ${area.value}`,
  );
  area.value = '[80, 443]';
  area.dispatchEvent(new Event('input', { bubbles: true }));
  const sendAnswer2 = named(rsheet(), 'Send the answer');
  looprailTest.check(sendAnswer2, 'missing Send the answer button');
  click(sendAnswer2);
  await until(() => posted().length === 2, 'the list posted');
  looprailTest.check(
    posted()[1].id === 'q2' && JSON.stringify(posted()[1].values) === '{"ports":[80,443]}',
    `the list posted ${JSON.stringify(posted()[1])}`,
  );
  await send({ type: 'closed', id: 'q2' });
  await until(() => rov().hidden, 'the request modal to close');

  // A human step's typed question is the Expert page's too: its options under
  // their groups' headings, the selected ones picked, and a tall sheet keeps
  // its head and foot in the window below the inputs.
  const many = (
    group: string,
    ids: string[],
  ): { id: string; group: string; description: string }[] =>
    ids.map((id) => ({
      id,
      group,
      description: `what ${id} means, at some length, so the option takes two lines on a narrow sheet`,
    }));
  await send({
    type: 'request',
    request: {
      id: 'q3',
      kind: 'question',
      question_kind: 'multi_choice',
      step: 'build',
      path: 'build',
      ask: 'Which ship?',
      default: ['b'],
      options: many('Now', ['a', 'c', 'd', 'e', 'f', 'g', 'h', 'i']).concat(
        many('Later', ['b', 'j', 'k', 'l', 'm', 'n', 'o', 'p']),
      ),
    },
  });
  await until(
    () => !rov().hidden && maybe('.lra-choices', rsheet()),
    "the step's question in the request modal",
  );
  looprailTest.check(
    $$('.lra-glabel', rsheet())
      .map((l) => l.textContent ?? '')
      .join() === 'Now,Later' &&
      $$('.lra-choices input:checked', rsheet())
        .map((b) => (b as HTMLInputElement).value)
        .join() === 'b',
    `the step's question draws ${rsheet().textContent ?? ''}`,
  );
  const muted = document.createElement('span');
  muted.style.color = 'var(--muted)';
  rsheet().append(muted);
  const dim = getComputedStyle(muted).color;
  muted.remove();
  for (const g of $$('.lra-glabel', rsheet())) {
    const parent = g.parentElement;
    looprailTest.check(parent, 'missing group parent');
    const gs = getComputedStyle(g);
    const os = getComputedStyle($('.lra-olabel', parent));
    looprailTest.check(
      g.tagName === 'LEGEND' && parent.matches('fieldset.lra-group'),
      `the group heading ${g.textContent ?? ''} is no fieldset's legend`,
    );
    looprailTest.check(
      parseFloat(gs.fontSize) >= parseFloat(os.fontSize) &&
        parseFloat(gs.fontWeight) >= parseFloat(os.fontWeight) &&
        gs.color === os.color &&
        gs.color !== dim,
      `the group heading ${g.textContent ?? ''} is ${gs.fontSize} ${gs.fontWeight} ${gs.color} over options ${os.fontSize} ${os.fontWeight} ${os.color}`,
    );
  }
  fits(rsheet(), 'the tall request modal');
  looprailTest.check(
    !named(rsheet(), 'Let the agent decide') && !maybe('input[type="file"]', rsheet()),
    "the step's question offers to decline or to add files",
  );
  const sendAnswer3 = named(rsheet(), 'Send the answer');
  looprailTest.check(sendAnswer3, 'missing Send the answer button');
  click(sendAnswer3);
  await until(() => posted().length === 3, "the step's answer posted");
  looprailTest.check(
    posted()[2].id === 'q3' && JSON.stringify(posted()[2].values) === '["b"]',
    `the step's answer posted ${JSON.stringify(posted()[2])}`,
  );
  await send({ type: 'closed', id: 'q3' });
  await until(() => rov().hidden, 'the request modal to close');

  // A sign-in to agent harnesses opens by itself in the request modal and
  // answers as on the Expert page.
  const harness = (h: Record<string, unknown>): Record<string, unknown> => ({
    type: 'request',
    request: {
      id: 'a1',
      kind: 'authorize',
      authorize: {
        id: 'a1',
        file: 'demo.toml',
        redirect: '',
        servers: [],
        intake: 'http://127.0.0.1:33419/intake',
        harnesses: [
          {
            name: 'pi',
            command: ['pi', '--acp'],
            agents: ['coder'],
            skippable: true,
            methods: [
              { id: 'browser', name: 'Browser', type: 'agent' },
              { id: 'login', name: 'Log in', type: 'terminal', args: ['login'] },
            ],
            ...h,
          },
        ],
      },
    },
  });
  const secret = (): HTMLInputElement | null =>
    maybe('input.lrq-secret', rsheet()) as HTMLInputElement | null;
  const idle = (what: string): Promise<boolean> =>
    until(() => !rsheet().hasAttribute('aria-busy'), `${what} taken`);
  const sent = async (n: number, want: Record<string, unknown>, what: string): Promise<void> => {
    await until(() => posted().length === n, `${what} posted`);
    looprailTest.check(
      posted()[n - 1].id === 'a1' &&
        JSON.stringify(posted()[n - 1].authorize) === JSON.stringify(want),
      `${what} posted ${JSON.stringify(posted()[n - 1])}`,
    );
  };
  await send(harness({ state: 'choose' }));
  await until(
    () => !rov().hidden && Boolean(named(rsheet(), 'Log in')),
    'the harness sign-in in the request modal',
  );
  looprailTest.check(
    named(rsheet(), 'Browser') && named(rsheet(), 'Skip it') && !secret(),
    `the harness sign-in shows ${rsheet().textContent ?? ''}`,
  );
  looprailTest.check(
    visible(maybe('#requests .lrq-qrow[data-lrq-req="a1"]')),
    'the harness sign-in left no row in #requests',
  );
  const loginBtn = named(rsheet(), 'Log in');
  looprailTest.check(loginBtn, 'missing Log in button');
  click(loginBtn);
  await sent(4, { action: 'method', method: 'login' }, 'Log in');
  await idle('the method');
  await send(
    harness({ state: 'open', method: 'login', terminal: ['Welcome to pi', 'Code:'] }),
  );
  const secretField = await until(() => secret(), 'the password field');
  looprailTest.check(
    $('.lrq-signin-term', rsheet()).textContent === 'Welcome to pi\nCode:' &&
      secretField.type === 'password',
    `the terminal shows ${rsheet().innerHTML}`,
  );
  secretField.value = '42';
  secretField.dispatchEvent(new Event('input', { bubbles: true }));
  const sendBtn = named(rsheet(), 'Send');
  looprailTest.check(sendBtn, 'missing Send button');
  click(sendBtn);
  looprailTest.check(secretField.value === '', 'the password field still holds what was sent');
  await sent(5, { action: 'input', text: '42' }, 'Send');
  await idle('the input');
  const skipBtn = named(rsheet(), 'Skip it');
  looprailTest.check(skipBtn, 'missing Skip it button');
  click(skipBtn);
  await sent(6, { action: 'skip' }, 'Skip it');
  await idle('the skip');
  await send({ type: 'closed', id: 'a1' });
  await until(() => rov().hidden, 'the request modal to close');

  // A tall modal of the bottom size, as In and out, fits below the inputs as
  // the default size does.
  const tall = looprail.modal.make({ el: 'tall', size: 'bottom' });
  const h2 = document.createElement('h2');
  h2.textContent = 'tall';
  tall.head.replaceChildren(h2);
  const tallIds = Array.from({ length: 40 }, (_, i) => `item-${i + 1}`);
  tall.body.replaceChildren(
    ...many('Tall', tallIds).map((o) => {
      const p = document.createElement('p');
      p.textContent = o.description;
      return p;
    }),
  );
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = 'Close';
  tall.foot.replaceChildren(closeBtn);
  looprailTest.check(tall.open() && !tall.ov.hidden, 'the tall bottom modal did not open');
  fits(tall.sheet, 'the tall bottom modal');
  tall.close();
  await until(() => tall.ov.hidden, 'the tall bottom modal to close');
  tall.ov.remove();

  // The run ends with outputs: the Outputs modal opens by itself.
  await send({
    type: 'run',
    run: {
      state: 'done',
      loop: 'demo',
      exit: 0,
      verdict: 'every step passed',
      outputs: { report: 'done' },
    },
  });
  await until(() => {
    const outOv = maybe('.lm-ov[data-el="run-outputs"]');
    return outOv && !outOv.hidden;
  }, 'the Outputs modal');
  looprailTest.check(
    visible(maybe('#runbar .runouts-open')),
    'the run bar has no Outputs button',
  );
});
