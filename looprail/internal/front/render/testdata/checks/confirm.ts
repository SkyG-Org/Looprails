// confirm.ts runs on the live page of ship.toml after live-prelude.ts and
// checks in Chromium what only a browser lays out of the review of a new
// run: the page behind its modal is inert, with every section open the
// body scrolls on a phone and the foot with Start stays in the window, and
// Esc gives real focus back to what had it. What the review shows, checks
// and posts is checked in jsdom, by ts/expert/confirm/confirm.component.ts.
looprailTest.runCheck(async () => {
  const { $, $$, until } = looprailTest;
  const visible = (e: Element | null): boolean => !!e && e.getClientRects().length > 0;
  const ov = () => $('.lrc-ov');
  const sheet = () => $('.lrc-sheet');

  await until(() => document.body.dataset.rail === 'on', 'the Line view');
  await send({ type: 'snapshot', run: { state: 'starting', loop: 'ship' }, steps: [], requests: [], limits: {} });
  const opener = $('#theme-open');
  opener.focus();
  await send({
    type: 'request',
    request: {
      id: 'confirm',
      kind: 'confirm',
      confirm: {
        file: 'ship.toml',
        inputs: [
          { name: 'task', schema: { type: 'string' }, describe: 'string', description: 'What to build.', required: true, value: 'fix login', source: 'given' },
          { name: 'count', schema: { type: 'integer', minimum: 1 }, describe: 'integer, minimum 1', required: false, default: '2', value: '2', source: 'default' },
          { name: 'mode', schema: { type: 'string', enum: ['fast', 'slow'] }, describe: 'one of fast, slow', required: false, default: 'fast', value: 'fast', source: 'default' },
        ],
        agents: [
          { name: 'coder', models: ['claude opus-5-5', 'codex gpt-5'] },
          { name: 'reviewer', models: ['claude sonnet-5-5'] },
        ],
        limits: [
          { key: 'agent.claude-agent-acp', max: 2, source: 'file' },
          { key: 'shell', source: 'none' },
        ],
        kinds: [{ key: 'agent', max: 30, source: 'default' }],
      },
    },
  });
  await until(() => !ov().hidden && visible(sheet()), 'the review in its modal');
  looprailTest.check($('#requests').inert, 'the page behind the review is not inert');
  const start = $$('button', sheet()).find((b) => b.textContent === 'Start the run');
  looprailTest.check(start && document.activeElement === start, 'Start does not have the keys');

  // With every section open, the body scrolls and the foot stays in view,
  // once the entrance ended.
  for (const change of $$('.lrc-change', sheet())) change.click();
  looprailTest.check(
    $$('.lrc-body', sheet()).every((b) => visible(b)),
    'Change did not open every section',
  );
  for (const a of ov().getAnimations({ subtree: true })) if (Number.isFinite(Number(a.effect?.getComputedTiming().endTime))) a.finish();
  const foot = $('.lrc-foot').getBoundingClientRect();
  looprailTest.check(foot.top >= 0 && foot.bottom <= window.innerHeight + 1, `the foot is out of view: ${foot.top} to ${foot.bottom} of ${window.innerHeight}`);
  looprailTest.check(window.innerWidth >= 900 || $('.lrc-main').scrollHeight > $('.lrc-main').clientHeight, 'the body of the open review does not scroll on a phone');

  // Esc closes it, sends nothing, and gives the keys back.
  const n = posted().length;
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  looprailTest.check(ov().hidden && posted().length === n, 'Esc did not close the review without answering');
  looprailTest.check(document.activeElement === opener, 'focus did not go back to what had it');
  looprailTest.check(!$('#requests').inert, 'the page stayed inert once the review closed');
  await send({ type: 'closed', id: 'confirm' });
});
