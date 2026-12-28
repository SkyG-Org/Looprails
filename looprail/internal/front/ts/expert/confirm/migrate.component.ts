// The component tests of the offer to update the files, live-migrate.ts,
// which TestLiveComponents in render runs in jsdom on the live page of
// ship.toml before any design, as a run of an older spec major sends it.
// The offer draws its modal over an empty Line with each file, its counts,
// the step that runs it, its notes and its diff, which opens and closes;
// Answer later shuts it to a card that opens it again; Update and Cancel
// post their choice, a refusal gives the buttons back, and the same offer
// sent again keeps what the modal says. A run that ends at the offer, with
// no design, says it ended and why, on this page and on one opened after.
// jsdom has no modal dialog, so each case gives <dialog> a showModal and a
// close that set open; the dialog's top layer is Chromium's.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ComponentWindow, live } from '../../dom.ts';

function need<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const e = root.querySelector<T>(selector);
  assert.ok(e, 'no ' + selector);
  return e;
}

function words(e: Element | null): string {
  return e ? (e.textContent ?? '').trim() : '';
}

// Offered is what a case gets: the window, its document, send, which feeds
// the run's events, the answers the page posted, and reply, which answers
// the oldest still waiting.
interface Offered {
  w: ComponentWindow;
  document: Document;
  tick(ms: number): Promise<void>;
  send(message: unknown): Promise<void>;
  posts: unknown[];
  reply(status: number, body: unknown): Promise<void>;
  dialog(): HTMLDialogElement;
  box(): HTMLElement;
  button(words: string): HTMLButtonElement;
  key(k: string): void;
  design: unknown;
}

function offered(run: (o: Offered) => Promise<void>): Promise<void> {
  return live('undesigned', async ({ w, document, tick }) => {
    const proto = w.HTMLDialogElement.prototype;
    Object.defineProperty(proto, 'showModal', {
      value(this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    });
    Object.defineProperty(proto, 'close', {
      value(this: HTMLDialogElement) {
        if (!this.hasAttribute('open')) return;
        this.removeAttribute('open');
        this.dispatchEvent(new w.Event('close'));
      },
    });
    const posts: unknown[] = [];
    const waiting: ((r: unknown) => void)[] = [];
    const base = w.fetch;
    Object.defineProperty(w, 'fetch', {
      value: (url: string, init?: RequestInit) => {
        if (url !== 'reply' || typeof init?.body !== 'string') return base(url, init);
        posts.push(JSON.parse(init.body));
        return new Promise((resolve) => waiting.push(resolve));
      },
    });
    const box = () => need(document, '#requests');
    const dialog = () => need<HTMLDialogElement>(box(), 'dialog.lrm-sheet');
    await run({
      w,
      document,
      tick,
      posts,
      design: Reflect.get(w, 'heldDesign'),
      send: async (message) => {
        w.feed.onmessage({ data: JSON.stringify(message) });
        await tick(40);
      },
      reply: async (status, body) => {
        const answer = waiting.shift();
        assert.ok(answer, 'no answer waits for its reply');
        answer({ ok: status === 200, status, json: async () => body });
        await tick(40);
      },
      box,
      dialog,
      button: (label) => {
        const b = [...box().querySelectorAll<HTMLButtonElement>('button')].find((x) => words(x).replace(/[A-Z]$/, '') === label || words(x) === label);
        assert.ok(b, 'no button ' + label);
        return b;
      },
      key: (k) => {
        dialog().dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      },
    });
  });
}

const files = [
  {
    path: 'ship.toml',
    version: '0.9.0',
    automatic: 14,
    by_hand: 0,
    counts: '14 automatic, 0 by hand',
    diff: '--- ship.toml\n+++ ship.toml\n@@ -1 +1 @@\n-spec_version = "0.9.0"\n+spec_version = "1.0.0"\n',
    tracked: true,
    dirty: true,
    writable: true,
  },
  {
    path: 'review.toml',
    version: '0.9.0',
    step: 'code/review',
    automatic: 6,
    by_hand: 0,
    counts: '6 automatic, 0 by hand',
    diff: '--- review.toml\n+++ review.toml\n@@ -1 +1 @@\n-spec_version = "0.9.0"\n+spec_version = "1.0.0"\n',
    backup: 'review.toml.bak',
    writable: true,
  },
];
const actions = (update: string) => [
  { id: 'update', key: 'u', label: update },
  { id: 'diff', key: 'd', label: 'show the diff' },
  { id: 'cancel', key: 'c', label: 'cancel' },
];
const offer = {
  id: 'migrate',
  kind: 'migrate',
  migrate: {
    file: 'ship.toml',
    from_version: '0.9.0',
    to_version: '1.0.0',
    by_hand: false,
    files,
    warnings: [
      {
        path: 'deploy.toml',
        step: 'ship',
        kind: 'does_not_load',
        version: '0.9.0',
        messages: ['step.bad: kind nope is no kind'],
        line: 'deploy.toml (run by step ship) does not load once updated:',
        listed: ['step.bad: kind nope is no kind'],
      },
    ],
    actions: actions('update the files and start the run'),
  },
};
const place = { fix: 'llm-removed-provider', text: 'Replace an llm row of a removed provider with a harness and a model.', field: 'agents.reviewer.llm[0].provider', line: 12 };
const byHand = {
  id: 'migrate',
  kind: 'migrate',
  migrate: {
    file: 'ship.toml',
    from_version: '0.9.0',
    to_version: '1.0.0',
    by_hand: true,
    files: [{ path: 'ship.toml', version: '0.9.0', automatic: 6, by_hand: 1, counts: '6 automatic, 1 by hand', writable: true, places: [place] }],
    actions: actions('update what is automatic and stop'),
  },
};

test('the offer lists its files over an empty Line, opens its diffs, waits as a card and posts Update', () =>
  offered(async ({ w, document, tick, send, posts, dialog, box, button, key, design }) => {
    const live = w.looprail.live;
    await send({ type: 'snapshot', run: { state: 'starting' }, steps: [], requests: [offer], limits: {} });
    assert.ok(dialog().open, 'the modal of the offer');
    assert.ok(!live.design() && !document.querySelector('.view') && document.body.dataset.rail !== 'on', 'a Line was drawn before the design');
    assert.equal(box().hidden, false);
    assert.equal(dialog().getAttribute('aria-modal'), 'true');
    assert.equal(words(need(dialog(), '#lrm-title')), 'Update ship.toml to spec 1.0.0');
    assert.equal(words(need(dialog(), '#lrm-sub')), 'It loads files as old as spec 0.9.0. 2 files would be updated. Nothing runs until you answer.');
    const shown = [...dialog().querySelectorAll('.lrm-file')];
    assert.deepEqual(
      shown.map((f) => words(need(f, '.lrm-path')) + '=' + words(need(f, '.lrm-counts'))),
      ['ship.toml=14 automatic, 0 by hand', 'review.toml=6 automatic, 0 by hand'],
    );
    assert.equal(words(need(shown[0], '.lrm-by')), 'The looprail the run was started on · spec 0.9.0');
    assert.equal(words(need(shown[1], '.lrm-by')), 'Run by the step code/review · spec 0.9.0');
    assert.ok(words(shown[0]).includes('changes not committed'));
    assert.ok(words(shown[1]).includes('review.toml.bak'));
    const warned = [...dialog().querySelectorAll('.lrm-warning')];
    assert.equal(warned.length, 1);
    assert.equal(warned[0].closest('.lrm-files'), null, 'a warning is listed apart from the files');
    assert.equal(words(need(warned[0], '.lrm-wline')), 'deploy.toml (run by step ship) does not load once updated:');
    assert.equal(words(need(warned[0], '.lrm-wlisted li')), 'step.bad: kind nope is no kind');
    const up = button('Update the files and start the run');
    assert.equal(need(dialog(), '.lrq-acts button'), up, 'Update comes first');
    assert.equal(up.getAttribute('aria-keyshortcuts'), 'u');
    assert.equal(button('Cancel').getAttribute('aria-keyshortcuts'), 'c');
    assert.equal(document.activeElement, up, 'Update has the keys');
    assert.ok(words(need(document, '#runbar')).includes('waits for an answer'));

    // A diff opens and closes by its button, and D opens or closes every one.
    const toggles = () => [...dialog().querySelectorAll<HTMLButtonElement>('[data-lrm="diff"]')];
    const diff = (i: number) => need(document, '#' + toggles()[i].getAttribute('aria-controls'));
    assert.ok(diff(0).hidden && diff(1).hidden);
    toggles()[0].click();
    assert.ok(!diff(0).hidden && diff(1).hidden);
    assert.equal(toggles()[0].getAttribute('aria-expanded'), 'true');
    assert.equal(words(toggles()[0]), 'Hide the diff');
    assert.equal(words(need(diff(0), '.is-add')), '+spec_version = "1.0.0"');
    assert.equal(words(need(diff(0), '.is-del')), '-spec_version = "0.9.0"');
    assert.equal(diff(0).querySelectorAll('.is-file').length, 2);
    assert.equal(diff(0).querySelectorAll('.is-hunk').length, 1);
    toggles()[0].click();
    assert.ok(diff(0).hidden);
    key('d');
    assert.ok(!diff(0).hidden && !diff(1).hidden, 'D opens every diff');
    key('d');
    assert.ok(diff(0).hidden && diff(1).hidden, 'D closes every diff');

    // Answer later shuts the modal to a card, and the card opens it again.
    button('Answer later').click();
    assert.ok(!dialog().open);
    const review = button('Review the update');
    assert.ok(!need(box(), '.lrm-card').hidden);
    assert.equal(document.activeElement, review);
    assert.ok(words(need(box(), '.lrm-card')).includes('The run offers to update ship.toml from spec 0.9.0 to 1.0.0'));
    review.click();
    assert.ok(dialog().open);
    assert.equal(document.activeElement, button('Update the files and start the run'));

    // Update and start posts update true, and the modal waits for the run.
    key('u');
    await tick(1);
    assert.deepEqual(posts, [{ reply: 'answer', id: 'migrate', migrate: { update: true } }]);
    assert.ok(button('Update the files and start the run').disabled && button('Cancel').disabled, 'the modal is busy while the answer is on its way');
    assert.equal(words(need(dialog(), '.lrq-msg')), 'Sending your answer.');
    button('Update the files and start the run').click();
    key('u');
    await tick(1);
    assert.equal(posts.length, 1, 'a busy modal sends no second answer');

    // The offer closes, the design comes, and the page draws the Line.
    await send({ type: 'closed', id: 'migrate' });
    assert.equal(box().querySelector('dialog.lrm-sheet'), null, 'a closed offer left its modal in #requests');
    assert.ok(box().hidden);
    await send({ type: 'design', design });
    assert.equal(document.body.dataset.rail, 'on');
    assert.ok(live.design() && document.querySelector('.view'));
    assert.equal(box().querySelector('.lrm'), null);
  }));

test('a step left by hand is listed with its guide step, a refusal keeps the modal, and the run that ends there says why', () =>
  offered(async ({ document, tick, send, posts, reply, dialog, box, button, key }) => {
    await send({ type: 'snapshot', run: { state: 'starting' }, steps: [], requests: [byHand], limits: {} });
    assert.ok(dialog().open);
    assert.equal(document.querySelector('.view'), null);
    const at = need(dialog(), '.lrm-place');
    assert.ok(words(at).includes('line 12 · agents.reviewer.llm[0].provider') && words(at).includes('Replace an llm row'), words(at));
    assert.equal(words(need(at, '.lrm-guide code')), 'llm-removed-provider');
    assert.equal(words(need(dialog(), '.lrm-h')), 'A place left by hand');
    assert.ok(words(need(dialog(), '.lrm-lead')).startsWith('A step is left by hand. Update writes what is automatic and stops the run'));
    const first = () => need<HTMLButtonElement>(dialog(), '.lrq-acts button');
    assert.ok(words(first()).startsWith('Update what is automatic and stop'));
    assert.equal(document.activeElement, first());
    assert.equal(words(need(dialog(), '.lrm-note')), 'No automatic step changes it.', 'a file with no diff');

    // U presses it; the run refuses, and the modal says why with its
    // buttons back and the keys on the button pressed.
    key('u');
    await tick(1);
    assert.deepEqual(posts, [{ reply: 'answer', id: 'migrate', migrate: { update: true } }]);
    await reply(409, { error: 'ship.toml is not writable' });
    assert.equal(words(need(dialog(), '.lrq-msg')), 'ship.toml is not writable');
    assert.ok(!first().disabled && !button('Cancel').disabled && dialog().open);
    assert.equal(document.activeElement, first());

    // The same offer sent again, as a snapshot after the stream reconnects,
    // keeps the refusal and where the files are scrolled to; so does one
    // whose files changed, which draws the dialog again.
    const main = () => need(dialog(), '.lrm-main');
    main().scrollTop = 30;
    const drawn = main();
    await send({ type: 'snapshot', run: { state: 'starting' }, steps: [], requests: [structuredClone(byHand)], limits: {} });
    assert.equal(main(), drawn, 'the same offer drew the dialog again');
    assert.equal(words(need(dialog(), '.lrq-msg')), 'ship.toml is not writable');
    const changed = structuredClone(byHand);
    Object.assign(changed.migrate.files[0], { backup: 'ship.toml.bak' });
    await send({ type: 'snapshot', run: { state: 'starting' }, steps: [], requests: [changed], limits: {} });
    assert.notEqual(main(), drawn);
    assert.ok(words(dialog()).includes('ship.toml.bak'));
    assert.equal(words(need(dialog(), '.lrq-msg')), 'ship.toml is not writable');
    assert.equal(main().scrollTop, 30, 'the files stay where they were scrolled to');

    // Cancel posts update false.
    button('Cancel').click();
    await tick(1);
    assert.deepEqual(posts[1], { reply: 'answer', id: 'migrate', migrate: { update: false } });
    await reply(200, { ok: true });

    // The run ends at the offer, with no design: the page says it ended,
    // and why, in the words of the one who cancelled.
    await send({ type: 'closed', id: 'migrate' });
    await send({ type: 'run', run: { state: 'done', exit: 2, verdict: 'the run could not start' } });
    assert.ok(document.body.classList.contains('over'));
    assert.equal(box().querySelector('dialog.lrm-sheet[open]'), null);
    assert.ok(words(need(document, '#runbar')).includes('The run failed, exit 2: the run could not start.'));
    assert.equal(document.body.dataset.end, 'failed');
    const end = need(box(), '.lrm-end');
    assert.equal(box().hidden, false);
    assert.equal(end.getAttribute('role'), 'status');
    assert.ok(words(end).includes('you cancelled it, so no file was written'), words(end));
  }));

for (const chose of ['cancel', 'update']) {
  test('a page opened after the run ended at the offer, which it chose to ' + chose + ', says why from the run', () =>
    offered(async ({ document, send, box }) => {
      const migrate = { file: 'ship.toml', by_hand: true, chose, files: [{ path: 'ship.toml', places: [place] }] };
      const run =
        chose === 'update'
          ? { state: 'done', exit: 1, end: 'failed', verdict: 'a step failed', migrate }
          : { state: 'done', exit: 130, end: 'cancelled', verdict: 'a signal or its client stopped it', migrate };
      await send({ type: 'snapshot', run, steps: [], requests: [], limits: {} });
      assert.ok(document.body.classList.contains('over'));
      assert.equal(document.querySelector('.view'), null, 'a Line was drawn with no design');
      assert.equal(box().querySelector('dialog.lrm-sheet[open]'), null, 'the modal of the offer opened after the end');
      assert.equal(box().hidden, false);
      const end = need(box(), '.lrm-end');
      if (chose === 'update') {
        assert.ok(words(end).includes('the automatic steps of ship.toml were written'), words(end));
        const at = need(end, '.lrm-place');
        assert.equal(words(need(at, '.lrm-path')), 'ship.toml');
        assert.ok(words(at).includes('line 12 · agents.reviewer.llm[0].provider') && words(at).includes('Replace an llm row'));
        assert.equal(words(need(at, '.lrm-guide code')), 'llm-removed-provider');
      } else {
        assert.ok(words(end).includes('the run was cancelled, so no file was written'), words(end));
        assert.ok(!/\byou\b/i.test(words(end)), 'the note says you cancelled it: ' + words(end));
        assert.equal(end.querySelector('.lrm-place'), null);
      }
    }));
}
