// The component tests of the requests a run makes, live-requests.ts and
// live-failure.ts, which TestLiveComponents in render runs in jsdom on the
// live page of ship.toml: #requests holds rows only, and each request opens
// by itself in a modal, once, in arrival order, with the keys where it
// lands; a refused answer shows again after a close and a reopen; each
// kind posts its body; a sign-in shows one server or harness at a time; a
// failure shows in the bar and its modal, with its evidence, its keys and
// its boxes; answering one request moves on to the next, whatever its kind,
// and one closed before the reply moves on at once; looprail-answer never
// replaces the modal open; and a request marked elsewhere shows read-only.
// The modals' layout, their contrast in both themes, the focus trap and the
// page made inert behind them stay in testdata/checks/requests.ts, in
// Chromium.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Ship, ship } from '../../dom.ts';

function need<T extends Element = HTMLElement>(root: ParentNode | null, selector: string): T {
  assert.ok(root, 'nothing to find ' + selector + ' in');
  const e = root.querySelector<T>(selector);
  assert.ok(e, 'no ' + selector);
  return e;
}

function words(e: Element | null | undefined): string {
  return e ? (e.textContent ?? '').trim() : '';
}

// Page is what a case of this file reads of the page, beside what ship
// gives.
interface Page extends Ship {
  rov(): HTMLElement;
  rsheet(): HTMLElement;
  rtitle(): string;
  rmsg(): string;
  rbox(): HTMLTextAreaElement | null;
  qrow(id: string): HTMLElement | null;
  ids(): string;
  rowsOnly(): boolean;
  named(root: ParentNode | null, label: string): HTMLButtonElement;
  key(target: EventTarget | null, k: string, mods?: KeyboardEventInit): void;
  type(input: HTMLInputElement | HTMLTextAreaElement, text: string): void;
  answered(want: object, status?: number, body?: unknown): Promise<void>;
  posted(want: object): Promise<void>;
}

function page(run: (p: Page) => Promise<void>): Promise<void> {
  return ship(async (s) => {
    const { w, $, posts, answer, tick } = s;
    const rov = () => need(w.document, '.lrc-ov');
    const rsheet = () => need(w.document, '.lrc-sheet');
    const named = (root: ParentNode | null, label: string) => {
      const b = [...(root ?? w.document).querySelectorAll<HTMLButtonElement>('button')].find((x) => words(x) === label);
      assert.ok(b, 'no button ' + label);
      return b;
    };
    const p: Page = {
      ...s,
      rov,
      rsheet,
      rtitle: () => words($('#lrc-title')),
      rmsg: () => words($('.lrc-foot .lrq-msg')),
      rbox: () => rsheet().querySelector('textarea'),
      qrow: (id) => need(w.document, '#requests').querySelector<HTMLElement>('.lrq-qrow[data-lrq-req="' + id + '"]'),
      ids: () => [...w.document.querySelectorAll<HTMLElement>('#requests .lrq-qrow')].map((r) => r.dataset.lrqReq).join(),
      rowsOnly: () =>
        !w.document.querySelector('#requests :is(article, form, textarea, input, select, .lrq-acts, .lrq-msg)') &&
        [...w.document.querySelectorAll('#requests button')].every((b) => b.matches('.lrq-row')),
      named,
      key: (target, k, mods = {}) => {
        assert.ok(target, 'no target for ' + k);
        target.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods }));
      },
      type: (input, text) => {
        input.value = text;
        input.dispatchEvent(new w.Event('input', { bubbles: true }));
      },
      // posted says the last post was want, as the server reads it.
      posted: async (want) => {
        await tick(1);
        assert.deepEqual(posts[posts.length - 1], { reply: 'answer', ...want });
      },
      // answered is posted, then the server's reply to it.
      answered: async (want, status = 200, body: unknown = { ok: true }) => {
        await p.posted(want);
        await answer(status, body);
      },
    };
    await run(p);
  });
}

const steps = [
  { name: 'code', path: 'code', kind: 'agent', status: 'passed' },
  { name: 'review', path: 'review', kind: 'agent', status: 'failed', started: '2026-11-12T01:00:00Z', finished: '2026-11-12T01:00:42Z' },
];
const snapshot = { type: 'snapshot', run: { state: 'running', loop: 'ship' }, steps, requests: [], limits: {} };
const question = (id: string, extra: object = {}) => ({ type: 'request', request: { id, kind: 'question', step: 'review', path: 'review', ask: 'Ship it?', ...extra } });
const output = Array.from({ length: 40 }, (_, i) => (i === 37 ? '--- FAIL: TestLogin (0.01s)' : 'ok  pkg/' + i)).join('\n') + '\n';
const failure = (id: string, extra: object = {}) => ({
  type: 'request',
  request: {
    id,
    kind: 'question',
    step: 'review',
    path: 'review',
    ask: 'Step review failed: an old wording. Continue, or stop?',
    choices: ['retry', 'skip', 'stop', 'feedback', 'ask'],
    failure: { error: 'exit 1: the tests failed', summary: 'The change broke two tests.', output, log: '/tmp/runs/ship-1/logs/review.log' },
    ...extra,
  },
});

// MARKDOWN is agent text with each block the page renders, and shows says
// box shows it as elements: a table, a nested list, a hard break,
// strikethrough, fenced code and a link that opens in a new tab, with the
// raw HTML as text, the image as its alt text and the javascript: link as
// its text.
const MARKDOWN =
  '**Found** two bugs.\n\n| file | bug |\n|---|---|\n| a.go | nil |\n\n- one\n  - nested\n\nfirst\nsecond ~~old~~\n\n```\nx := 1\n```\n\n' +
  '<b>raw</b> ![chart](http://example.invalid/c.png) [bad](javascript:alert(1)) [doc](https://example.com/doc)';
function markdownShows(box: Element | null, what: string): void {
  assert.ok(box, what + ' is not there');
  for (const sel of ['strong', 'table th', 'td', 'ul ul li', 'br', 's', 'pre code']) assert.ok(box.querySelector(sel), what + ' lacks ' + sel);
  assert.equal(box.querySelector('b, img, script'), null, what + ' holds raw HTML');
  assert.ok((box.textContent ?? '').includes('<b>raw</b> chart [bad](javascript:alert(1))'), what + ' says ' + box.textContent);
  assert.ok(box.closest('.md'), what + ' is not in the Markdown box');
  const links = [...box.querySelectorAll('a')];
  assert.equal(links.length, 1);
  assert.equal(links[0].getAttribute('href'), 'https://example.com/doc');
  assert.equal(links[0].target, '_blank');
  assert.equal(links[0].rel, 'noopener noreferrer');
}

test('a question opens by itself with the keys in its box, keeps a refusal and what was typed, and Ctrl+Enter sends it', () =>
  page(async ({ w, $, send, posts, tick, rov, rsheet, rtitle, rmsg, rbox, qrow, rowsOnly, named, key, type, answered }) => {
    assert.equal(w.document.body.dataset.rail, 'on');
    assert.ok(need(w.document, 'article.card[data-path="review"]').id);
    await send(snapshot);
    assert.ok(need(w.document, '#requests').hidden, 'the requests show with none open');
    const opener = need(w.document, '#theme-open');
    opener.focus();

    await send(question('q1'));
    assert.equal(rov().hidden, false);
    assert.equal(rov().dataset.el, 'requests');
    assert.equal(rov().dataset.tint, 'ask');
    assert.equal(rov().dataset.size, 'default');
    assert.equal(rsheet().getAttribute('role'), 'dialog');
    assert.equal(rsheet().getAttribute('aria-modal'), 'true');
    assert.equal(rsheet().getAttribute('aria-labelledby'), 'lrc-title');
    assert.equal(rtitle(), 'review asks');
    assert.equal(words(need(rsheet(), '.lrq-ask')), 'Ship it?');
    assert.equal(w.document.activeElement, rbox());
    assert.ok(need(w.document, '.lrc-foot').contains(named(rsheet(), 'Send the answer')));
    assert.ok(need(w.document, '.lrc-main').contains(rbox()));
    const row = qrow('q1');
    assert.equal(words(need(row, '.lrq-rowt')), 'review asks');
    assert.equal(words(need(row, '.lrq-rowask')), 'Ship it?');
    assert.equal(words(need(row, '.lrq-rowopen')), 'Open');
    assert.ok(rowsOnly(), 'a card shows in #requests');

    // A refused answer gives the buttons back and shows its error, which
    // shows again, with what was typed, after a close and a reopen.
    const box = rbox();
    assert.ok(box);
    type(box, 'yes, ship it');
    named(rsheet(), 'Send the answer').click();
    await tick(1);
    assert.ok(named(rsheet(), 'Send the answer').disabled);
    assert.equal(rsheet().getAttribute('aria-busy'), 'true');
    // Ctrl+Enter while it is on its way is taken, and posts nothing more.
    const again = new w.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true });
    const before = posts.length;
    rbox()?.dispatchEvent(again);
    await tick(1);
    assert.ok(again.defaultPrevented, 'Ctrl+Enter while the answer is on its way was left to the page');
    assert.equal(posts.length, before, 'a second Ctrl+Enter posted again');
    await answered({ id: 'q1', text: 'yes, ship it' }, 409, { error: 'the run no longer waits for this answer' });
    assert.equal(rmsg(), 'the run no longer waits for this answer');
    assert.equal(named(rsheet(), 'Send the answer').disabled, false);
    assert.equal(rbox()?.value, 'yes, ship it');
    const n = posts.length;
    key(w.document.activeElement, 'Escape');
    assert.ok(rov().hidden);
    assert.equal(posts.length, n, 'Esc sent something');
    assert.equal(w.document.activeElement, opener, 'focus did not go back to what had it');
    qrow('q1')?.click();
    assert.equal(rov().hidden, false);
    assert.equal(rmsg(), 'the run no longer waits for this answer');
    assert.equal(rbox()?.value, 'yes, ship it');
    assert.equal(w.document.activeElement, rbox());

    // Ctrl+Enter in the box sends; the modal closes, and a toast says what
    // was sent.
    key(rbox(), 'Enter', { ctrlKey: true });
    await answered({ id: 'q1', text: 'yes, ship it' });
    assert.ok(rov().hidden);
    assert.equal(words($('.lm-toast')), 'Sent: your answer.');
    assert.equal(words(need(qrow('q1'), '.lrq-rowopen')), 'Sending…');
    assert.equal(w.document.activeElement, qrow('q1'), 'focus did not go back to the row that opened the question');
    await send({ type: 'closed', id: 'q1' });
    assert.equal(qrow('q1'), null);
    assert.ok(need(w.document, '#requests').hidden);
  }));

test('a checkpoint, a mismatch, the operator queue and its command each land the keys and post their answer', () =>
  page(async ({ w, $, send, rov, rsheet, rtitle, rbox, qrow, named, type, answered }) => {
    await send(snapshot);
    await send({ type: 'request', request: { id: 'c1', kind: 'checkpoint', dir: '/tmp/runs/ship-1', saved: '2026-11-12T01:00:00Z', finished: ['code', 'lint'] } });
    assert.equal(rtitle(), 'Continue from the checkpoint?');
    assert.ok(words(rsheet()).includes('/tmp/runs/ship-1') && words(rsheet()).includes('Finished: code, lint.'));
    assert.equal(w.document.activeElement, named(rsheet(), 'Continue'));
    assert.equal(words(need(qrow('c1'), '.lrq-rowask')), '/tmp/runs/ship-1');
    named(rsheet(), 'Continue').click();
    await answered({ id: 'c1', continue: true });
    assert.ok(rov().hidden);
    assert.equal(words($('.lm-toast')), 'Sent: Continue.');
    await send({ type: 'closed', id: 'c1' });

    await send({ type: 'request', request: { id: 'p1', kind: 'proceed', dir: '/tmp/runs/ship-1', why: 'The looprail changed since the checkpoint.' } });
    assert.equal(rtitle(), 'The checkpoint does not match the looprail');
    assert.equal(words(need(rsheet(), '.lrq-ask')), 'The looprail changed since the checkpoint.');
    assert.equal(w.document.activeElement, named(rsheet(), 'Stop'));
    assert.ok(named(rsheet(), 'Proceed'));
    named(rsheet(), 'Stop').click();
    await answered({ id: 'p1', continue: false });
    await send({ type: 'closed', id: 'p1' });

    await send({
      type: 'request',
      request: { id: 'o1', kind: 'question', about: 'operator_queue', ask: 'The run ended with exit code 0. The operator still has 2 turns queued.', choices: ['finish', 'close'] },
    });
    assert.equal(rtitle(), 'The operator asks');
    assert.equal(words(need(qrow('o1'), '.lrq-rowt')), 'The operator asks');
    assert.equal(qrow('o1')?.dataset.kind, 'operator');
    assert.equal(w.document.activeElement, named(rsheet(), 'Finish the turns'));
    assert.ok(named(rsheet(), 'Close the run'));
    assert.equal(rbox(), null);
    named(rsheet(), 'Finish the turns').click();
    await answered({ id: 'o1', action: 'finish' });
    await send({ type: 'closed', id: 'o1' });

    // A command the operator asks a person to run shows in full, its box
    // holds the command to edit, and Run edited sends the edit as its text.
    const cmd = 'go test ./internal/... -run TestLogin -count=1';
    await send({
      type: 'request',
      request: { id: 'o2', kind: 'question', about: 'operator_command', ask: 'Run it?', choices: ['run', 'run_edited', 'decline'], command: { run: cmd, cwd: '/w', why: 'to see the failure' } },
    });
    assert.equal(rtitle(), 'The operator asks you to run a command');
    assert.equal(words(need(rsheet(), '.lrq-ask')), cmd);
    assert.ok(words(rsheet()).includes('In /w. Why: to see the failure'));
    assert.equal(qrow('o2')?.dataset.kind, 'operator');
    const box = rbox();
    assert.ok(box);
    assert.equal(box.value, cmd);
    assert.ok(named(rsheet(), 'Run it') && named(rsheet(), 'Decline'));
    type(box, cmd + ' -v');
    named(rsheet(), 'Run edited').click();
    await answered({ id: 'o2', action: 'run_edited', text: cmd + ' -v' });
    await send({ type: 'closed', id: 'o2' });
  }));

test('a sign-in shows one server at a time, and one of harnesses its methods, its terminal and a password field it clears', () =>
  page(async ({ w, send, tick, rsheet, rtitle, rbox, qrow, named, key, type, answered }) => {
    await send(snapshot);
    const link = 'https://login.example.com/authorize?state=s1';
    const signin = (a: object, b: object) => ({
      type: 'request',
      request: {
        id: 'a1',
        kind: 'authorize',
        authorize: {
          id: 'a1',
          file: 'ship.toml',
          redirect: 'http://127.0.0.1:33418/callback',
          servers: [
            { name: 'tracker', url: 'https://tracker.example.com/mcp', issuer: 'https://login.example.com', scopes: ['issues:read'], ...a },
            { name: 'docs', url: 'https://docs.example.com/mcp', ...b },
          ],
        },
      },
    });
    const rsub = () => words(need(w.document, '#lrc-sub'));
    const strongs = () => [...rsheet().querySelectorAll('.lrq-signin-steps > li > strong')].map(words).join();
    await send(signin({ state: 'open', link }, { state: 'pending' }));
    assert.equal(rtitle(), 'Sign in to tracker');
    assert.equal(rsub(), 'Server 1 of 2 for ship.toml. Nothing runs until you have signed in to each.');
    assert.equal(strongs(), 'Open the sign-in,Sign in,Come back');
    assert.equal(need<HTMLAnchorElement>(rsheet(), 'a.lrq-signin-open').href, link);
    assert.ok(words(rsheet()).includes('issues:read'));
    assert.ok(rsheet().querySelectorAll('.lrq-signin-steps > li')[2].contains(rbox()));
    assert.equal(w.document.activeElement, rbox());
    assert.ok(named(rsheet(), 'Send the address') && named(rsheet(), 'New link') && named(rsheet(), 'Cancel the run'));
    await send(signin({ state: 'failed', error: 'the code was refused' }, { state: 'pending' }));
    assert.ok(rsub().startsWith('Server 1 of 2 '));
    assert.equal(words(need(rsheet(), '.lrq-signin-error')), 'The sign-in failed: the code was refused.');
    assert.ok(named(rsheet(), 'Try again'));
    assert.equal(strongs(), '');
    assert.equal(rbox(), null);
    await send(signin({ state: 'signed-in' }, { state: 'open', link }));
    assert.equal(rtitle(), 'Sign in to docs');
    assert.ok(rsub().startsWith('Server 2 of 2 '));
    const box = rbox();
    assert.ok(box);
    type(box, 'http://127.0.0.1:33418/callback?code=c1&state=s1');
    named(rsheet(), 'Send the address').click();
    await answered({ id: 'a1', authorize: { action: 'paste', url: 'http://127.0.0.1:33418/callback?code=c1&state=s1' } });
    await send({ type: 'closed', id: 'a1' });

    // A sign-in to agent harnesses shows one harness at a time. The modal
    // stays as the form changes under its id.
    const harness = (h: object) => ({
      type: 'request',
      request: {
        id: 'a2',
        kind: 'authorize',
        authorize: {
          id: 'a2',
          file: 'ship.toml',
          redirect: '',
          servers: [],
          intake: 'http://127.0.0.1:33419/intake',
          harnesses: [
            {
              name: 'pi',
              command: ['pi', '--acp'],
              agents: ['coder'],
              skippable: true,
              hint: 'run pi login in a terminal',
              methods: [
                { id: 'browser', name: 'Browser', type: 'agent' },
                { id: 'login', name: 'Log in', description: 'Runs pi login', type: 'terminal', args: ['login'] },
              ],
              ...h,
            },
            { name: 'codex', command: ['codex-acp'], state: 'pending' },
          ],
        },
      },
    });
    const secret = () => rsheet().querySelector<HTMLInputElement>('input.lrq-secret');
    const idle = () => assert.equal(rsheet().hasAttribute('aria-busy'), false, 'the modal is still busy');
    await send(harness({ state: 'choose' }));
    assert.equal(rtitle(), 'Sign in to pi');
    assert.equal(rsub(), 'Harness 1 of 2 for ship.toml. Nothing runs until you have signed in to each.');
    assert.equal(qrow('a2')?.dataset.kind, 'authorize');
    assert.equal(words(need(qrow('a2'), '.lrq-rowask')), 'pi');
    assert.ok(named(rsheet(), 'Browser'));
    assert.equal(named(rsheet(), 'Log in').title, 'Runs pi login');
    assert.ok(named(rsheet(), 'Skip it'));
    assert.ok(words(rsheet()).includes('Outside looprail: run pi login in a terminal'));
    assert.equal(secret(), null);
    assert.equal(rbox(), null);
    named(rsheet(), 'Log in').click();
    await answered({ id: 'a2', authorize: { action: 'method', method: 'login' } });
    idle();
    await send(harness({ state: 'open', method: 'login', terminal: ['Welcome to pi', 'Email:'] }));
    assert.equal(rtitle(), 'Sign in to pi');
    assert.equal(need(rsheet(), '.lrq-signin-term').textContent, 'Welcome to pi\nEmail:');
    let field = secret();
    assert.ok(field);
    assert.equal(field.type, 'password');
    assert.equal(field.autocomplete, 'off');
    assert.ok(named(rsheet(), 'Send'));
    assert.equal(
      [...rsheet().querySelectorAll('button')].find((b) => words(b) === 'Browser'),
      undefined,
    );
    type(field, 'me@example.com');
    named(rsheet(), 'Send').click();
    assert.equal(secret()?.value, '', 'the password field still holds what was sent');
    await answered({ id: 'a2', authorize: { action: 'input', text: 'me@example.com' } });
    idle();
    assert.equal(w.document.activeElement, secret(), 'focus is not back on the password field');
    field = secret();
    assert.ok(field);
    type(field, '42');
    await send(harness({ state: 'open', method: 'login', terminal: ['Email: ***', 'Code:'] }));
    assert.equal(need(rsheet(), '.lrq-signin-term').textContent, 'Email: ***\nCode:');
    assert.equal(secret()?.value, '42');
    assert.equal(w.document.activeElement, secret());
    key(secret(), 'Enter');
    await answered({ id: 'a2', authorize: { action: 'input', text: '42' } });
    assert.equal(secret()?.value, '');
    idle();
    named(rsheet(), 'Skip it').click();
    await answered({ id: 'a2', authorize: { action: 'skip' } });
    await tick(1);
    idle();
    await send({ type: 'closed', id: 'a2' });
  }));

test('a failure shows in the bar and its modal, with its evidence and keys, and each choice posts its action', () =>
  page(async ({ w, $, send, tick, posts, named, key, type, answered }) => {
    await send(snapshot);
    const ov = () => need(w.document, '.lrq-ov');
    const sheet = () => need(w.document, '.lrq-sheet');
    const bar = () => need(w.document, '.lrq-bar');
    const row = (id: string) => w.document.querySelector<HTMLElement>('.lrq-row[data-lrq-open="' + id + '"]');
    const choices = () => [...sheet().querySelectorAll<HTMLButtonElement>('.lrq-foot .lrq-btn')];
    const labels = () => choices().map((b) => words(b.querySelector(':scope > span:not(.lrq-star)')));
    const choice = (label: string) => {
      const b = choices().find((x) => words(x.querySelector(':scope > span:not(.lrq-star)')) === label);
      assert.ok(b, 'no choice ' + label);
      return b;
    };
    const opener = need(w.document, '#theme-open');
    opener.focus();
    const title = w.document.title;

    await send(failure('f1'));
    assert.equal(ov().hidden, false, 'a new failure did not open the modal');
    assert.equal(bar().hidden, false);
    assert.equal(words(need(row('f1'), '.lrq-rowerr')), 'exit 1: the tests failed');
    assert.equal(w.document.querySelector('.lrq-qrow[data-lrq-req="f1"]'), null);
    assert.equal(words(need(bar(), '.lrq-lead')), 'A step failed and the run waits for you');
    assert.equal(w.document.title, '(1) failed · ' + title);
    assert.equal(sheet().getAttribute('role'), 'dialog');
    assert.equal(sheet().getAttribute('aria-modal'), 'true');
    assert.equal(words(need(w.document, '#lrq-title')), 'review failed');
    assert.equal(words(need(sheet(), '.lrq-sub')), 'agent step · ran 42s · the run waits for your answer');
    assert.equal(words(need(sheet(), '#lrq-error')), 'exit 1: the tests failed');
    assert.ok(!words(sheet()).includes('an old wording'));
    assert.equal(w.document.activeElement, choice('Retry review'));
    assert.deepEqual(
      [...sheet().querySelectorAll('.lrq-etab')].map(words),
      ['Output40 lines', 'Explanation'],
    );
    const term = need(sheet(), '.lrq-term');
    const hot = [...term.querySelectorAll('.lrq-ln.is-hot')];
    assert.equal(term.querySelectorAll('.lrq-ln').length, 40);
    assert.equal(hot.length, 1);
    assert.equal(words(need(hot[0], '.lrq-lnn')), '38');
    assert.equal(words(need(sheet(), '.lrq-logp')), '/tmp/runs/ship-1/logs/review.log');
    choice('Retry review').focus();
    need<HTMLButtonElement>(sheet(), '.lrq-etab[data-value="summary"]').click();
    assert.equal(words(need(sheet(), '#lrq-panel')), 'The change broke two tests.');
    assert.equal(w.document.activeElement, need(sheet(), '.lrq-etab[data-value="summary"]'));
    need<HTMLButtonElement>(sheet(), '.lrq-etab[data-value="output"]').click();
    assert.ok(need(sheet(), '.lrq-main').classList.contains('is-solo'), "the operator's column shows with no operator");
    assert.deepEqual(labels(), ['Retry review', 'Skip', 'Feedback…', 'Ask the agent…', 'Stop the run']);
    assert.ok(choice('Retry review').classList.contains('primary'));
    assert.ok(need(sheet(), '.lrq-actsside').contains(choice('Stop the run')));
    assert.equal(sheet().querySelector('textarea'), null, 'a text box shows before Feedback or Ask');

    // Esc closes it, posts nothing, gives focus back, and leaves the row.
    let n = posts.length;
    key(w.document.activeElement, 'Escape');
    assert.ok(ov().hidden);
    assert.equal(posts.length, n);
    assert.equal(w.document.activeElement, opener);
    assert.ok(row('f1') && w.document.title.startsWith('(1) failed'));

    // The row opens it again, and the scrim and Answer later close it.
    row('f1')?.click();
    assert.equal(ov().hidden, false);
    need(w.document, '.lrq-scrim').click();
    assert.ok(ov().hidden);
    assert.equal(w.document.activeElement, row('f1'));
    row('f1')?.click();
    assert.equal(words(need(sheet(), '.lrq-x')), 'Answer later');
    need(sheet(), '.lrq-x').click();
    assert.ok(ov().hidden);

    // R presses Retry, which sends no text; the modal closes, and a toast
    // says what was sent.
    row('f1')?.click();
    key(w.document.activeElement, 'r');
    await answered({ id: 'f1', action: 'retry' });
    assert.ok(ov().hidden);
    assert.equal(words($('.lm-toast')), 'Sent: Retry review.');
    assert.equal(words(need(row('f1'), '.lrq-rowopen')), 'Sending…');
    await send({ type: 'closed', id: 'f1' });
    assert.ok(bar().hidden && need(w.document, '#requests').hidden);
    assert.equal(w.document.title, title);

    await send(failure('f2'));
    choice('Stop the run').click();
    await answered({ id: 'f2', action: 'stop' });
    await send({ type: 'closed', id: 'f2' });

    // Feedback opens a box, which refuses to send nothing; Ctrl+Enter sends
    // it, and Esc closes the box but not the modal.
    await send(failure('f3'));
    n = posts.length;
    choice('Feedback…').click();
    const text = () => sheet().querySelector<HTMLTextAreaElement>('#lrq-text');
    assert.ok(text());
    assert.equal(w.document.activeElement, text());
    assert.equal(choice('Feedback…').getAttribute('aria-expanded'), 'true');
    key(text(), 'Escape');
    assert.equal(text(), null);
    assert.equal(ov().hidden, false, 'Esc in the box closed the modal');
    key(w.document.activeElement, 'b');
    assert.ok(text(), 'B did not open the Feedback box');
    named(sheet(), 'Send feedback').click();
    await tick(1);
    assert.equal(posts.length, n);
    assert.ok(words(need(sheet(), '.lrq-msg')).startsWith('Write something first'));
    const fb = text();
    assert.ok(fb);
    type(fb, 'Fix the flaky test first.');
    key(fb, 'Enter', { ctrlKey: true });
    await answered({ id: 'f3', action: 'feedback', text: 'Fix the flaky test first.' });
    await send({ type: 'closed', id: 'f3' });

    // A refused answer shows its error and gives the buttons back; Ask sends
    // its box's text.
    await send(failure('f4'));
    key(w.document.activeElement, 's');
    await tick(1);
    assert.ok(choice('Skip').disabled, 'the choices stay enabled while the answer is on its way');
    await answered({ id: 'f4', action: 'skip' }, 409, { error: 'the run no longer waits for this answer' });
    assert.equal(words(need(sheet(), '.lrq-msg')), 'the run no longer waits for this answer');
    assert.equal(choice('Skip').disabled, false);
    assert.equal(ov().hidden, false);
    key(w.document.activeElement, 'a');
    const asked = text();
    assert.ok(asked);
    type(asked, 'Why did you change choiceButtons?');
    named(sheet(), 'Ask').click();
    await answered({ id: 'f4', action: 'ask', text: 'Why did you change choiceButtons?' });
    await send({ type: 'closed', id: 'f4' });

    // Two failures show as two rows and two tabs; answering one shows the
    // other.
    await send(failure('f5'));
    await send(failure('f6', { step: 'code', path: 'code' }));
    assert.equal(bar().querySelectorAll('.lrq-row').length, 2);
    assert.equal(words(need(bar(), '.lrq-lead')), '2 steps failed and the run waits for you');
    assert.ok(w.document.title.startsWith('(2) failed · '));
    assert.equal(words(need(w.document, '#lrq-title')), 'review failed');
    assert.deepEqual(
      [...sheet().querySelectorAll('.lrq-tab')].map(words),
      ['review', 'code'],
    );
    choice('Skip').click();
    await answered({ id: 'f5', action: 'skip' });
    assert.equal(words(need(w.document, '#lrq-title')), 'code failed');
    assert.equal(ov().hidden, false);
    assert.ok(sheet().contains(w.document.activeElement));
    await send({ type: 'closed', id: 'f5' });
    assert.equal(sheet().querySelector('.lrq-tab'), null, 'one failure left still shows tabs');
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'f6' });

    // Choices that are not non-empty strings are left out.
    await send({ type: 'request', request: { id: 'f7', kind: 'question', step: 'review', path: 'review', ask: 'Step review failed.', choices: [null, '', 'retry'], failure: {} } });
    assert.equal(ov().hidden, false);
    assert.deepEqual(labels(), ['Retry review']);
    assert.equal(words(need(sheet(), '#lrq-error')), 'Step review failed.', 'with no failure.error the modal does not fall back to ask');
    assert.equal(sheet().querySelector('.lrq-etab'), null);
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'f7' });
    assert.ok(ov().hidden);
    await send({ type: 'request', request: { id: 'f8', kind: 'question', step: 'review', path: 'review', ask: 'Step review failed.', choices: [null, 7], failure: {} } });
    assert.deepEqual(labels(), ['Continue', 'Stop the run']);
    choice('Continue').click();
    await answered({ id: 'f8', text: 'continue' });
    await send({ type: 'closed', id: 'f8' });

    // looprail-answer opens the modal of a failure seen before.
    await send(failure('f9'));
    key(w.document.activeElement, 'Escape');
    assert.ok(ov().hidden);
    assert.equal(w.looprail.live.answerAt('review'), true);
    assert.equal(ov().hidden, false);
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'f9' });

    // The agent's last reply and the explanation of a failure show as
    // Markdown.
    await send(failure('fm', { failure: { error: 'exit 1', reply: MARKDOWN, summary: MARKDOWN } }));
    assert.equal(ov().hidden, false);
    assert.equal(words(need(sheet(), '#lrq-error')), 'exit 1');
    markdownShows(need(sheet(), '#lrq-panel'), "the agent's last reply");
    need<HTMLButtonElement>(sheet(), '.lrq-etab[data-value="summary"]').click();
    markdownShows(need(sheet(), '#lrq-panel'), 'the explanation');
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'fm' });
  }));

test('Copy path copies the log through the page clipboard helper, a selected field when the clipboard refuses', () =>
  page(async ({ w, send, tick, named }) => {
    await send(snapshot);
    await send(failure('f1'));
    const picked: string[] = [];
    Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('refused')) } });
    Object.defineProperty(w.document, 'execCommand', {
      configurable: true,
      value: (cmd: string) => {
        // jsdom's select moves no focus: the field is the one the helper
        // made to select.
        const f = w.document.querySelector('textarea[readonly]');
        picked.push(cmd + ':' + (f instanceof w.HTMLTextAreaElement && f.selectionEnd === f.value.length ? f.value : ''));
        return true;
      },
    });
    const copy = named(need(w.document, '.lrq-sheet'), 'Copy path');
    copy.click();
    await tick(1);
    assert.equal(words(copy), 'Copied');
    assert.deepEqual(picked, ['copy:/tmp/runs/ship-1/logs/review.log']);
    await tick(3000);
    assert.equal(words(copy), 'Copy path');
  }));

test('answering one request moves on to the next, a closed one opens no more by itself, and looprail-answer waits for the modal open', () =>
  page(async ({ w, $, send, tick, rov, rsheet, rtitle, rbox, qrow, ids, rowsOnly, named, key, type, answered }) => {
    await send(snapshot);
    const ov = () => need(w.document, '.lrq-ov');
    const row = (id: string) => w.document.querySelector<HTMLElement>('.lrq-row[data-lrq-open="' + id + '"]');
    const choice = (label: string) => {
      const b = [...w.document.querySelectorAll<HTMLButtonElement>('.lrq-foot .lrq-btn')].find((x) => words(x.querySelector(':scope > span:not(.lrq-star)')) === label);
      assert.ok(b, 'no choice ' + label);
      return b;
    };

    // Two open requests: the second waits as its row, and answering the
    // first shows it without a click, whatever its kind. A step's question
    // with choices is no failure: a button per choice, which sends the note
    // beside it.
    await send(question('q2', { step: 'approve', path: 'approve', ask: 'Approve the change?', choices: ['approve', 'reject'] }));
    await send({ type: 'request', request: { id: 'c3', kind: 'checkpoint', dir: '/tmp/runs/ship-2' } });
    assert.ok(ov().hidden);
    assert.equal(w.document.querySelector('.lrq-row:not(.lrq-qrow)'), null);
    assert.equal(rov().hidden, false);
    assert.equal(rtitle(), 'approve asks');
    assert.equal(ids(), 'q2,c3');
    assert.equal(words($('.lrq-heading')), 'The run asks 2 things');
    assert.deepEqual(
      [...rsheet().querySelectorAll('.lrq-acts button')].map(words),
      ['Approve', 'Reject'],
    );
    assert.equal(w.document.activeElement, rbox());
    const note = rbox();
    assert.ok(note);
    type(note, 'Too risky today.');
    named(rsheet(), 'Reject').click();
    await answered({ id: 'q2', action: 'reject', text: 'Too risky today.' });
    assert.equal(rtitle(), 'Continue from the checkpoint?');
    assert.equal(w.document.activeElement, named(rsheet(), 'Continue'));
    assert.equal(words($('.lm-toast')), 'Sent: Reject.');
    await send({ type: 'closed', id: 'q2' });

    // Closed, a request does not open again by itself: a new one opens, and
    // answering it moves on to none.
    key(w.document.activeElement, 'Escape');
    assert.ok(rov().hidden && qrow('c3'));
    await send(question('q3', { ask: 'Which branch?' }));
    assert.equal(rov().hidden, false);
    assert.equal(rtitle(), 'review asks');
    const branch = rbox();
    assert.ok(branch);
    type(branch, 'main');
    named(rsheet(), 'Send the answer').click();
    await answered({ id: 'q3', text: 'main' });
    assert.ok(rov().hidden, 'the modal moved on to a closed request');
    qrow('c3')?.click();
    assert.equal(rtitle(), 'Continue from the checkpoint?');
    key(w.document.activeElement, 'Escape');

    // Two open requests show in both views.
    assert.equal(ids(), 'c3,q3');
    assert.ok(rowsOnly());
    w.location.hash = '#step-code';
    await tick(40);
    assert.equal(w.document.body.dataset.mode, 'detail');
    assert.ok(qrow('q3') && qrow('c3'), 'two requests do not both show beside a step’s details');
    w.location.hash = '#overview~line';
    await tick(40);
    assert.equal(w.document.body.dataset.rail, 'on');
    await send({ type: 'closed', id: 'q3' });
    await send({ type: 'closed', id: 'c3' });
    assert.ok(need(w.document, '#requests').hidden);

    // A failure answered moves on to a question; a failure that arrives
    // while the request modal is open waits in the bar, and opens once it
    // closed.
    await send(failure('f10'));
    await send(question('q4', { step: 'approve', path: 'approve', ask: 'Post it?' }));
    assert.equal(ov().hidden, false);
    assert.ok(rov().hidden && qrow('q4'), 'the question opened over the failure');
    choice('Skip').click();
    await answered({ id: 'f10', action: 'skip' });
    assert.ok(ov().hidden);
    assert.equal(rov().hidden, false);
    assert.equal(rtitle(), 'approve asks');
    assert.equal(w.document.activeElement, rbox());
    await send({ type: 'closed', id: 'f10' });
    await send(failure('f11'));
    assert.ok(ov().hidden && row('f11'), 'a failure opened over the request modal');
    assert.equal(rov().hidden, false);
    key(w.document.activeElement, 'Escape');
    assert.ok(rov().hidden);
    assert.equal(ov().hidden, false);
    assert.equal(words(need(w.document, '#lrq-title')), 'review failed');

    // looprail-answer never replaces the modal that is open: the request
    // waits as its row, and opens once the modal closes.
    assert.equal(w.looprail.live.answerAt('approve'), true);
    assert.equal(ov().hidden, false);
    assert.ok(rov().hidden);
    key(w.document.activeElement, 'Escape');
    assert.ok(ov().hidden);
    assert.equal(rov().hidden, false);
    assert.equal(rtitle(), 'approve asks');
    key(w.document.activeElement, 'Escape');
    assert.equal(w.looprail.live.answerAt('approve'), true);
    assert.equal(rov().hidden, false, 'looprail-answer did not open the question with the shell free');
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'f11' });
    assert.equal(w.looprail.live.answerAt('nowhere'), false, 'looprail-answer took a path nothing asks about');
  }));

test('while an answer is on its way Esc closes the modal, and a request closed before its reply moves the modal on at once', () =>
  page(async ({ w, $, send, tick, answer, rov, rsheet, rbox, qrow, named, key, type, posted }) => {
    await send(snapshot);
    await send(question('q4', { step: 'approve', path: 'approve', ask: 'Post it?' }));
    const box = rbox();
    assert.ok(box);
    type(box, 'yes');
    named(rsheet(), 'Send the answer').focus();
    named(rsheet(), 'Send the answer').click();
    await posted({ id: 'q4', text: 'yes' });
    assert.ok(named(rsheet(), 'Send the answer').disabled);
    assert.equal(rsheet().getAttribute('aria-busy'), 'true');
    assert.equal(w.document.activeElement, need(rsheet(), '.lrc-x'), 'the keys are not on the close button while the answer is on its way');
    key(w.document.activeElement, 'Escape');
    assert.ok(rov().hidden, 'Esc did not close the busy modal');
    assert.equal(words(need(qrow('q4'), '.lrq-rowopen')), 'Sending…');
    await answer(200, { ok: true });
    assert.equal(words($('.lm-toast')), 'Sent: your answer.');
    assert.ok($('.lm-toast')?.classList.contains('is-on'));
    assert.ok(rov().hidden, 'the answer sent from a closed modal opened it again');
    await send({ type: 'closed', id: 'q4' });

    // The run can close a request before the reply to its answer comes: the
    // modal moves on at once, in arrival order, and the reply still toasts.
    await send(question('q6', { ask: 'First?' }));
    await send(question('q7', { step: 'approve', path: 'approve', ask: 'Second?' }));
    assert.equal(words(need(rsheet(), '.lrq-ask')), 'First?');
    const first = rbox();
    assert.ok(first);
    type(first, 'one');
    named(rsheet(), 'Send the answer').click();
    await posted({ id: 'q6', text: 'one' });
    await send({ type: 'closed', id: 'q6' });
    assert.equal(rov().hidden, false);
    assert.equal(words(need(rsheet(), '.lrq-ask')), 'Second?');
    assert.equal(w.document.activeElement, rbox());
    need(w.document, '.lm-toast').textContent = '';
    await answer(200, { ok: true });
    assert.equal(words($('.lm-toast')), 'Sent: your answer.');
    assert.equal(words(need(rsheet(), '.lrq-ask')), 'Second?', 'the late reply moved the modal off the second question');
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'q7' });

    // A failure, then a question, then a failure: the first failure closing
    // before its reply moves on to the question, which came first.
    const ov = () => need(w.document, '.lrq-ov');
    await send(failure('f12'));
    await send(question('q8', { step: 'approve', path: 'approve', ask: 'Between?' }));
    await send(failure('f13', { step: 'code', path: 'code' }));
    assert.equal(ov().hidden, false);
    assert.equal(words(need(w.document, '#lrq-title')), 'review failed');
    const skip = [...w.document.querySelectorAll<HTMLButtonElement>('.lrq-foot .lrq-btn')].find((b) => words(b.querySelector(':scope > span:not(.lrq-star)')) === 'Skip');
    assert.ok(skip);
    skip.click();
    await posted({ id: 'f12', action: 'skip' });
    await send({ type: 'closed', id: 'f12' });
    assert.ok(ov().hidden);
    assert.equal(rov().hidden, false);
    assert.equal(words(need(rsheet(), '.lrq-ask')), 'Between?');
    need(w.document, '.lm-toast').textContent = '';
    await answer(200, { ok: true });
    assert.equal(words($('.lm-toast')), 'Sent: Skip.');
    assert.equal(rov().hidden, false);
    assert.ok(ov().hidden);
    key(w.document.activeElement, 'Escape');
    assert.ok(rov().hidden);
    assert.equal(ov().hidden, false);
    assert.equal(words(need(w.document, '#lrq-title')), 'code failed');
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'q8' });
    await send({ type: 'closed', id: 'f13' });
    await tick(1);
  }));

test('a request marked elsewhere never opens by itself, and its row shows it read-only', () =>
  page(async ({ w, send, rov, rsheet, rbox, qrow, rowsOnly }) => {
    await send(snapshot);
    await send(question('q5', { elsewhere: true, ask: MARKDOWN }));
    await send({ type: 'request', request: { id: 'c4', kind: 'checkpoint', dir: '/tmp/runs/ship-3', elsewhere: true } });
    assert.ok(rov().hidden);
    assert.equal(words(need(qrow('q5'), '.lrq-rowopen')), 'Show');
    qrow('q5')?.click();
    assert.equal(rov().hidden, false);
    assert.ok(words(rsheet()).includes('Answer it where the run was started'));
    assert.equal(rbox(), null);
    assert.equal(rsheet().querySelector('.lrq-acts'), null);
    assert.equal(w.document.activeElement, need(rsheet(), '.lrc-x'));
    markdownShows(need(rsheet(), '.lrq-ask'), 'the question');
    rsheet().dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.ok(rowsOnly(), 'a request answered elsewhere drew a card');
    await send({ type: 'closed', id: 'q5' });
    await send({ type: 'closed', id: 'c4' });
  }));
