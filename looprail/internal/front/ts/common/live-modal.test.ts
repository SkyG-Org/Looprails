// Tests of live-modal.ts, the shell of the live page's modals, in a jsdom
// window: the parts make builds, one modal open at a time, the page made
// inert around it, focus in and back, Esc and the scrim, busy, the queue
// and the toast. jsdom lays nothing out, so no element has a client rect:
// a modal's focus goes to its close button, or to what first gives.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadWindow, type Window } from '../load.ts';

function page(): Window {
  return loadWindow('<!doctype html><body><main id="main"><button id="from" type="button">Open</button></main><aside id="side"></aside></body>', 'common/escape', 'common/markup', 'common/dom', 'common/live-modal');
}

// filled is a modal of w with a close button and an answer in its sheet.
function filled(w: Window, opts: Partial<LooprailModalOptions> = {}): LooprailModalPart {
  const m = w.looprail.modal.make({ el: 'test', close: '.x', ...opts })!;
  const x = w.document.createElement('button');
  x.className = 'x';
  const a = w.document.createElement('button');
  a.dataset.answer = 'yes';
  m.head.append(x);
  m.foot.append(a);
  return m;
}

function key(w: Window, k: string): KeyboardEvent {
  return new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
}

test('make makes nothing without an el name', () => {
  const w = page();
  assert.equal(w.looprail.modal.make({ el: '' }), null);
  assert.equal(w.document.querySelector('.lm-ov'), null);
});

test('make builds the overlay, its scrim and a sheet that is a modal dialog, hidden', () => {
  const w = page();
  const m = w.looprail.modal.make({ el: 'out', size: 'wide', tint: 'out', label: 'h', describe: 'd', cls: { sheet: 'mine', body: 'b2' } })!;
  assert.equal(m.name, 'out');
  assert.equal(m.ov.parentElement, w.document.body);
  assert.equal(m.ov.hidden, true);
  assert.equal(m.ov.dataset.el, 'out');
  assert.equal(m.ov.dataset.size, 'wide');
  assert.equal(m.ov.dataset.tint, 'out');
  assert.equal(m.sheet.className, 'lm-sheet mine');
  assert.equal(m.body.className, 'lm-body b2');
  assert.equal(m.head.tagName, 'HEADER');
  assert.equal(m.foot.tagName, 'FOOTER');
  assert.equal(m.sheet.getAttribute('role'), 'dialog');
  assert.equal(m.sheet.getAttribute('aria-modal'), 'true');
  assert.equal(m.sheet.getAttribute('aria-labelledby'), 'h');
  assert.equal(m.sheet.getAttribute('aria-describedby'), 'd');
  assert.equal(
    Array.from(m.ov.children)
      .map((e) => e.className)
      .join(' / '),
    'lm-scrim / lm-sheet mine',
  );
  const plain = w.looprail.modal.make({ el: 'x', size: 'huge', tint: 'blue' })!;
  assert.equal(plain.ov.dataset.size, 'default');
  assert.equal('tint' in plain.ov.dataset, false);
});

test('open shows the modal, makes the rest of the page inert and moves focus in; close undoes it all', () => {
  const w = page();
  const heard: string[] = [];
  const m = filled(w, { onOpen: () => heard.push('open'), onClose: (why) => heard.push('close ' + why) });
  const from = w.document.getElementById('from')!;
  from.focus();
  assert.equal(m.open(from), true);
  assert.equal(m.isOpen(), true);
  assert.equal(m.ov.hidden, false);
  assert.equal(w.looprail.modal.open(), m);
  assert.equal(w.looprail.modal.openName(), 'test');
  assert.equal(w.looprail.modal.busy(), true);
  assert.ok(w.document.body.classList.contains('lm-open'));
  assert.equal(w.document.getElementById('main')!.inert, true);
  assert.equal(w.document.getElementById('side')!.inert, true);
  assert.notEqual(m.ov.inert, true);
  assert.equal(w.document.activeElement, m.sheet.querySelector('.x'));
  m.close();
  assert.equal(m.isOpen(), false);
  assert.equal(m.ov.hidden, true);
  assert.equal(w.looprail.modal.openName(), '');
  assert.ok(!w.document.body.classList.contains('lm-open'));
  assert.equal(w.document.getElementById('main')!.inert, false);
  assert.equal(w.document.activeElement, from);
  assert.deepEqual(heard, ['open', 'close call']);
});

test('one modal opens at a time', () => {
  const w = page();
  const a = filled(w);
  const b = filled(w, { el: 'other' });
  assert.equal(a.open(), true);
  assert.equal(b.open(), false);
  assert.equal(b.ov.hidden, true);
  assert.equal(a.open(), true, 'opening it again only moves focus in');
  a.close();
  assert.equal(b.open(), true);
});

test('an open that throws is undone, with no onClose, and the error is thrown later', async () => {
  const w = page();
  const heard: string[] = [];
  const errors: unknown[] = [];
  const timers = { setTimeout: w.setTimeout };
  Object.assign(w, {
    setTimeout: (fn: () => void) => {
      try {
        fn();
      } catch (e) {
        errors.push(e);
      }
      return 0;
    },
  });
  const m = filled(w, {
    onOpen: () => {
      throw new Error('no draw');
    },
    onClose: () => heard.push('close'),
  });
  assert.equal(m.open(), false);
  assert.equal(m.ov.hidden, true);
  assert.equal(w.looprail.modal.open(), null);
  assert.equal(w.document.getElementById('main')!.inert, false);
  assert.deepEqual(heard, []);
  assert.equal(errors.length, 1);
  Object.assign(w, timers);
});

test('Esc closes the open modal, wherever focus is, and a click on the scrim closes it too', () => {
  const w = page();
  const why: string[] = [];
  const m = filled(w, { onClose: (y) => why.push(y) });
  m.open();
  w.document.body.dispatchEvent(key(w, 'Escape'));
  assert.equal(m.isOpen(), false);
  m.open();
  m.scrim.click();
  assert.equal(m.isOpen(), false);
  assert.deepEqual(why, ['esc', 'scrim']);
});

test('onKey hears a key first, and a key it takes does nothing more', () => {
  const w = page();
  const keys: string[] = [];
  const m = filled(w, {
    onKey: (e) => {
      keys.push(e.key);
      return e.key === 'Escape';
    },
  });
  m.open();
  m.sheet.dispatchEvent(key(w, 'Escape'));
  assert.equal(m.isOpen(), true);
  assert.deepEqual(keys, ['Escape']);
});

test('busy disables the answers and moves focus to the close button; off enables what it disabled', () => {
  const w = page();
  const m = filled(w);
  const answer = m.foot.querySelector<HTMLButtonElement>('[data-answer]')!;
  const off = w.document.createElement('button');
  off.dataset.answer = 'no';
  off.disabled = true;
  m.foot.append(off);
  m.open();
  answer.focus();
  m.busy(true);
  assert.equal(m.sheet.getAttribute('aria-busy'), 'true');
  assert.equal(answer.disabled, true);
  assert.equal(w.document.activeElement, m.sheet.querySelector('.x'));
  m.busy(false);
  assert.equal(m.sheet.hasAttribute('aria-busy'), false);
  assert.equal(answer.disabled, false);
  assert.equal(off.disabled, true, 'what it did not disable stays as it was');
});

test('focus that leaves the open modal comes back in, and first says where', () => {
  const w = page();
  const m = filled(w, { first: () => m.foot.querySelector('[data-answer]') });
  m.open();
  assert.equal(w.document.activeElement, m.foot.querySelector('[data-answer]'));
  w.document.getElementById('from')!.dispatchEvent(new w.FocusEvent('focusin', { bubbles: true }));
  assert.equal(w.document.activeElement, m.foot.querySelector('[data-answer]'));
});

test('close gives focus back to fallback when from is gone, and a quiet close gives it back as focus was inside', () => {
  const w = page();
  const side = w.document.createElement('button');
  w.document.getElementById('side')!.append(side);
  const m = filled(w, { fallback: () => side });
  const from = w.document.createElement('button');
  w.document.body.append(from);
  m.open(from);
  from.remove();
  m.close();
  assert.equal(w.document.activeElement, side);
  const main = w.document.getElementById('from')!;
  m.open(main);
  // Focus that leaves the modal comes back in, so it is inside as it closes.
  side.focus();
  assert.equal(w.document.activeElement, m.sheet.querySelector('.x'));
  m.close(true);
  assert.equal(w.document.activeElement, main);
});

test('the queue opens what waits once the page is free, in arrival order, and onFree hears it', () => {
  const w = page();
  const M = w.looprail.modal;
  const a = filled(w);
  const b = filled(w, { el: 'b' });
  const order: string[] = [];
  const stop = M.onFree(() => order.push('free'));
  a.open();
  M.queue.add('b', () => {
    order.push('b');
    b.open();
  });
  M.queue.add('c', () => order.push('c'));
  assert.equal(M.queue.has('b'), true);
  M.queue.add('b', () => {
    order.push('b again');
    b.open();
  });
  a.close();
  assert.deepEqual(order, ['b again']);
  assert.equal(b.isOpen(), true);
  assert.equal(M.queue.has('c'), true);
  M.queue.remove('c');
  b.close();
  assert.deepEqual(order, ['b again', 'free']);
  stop();
  a.open();
  a.close();
  assert.deepEqual(order, ['b again', 'free']);
});

test('hold settles once its function returns, so one modal gives way to another', () => {
  const w = page();
  const M = w.looprail.modal;
  const a = filled(w);
  const b = filled(w, { el: 'b' });
  const ran: string[] = [];
  a.open();
  M.queue.add('q', () => ran.push('q'));
  M.hold(() => {
    a.close();
    b.open();
  });
  assert.equal(b.isOpen(), true);
  assert.deepEqual(ran, []);
  b.close();
  assert.deepEqual(ran, ['q']);
});

test('toast says its words in one status line', () => {
  const w = page();
  w.looprail.modal.toast('Sent');
  w.looprail.modal.toast('Sent again');
  const t = w.document.querySelectorAll('.lm-toast');
  assert.equal(t.length, 1);
  assert.equal(t[0].getAttribute('role'), 'status');
  assert.equal(t[0].textContent, 'Sent again');
  assert.ok(t[0].classList.contains('is-on'));
});
