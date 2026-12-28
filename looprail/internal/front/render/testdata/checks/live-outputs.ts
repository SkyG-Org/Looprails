// live-outputs.ts feeds the live page of ship.toml a run that ends with
// outputs, and checks in the browser what only it lays out and focuses:
// the Outputs modal that opens by itself, small on a desktop and full
// width on a phone, with its foot in view, focus on Close and back on the
// button as it closes, by Close or Esc; and the value viewer, a native
// modal dialog a secret's chip opens above the modal, which copies the
// mask until a reader reveals the secret there, and closes to the modal.
// What the modal shows and copies, and when it opens by itself, is
// ts/expert/shell/outputs.component.ts's.
{
  const { $, $$, maybe, click, until } = looprailTest;
  // check is the testkit's, typed so that it narrows what it asserts.
  const check: (ok: unknown, message: string) => asserts ok = looprailTest.check;
  const copied: string[] = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText(text: string): Promise<void> {
        copied.push(text);
        return Promise.resolve();
      },
    },
  });

  looprailTest.runCheck(async () => {
    const M = looprail.modal;
    const visible = (e: Element | null): boolean => !!e && e.getClientRects().length > 0;
    const key = (target: Element, k: string): void => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    };
    const ov = (): HTMLElement => $('.lm-ov[data-el="run-outputs"]');
    const sheet = (): HTMLElement => $('.lm-sheet', ov());
    const button = (): HTMLElement => $('#runbar .runouts-open');
    const close = (): HTMLElement => $('.rout-close', ov());
    const shown = (): boolean => M.openName() === 'run-outputs' && visible(sheet());
    const focused = (): string => (document.activeElement ? document.activeElement.className : 'nothing');
    const LAST = 'Looks good now, ship it.';
    const ended = (outputs: Record<string, unknown>): LiveMessage => ({
      type: 'run',
      run: { state: 'done', loop: 'ship', dir: '/tmp/runs/ship-1', exit: 0, verdict: 'every step passed', outputs },
    });

    await until(() => document.body.dataset.rail === 'on', 'the Line view');
    await send({ type: 'snapshot', run: { state: 'running', loop: 'ship', dir: '/tmp/runs/ship-1' }, steps: [], requests: [], limits: {} });
    await send(ended({ artifact: 'out/app', files: ['a', 'b'] }));
    await until(shown, 'the Outputs modal');
    check(document.activeElement === close(), `focus is on ${focused()}`);

    // The entrance ends at once, so the modal is where it rests.
    for (const a of ov().getAnimations({ subtree: true })) if (Number.isFinite(Number(a.effect?.getComputedTiming().endTime))) a.finish();
    const r = sheet().getBoundingClientRect();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    if (innerWidth < 900) check(Math.abs(r.width - innerWidth) < 2, `on a phone the modal is ${r.width} of ${innerWidth} wide`);
    else check(r.width >= 32 * rem - 1 && r.width <= 52 * rem + 1, `the modal is ${r.width / rem}rem wide`);
    const foot = $('.lm-foot', ov()).getBoundingClientRect();
    check(foot.top >= 0 && foot.bottom <= innerHeight + 1, 'the foot is out of view');

    // Close gives focus back to the button, which opens the modal again,
    // with focus on Close; Esc closes it back to the button.
    click(close());
    check(!M.open() && document.activeElement === button(), `Close left focus on ${focused()}`);
    click(button());
    check(shown() && document.activeElement === close(), 'the button does not open the modal with focus on Close');
    key(close(), 'Escape');
    check(!M.open() && document.activeElement === button(), 'Esc did not close the modal back to the button');

    // A secret's chip opens the value viewer above the modal, which copies
    // it as the mask until a reader revealed it there, then whole.
    await send(ended({ api_token: LAST }));
    click(button());
    const chip = $('.rout[data-output="api_token"] .jv-chip', ov());
    click(chip);
    const viewer = maybe('dialog.jv-dlg[open]');
    check(viewer && M.openName() === 'run-outputs' && !viewer.innerText.includes(LAST), 'the chip opened no viewer over the modal, or it shows the secret');
    const before = copied.length;
    click($('.jv-copy', viewer));
    await until(() => copied.length === before + 1, 'the secret copied from the viewer');
    check(copied[before] === looprail.values.mask, `the viewer copied a secret not revealed: ${copied[before]}`);
    const sec = $('.jt-sec', viewer);
    check(sec instanceof HTMLDetailsElement, 'the secret is no details');
    const toggled = new Promise((resolve) => sec.addEventListener('toggle', resolve, { once: true }));
    sec.open = true;
    await toggled;
    click($('.jv-copy', viewer));
    await until(() => copied.length === before + 2, 'the revealed secret copied');
    check(copied[before + 1] === LAST, `the viewer did not copy a revealed secret whole: ${copied[before + 1]}`);
    click($('.jv-close', viewer));
    check(!maybe('dialog.jv-dlg') && M.openName() === 'run-outputs', 'closing the viewer closed the modal');
    check($$('.rout', ov()).length === 1, 'the modal lost its rows');
    key(close(), 'Escape');
  });
}
