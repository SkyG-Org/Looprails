// The component tests of the run's title on the live page, which
// TestLiveComponents runs in jsdom on ship.toml: the title row shows the
// looprail's name until the operator sets a title; the tab's text takes
// the title in place of the name, keeps it through the step's details,
// Setup and Ask Operator, puts the count of open failures before it, and
// brings the name back once the title goes away; and, while the server
// offers it, a click on the title or on the pencil beside it opens a
// one-line field: Enter posts the title, Escape cancels, and a refusal
// shows beside the field. What the field decides, the same title that
// posts nothing, the empty title, a title sent twice, a stale reply and
// the field that closes once the title is no longer offered, is
// live-retitle-model.test.ts's, with no page. That the title is the larger
// text, with the name under it, is render/testdata/checks/live-opwork.ts's,
// in Chromium.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Case, live } from '../../dom.ts';

// Title is what a case gets: the window, the titles the page posted, the
// refusal the server answers with while it is set, and helpers.
interface Title extends Case {
  send(message: unknown): Promise<void>;
  titles: string[];
  refuse(error: string): void;
  $(selector: string): HTMLElement;
  maybe(selector: string): HTMLElement | null;
  shown(e: Element | null): boolean;
  go(hash: string, mode: string): Promise<void>;
}

function title(run: (c: Title) => unknown): Promise<void> {
  return live('ship', async (c) => {
    const { w, document, tick } = c;
    const titles: string[] = [];
    let refused = '';
    const base = w.fetch;
    w.fetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const body = String(input) === 'reply' ? (JSON.parse(String(init?.body)) as { reply?: string; title?: string }) : null;
      if (!body || body.reply !== 'title') return base(input, init);
      titles.push(body.title ?? '');
      const status = refused ? 409 : 200;
      const reply = refused ? { error: refused } : { ok: true };
      return Promise.resolve({ ok: status === 200, status, json: async () => reply } as unknown as Response);
    }) as typeof fetch;
    const maybe = (s: string): HTMLElement | null => document.querySelector<HTMLElement>(s);
    const $ = (s: string): HTMLElement => {
      const e = maybe(s);
      assert.ok(e, 'no ' + s);
      return e;
    };
    await run({
      ...c,
      titles,
      $,
      maybe,
      refuse: (error) => {
        refused = error;
      },
      send: async (message) => {
        w.feed.onmessage({ data: JSON.stringify(message) });
        await tick(40);
      },
      shown: (e) => !!e && !e.closest('[hidden]'),
      go: async (hash, mode) => {
        w.location.hash = hash;
        for (let i = 0; i < 20 && document.body.dataset.mode !== mode; i++) await tick(20);
        assert.equal(document.body.dataset.mode, mode, 'the ' + mode + ' view of ' + hash);
        await tick(40);
      },
    });
  });
}

test("the title row and the tab show the run's title, else the looprail's name, through each view and open failures", () =>
  title(async ({ document, send, $, shown, go }) => {
    const name = $('.top .lrname');
    await send({ type: 'snapshot', run: { state: 'running', loop: 'ship' }, steps: [], requests: [] });
    const shownTitle = () => $('.vtitle .runtitle');
    assert.ok(shown(shownTitle()));
    assert.equal(shownTitle().textContent, 'ship');
    assert.ok(shownTitle().classList.contains('untitled'));
    assert.ok(!$('.vtitle').classList.contains('titled'));
    assert.ok(shown(name));
    assert.equal(name.textContent, 'ship');
    assert.equal(document.title, 'ship - looprail');

    const t = 'Fix flaky trail test';
    await send({ type: 'run', run: { state: 'running', loop: 'ship', title: t } });
    assert.equal(shownTitle().textContent, t);
    assert.ok(!shownTitle().classList.contains('untitled'));
    assert.ok($('.vtitle').classList.contains('titled'));
    assert.ok(shown(name) && name.textContent === 'ship', 'the name is gone under the title');
    assert.equal(document.title, t + ' - looprail');

    await send({ type: 'run', run: { state: 'running', loop: 'ship', title: 'Issue #123: named agents' } });
    assert.equal(shownTitle().textContent, 'Issue #123: named agents');
    const tab = 'Issue #123: named agents - looprail';
    assert.equal(document.title, tab);

    // Each view keeps the title, with its own text before it.
    const view = async (hash: string, mode: string, want: string) => {
      await go(hash, mode);
      assert.equal(document.title, want, 'the tab of ' + hash);
    };
    await view('#step-code', 'detail', 'code - ' + tab);
    await view('#overview~setup', 'setup', 'Setup - ' + tab);
    await view('#overview~operator', 'operator', 'Ask Operator - ' + tab);
    await view('#overview~line', 'line', tab);

    // Open failures count before the title, through a navigation, and the
    // count goes once they are answered.
    await send({
      type: 'request',
      request: { id: 'f1', kind: 'question', step: 'review', path: 'review', ask: 'Step review failed. Continue, or stop?', choices: ['retry', 'skip', 'stop'], failure: { error: 'exit 1: the tests failed' } },
    });
    assert.equal(document.title, '(1) failed · ' + tab);
    await view('#step-code', 'detail', '(1) failed · code - ' + tab);
    await view('#overview~line', 'line', '(1) failed · ' + tab);
    await send({ type: 'closed', id: 'f1' });
    assert.equal(document.title, tab);

    // A title that goes away brings back the looprail's name.
    await send({ type: 'run', run: { state: 'running', loop: 'ship' } });
    assert.equal(document.title, 'ship - looprail');
    assert.equal(shownTitle().textContent, 'ship');
    await view('#step-code', 'detail', 'code - ship - looprail');
    await view('#overview~line', 'line', 'ship - looprail');
  }));

test('while the server offers it, the title or its pencil opens a field that posts the title, cancels on Escape and shows a refusal', () =>
  title(async ({ w, document, tick, send, titles, refuse, $, maybe, shown }) => {
    await send({ type: 'snapshot', run: { state: 'running', loop: 'ship' }, steps: [], requests: [] });
    const pen = () => $('.vtitle .retitle') as HTMLButtonElement;
    const field = () => $('.vtitle .titlefield') as HTMLInputElement;
    const note = () => $('.vtitle .titlenote');
    const runtitle = () => $('.vtitle .runtitle');
    const click = async (e: HTMLElement) => {
      e.click();
      await tick(20);
    };
    const key = async (e: HTMLElement, k: string) => {
      e.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      await tick(20);
    };
    const submit = async () => {
      field().form?.requestSubmit();
      await tick(40);
    };

    // The page sets the title only while the server offers it.
    assert.ok(!shown(maybe('.vtitle .retitle')), 'the pencil shows while the server offers no title');
    assert.equal(runtitle().getAttribute('role'), null);
    await click(runtitle());
    assert.ok(!shown(maybe('.vtitle .titlefield')), 'the field opened while the server offers no title');

    await send({ type: 'run', run: { state: 'running', loop: 'ship', retitle: true } });
    assert.ok(shown(pen()));
    assert.equal(pen().closest('.titlewrap'), runtitle().closest('.titlewrap'), 'the pencil is not beside the title');
    assert.equal(pen().getAttribute('aria-label'), "Set the run's title");
    assert.ok(maybe('.vtitle .retitle svg.retitleic'), 'the pencil has no icon');
    assert.equal(pen().textContent, '', 'the pencil writes words beside the name');
    assert.equal(runtitle().textContent, 'ship');
    assert.equal(runtitle().getAttribute('role'), 'button');
    assert.equal(runtitle().tabIndex, 0);
    assert.equal(runtitle().title, "Change the run's title");
    assert.ok(runtitle().classList.contains('editable'));
    await click(pen());
    assert.ok(shown(field()));
    assert.equal(field().value, '');
    assert.equal(document.activeElement, field(), 'the field does not take the focus');
    assert.equal(field().maxLength, 80);
    assert.equal(field().getAttribute('aria-label'), "The run's title");
    assert.ok(!shown(pen()), 'the pencil shows while the field is open');
    assert.ok(!shown(runtitle()), 'the title shows while the field is open');
    await key(field(), 'Escape');
    assert.ok(!shown(field()), 'Escape did not close the field');
    assert.ok(shown(pen()));
    assert.deepEqual(titles, []);

    // Enter posts the title, trimmed, and the field closes once it is taken.
    await click(pen());
    field().value = '  Ship the title  ';
    await submit();
    assert.deepEqual(titles, ['Ship the title']);
    assert.ok(!shown(field()), 'the field stays open once the title was taken');
    await send({ type: 'run', run: { state: 'running', loop: 'ship', title: 'Ship the title', retitle: true } });
    assert.equal(runtitle().textContent, 'Ship the title');
    assert.ok(shown(runtitle()) && shown(pen()));

    // A click on the title opens the field with it; the server's refusal
    // reaches the field, which shows what looprail.retitleModel makes of
    // it. That a refusal keeps the field open, with its reason, is
    // live-retitle-model.test.ts's.
    refuse('the run takes no title now');
    await click(runtitle());
    assert.ok(shown(field()));
    assert.equal(field().value, 'Ship the title');
    assert.ok(!shown(runtitle()));
    await key(field(), 'Escape');
    // Enter on the title opens the field too.
    await key(runtitle(), 'Enter');
    assert.ok(shown(field()));
    field().value = 'Another title';
    await submit();
    assert.deepEqual(titles, ['Ship the title', 'Another title']);
    const held = w.looprail.retitle.held();
    assert.equal(held.sending, null, 'the reply did not reach the field');
    const v = w.looprail.retitleModel.view(held, true, false, true);
    assert.equal(shown(field()), v.open, 'the field does not show as its state says');
    assert.equal(shown(note()), !v.note.hidden, 'the note does not show as its state says');
    assert.equal(note().textContent, v.note.text);
  }));
