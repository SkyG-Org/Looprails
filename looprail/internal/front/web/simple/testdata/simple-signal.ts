// simple-signal.ts runs on the Simple page of a run whose wait step go waits
// on until.signal, pinned, after render's live-prelude.js: Release… on the
// Steps panel opens the Expert page's signal modal, and its confirm posts the
// signal and shows what became of it.
looprailTest.runCheck(async () => {
  const { $, $$, maybe, click, until } = looprailTest;
  const signals: unknown[] = [];
  const baseFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : String(input);
    const body = typeof init?.body === 'string' ? init.body : undefined;
    const r = route(url, { body });
    if (r.is !== 'signal') return baseFetch(input, init);
    signals.push(r.body);
    return respond(200, {
      outcome: 'taken',
      said: 'step go took the release',
    }) as unknown as Promise<Response>;
  };

  await send({
    type: 'snapshot',
    run: { state: 'running', loop: 'demo' },
    steps: [],
    requests: [],
    limits: {},
  });
  const release = maybe('#steps button.lv-release[data-signal="go"]');
  looprailTest.check(
    release && maybe('#steps button.lv-fail[data-signal="go"]'),
    'the Steps panel offers no Release… and Fail…',
  );
  click(release);
  const ov = await until(() => {
    const el = maybe('.lm-ov[data-el="signal"]');
    return el && el.getClientRects().length > 0 ? el : null;
  }, 'the modal of Release…');
  const confirmBtn = $$('.lm-foot .btn', ov).find((b) => b.textContent === 'Release the step');
  looprailTest.check(confirmBtn, 'missing Release the step button');
  click(confirmBtn);
  await until(
    () =>
      signals.length === 1 &&
      $('.signalsaid', ov).textContent === 'step go took the release',
    'the release posted and taken',
  );
  looprailTest.check(
    JSON.stringify(signals[0]) === '{"signal":"go","fail":false,"message":""}',
    `Release posted ${JSON.stringify(signals[0])}`,
  );
});
