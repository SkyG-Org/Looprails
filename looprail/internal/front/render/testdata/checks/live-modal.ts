// live-modal.ts checks in the browser what only it lays out and focuses of
// the shell of the live page's modals, looprail.modal, on a run of
// state.toml that live-state-run.ts sets: a modal opens with focus on its
// close button and the page behind not scrolling; its size, its foot in
// view and its body that scrolls, and on a phone the bottom sheet up from
// the bottom; Tab kept in; focus back once Esc or the scrim closes it, or
// to the fallback once what opened it is gone; busy moving focus to the
// close button; and a dialog that is not the shell's, the brief sheet,
// which counts as open while it shows: the queue opens what waits once it
// closes, and the free callback runs once. The rest of the shell is
// ts/expert/shell/modal.component.ts's, and its tints
// TestTheModalTintsColourTheEdgeAndTheHead's.
{
  const { $, $$, click, until } = looprailTest;
  // check is the testkit's, typed so that it narrows what it asserts.
  const check: (ok: unknown, message: string) => asserts ok = looprailTest.check;

  looprailTest.runCheck(async () => {
    const M = looprail.modal;
    const run = window.testStateRun;
    check(run, 'live-state-run.ts set no run');
    const visible = (e: Element | null): boolean => !!e && e.getClientRects().length > 0;
    const key = (target: Element | Document, k: string, shift = false): void => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true }));
    };
    const settle = (root: Element): void => {
      for (const a of root.getAnimations({ subtree: true })) if (Number.isFinite(Number(a.effect?.getComputedTiming().endTime))) a.finish();
    };
    const active = (): HTMLElement => {
      const a = document.activeElement;
      check(a instanceof HTMLElement, 'focus is on no element');
      return a;
    };
    const answers = (m: LooprailModalPart): HTMLButtonElement[] => $$('[data-answer]', m.foot).filter((e): e is HTMLButtonElement => e instanceof HTMLButtonElement);
    const phone = innerWidth < 900;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);

    await until(() => document.body.dataset.rail === 'on' && document.querySelector('.railhost .rl-item[data-path="plan"]'), 'the Line view');
    window.searchRecords = run.records;
    await send({ type: 'snapshot', run: { state: 'running', loop: 'ship-tickets' }, requests: [], steps: run.steps, states: run.states });

    // Two modals: an ask, the default size, and In and out's bottom sheet,
    // each with a close button, a body taller than its room and answers.
    const make = (name: string, size: string, tint: string): LooprailModalPart => {
      const m = M.make({ el: name, size, tint, label: `${name}-t`, close: '.x' });
      check(m, `${name} was not made`);
      const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string, attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] => {
        const e = document.createElement(tag);
        e.textContent = text;
        for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
        return e;
      };
      m.head.replaceChildren(el('h2', name, { id: `${name}-t` }), el('button', 'Close', { type: 'button', class: 'x' }));
      m.body.replaceChildren(...Array.from({ length: 60 }, (_, i) => el('p', `Line ${i} of ${name}.`)), el('a', 'a link', { href: '#nowhere' }));
      m.foot.innerHTML = '<button type="button" data-answer>Yes</button><button type="button" data-answer>No</button>';
      return m;
    };
    const a = make('demo-a', '', 'ask');
    const b = make('demo-b', 'bottom', 'io');
    const opener = $('#theme-open');
    opener.focus();
    check(a.open(opener) && visible(a.sheet), 'a modal did not open');
    settle(a.ov);
    check(getComputedStyle(document.body).overflowY === 'hidden', 'the page behind still scrolls');
    check(document.activeElement === $('.x', a.sheet), 'focus is not on the close button');
    const r = a.sheet.getBoundingClientRect();
    const foot = a.foot.getBoundingClientRect();
    if (phone) check(Math.abs(r.width - innerWidth) < 2, `on a phone the modal is ${r.width} of ${innerWidth} wide`);
    else check(r.width >= 32 * rem - 1 && r.width <= 52 * rem + 1, `the default modal is ${r.width / rem}rem wide`);
    check(foot.top >= 0 && foot.bottom <= innerHeight + 1, `the foot is out of view: ${foot.top} to ${foot.bottom} of ${innerHeight}`);
    check(a.body.scrollHeight > a.body.clientHeight && getComputedStyle(a.body).overflowY === 'auto', 'the body does not scroll');

    // Tab stays inside.
    const inside = $$('a[href], button:not([disabled])', a.sheet).filter(visible);
    inside[inside.length - 1].focus();
    key(active(), 'Tab');
    check(document.activeElement === inside[0], 'Tab from the last control left the modal');
    key(active(), 'Tab', true);
    check(document.activeElement === inside[inside.length - 1], 'Shift+Tab from the first control left the modal');

    // Esc and the scrim close it and give focus back.
    key(active(), 'Escape');
    check(!a.isOpen() && document.activeElement === opener, 'Esc did not give focus back');
    a.open(opener);
    click(a.scrim);
    check(!a.isOpen() && document.activeElement === opener, 'the scrim did not give focus back');
    // With what opened it gone, focus goes to the fallback.
    const gone = document.createElement('button');
    const fall = M.make({ el: 'demo-c', close: '.x', fallback: () => opener });
    check(fall, 'demo-c was not made');
    document.body.append(gone);
    gone.focus();
    fall.head.innerHTML = '<button type="button" class="x">Close</button>';
    fall.open(gone);
    gone.remove();
    fall.close();
    check(document.activeElement === opener, 'focus did not go to the fallback');

    // On a phone the bottom sheet comes up from the bottom. Busy moves
    // focus to the close button, from an answer or from body.
    b.open(opener);
    settle(b.ov);
    if (phone) {
      const br = b.sheet.getBoundingClientRect();
      check(Math.abs(br.bottom - innerHeight) < 2 && Math.abs(br.width - innerWidth) < 2, 'the bottom sheet does not come up from the bottom');
    }
    answers(b)[0].focus();
    b.busy(true);
    check(document.activeElement === $('.x', b.sheet), 'busy did not move focus to the close button');
    b.busy(false);
    active().blur();
    check(document.activeElement === document.body, 'focus did not leave the sheet');
    b.busy(true);
    check(document.activeElement === $('.x', b.sheet), 'busy with focus on body did not move it to the close button');
    b.busy(false);
    b.close();

    // A dialog that is not the shell's: the brief sheet. Once it closes, the
    // queue opens what waits; with nothing waiting, the free callback runs
    // once.
    const brief = $('.rl-ov');
    const freed: string[] = [];
    const offFreed = M.onFree(() => freed.push(M.openName()));
    const times = (): number => freed.length;
    brief.hidden = false;
    check(visible(brief.querySelector('[aria-modal="true"]')) && M.other() && M.busy() && M.openName() === '', 'the brief sheet does not count as a dialog');
    M.queue.add('after-brief', () => a.open(opener));
    check(!a.isOpen(), 'the queue opened over the brief sheet');
    brief.hidden = true;
    await until(() => a.isOpen(), 'the queued modal once the brief sheet closed');
    check(times() === 0, `the free callback ran though the queue opened a modal: ${times()}`);
    a.close();
    check(times() === 1, `the free callback did not run once the queued modal closed: ${times()}`);
    brief.hidden = false;
    // The shell's observer hears it open in a microtask.
    await null;
    brief.hidden = true;
    await until(() => times() > 1, 'the free callback once the brief sheet closed');
    check(times() === 2 && freed[1] === '', `the free callback ran ${times() - 1} times once the brief sheet closed`);
    offFreed();
  });
}
