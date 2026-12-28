// The component tests of the shell of the live page's modals,
// looprail.modal of common/live-modal.ts, which TestLiveComponents in
// render runs in jsdom on a run of state.toml that
// render/testdata/checks/live-state-run.ts sets: make refuses a modal with
// no data-el, and makes the failure modal a wide, red one; a modal opens
// with the page behind inert and closes on Esc, wherever focus is, and on
// the scrim; one modal is open at a time; busy, with or without a close
// button; the toast; the queue, in arrival order; the free callback, never
// in the middle of an open, and unsubscribed; an onOpen that throws, which
// leaves nothing open; and, while a modal of the shell is open, the
// trail's keys and Esc on a trace of the state stand down and a failure
// that arrives does not open over it. Focus, the Tab trap, sizes,
// scrolling and a dialog that is not the shell's, which jsdom cannot lay
// out, stay in testdata/checks/live-modal.ts, and the tints in
// TestTheModalTintsColourTheEdgeAndTheHead.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ComponentWindow, live } from '../../dom.ts';

// StateWindow is the window of the state fixture, with the run
// live-state-run.ts put on it and the records the prelude's search reads.
type StateWindow = ComponentWindow & {
  testStateRun: { steps: unknown[]; states: unknown[]; records: unknown[] };
  searchRecords: unknown[];
};

test('the shell of the modals on the live page', () =>
  live('state', async ({ w: cw, document, tick }) => {
    const w = cw as StateWindow;
    const M = w.looprail.modal;
    const $ = (selector: string, root: ParentNode = document) => {
      const e = root.querySelector<HTMLElement>(selector);
      assert.ok(e, 'no ' + selector);
      return e;
    };
    const $$ = (selector: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(selector)];
    const key = (target: EventTarget, k: string) => target.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const send = async (message: unknown) => {
      w.feed.onmessage({ data: JSON.stringify(message) });
      await tick(40);
    };
    const answers = (m: LooprailModalPart) => $$('[data-answer]', m.foot) as HTMLButtonElement[];

    assert.equal(document.body.dataset.rail, 'on');
    w.searchRecords = w.testStateRun.records;
    await send({ type: 'snapshot', run: { state: 'running', loop: 'ship-tickets' }, requests: [], steps: w.testStateRun.steps, states: w.testStateRun.states });

    // make refuses a modal with no data-el, and makes nothing.
    const before = $$('.lm-ov').length;
    const make = M.make as (opts: unknown) => LooprailModalPart | null;
    assert.equal(make({}), null);
    assert.equal(make({ el: '' }), null);
    assert.equal(make(undefined), null);
    assert.equal($$('.lm-ov').length, before);
    const failure = $('.lm-ov[data-el="failure"]');
    assert.ok(failure.matches('.lrq-ov'));
    assert.equal(failure.dataset.size, 'wide');
    assert.equal(failure.dataset.tint, 'fail');

    // Two modals: an ask, the default size, and In and out's bottom sheet.
    const closed: string[] = [];
    const demo = (name: string, size: string, tint: string, more: Partial<LooprailModalOptions> = {}) => {
      const m = M.make({ el: name, size, tint, label: name + '-t', close: '.x', onClose: (why) => closed.push(name + ':' + why), ...more });
      assert.ok(m);
      assert.equal(m.ov.dataset.el, name);
      assert.equal(m.sheet.getAttribute('role'), 'dialog');
      assert.equal(m.sheet.getAttribute('aria-modal'), 'true');
      assert.equal(m.sheet.getAttribute('aria-labelledby'), name + '-t');
      const { el } = w.looprail.dom;
      m.head.replaceChildren(el('h2', { id: name + '-t' }, name), el('button', { type: 'button', className: 'x' }, 'Close'));
      m.body.replaceChildren(el('p', null, 'Line of ' + name + '.'));
      m.foot.innerHTML = '<button type="button" data-answer>Yes</button><button type="button" data-answer>No</button>';
      return m;
    };
    const a = demo('demo-a', '', 'ask', { cls: { sheet: 'demo-sheet' } });
    const b = demo('demo-b', 'bottom', 'io');
    assert.equal(a.ov.dataset.size, 'default');
    assert.equal(b.ov.dataset.size, 'bottom');
    assert.ok(a.sheet.classList.contains('demo-sheet'));

    // A modal opens with the page behind it inert.
    const opener = $('#theme-open');
    opener.focus();
    assert.ok(a.open(opener));
    assert.ok(a.isOpen() && !a.ov.hidden);
    assert.equal(M.open(), a);
    assert.equal(M.openName(), 'demo-a');
    const behind = [...document.body.children].filter((e) => !e.classList.contains('lm-ov') && !e.classList.contains('lm-toast')) as HTMLElement[];
    assert.ok(behind.length > 0);
    assert.deepEqual(
      behind.filter((e) => !e.inert).map((e) => e.className),
      [],
    );
    assert.ok(document.body.classList.contains('lm-open'));

    // One modal at a time.
    assert.equal(b.open(opener), false);
    assert.ok(b.ov.hidden);
    assert.equal(M.openName(), 'demo-a');

    // Esc closes it, and the page behind is free again; the scrim closes
    // it too.
    key(document.activeElement ?? document.body, 'Escape');
    assert.ok(!a.isOpen() && a.ov.hidden);
    assert.equal(M.open(), null);
    assert.equal(M.openName(), '');
    assert.deepEqual(closed, ['demo-a:esc']);
    assert.ok(behind.every((e) => !e.inert));
    assert.ok(!document.body.classList.contains('lm-open'));
    a.open(opener);
    a.scrim.click();
    assert.ok(!a.isOpen());
    assert.deepEqual(closed, ['demo-a:esc', 'demo-a:scrim']);
    // Esc reaches the modal with focus on body.
    a.open(opener);
    (document.activeElement as HTMLElement).blur();
    key(document.body, 'Escape');
    assert.ok(!a.isOpen(), 'Esc with focus on body did not close the modal');

    // Busy disables the answers; Esc still closes it, and closing gives
    // them back.
    b.open(opener);
    answers(b)[0].focus();
    b.busy(true);
    assert.ok(answers(b).every((e) => e.disabled));
    assert.equal(b.sheet.getAttribute('aria-busy'), 'true');
    b.busy(false);
    assert.ok(answers(b).every((e) => !e.disabled));
    assert.ok(!b.sheet.hasAttribute('aria-busy'));
    (document.activeElement as HTMLElement).blur();
    b.busy(true);
    assert.ok(answers(b).every((e) => e.disabled));
    b.busy(false);
    b.busy(true);
    key(document.activeElement ?? document.body, 'Escape');
    assert.ok(!b.isOpen());
    assert.ok(answers(b).every((e) => !e.disabled));
    // A modal made without close goes busy without throwing, and still
    // disables its answers.
    const bare = M.make({ el: 'demo-bare' });
    assert.ok(bare);
    bare.foot.innerHTML = '<button type="button" data-answer>Yes</button><button type="button" data-answer>No</button>';
    bare.open(opener);
    answers(bare)[0].focus();
    bare.busy(true);
    assert.ok(answers(bare).every((e) => e.disabled));
    assert.equal(bare.sheet.getAttribute('aria-busy'), 'true');
    bare.busy(false);
    assert.ok(answers(bare).every((e) => !e.disabled));
    bare.close();

    // The toast, one for the page.
    M.toast('First.');
    M.toast('Sent: Yes.');
    assert.equal($$('.lm-toast').length, 1);
    assert.equal($('.lm-toast').textContent, 'Sent: Yes.');
    assert.equal($('.lm-toast').getAttribute('role'), 'status');
    assert.ok($('.lm-toast').classList.contains('is-on'));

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
    assert.ok(M.queue.has('first') && M.queue.has('second') && !M.queue.has('gone'));
    assert.deepEqual(order, []);
    assert.equal(M.openName(), 'demo-a');
    a.close();
    assert.equal(M.openName(), 'demo-b');
    assert.deepEqual(order, ['first']);
    assert.ok(!M.queue.has('first'));
    b.close();
    assert.equal(M.openName(), 'demo-b');
    assert.deepEqual(order, ['first', 'second']);
    b.close();
    assert.equal(M.openName(), '');
    assert.deepEqual(order, ['first', 'second']);

    // The free callback runs once an open or a close finished, never in
    // its middle, even when an onOpen closes the modal; and it
    // unsubscribes.
    let opening = false;
    const heard: string[] = [];
    const off = M.onFree(() => heard.push(opening ? 'in an open' : 'free'));
    const shut: LooprailModalPart | null = M.make({
      el: 'demo-shut',
      onOpen: () => {
        opening = true;
        shut?.close();
        opening = false;
      },
    });
    assert.ok(shut);
    shut.open(opener);
    assert.deepEqual(heard, ['free']);
    assert.ok(!shut.isOpen());
    a.open(opener);
    assert.deepEqual(heard, ['free']);
    a.close();
    assert.deepEqual(heard, ['free', 'free']);
    off();
    a.open(opener);
    a.close();
    assert.deepEqual(heard, ['free', 'free']);

    // An onOpen that throws, with the modal open or after it closed it,
    // leaves nothing open: open answers false, onClose hears nothing it did
    // not call, the page is free and focus back, another modal opens, and
    // the error is thrown once open returned. What open puts off is kept,
    // and run here, so the page hears no uncaught error.
    const deferred: (() => void)[] = [];
    const boomClosed: string[] = [];
    let closeFirst = false;
    const boom: LooprailModalPart | null = M.make({
      el: 'demo-boom',
      close: '.x',
      onClose: (why) => boomClosed.push(why),
      onOpen: () => {
        if (closeFirst) boom?.close();
        throw Error('demo-throw');
      },
    });
    assert.ok(boom);
    boom.head.innerHTML = '<button type="button" class="x">Close</button>';
    const timeout = w.setTimeout;
    for (const [how, closes] of [
      ['open', []],
      ['closed', ['call']],
    ] as const) {
      closeFirst = how === 'closed';
      opener.focus();
      w.setTimeout = ((fn: () => void) => {
        deferred.push(fn);
        return 0;
      }) as typeof w.setTimeout;
      let opened: boolean;
      try {
        opened = boom.open(opener);
      } finally {
        w.setTimeout = timeout;
      }
      assert.equal(opened, false, 'open answered true when onOpen threw with the modal ' + how);
      assert.equal(M.open(), null);
      assert.ok(!boom.isOpen() && boom.ov.hidden);
      assert.ok(behind.every((e) => !e.inert));
      assert.ok(!document.body.classList.contains('lm-open'));
      assert.deepEqual(boomClosed, closes);
      assert.equal(document.activeElement, opener);
      assert.ok(a.open(opener));
      assert.equal(M.openName(), 'demo-a');
      a.close();
    }
    const thrown: string[] = [];
    for (const fn of deferred.splice(0)) {
      try {
        fn();
      } catch (e) {
        thrown.push(e instanceof Error ? e.message : String(e));
      }
    }
    assert.deepEqual(thrown, ['demo-throw', 'demo-throw']);

    // With a modal of the shell open, the trail's keys stand down.
    // The trail takes its keys once it drew its search box.
    $('.lp .tk-q');
    const P = w.looprail.panel;
    const folded = P.collapsed();
    key(document, 't');
    assert.notEqual(P.collapsed(), folded, 't did not fold or open the panel');
    key(document, 't');
    assert.equal(P.collapsed(), folded, 't did not fold or open the panel again');
    a.open(opener);
    key(document, 't');
    assert.equal(P.collapsed(), folded, 't acted while a modal is open');
    a.close();

    // With a modal of the shell open, Esc leaves a trace of the state.
    const S = w.looprail.state;
    const errors = $$(':scope > .rl-row .lsl-chips .lst-chip', $('.railhost .rl-item[data-path="ticket"]')).find(
      (c) => c.dataset.kind === 'back' && c.textContent === 'errors',
    );
    assert.ok(errors, 'no chip of errors on ticket');
    errors.click();
    await tick(40);
    assert.ok(S.tracing(), 'the chip started no trace');
    a.open(opener);
    key(w, 'Escape');
    assert.ok(S.tracing() && a.isOpen(), 'Esc ended the trace while a modal is open');
    key(document.activeElement ?? document.body, 'Escape');
    assert.ok(S.tracing() && !a.isOpen(), 'Esc in the modal ended the trace');
    S.trace(null, '');

    // A failure that arrives does not open over a modal of the shell, and
    // the failure modal is refused while it is open.
    a.open(opener);
    await send({ type: 'request', request: { id: 'f1', kind: 'question', step: 'plan', path: 'plan', ask: 'Step plan failed.', choices: ['retry', 'skip'], failure: { error: 'exit 1' } } });
    assert.ok(failure.hidden && a.isOpen(), 'a failure opened over a modal of the shell');
    $('.lrq-row[data-lrq-open="f1"]');
    assert.equal(w.looprail.failure.open('f1', opener), false);
    assert.ok(failure.hidden);
    assert.equal(w.looprail.failure.openId(), null);
    a.close();
    assert.ok(w.looprail.failure.open('f1', opener));
    assert.ok(!failure.hidden);
    assert.equal(M.openName(), 'failure');
    key(document.activeElement ?? document.body, 'Escape');
    assert.ok(failure.hidden);
    assert.equal(M.openName(), '');
    await send({ type: 'closed', id: 'f1' });
  }));
