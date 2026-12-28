// requests.ts runs on the live page of ship.toml after live-prelude.ts,
// which stands in for the server, and checks in Chromium what only a
// browser lays out of the modals a run's requests open: the page behind
// each modal is inert, real focus goes back to what had it on Esc, the
// foot of a tall request modal and the decision bar of the failure modal
// stay in the window, a failure's row is slim beside a wide window, its
// output is scrolled to its end, Tab and Shift+Tab stay inside the failure
// modal, and the rows and the modals read with a contrast of 4.5 in both
// themes. What the requests show, answer and post is checked in jsdom, by
// ts/expert/requests/requests.component.ts.
looprailTest.runCheck(async () => {
  const { $, $$, until } = looprailTest;
  const visible = (e: Element | null): boolean => !!e && e.getClientRects().length > 0;
  const key = (target: Element | null, k: string, shift = false): void => {
    looprailTest.check(target, 'nothing has the keys for ' + k);
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true }));
  };
  // settle ends every entrance and transition under root, so it rests
  // where it is laid out.
  const settle = (root: Element): void => {
    for (const a of root.getAnimations({ subtree: true })) if (Number.isFinite(Number(a.effect?.getComputedTiming().endTime))) a.finish();
  };
  const inView = (e: Element, what: string): void => {
    const r = e.getBoundingClientRect();
    looprailTest.check(r.top >= 0 && r.bottom <= window.innerHeight + 1, `${what} is out of view: ${r.top} to ${r.bottom} of ${window.innerHeight}`);
  };
  const rov = () => $('.lrc-ov');
  const rsheet = () => $('.lrc-sheet');
  const question = (id: string, extra: object = {}) => ({ type: 'request', request: { id, kind: 'question', step: 'review', path: 'review', ask: 'Ship it?', ...extra } });

  await until(() => document.body.dataset.rail === 'on', 'the Line view');
  await send({
    type: 'snapshot',
    run: { state: 'running', loop: 'ship' },
    steps: [
      { name: 'code', path: 'code', kind: 'agent', status: 'passed' },
      { name: 'review', path: 'review', kind: 'agent', status: 'failed', started: '2026-11-12T01:00:00Z', finished: '2026-11-12T01:00:42Z' },
    ],
    requests: [],
    limits: {},
  });
  const opener = $('#theme-open');
  opener.focus();

  // A question's modal makes the page behind it inert, and Esc gives the
  // keys back to what had them.
  await send(question('q1'));
  await until(() => !rov().hidden && visible(rsheet()), 'the request modal');
  looprailTest.check($('#requests').inert, 'the page behind the request modal is not inert');
  looprailTest.check(document.activeElement === $('textarea', rsheet()), 'the keys are not in the box');
  key(document.activeElement, 'Escape');
  looprailTest.check(rov().hidden && document.activeElement === opener, 'Esc did not give the keys back to what had them');
  looprailTest.check(!$('#requests').inert, 'the page stayed inert once the modal closed');
  await send({ type: 'closed', id: 'q1' });

  // With the body full the foot stays in view, on a phone too.
  await send(question('q0', { ask: Array.from({ length: 60 }, (_, i) => 'line ' + i).join('\n') }));
  await until(() => visible(rsheet()), 'the tall request modal');
  settle(rov());
  inView($('.lrc-foot'), 'the foot of the request modal');
  key(document.activeElement, 'Escape');
  await send({ type: 'closed', id: 'q0' });

  // A failed step: its modal's decision bar in view, its row slim, its
  // output at its end, and the keys kept inside it.
  const ov = $('.lrq-ov');
  const sheet = $('.lrq-sheet');
  const bar = $('.lrq-bar');
  const output = Array.from({ length: 40 }, (_, i) => (i === 37 ? '--- FAIL: TestLogin (0.01s)' : 'ok  pkg/' + i)).join('\n') + '\n';
  opener.focus();
  await send({
    type: 'request',
    request: {
      id: 'f1',
      kind: 'question',
      step: 'review',
      path: 'review',
      ask: 'Step review failed.',
      choices: ['retry', 'skip', 'stop', 'feedback', 'ask'],
      failure: { error: 'exit 1: the tests failed', summary: 'The change broke two tests.', output, log: '/tmp/runs/ship-1/logs/review.log' },
    },
  });
  await until(() => !ov.hidden && visible(sheet), 'the failure modal');
  settle(sheet);
  settle(bar);
  inView($('.lrq-foot', sheet), 'the decision bar');
  const row = $('.lrq-row[data-lrq-open="f1"]');
  looprailTest.check(window.innerWidth < 900 || row.getBoundingClientRect().height < 60, `the bar's row is ${row.getBoundingClientRect().height} tall`);
  const term = $('.lrq-term', sheet);
  looprailTest.check(term.scrollHeight <= term.clientHeight || term.scrollTop + term.clientHeight >= term.scrollHeight - 2, 'the output is not scrolled to its end');
  looprailTest.check($('#requests').inert && $('.top').inert, 'the page behind the failure modal is not inert');
  const inside = $$('a[href], button:not([disabled]), textarea, summary, [tabindex="0"]', sheet).filter(visible);
  inside[inside.length - 1].focus();
  key(document.activeElement, 'Tab');
  looprailTest.check(document.activeElement === inside[0], 'Tab from the last control left the modal');
  key(document.activeElement, 'Tab', true);
  looprailTest.check(document.activeElement === inside[inside.length - 1], 'Shift+Tab from the first control left the modal');

  // The contrast of the rows and of the modals, in light and in dark.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const paint = canvas.getContext('2d', { willReadFrequently: true });
  looprailTest.check(paint, 'no 2d canvas');
  type RGBA = [number, number, number, number];
  const rgba = (c: string): RGBA => {
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = '#000';
    paint.fillStyle = c;
    paint.fillRect(0, 0, 1, 1);
    const d = paint.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const mix = (top: RGBA, under: RGBA, i: number): number => top[i] * top[3] + under[i] * (1 - top[3]);
  const over = (top: RGBA, under: RGBA): RGBA => [mix(top, under, 0), mix(top, under, 1), mix(top, under, 2), 1];
  const white: RGBA = [255, 255, 255, 1];
  const backdrop = (e: Element): RGBA => {
    const layers: RGBA[] = [];
    for (let n: Element | null = e; n; n = n.parentElement) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    return layers.reverse().reduce((under, top) => over(top, under), white);
  };
  const lum = (c: RGBA): number => {
    const [r, g, b] = c.slice(0, 3).map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: RGBA, b: RGBA): number => {
    const x = lum(a);
    const y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const contrast = (root: HTMLElement, what: string): void => {
    let n = 0;
    for (const e of [root, ...$$('*', root)]) {
      if (!visible(e) || (e instanceof HTMLButtonElement && e.disabled) || ![...e.childNodes].some((t) => t.nodeType === 3 && (t.textContent ?? '').trim())) continue;
      const bg = backdrop(e);
      const r = ratio(over(rgba(getComputedStyle(e).color), bg), bg);
      looprailTest.check(r >= 4.5, `${what}: "${(e.textContent ?? '').trim().slice(0, 40)}" has a contrast of ${r.toFixed(2)}`);
      n++;
    }
    looprailTest.check(n > 3, `${what} has only ${n} texts`);
  };
  // themes checks the contrast of each root in both themes, and that the
  // first looks different in each.
  const themes = (roots: [HTMLElement, string][]): void => {
    const theme = document.documentElement.dataset.theme;
    const seen: string[] = [];
    for (const t of ['light', 'dark']) {
      document.documentElement.dataset.theme = t;
      for (const [root] of roots) settle(root);
      for (const [root, what] of roots) contrast(root, `${what} in ${t}`);
      seen.push(backdrop(roots[0][0]).join());
    }
    looprailTest.check(seen[0] !== seen[1], `${roots[0][1]} looks the same in both themes: ${seen}`);
    if (theme) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
  };
  themes([
    [sheet, 'the failure modal'],
    [bar, 'the failure bar'],
  ]);
  key(document.activeElement, 'Escape');
  looprailTest.check(ov.hidden && document.activeElement === opener, 'Esc did not give the keys back to what opened the failure');
  await send({ type: 'closed', id: 'f1' });

  // The request modal, read-only, and the rows of the requests.
  await send(question('q5', { elsewhere: true, ask: 'Answered **elsewhere**, with a [link](https://example.com/doc).' }));
  await send({ type: 'request', request: { id: 'c4', kind: 'checkpoint', dir: '/tmp/runs/ship-3', elsewhere: true } });
  $('.lrq-qrow[data-lrq-req="q5"]').click();
  await until(() => !rov().hidden && visible(rsheet()), 'the read-only request modal');
  themes([
    [rsheet(), 'the request modal'],
    [$('#requests .lrq-heading + .lrq-rows'), 'the rows of the requests'],
  ]);
  key(document.activeElement, 'Escape');
  await send({ type: 'closed', id: 'q5' });
  await send({ type: 'closed', id: 'c4' });
});
