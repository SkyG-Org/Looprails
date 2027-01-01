// The Simple page's component tests, which TestSimpleComponents in
// web/simple runs in jsdom against the pages it draws: the parts a change
// swaps in, the header's chips and the estimate's tip, the Expert page's
// modals the page carries, which answer and post as on the Expert page,
// and Release… of a wait on until.signal. What the page decides with no
// page under it, which part a change draws anew, holds or keeps, when a
// held header is drawn, the tip's state, what Follow live holds and where
// the focus goes after a pin, is model.test.ts's: these hold what only a
// page shows, the nodes each part keeps or loses, what is copied and
// announced, and the state the page's sheet reads, each page booted once.
// Layout, real focus and native modals stay in web/simple's Chromium
// checks.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ComponentWindow, fixtures, page } from '../dom.ts';

// Update is a change of the page's view stream, as simple.Update sends it.
interface Update {
  parts: Record<string, string>;
  title: string;
  icon: string;
  end: string;
  needs: number;
  asking?: string;
}

const html = fixtures.page as string;
const same = fixtures.same as Update;
const chips = fixtures.chips as string;
const heads = fixtures.heads as string[];
const time = fixtures.time as string;
const modals = fixtures.modals as string;
const signal = fixtures.signal as string;

// find is the element of root that selector matches, which the case
// needs.
function find<T extends Element = HTMLElement>(selector: string, root: ParentNode): T {
  const e = root.querySelector<T>(selector);
  assert.ok(e, 'no ' + selector);
  return e;
}

// clipboard gives the window a clipboard that keeps what it copies.
function clipboard(w: ComponentWindow): string[] {
  const copied: string[] = [];
  Object.defineProperty(w.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText(text: string): Promise<void> {
        copied.push(text);
        return Promise.resolve();
      },
    },
  });
  return copied;
}

// The page follows its view stream: a first change that draws each part
// as the server drew it keeps every node, and a change of one part, with
// the title, swaps in that part alone.
test('an identical update preserves every part, and a partial one replaces only now and the title', () =>
  page(html, async ({ w, document, tick }) => {
    assert.equal(w.viewFeed.url, 'view');
    const parts = [...document.querySelectorAll<HTMLElement>('[data-part]')];
    assert.ok(parts.length >= 8);
    const children = parts.map((p) => p.firstElementChild);
    const swapped: string[] = [];
    const watch = new w.MutationObserver((ms) => {
      for (const m of ms) swapped.push((m.target as HTMLElement).dataset.part ?? '');
    });
    for (const p of parts) watch.observe(p, { childList: true });
    const send = async (data: Update) => {
      w.viewFeed.onmessage({ data: JSON.stringify(data) });
      await tick(50);
    };
    await send(same);
    assert.deepEqual(swapped, [], 'the first change swapped a part');
    parts.forEach((p, i) => {
      assert.equal(p.firstElementChild, children[i]);
    });
    await send({ ...same, title: 'Needs you · demo', parts: { now: '<p>swapped in</p>' } });
    assert.deepEqual(swapped, ['now']);
    const i = parts.findIndex((p) => p.dataset.part === 'now');
    assert.notEqual(parts[i].firstElementChild, children[i]);
    assert.equal(parts[i].textContent, 'swapped in');
    parts.forEach((p, j) => {
      if (j !== i) assert.equal(p.firstElementChild, children[j], p.dataset.part + ' lost its nodes to a change of now');
    });
    assert.equal(document.title, 'Needs you · demo');
    watch.disconnect();
  }));

// The header copies a chip's path and announces it, and holds a change
// of itself until the chip's "copied" ends. The same page's estimate then
// keeps its tip through redraws, as estimate below says.
test('copy, announce and defer header replacement through feedback, and keep the estimate\'s tip through redraws', () =>
  page(chips, async ({ w, document, tick }) => {
    const copied = clipboard(w);
    const chip = () => find('.pathchip[data-chip="run"]', document);
    const tip = () => find('.chiptip', document);
    const said = () => find('.chipsaid', document).textContent;
    const title = () => find('.runtitle', document).textContent;
    const send = (head: string) =>
      w.viewFeed.onmessage({ data: JSON.stringify({ parts: { head }, title: 'demo', icon: '', end: '', needs: 0 }) });
    const before = chip();
    assert.ok(before instanceof w.HTMLButtonElement);
    assert.equal(before.type, 'button');
    assert.match(before.getAttribute('aria-label') ?? '', /^run: copy the absolute path of the run folder/);
    before.focus();
    assert.equal(tip().hidden, false);
    assert.equal(tip().textContent, '.looprail/runs/x-0123456789ab');
    before.click();
    await tick(50);
    assert.deepEqual(copied, ['/home/a/proj/.looprail/runs/x-0123456789ab'], 'the chip copied another path');
    assert.ok(before.classList.contains('copied'));
    assert.equal(before.textContent, 'copied');
    assert.equal(said(), 'Copied the absolute path of the run folder.');
    await tick(1200);
    assert.equal(before.textContent, 'run');
    assert.equal(said(), '');
    before.blur();
    assert.ok(tip().hidden);
    before.dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true }));
    assert.equal(tip().hidden, false);
    assert.equal(tip().textContent, '.looprail/runs/x-0123456789ab');
    send(heads[0]);
    await tick(50);
    assert.notEqual(chip(), before);
    assert.equal(title(), 'Second');
    assert.equal(tip().hidden, false);
    assert.equal(tip().textContent, '.looprail/runs/x-0123456789ab');
    chip().dispatchEvent(new w.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    assert.ok(tip().hidden);
    const flashed = chip();
    flashed.click();
    await tick(50);
    assert.equal(flashed.textContent, 'copied');
    send(heads[1]);
    await tick(50);
    assert.equal(chip(), flashed, 'the header was drawn while the chip flashed');
    assert.equal(chip().textContent, 'copied');
    assert.equal(title(), 'Second');
    assert.equal(said(), 'Copied the absolute path of the run folder.');
    await tick(1200);
    assert.equal(title(), 'Third', 'the header was not drawn once the flash ended');
    assert.notEqual(chip(), flashed);
    assert.equal(chip().textContent, 'run');
    assert.equal(said(), '');
    await estimate(w, document, tick);
  }));

// estimate holds the estimate's tip of the page in w, as page.css shows
// it: while the estimate has the keyboard's focus, until Escape hushes
// it, which holds as the part is drawn anew, with the estimate's node
// drawn anew; once a click or a tap opens it, as the part is drawn anew,
// until a click outside closes it; drawn with no tip, it forgets it was
// open. jsdom lays nothing out, so this holds the state the sheet reads:
// aria-expanded and the wrap's data-hush. model.test.ts holds every
// action's outcome.
async function estimate(w: ComponentWindow, document: Document, tick: (ms: number) => Promise<void>): Promise<void> {
  const eta = () => document.querySelector<HTMLElement>('.time1 [data-eta-tip]');
  const shownEta = (): HTMLElement => {
    const e = eta();
    assert.ok(e, 'no estimate with a tip');
    return e;
  };
  const tip = () => find('#' + (shownEta().getAttribute('aria-describedby') ?? ''), document);
  const hushed = () => find('.time1 .etawrap', document).dataset.hush !== undefined;
  const open = () => shownEta().getAttribute('aria-expanded') === 'true';
  const send = async (part: string) => {
    w.viewFeed.onmessage({ data: JSON.stringify({ parts: { time: part }, title: 'demo', icon: '', end: '', needs: 0 }) });
    await tick(20);
  };
  assert.match(tip().textContent ?? '', /Repeat of code/);
  assert.ok(!open() && !hushed());
  const before = shownEta();
  before.focus();
  before.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await tick(20);
  assert.ok(hushed() && !open(), 'Escape hushes the tip the focus shows');
  await send(time.replace('Excludes', 'Omits'));
  assert.match(tip().textContent ?? '', /Omits/);
  assert.notEqual(shownEta(), before, 'the time part was not drawn anew');
  assert.ok(hushed(), 'the hush holds as the part is drawn anew');
  shownEta().focus();
  shownEta().blur();
  assert.ok(!hushed(), 'the hush ends once the focus leaves the estimate');
  shownEta().click();
  await tick(20);
  assert.ok(open(), 'a click opens the tip');
  await send('<section class="time1" aria-label="Time"><p class="eta1">Can’t tell yet</p></section>');
  assert.equal(eta(), null);
  await send(time.replace('Excludes', 'Omits'));
  assert.ok(!open(), 'a tip drawn away and back opens by itself');
  shownEta().click();
  await tick(20);
  assert.ok(open(), 'a click opens the tip again');
  await send(time.replace('Excludes', 'Leaves out'));
  assert.match(tip().textContent ?? '', /Leaves out/);
  assert.ok(open(), 'the tip stays open as the part is drawn anew');
  find('.clockrow', document).click();
  await tick(20);
  assert.ok(!open(), 'a click outside closes the tip');
}

// Post is a reply the page posted to reply.
type Post = Record<string, unknown>;

// Served is what served gives a case: the window, a query of the
// document, the buttons by their words, the posts, and send, which hands
// the Expert scripts one of the run's events.
interface Served {
  w: ComponentWindow;
  $<T extends Element = HTMLElement>(selector: string, root?: ParentNode): T;
  maybe(selector: string, root?: ParentNode): HTMLElement | null;
  $$(selector: string, root?: ParentNode): HTMLElement[];
  button(words: string, root?: ParentNode): HTMLButtonElement | undefined;
  posts: Post[];
  send(message: unknown): Promise<void>;
  tick(ms: number): Promise<void>;
}

// served runs a page whose Expert scripts render's live-prelude.ts feeds,
// answering each post to reply, kept in posts, with what replies says, ok
// by default.
function served(markup: string, run: (s: Served) => Promise<void>, replies: (body: Post) => unknown = () => ({ ok: true })) {
  return page(markup, async ({ w, document, tick }) => {
    // jsdom has no modal dialog, which the value viewer opens.
    w.HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    w.HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new w.Event('close'));
    };
    const posts: Post[] = [];
    const fetch = w.fetch;
    w.fetch = ((url: string, init?: RequestInit) => {
      if (url !== 'reply') return fetch(url, init);
      const body = JSON.parse(String(init?.body)) as Post;
      posts.push(body);
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(replies(body)) });
    }) as typeof w.fetch;
    const send = async (message: unknown) => {
      w.feed.onmessage({ data: JSON.stringify(message) });
      await tick(40);
    };
    const $$ = (s: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(s)];
    await run({
      w,
      $: <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => find<T>(s, root),
      maybe: (s, root = document) => root.querySelector<HTMLElement>(s),
      $$,
      button: (words, root = document) =>
        [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === words),
      posts,
      send,
      tick,
    });
  });
}

// press clicks the button of words in root, which the case needs.
function press(s: Served, words: string, root?: ParentNode): void {
  const b = s.button(words, root);
  assert.ok(b, 'no button ' + words);
  b.click();
}

const snapshot = {
  type: 'snapshot',
  run: { state: 'running', loop: 'demo', controls: true },
  steps: [
    { name: 'build', path: 'build', kind: 'shell', status: 'failed', started: '2026-11-12T01:00:00Z', finished: '2026-11-12T01:00:42Z' },
    { name: 'ask', path: 'ask', kind: 'agent', status: 'running', started: '2026-11-12T01:00:00Z' },
  ],
  requests: [],
  limits: {},
};

test("the Expert page's controls and requests answer the run on the Simple page", () =>
  served(modals, async (s) => {
    const { w, $, maybe, $$, button, posts, send, tick } = s;
    assert.equal(maybe('form[data-reply-form], dialog[data-op-sheet], dialog[data-stop-dialog], dialog[data-value-dialog]'), null);
    assert.ok($('#requests').hidden);

    // The run's controls are the Expert page's, in the status bar, and
    // Stop… asks in the Stop modal.
    await send(snapshot);
    $('header.top .nowbox .runcontrols .runkill').click();
    await tick(20);
    const controls = $('.lm-ov[data-el="controls"]');
    assert.ok(!controls.hidden);
    press(s, 'Stop the run', controls);
    await tick(40);
    assert.deepEqual(posts.splice(0), [{ reply: 'control', action: 'kill' }]);

    // A question opens by itself in the request modal, and leaves a row;
    // its proposal's value is a chip that opens the viewer.
    await send({ type: 'request', request: { id: 'q1', kind: 'question', source: 'agent', question_kind: 'text', step: 'ask', path: 'ask', ask: 'Which way?',
      proposal: { value: { plan: 'the long way round, through every town on the coast and back again by the hills', steps: [1, 2, 3] }, text: 'it is safer' } } });
    const rov = () => $('.lrc-ov');
    const rsheet = () => $('.lrc-sheet');
    assert.ok(!rov().hidden);
    assert.ok(maybe('#requests .lrq-qrow[data-lrq-req="q1"]'));
    $('.jv-chip', rsheet()).click();
    await tick(20);
    const viewer = $('dialog.jv-dlg[open]');
    assert.ok((viewer.textContent ?? '').includes('through every town'));
    assert.equal(w.looprail.modal.openName(), 'requests');
    assert.ok(!w.looprail.modal.queue.has('jv'));
    $('.jv-close', viewer).click();
    await tick(20);
    assert.equal(maybe('dialog.jv-dlg[open]'), null);
    assert.ok(!rov().hidden, 'closing the viewer closed the request modal');
    press(s, 'Use this answer', rsheet());
    await tick(40);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].id, 'q1');
    posts.length = 0;
    await send({ type: 'closed', id: 'q1' });
    assert.ok(rov().hidden);

    // A failure opens by itself, and from the Steps panel's row again.
    await send({ type: 'request', request: { id: 'f1', kind: 'question', step: 'build', path: 'build', ask: 'Step build failed.', choices: ['retry', 'skip', 'stop'], failure: { error: 'exit 1' } } });
    const fov = () => $('.lm-ov[data-el="failure"]');
    assert.ok(!fov().hidden);
    w.looprail.modal.open()?.close();
    await tick(40);
    assert.ok(fov().hidden);
    $('#steps .lv-answer').click();
    await tick(20);
    assert.ok(!fov().hidden, "the Steps panel's row opened no failure modal");
    const more = $('header.top [data-inputs-all-open]');
    assert.ok(!more.closest('[inert]'));
    more.click();
    await tick(20);
    const inputs = $('dialog.jv-dlg[open]');
    assert.equal($$('dt', inputs).length, 5);
    assert.ok((inputs.textContent ?? '').includes('••••') && !(inputs.textContent ?? '').includes('hunter2'));
    assert.equal(w.looprail.modal.openName(), 'failure');
    $('.jv-close', inputs).click();
    await tick(20);
    assert.ok(!fov().hidden, 'closing the inputs modal closed the failure modal');
    w.looprail.modal.open()?.close();
    await send({ type: 'closed', id: 'f1' });

    // A form's list is the Expert page's grid, with its JSON editor: a wrong
    // type is flagged on its cell and holds the answer back.
    await send({ type: 'request', request: { id: 'q2', kind: 'question', source: 'agent', question_kind: 'form', step: 'ask', path: 'ask', ask: 'Which ports?',
      form: [{ name: 'ports', type: 'array', items: { type: 'integer' } }] } });
    assert.ok(!rov().hidden && maybe('.lrg', rsheet()));
    const cell = () => $<HTMLInputElement>('.lrg-in', rsheet());
    cell().value = 'x';
    cell().dispatchEvent(new w.Event('input', { bubbles: true }));
    press(s, 'Send the answer', rsheet());
    await tick(20);
    assert.equal(posts.length, 0, "a wrong type sent");
    assert.equal(cell().getAttribute('aria-invalid'), 'true');
    press(s, 'Edit as JSON', rsheet());
    await tick(20);
    const area = $<HTMLTextAreaElement>('.lje-area', rsheet());
    assert.equal($('.lje-badge', rsheet()).textContent, 'Valid JSON');
    assert.equal(area.value, '[\n  "x"\n]');
    area.value = '[80, 443]';
    area.dispatchEvent(new w.Event('input', { bubbles: true }));
    press(s, 'Send the answer', rsheet());
    await tick(40);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].id, 'q2');
    assert.deepEqual(posts[0].values, { ports: [80, 443] });
    posts.length = 0;
    await send({ type: 'closed', id: 'q2' });
    assert.ok(rov().hidden);

    // A human step's typed question is the Expert page's too: its options
    // under their groups' legends, the selected ones picked, which Send
    // takes, and no Let the agent decide or Add files.
    const many = (group: string, ids: string[]) => ids.map((id) => ({ id, group, description: 'what ' + id + ' means' }));
    await send({ type: 'request', request: { id: 'q3', kind: 'question', question_kind: 'multi_choice', step: 'build', path: 'build', ask: 'Which ship?', default: ['b'],
      options: many('Now', ['a', 'c']).concat(many('Later', ['b', 'j'])) } });
    assert.ok(!rov().hidden && maybe('.lra-choices', rsheet()));
    const labels = $$('.lra-glabel', rsheet());
    assert.deepEqual(labels.map((l) => l.textContent), ['Now', 'Later']);
    assert.ok(labels.every((g) => g.tagName === 'LEGEND' && g.parentElement?.matches('fieldset.lra-group')));
    assert.deepEqual(($$('.lra-choices input:checked', rsheet()) as HTMLInputElement[]).map((b) => b.value), ['b']);
    assert.equal(button('Let the agent decide', rsheet()), undefined);
    assert.equal(maybe('input[type="file"]', rsheet()), null);
    press(s, 'Send the answer', rsheet());
    await tick(40);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].id, 'q3');
    assert.deepEqual(posts[0].values, ['b']);
    posts.length = 0;
    await send({ type: 'closed', id: 'q3' });

    // A sign-in to agent harnesses opens by itself in the request modal and
    // answers as on the Expert page: a method, the terminal's lines with a
    // password field that sending clears, and Skip it.
    const harness = (h: Record<string, unknown>) => ({ type: 'request', request: { id: 'a1', kind: 'authorize', authorize: { id: 'a1', file: 'demo.toml', redirect: '', servers: [], intake: 'http://127.0.0.1:33419/intake', harnesses: [
      { name: 'pi', command: ['pi', '--acp'], agents: ['coder'], skippable: true,
        methods: [{ id: 'browser', name: 'Browser', type: 'agent' }, { id: 'login', name: 'Log in', type: 'terminal', args: ['login'] }], ...h }] } } });
    const secret = () => maybe('input.lrq-secret', rsheet()) as HTMLInputElement | null;
    const sent = (want: unknown) => {
      assert.equal(posts.length, 1);
      assert.equal(posts[0].id, 'a1');
      assert.deepEqual(posts.splice(0)[0].authorize, want);
    };
    await send(harness({ state: 'choose' }));
    assert.ok(!rov().hidden && button('Log in', rsheet()) && button('Browser', rsheet()) && button('Skip it', rsheet()));
    assert.equal(secret(), null);
    assert.ok(maybe('#requests .lrq-qrow[data-lrq-req="a1"]'));
    press(s, 'Log in', rsheet());
    await tick(40);
    sent({ action: 'method', method: 'login' });
    await send(harness({ state: 'open', method: 'login', terminal: ['Welcome to pi', 'Code:'] }));
    assert.equal($('.lrq-signin-term', rsheet()).textContent, 'Welcome to pi\nCode:');
    const field = secret();
    assert.ok(field);
    assert.equal(field.type, 'password');
    field.value = '42';
    field.dispatchEvent(new w.Event('input', { bubbles: true }));
    press(s, 'Send', rsheet());
    assert.equal(secret()?.value, '');
    await tick(40);
    sent({ action: 'input', text: '42' });
    press(s, 'Skip it', rsheet());
    await tick(40);
    sent({ action: 'skip' });
    await send({ type: 'closed', id: 'a1' });
    assert.ok(rov().hidden);

    // The run ends with outputs: the Outputs modal opens by itself.
    await send({ type: 'run', run: { state: 'done', loop: 'demo', exit: 0, verdict: 'every step passed', outputs: { report: 'done' } } });
    assert.ok(!$('.lm-ov[data-el="run-outputs"]').hidden);
    assert.ok(maybe('#runbar .runouts-open'));
  }));

test("Release… on the Steps panel asks in the Expert page's modal and posts the signal", () =>
  served(
    signal,
    async ({ $, $$, maybe, posts, send, tick }) => {
      await send({ type: 'snapshot', run: { state: 'running', loop: 'demo' }, steps: [], requests: [], limits: {} });
      const release = $('#steps button.lv-release[data-signal="go"]');
      assert.ok(maybe('#steps button.lv-fail[data-signal="go"]'));
      release.click();
      await tick(20);
      const ov = $('.lm-ov[data-el="signal"]');
      assert.ok(!ov.hidden);
      const confirm = $$('.lm-foot .btn', ov).find((b) => b.textContent === 'Release the step');
      assert.ok(confirm, 'no Release the step');
      confirm.click();
      await tick(40);
      assert.deepEqual(posts, [{ reply: 'signal', signal: 'go', fail: false, message: '' }]);
      assert.equal($('.signalsaid', ov).textContent, 'step go took the release');
    },
    (body) => (body.reply === 'signal' ? { outcome: 'taken', said: 'step go took the release' } : { ok: true }),
  ));
