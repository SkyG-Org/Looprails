// live-line.ts feeds the live page of ship.toml a faked run and
// checks what live-line.js paints on the Line view: every state on a stop
// of the main line and of a split lane, in words and in colour and with a
// readable chip in both themes; the states kept when the line is redrawn;
// a looprail step's progress and its items, with a total only once the run
// reported the list; the running stop marked and
// followed; a gate's hot return path and the second run it sent back; a
// person's retry; and the Answer button.
{
  const { $, $$, maybe, click, until } = looprailTest;
  const check: typeof looprailTest.check = looprailTest.check;
  let linesDrawn = 0;
  document.addEventListener('looprail-line-drawn', () => linesDrawn++);

  // AnswerAt is the detail of a looprail-answer: the stop, and its item.
  type AnswerAt = LooprailEventDetails['looprail-answer'];

  const kinds: Record<string, string> = {
    code: 'agent',
    lint: 'shell',
    vet: 'shell',
    join: 'shell-gate',
    review: 'agent-gate',
    approve: 'human',
    notify: 'api',
    docs: 'looprail',
    'docs/stale': 'decision-model',
    'docs/post': 'mcp',
  };
  const at = (s: number): string => new Date(Date.UTC(2026, 10, 12, 1, 0, s)).toISOString();
  const view = (path: string, status: string, more?: Partial<LooprailStepView>): LooprailStepView => ({
    name: path,
    path,
    kind: kinds[path],
    status,
    loops: status === 'pending' ? 0 : 1,
    ...(status === 'pending' ? {} : { started: at(0) }),
    ...(status === 'running' || status === 'pending' ? {} : { finished: at(5) }),
    ...more,
  });
  const step = (path: string, status: string, more?: Partial<LooprailStepView>): LiveMessage => ({
    type: 'step',
    step: view(path, status, more),
  });
  const stop = (path: string): HTMLElement => $(`.rl-item[data-path="${path}"]`);
  const note = (path: string): string => {
    const p = maybe(':scope > .rl-row .rl-live', stop(path));
    return p && !p.hidden ? (p.textContent ?? '') : '';
  };
  const esc = (): boolean =>
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );

  looprailTest.runCheck(async () => {
    const live = looprail.live;
    const root = getComputedStyle(document.documentElement);

    // shows checks a stop shows a state: its class, its colour and its chip.
    const shows = (path: string, st: string): void => {
      const it = maybe(`.rl-item[data-path="${path}"]`);
      check(it, `no stop for ${path}`);
      check(it.classList.contains(`st-${st}`), `${path} is ${it.className}, not ${st}`);
      const words = maybe(':scope > .rl-row .rl-st .rl-stw', it);
      check(
        words && words.textContent === live.says(st),
        `${path} says ${words?.textContent}, not ${live.says(st)}`,
      );
      check(
        getComputedStyle(it).getPropertyValue('--st').trim() === root.getPropertyValue(`--st-${st}`).trim(),
        `${path} is not in the colour of ${st}`,
      );
    };

    // contrast is the contrast of a chip's words against its own background.
    const channels = (c: string): number[] => {
      const n = (c.match(/-?[\d.]+(e-?\d+)?/g) ?? []).map(Number);
      return c.startsWith('color(') ? n.slice(0, 3) : n.slice(0, 3).map((x) => x / 255);
    };
    const luminance = (c: string): number => {
      const [r, g, b] = channels(c).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (chip: Element): number => {
      const s = getComputedStyle(chip);
      const a = luminance(s.color);
      const b = luminance(s.backgroundColor);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const readable = (path: string, st: string): void => {
      const chip = $(':scope > .rl-row .rl-st', stop(path));
      const was = document.documentElement.dataset.theme;
      for (const theme of ['light', 'dark']) {
        document.documentElement.dataset.theme = theme;
        const c = contrast(chip);
        check(c >= 4.5, `the ${st} chip of ${path} has a contrast of ${c.toFixed(2)} in ${theme}`);
      }
      if (was) document.documentElement.dataset.theme = was;
      else delete document.documentElement.dataset.theme;
    };

    await until(() => document.body.dataset.rail === 'on' && maybe('.rl-item[data-path="code"]'), 'the Line view');
    check(stop('lint').closest('.rl-lane') && !stop('code').closest('.rl-lane'), 'lint is not in a split lane, or code is');
    await send({
      type: 'snapshot',
      run: { state: 'running', loop: 'ship' },
      steps: Object.keys(kinds).map((p) => view(p, 'pending')),
      requests: [],
    });

    // Each state on a stop of the main line and of a split lane.
    const colours = new Set<string>();
    for (const st of ['pending', 'running', 'asking', 'passed', 'failed', 'skipped']) {
      await send(step('code', st === 'asking' ? 'running' : st));
      await send(step('lint', st === 'asking' ? 'running' : st));
      if (st === 'asking') {
        await send({ type: 'request', request: { id: 'c', kind: 'question', step: 'code', path: 'code', ask: 'Go on?' } });
        await send({ type: 'request', request: { id: 'l', kind: 'question', step: 'lint', path: 'lint', ask: 'Go on?' } });
      }
      shows('code', st);
      shows('lint', st);
      readable('code', st);
      readable('lint', st);
      check(
        stop('code').classList.contains('is-active') === (st === 'running' || st === 'asking'),
        `code is marked active when ${st}`,
      );
      const time = $(':scope > .rl-row .rl-time', stop('code'));
      const took =
        st === 'pending'
          ? time.hidden
          : st === 'running' || st === 'asking'
            ? !time.hidden && time.textContent !== ''
            : time.textContent === '5s';
      check(took, `code shows the time ${JSON.stringify(time.textContent)} when ${st}`);
      colours.add(getComputedStyle($(':scope > .rl-row .rl-st', stop('code'))).color);
      if (st === 'asking') {
        await send({ type: 'closed', id: 'c' });
        await send({ type: 'closed', id: 'l' });
      }
    }
    check(colours.size === 6, `the six states show ${colours.size} colours`);

    // A run part way: the track is travelled to code, the lanes in their
    // states, and the looprail step sums up its steps while it runs.
    await send(step('code', 'passed'));
    await send(step('lint', 'passed'));
    await send(step('vet', 'running'));
    await send(step('docs', 'running'));
    await send(step('docs/stale', 'passed'));
    await send(step('docs/post', 'running'));
    check(maybe('.rl-svg path.rl-gone'), 'the track is not drawn as travelled');
    check(
      maybe('.rl-svg path.rl-lane.st-passed') && maybe('.rl-svg path.rl-lane.st-running'),
      "the lanes do not show their stops' states",
    );
    check(note('docs') === '1 of 2 steps done, 1 running', `the looprail step says ${JSON.stringify(note('docs'))}`);
    const all = (): void => {
      shows('code', 'passed');
      shows('lint', 'passed');
      shows('vet', 'running');
      shows('docs', 'running');
      shows('join', 'pending');
    };
    all();

    // Going inside, coming back, opening in place and resizing keep the states.
    click($('[data-act="in"]', stop('docs')));
    shows('docs/stale', 'passed');
    shows('docs/post', 'running');
    const here = maybe('.rl-crumb.is-here[data-path="docs"]');
    check(
      here && here.classList.contains('st-running') && (here.textContent ?? '').includes('running'),
      'the crumb of docs does not show it runs',
    );
    click($('.rl-back'));
    all();
    // The run's page opens no steps in place and has no Show brief: the
    // brief is in the modal of In and out, which every stop has.
    check(
      !maybe('[data-act="here"]') && !maybe('[data-act="brief"]'),
      'the live line offers to show steps in place, or a brief',
    );
    check($$('.rl-item[data-path]').every((it) => maybe(':scope > .rl-row .rl-iob', it)), 'a stop has no In and out');
    const line = $('.railhost .line');
    const resize = async (width: string): Promise<void> => {
      const n = linesDrawn;
      line.style.width = width;
      window.dispatchEvent(new Event('resize'));
      await until(() => linesDrawn > n, `the line redrawn at the width ${width || 'of the window'}`);
    };
    await resize('300px');
    all();
    await resize('');
    all();

    // The items of a looprail step and its several executions.
    // A count of items has a total only once the run reported the list.
    await send(
      step('docs', 'running', {
        items: [
          { index: 0, status: 'passed' },
          { index: 1, status: 'running' },
          { index: 2, status: 'failed' },
        ],
      }),
    );
    check(
      note('docs').startsWith('1 item passed, 1 running, 1 failed'),
      `the step with items and no list says ${JSON.stringify(note('docs'))}`,
    );
    await send(
      step('docs', 'running', {
        labels: ['"a"', '"b"', '"c"', '"d"'],
        items: [
          { index: 0, status: 'passed' },
          { index: 1, status: 'running' },
          { index: 2, status: 'failed' },
        ],
      }),
    );
    check(
      note('docs').startsWith('1 of 4 items passed, 1 running, 1 failed'),
      `the step with its list says ${JSON.stringify(note('docs'))}`,
    );
    await send({
      type: 'step',
      step: { name: 'docs[1]/post', path: 'docs/post', kind: 'mcp', status: 'running', loops: 1, started: at(1) },
    });
    click($('[data-act="in"]', stop('docs')));
    check(note('docs/post') === '2 executions', `a stop of two executions says ${JSON.stringify(note('docs/post'))}`);
    click($('.rl-back'));
    await send({
      type: 'step',
      step: {
        name: 'docs[1]/post',
        path: 'docs/post',
        kind: 'mcp',
        status: 'passed',
        loops: 1,
        started: at(1),
        finished: at(4),
      },
    });
    await send(step('docs/post', 'passed'));
    await send(step('docs', 'passed'));

    // With Follow live on, the line keeps the running stop in view, but not
    // while the modal of In and out is open.
    const scroller = $('.railhost .rl-scroll');
    line.style.height = '300px';
    await until(() => scroller.scrollHeight > scroller.clientHeight + 200, 'a line taller than its screen');
    scroller.scrollTop = 0;
    const inView = (path: string): boolean => {
      const r = stop(path).getBoundingClientRect();
      const s = scroller.getBoundingClientRect();
      return r.top >= s.top && r.bottom <= s.bottom + 1;
    };
    check(!inView('approve'), 'approve is in view before the run gets there');
    click($('.rl-iob', stop('code')));
    const modal = maybe('.lio-ov');
    check(modal && !modal.hidden && !maybe('.rl-iop'), 'In and out of code did not open a modal');
    const heads = $$('.lio-sec > h3').map((h) => h.textContent ?? '');
    check(
      $('.lio-name').textContent === 'code' && maybe('.lio-live .lv') && ['Flow', 'Brief'].every((t) => heads.includes(t)),
      `the modal of code holds ${heads.join()}`,
    );
    check(!maybe('.lio-body a[href^="#"]'), "the modal links to a step's own page");
    const brief = maybe('.lio-brief');
    check(brief && (brief.textContent ?? '').trim() !== '', 'the modal of code has no brief text');
    await send(step('vet', 'passed'));
    await send(step('approve', 'running'));
    check(stop('approve').classList.contains('is-active'), 'the running stop is not marked');
    check(scroller.scrollTop === 0, 'the line scrolled while the modal was open');
    click($('.lio-x'));
    check(modal.hidden, 'the modal did not close');
    // A stop that has not run has one too, with its flow.
    click($('.rl-iob', stop('lint')));
    const flow = $$('.lio-sec').filter((s) => $('h3', s).textContent === 'Flow')[0];
    check(
      !modal.hidden && flow && (flow.textContent ?? '').includes('code'),
      `the modal of lint shows no flow: ${$('.lio-body').textContent}`,
    );
    esc();
    check(modal.hidden, 'Esc did not close the modal');
    await send(step('review', 'passed'));
    await until(() => inView('approve'), 'the running stop in view once the brief closed');
    await send(step('approve', 'passed'));
    await send(step('notify', 'running'));
    await until(() => inView('notify'), 'the stop below the fold in view');
    line.style.height = '';

    // A gate that failed and sent the run back: its return path is hot, and
    // the stop it went back to is on its second run.
    check(!maybe('.rl-svg path.e.fail.hot'), 'a return path is hot before a gate failed');
    await send(step('join', 'failed', { loops: 2 }));
    await send(
      step('join', 'pending', {
        loops: 2,
        attempts: [
          { kind: 'iteration', loop: 1, status: 'passed' },
          { kind: 'retry', loop: 2, status: 'failed' },
        ],
      }),
    );
    await send(step('code', 'running', { loops: 2, cut: [1] }));
    check(
      stop('join').classList.contains('is-back') && note('join').startsWith('sent the run back'),
      `join does not say it sent the run back: ${note('join')}`,
    );
    check($$('.rl-svg path.e.fail.hot').length === 1, 'the return path of join is not hot');
    check(note('code') === 'run 2', `code says ${JSON.stringify(note('code'))}`);
    await send(step('join', 'running', { loops: 3, attempts: [{ kind: 'retry', loop: 2, status: 'failed' }] }));
    check(!maybe('.rl-svg path.e.fail.hot'), 'the return path stays hot once the gate runs again');

    // A person's retry.
    await send(step('approve', 'running', { loops: 1, retry: 1 }));
    check(note('approve') === 'retry 1', `approve says ${JSON.stringify(note('approve'))}`);

    // The Answer button of a stop with a failure, and of one that asks, as
    // the page's own live-requests.js takes it.
    const asked: AnswerAt[] = [];
    // told is how many answers the page asked for, read afresh each time.
    const told = (): number => asked.length;
    const watch = (e: CustomEvent<AnswerAt>): void => {
      asked.push(e.detail);
    };
    document.addEventListener('looprail-answer', watch);
    check(!maybe('.rl-answer', stop('review')), 'a passed stop has an Answer button');
    await send(step('review', 'failed'));
    check(!maybe('.rl-answer', stop('review')), 'a stop that failed with no request open has an Answer button');
    await send({
      type: 'request',
      request: {
        id: 'f',
        kind: 'question',
        step: 'review',
        path: 'review',
        ask: 'Step review failed.',
        choices: ['retry', 'stop'],
        failure: { error: 'exit 1' },
      },
    });
    const opened = !!maybe('.rl-det', stop('review'));
    click($(':scope > .rl-row .rl-answer', stop('review')));
    check(
      told() === 1 && asked[0].path === 'review' && asked[0].item === null,
      `Answer dispatched ${JSON.stringify(asked)}`,
    );
    check(!$('.lrq-ov').hidden, 'Answer on a failed stop did not open the failure modal');
    check(!!maybe('.rl-det', stop('review')) === opened, "Answer opened the stop's detail");
    click($('.lrq-x'));
    check($('.lrq-ov').hidden, 'the failure modal did not close');
    await send({ type: 'closed', id: 'f' });
    check(!maybe('.rl-answer', stop('review')), 'the Answer button stays once the failure closed');
    await send({
      type: 'request',
      request: { id: 'n', kind: 'question', step: 'notify', path: 'notify', item: 2, ask: 'Post it?' },
    });
    check(
      !$('.lrc-ov').hidden && maybe('#requests .lrq-qrow[data-lrq-req="n"]'),
      'the question did not open in the request modal by itself, with its row',
    );
    esc();
    click($(':scope > .rl-row .rl-answer', stop('notify')));
    check(
      told() === 2 && asked[1].path === 'notify' && asked[1].item === 2,
      `Answer dispatched ${JSON.stringify(asked)}`,
    );
    check(
      !$('.lrc-ov').hidden && document.activeElement === maybe('.lrc-sheet textarea'),
      "Answer did not open the question's modal with focus in its box",
    );
    check($('.lrq-ov').hidden, 'Answer on a question opened the failure modal');
    esc();
    await send({ type: 'closed', id: 'n' });
    check(!maybe('.rl-answer', stop('notify')), 'the Answer button stays once the request closed');
    document.removeEventListener('looprail-answer', watch);
  });
}
