// live-modal.ts checks the shell of the live page's modals,
// looprail.modal, on a run of state.toml that live-state-run.ts sets: make
// refuses a modal with no data-el; a modal opens with the page behind
// inert and not scrolling, focus inside, Tab kept in and focus back once
// Esc or the scrim closes it; one modal is open at a time; its size, its
// foot in view and its body that scrolls; busy, with focus on an answer,
// on body or with no close button; the toast; the queue, in arrival order,
// once a modal of the shell or a dialog that is not the shell's closes;
// the free callback, once such a dialog closes, never in the middle of an
// open, and unsubscribed; an onOpen that throws, which leaves nothing
// open; and, while a modal of the shell is open, the trail's keys and Esc
// on a trace of the state stand down and a failure that arrives does not
// open over it. Real focus, inert, sizes and themes need a page laid out,
// so TestLiveModal runs it in Chromium.
(() => {
  document.addEventListener('DOMContentLoaded', async () => {
    const M = looprail.modal;
    const S = looprail.state;
    const P = looprail.panel;
    const run: TestStateRun = window.testStateRun;
    // need is the element selector finds under root, which the check needs.
    const need = (selector: string, root?: ParentNode | null): HTMLElement => {
      const e = $(selector, root);
      check(e, 'no ' + selector);
      return e;
    };
    const visible = (e: Element | null) => !!e && e.getClientRects().length > 0;
    const key = (target: EventTarget | null, k: string, shift?: boolean) => {
      check(target, 'nothing to press ' + k + ' on');
      target.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: !!shift, bubbles: true, cancelable: true }));
    };
    const settle = (root: Element) => {
      for (const a of root.getAnimations({ subtree: true })) {
        if (Number.isFinite(Number(a.effect?.getComputedTiming().endTime))) a.finish();
      }
    };
    const stop = (path: string) => $(`.railhost .rl-item[data-path="${path}"]`);
    const chip = (path: string, kind: string, label: string) =>
      $$(':scope > .rl-row .lsl-chips .lst-chip', stop(path)).find((b) => b.dataset.kind === kind && b.textContent === label);
    const buttons = (selector: string, root: ParentNode) => $$(selector, root).filter((e): e is HTMLButtonElement => e instanceof HTMLButtonElement);
    const answers = (root: ParentNode) => buttons('[data-answer]', root);
    const blur = () => {
      const e = document.activeElement;
      if (e instanceof HTMLElement) e.blur();
    };
    const phone = innerWidth < 900;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);

    await until(() => document.body.dataset.rail === 'on' && stop('plan'), 'the Line view');
    window.searchRecords = run.records;
    await send({ type: 'snapshot', run: { state: 'running', loop: 'ship-tickets' }, requests: [], steps: run.steps, states: run.states });

    // make refuses a modal with no data-el, and makes nothing.
    const before = $$('.lm-ov').length;
    const refused = (opts: unknown) => M.make(opts as LooprailModalOptions) === null;
    check(refused({}) && refused({ el: '' }) && refused(undefined), 'make made a modal with no data-el');
    check($$('.lm-ov').length === before, 'a refused make left an overlay');
    const failure = need('.lm-ov[data-el="failure"]');
    check(failure.matches('.lrq-ov') && failure.dataset.size === 'wide' && failure.dataset.tint === 'fail', 'the failure modal is not a wide, red modal of the shell');

    // Two modals: an ask, the default size, and In and out's bottom sheet.
    const closed: string[] = [];
    const made = (opts: LooprailModalOptions): LooprailModalPart => {
      const m = M.make(opts);
      check(m, opts.el + ' was not made');
      return m;
    };
    const make = (name: string, size: string, tint: string, more?: Partial<LooprailModalOptions>) => {
      const m = made({ el: name, size, tint, label: name + '-t', close: '.x', onClose: (why) => closed.push(name + ':' + why), ...more });
      check(
        m.ov.dataset.el === name &&
          m.sheet.getAttribute('role') === 'dialog' &&
          m.sheet.getAttribute('aria-modal') === 'true' &&
          m.sheet.getAttribute('aria-labelledby') === name + '-t',
        name + ' is not a modal dialog',
      );
      m.head.innerHTML = '<h2 id="' + name + '-t">' + name + '</h2><button type="button" class="x">Close</button>';
      m.body.innerHTML = Array.from({ length: 60 }, (_, i) => '<p>Line ' + i + ' of ' + name + '.</p>').join('') + '<a href="#nowhere">a link</a>';
      m.foot.innerHTML = '<button type="button" data-answer>Yes</button><button type="button" data-answer>No</button>';
      return m;
    };
    const a = make('demo-a', '', 'ask', { cls: { sheet: 'demo-sheet' } });
    const b = make('demo-b', 'bottom', 'io');
    check(a.ov.dataset.size === 'default' && b.ov.dataset.size === 'bottom' && a.sheet.classList.contains('demo-sheet'), 'the sizes or the extra class names are wrong');
    const opener = need('#theme-open');
    opener.focus();
    check(a.open(opener) && a.isOpen() && M.open() === a && M.openName() === 'demo-a' && visible(a.sheet), 'a modal did not open');
    settle(a.ov);
    const behind = [...document.body.children].filter(
      (e): e is HTMLElement => e instanceof HTMLElement && !e.classList.contains('lm-ov') && !e.classList.contains('lm-toast'),
    );
    check(
      behind.length > 0 && behind.every((e) => e.inert),
      'the page behind is not inert: ' +
        behind
          .filter((e) => !e.inert)
          .map((e) => e.className)
          .join(),
    );
    check(document.body.classList.contains('lm-open') && getComputedStyle(document.body).overflowY === 'hidden', 'the page behind still scrolls');
    check(document.activeElement === $('.x', a.sheet), 'focus is not on the close button');
    const r = a.sheet.getBoundingClientRect();
    const foot = a.foot.getBoundingClientRect();
    if (phone) check(Math.abs(r.width - innerWidth) < 2, 'on a phone the modal is ' + r.width + ' of ' + innerWidth + ' wide');
    else check(r.width >= 32 * rem - 1 && r.width <= 52 * rem + 1, 'the default modal is ' + r.width / rem + 'rem wide');
    check(foot.top >= 0 && foot.bottom <= innerHeight + 1, 'the foot is out of view: ' + foot.top + ' to ' + foot.bottom + ' of ' + innerHeight);
    check(a.body.scrollHeight > a.body.clientHeight && getComputedStyle(a.body).overflowY === 'auto', 'the body does not scroll');
    // The tint colours the top edge and the head, in both themes.
    const theme = document.documentElement.dataset.theme;
    const edges: string[] = [];
    for (const t of ['light', 'dark']) {
      document.documentElement.dataset.theme = t;
      settle(document.documentElement);
      const s = getComputedStyle(a.sheet);
      check(getComputedStyle(a.head).backgroundColor !== s.backgroundColor, 'the head has no tint in ' + t);
      edges.push(s.borderTopColor);
    }
    check(edges[0] !== edges[1], 'the edge is ' + edges[0] + ' in both themes');
    if (theme) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;

    // Tab stays inside.
    const inside = $$('a[href], button:not([disabled])', a.sheet).filter(visible);
    inside[inside.length - 1].focus();
    key(document.activeElement, 'Tab');
    check(document.activeElement === inside[0], 'Tab from the last control left the modal');
    key(document.activeElement, 'Tab', true);
    check(document.activeElement === inside[inside.length - 1], 'Shift+Tab from the first control left the modal');

    // One modal at a time.
    check(!b.open(opener) && b.ov.hidden && M.openName() === 'demo-a', 'a second modal opened over the first');

    // Esc closes it and gives focus back; the scrim closes it too.
    key(document.activeElement, 'Escape');
    check(!a.isOpen() && a.ov.hidden && M.open() === null && M.openName() === '' && closed.join() === 'demo-a:esc', 'Esc did not close the modal: ' + closed);
    check(
      document.activeElement === opener && behind.every((e) => !e.inert) && !document.body.classList.contains('lm-open'),
      'focus did not come back, or the page stayed inert',
    );
    a.open(opener);
    click(a.scrim);
    check(!a.isOpen() && closed.join() === 'demo-a:esc,demo-a:scrim' && document.activeElement === opener, 'the scrim did not close the modal');
    // With what opened it gone, focus goes to the fallback.
    const gone = document.createElement('button');
    const fall = made({ el: 'demo-c', close: '.x', fallback: () => opener });
    document.body.append(gone);
    gone.focus();
    fall.head.innerHTML = '<button type="button" class="x">Close</button>';
    fall.open(gone);
    gone.remove();
    fall.close();
    check(document.activeElement === opener, 'focus did not go to the fallback');
    // Esc reaches the modal with focus on body.
    a.open(opener);
    blur();
    key(document.body, 'Escape');
    check(!a.isOpen(), 'Esc with focus on body did not close the modal');

    // Busy moves focus to the close button, then disables the answers; Esc
    // still closes it, and closing gives them back.
    b.open(opener);
    settle(b.ov);
    if (phone) {
      const br = b.sheet.getBoundingClientRect();
      check(Math.abs(br.bottom - innerHeight) < 2 && Math.abs(br.width - innerWidth) < 2, 'the bottom sheet does not come up from the bottom');
    }
    need('[data-answer]', b.foot).focus();
    b.busy(true);
    check(
      document.activeElement === $('.x', b.sheet) && answers(b.foot).every((e) => e.disabled) && b.sheet.getAttribute('aria-busy') === 'true',
      'busy did not move focus to the close button and disable the answers',
    );
    b.busy(false);
    check(answers(b.foot).every((e) => !e.disabled) && !b.sheet.hasAttribute('aria-busy'), 'busy off did not give the answers back');
    // With focus outside the sheet, on body, busy moves it to the close
    // button too.
    blur();
    check(document.activeElement === document.body, 'focus did not leave the sheet');
    b.busy(true);
    check(document.activeElement === $('.x', b.sheet) && answers(b.foot).every((e) => e.disabled), 'busy with focus on body did not move it to the close button');
    b.busy(false);
    b.busy(true);
    key(document.activeElement, 'Escape');
    check(!b.isOpen() && answers(b.foot).every((e) => !e.disabled), 'Esc did not close a busy modal, or left its answers disabled');
    // A modal made without close goes busy without throwing, and still
    // disables its answers.
    const bare = made({ el: 'demo-bare' });
    bare.foot.innerHTML = '<button type="button" data-answer>Yes</button><button type="button" data-answer>No</button>';
    bare.open(opener);
    need('[data-answer]', bare.foot).focus();
    bare.busy(true);
    check(answers(bare.foot).every((e) => e.disabled) && bare.sheet.getAttribute('aria-busy') === 'true', 'busy on a modal without close did not disable its answers');
    bare.busy(false);
    check(answers(bare.foot).every((e) => !e.disabled), 'busy off on a modal without close did not give the answers back');
    bare.close();

    // The toast, one for the page.
    M.toast('First.');
    M.toast('Sent: Yes.');
    const toast = need('.lm-toast');
    check(
      $$('.lm-toast').length === 1 && toast.textContent === 'Sent: Yes.' && toast.getAttribute('role') === 'status' && toast.classList.contains('is-on'),
      'the toast is wrong',
    );

    // The queue opens what waits, in arrival order, once the shell is free.
    const order: string[] = [];
    a.open(opener);
    M.queue.add('first', () => {
      order.push('first');
      b.open(opener);
    });
    M.queue.add('second', () => {
      order.push('second');
      b.open(opener);
    });
    M.queue.add('gone', () => {
      order.push('gone');
    });
    M.queue.remove('gone');
    check(
      M.queue.has('first') && M.queue.has('second') && !M.queue.has('gone') && order.length === 0 && M.openName() === 'demo-a',
      'the queue opened something while a modal is open',
    );
    a.close();
    check(M.openName() === 'demo-b' && order.join() === 'first' && !M.queue.has('first'), 'closing a modal did not open the first queued: ' + order);
    b.close();
    check(M.openName() === 'demo-b' && order.join() === 'first,second', 'the queue did not open the second: ' + order);
    b.close();
    check(M.openName() === '' && order.join() === 'first,second', 'the queue ran what was taken out: ' + order);

    // A dialog that is not the shell's: the brief sheet. Once it closes, the
    // queue opens what waits; with nothing waiting, the free callback runs
    // once.
    const brief = need('.rl-ov');
    const freed: string[] = [];
    const offFreed = M.onFree(() => freed.push(M.openName()));
    // frees is how often the free callback ran, read afresh each time.
    const frees = () => freed.length;
    brief.hidden = false;
    check(visible($('[aria-modal="true"]', brief)) && M.other() && M.busy() && M.openName() === '', 'the brief sheet does not count as a dialog');
    M.queue.add('after-brief', () => a.open(opener));
    check(!a.isOpen(), 'the queue opened over the brief sheet');
    brief.hidden = true;
    await until(() => a.isOpen(), 'the queued modal once the brief sheet closed');
    check(frees() === 0, 'the free callback ran though the queue opened a modal: ' + frees());
    a.close();
    check(frees() === 1, 'the free callback did not run once the queued modal closed: ' + frees());
    brief.hidden = false;
    // The shell's observer hears it open in a microtask.
    await null;
    brief.hidden = true;
    await until(() => frees() > 1, 'the free callback once the brief sheet closed');
    check(frees() === 2 && freed[1] === '', 'the free callback ran ' + (frees() - 1) + ' times once the brief sheet closed');
    offFreed();

    // The free callback runs once an open or a close finished, never in its
    // middle, even when an onOpen closes the modal; and it unsubscribes.
    const opening = { now: false };
    const heard: string[] = [];
    const off = M.onFree(() => heard.push(opening.now ? 'in an open' : 'free'));
    const shut: LooprailModalPart = made({
      el: 'demo-shut',
      onOpen: () => {
        opening.now = true;
        shut.close();
        opening.now = false;
      },
    });
    shut.open(opener);
    check(heard.join() === 'free' && !shut.isOpen(), 'the free callback heard ' + heard);
    a.open(opener);
    check(heard.join() === 'free', 'the free callback ran while a modal is open');
    a.close();
    check(heard.join() === 'free,free', 'the free callback did not run once the modal closed: ' + heard);
    off();
    a.open(opener);
    a.close();
    check(heard.join() === 'free,free', 'the free callback ran once unsubscribed');

    // An onOpen that throws, with the modal open or after it closed it,
    // leaves nothing open: open answers false, onClose hears nothing it did
    // not call, the page is free and focus back, another modal opens, and
    // the error is thrown once open returned. What open puts off is kept,
    // and run here, so the page hears no uncaught error.
    const thrown: string[] = [];
    const deferred: (() => void)[] = [];
    const timeout = window.setTimeout;
    const boomClosed: string[] = [];
    const how = { closeFirst: false };
    const boom: LooprailModalPart = made({
      el: 'demo-boom',
      close: '.x',
      onClose: (why) => boomClosed.push(why),
      onOpen: () => {
        if (how.closeFirst) boom.close();
        throw Error('demo-throw');
      },
    });
    const opens = (from: Element) => {
      window.setTimeout = ((fn: () => void) => {
        deferred.push(fn);
        return 0;
      }) as unknown as typeof window.setTimeout;
      try {
        return boom.open(from);
      } finally {
        window.setTimeout = timeout;
      }
    };
    boom.head.innerHTML = '<button type="button" class="x">Close</button>';
    for (const [state, closes] of [
      ['open', ''],
      ['closed', 'call'],
    ]) {
      how.closeFirst = state === 'closed';
      opener.focus();
      check(opens(opener) === false, 'open answered true when onOpen threw with the modal ' + state);
      check(
        M.open() === null && !boom.isOpen() && boom.ov.hidden && behind.every((e) => !e.inert) && !document.body.classList.contains('lm-open'),
        'an onOpen that threw with the modal ' + state + ' left it open, or the page inert',
      );
      check(
        boomClosed.join() === closes && document.activeElement === opener,
        'an onOpen that threw with the modal ' + state + ' called onClose ' + boomClosed + ', or left focus off the opener',
      );
      check(a.open(opener) && M.openName() === 'demo-a', 'no modal opened after an onOpen threw with the modal ' + state);
      a.close();
    }
    for (const fn of deferred.splice(0)) {
      try {
        fn();
      } catch (e) {
        thrown.push(e instanceof Error ? e.message : String(e));
      }
    }
    check(thrown.join() === 'demo-throw,demo-throw', 'open did not throw the errors of onOpen later: ' + thrown);

    // With a modal of the shell open, the trail's keys stand down.
    // The trail takes its keys once it drew its search box.
    await until(() => $('.lp .tk-q'), "the trail's search box");
    const folded = P.collapsed();
    key(document, 't');
    check(P.collapsed() !== folded, 't did not fold or open the panel');
    key(document, 't');
    check(P.collapsed() === folded, 't did not fold or open the panel again');
    a.open(opener);
    key(document, 't');
    check(P.collapsed() === folded, 't acted while a modal is open');
    a.close();

    // With a modal of the shell open, Esc leaves a trace of the state.
    await until(() => chip('ticket', 'back', 'errors'), 'the chip of errors on ticket');
    click(chip('ticket', 'back', 'errors'));
    await until(() => S.tracing(), 'the trace of errors');
    a.open(opener);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    check(S.tracing() && a.isOpen(), 'Esc ended the trace while a modal is open');
    key(document.activeElement, 'Escape');
    check(S.tracing() && !a.isOpen(), 'Esc in the modal ended the trace');
    S.trace(null, '');

    // A failure that arrives does not open over a modal of the shell, and the
    // failure modal is refused while it is open.
    a.open(opener);
    await send({
      type: 'request',
      request: { id: 'f1', kind: 'question', step: 'plan', path: 'plan', ask: 'Step plan failed.', choices: ['retry', 'skip'], failure: { error: 'exit 1' } },
    });
    check(failure.hidden && a.isOpen() && $('.lrq-row[data-lrq-open="f1"]'), 'a failure opened over a modal of the shell');
    check(!looprail.failure.open('f1', opener) && failure.hidden && looprail.failure.openId() === null, 'the failure modal opened over a modal of the shell');
    a.close();
    check(looprail.failure.open('f1', opener) && !failure.hidden && M.openName() === 'failure', 'the failure modal did not open once the shell was free');
    key(document.activeElement, 'Escape');
    check(failure.hidden && M.openName() === '', 'Esc did not close the failure modal');
    await send({ type: 'closed', id: 'f1' });
    pass();
  });
})();
