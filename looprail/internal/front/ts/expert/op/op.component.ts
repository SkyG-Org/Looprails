// The component tests of the run's operator on the live page, which
// TestLiveComponents runs in jsdom on ship.toml: its notes under the
// steps' rows; its response in the failure modal, with the fix to edit,
// undo and run; the column and the chip while it investigates, starts or
// waits, with Stop; the Ask Operator view, with Now, Queued, the ask box,
// Self-reflect, Past questions, History and the status updates; what the
// page shows of a question or a Self-reflect once the run's events ended;
// and the controls it greys out once looprail stopped serving the page.
// What needs a real browser, the column beside the evidence and the view
// that scrolls on a desktop, is render/testdata/checks/live-opwork.ts.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ComponentWindow, live } from '../../dom.ts';

// NOW is the page's fake clock as dom.ts starts it.
const NOW = Date.UTC(2026, 10, 12, 1, 1, 5);
const iso = (ms: number): string => new Date(NOW + ms).toISOString();

// MARKDOWN is agent text with each block the page renders, as
// render/testdata/checks/live-prelude.ts writes it.
const MARKDOWN =
  '**Found** two bugs.\n\n| file | bug |\n|---|---|\n| a.go | nil |\n\n- one\n  - nested\n\nfirst\nsecond ~~old~~\n\n```\nx := 1\n```\n\n' +
  '<b>raw</b> ![chart](http://example.invalid/c.png) [bad](javascript:alert(1)) [doc](https://example.com/doc)';

// markdownShows checks that box shows MARKDOWN as elements, as
// live-prelude.ts's markdownShows does.
function markdownShows(box: Element | null, what: string): void {
  assert.ok(box, what + ' is not there');
  const missing = ['strong', 'table th', 'td', 'ul ul li', 'br', 's', 'pre code'].filter((sel) => !box.querySelector(sel));
  assert.deepEqual(missing, [], what + ' lacks some of its Markdown');
  assert.equal(box.querySelector('b, img, script'), null, what + ' shows raw HTML');
  assert.ok((box.textContent ?? '').includes('<b>raw</b> chart [bad](javascript:alert(1))'), what + ' shows ' + box.textContent);
  assert.ok(box.closest('.md'), what + ' is not in a Markdown box');
  const links = [...box.querySelectorAll('a')];
  assert.equal(links.length, 1);
  assert.equal(links[0].getAttribute('href'), 'https://example.com/doc');
  assert.equal(links[0].target, '_blank');
  assert.equal(links[0].rel, 'noopener noreferrer');
}

// Req is what the page asked of the server: is names a reply, as ask,
// reflect, stop, title or answer, or what it read of content, as note or
// transcript; body is the post without the fields that name the reply.
interface Req {
  is: string;
  body: Record<string, unknown>;
  params: URLSearchParams;
  init?: RequestInit;
}

// Held is a reply the test holds until it gives it.
interface Held {
  req: Req;
  give(status: number, body: unknown): Promise<void>;
}

// Op is what a case gets: the window, the server's answers it sets with
// serve, what the page posted and what waits for a reply, and helpers.
interface Op {
  w: ComponentWindow;
  document: Document;
  tick(ms: number): Promise<void>;
  send(message: unknown): Promise<void>;
  serve(fn: (r: Req) => unknown): void;
  asked: Req[];
  held: Held[];
  $(selector: string, root?: ParentNode | null): HTMLElement;
  maybe(selector: string, root?: ParentNode | null): HTMLElement | null;
  $$(selector: string, root?: ParentNode | null): HTMLElement[];
  click(e: Element | null | undefined): Promise<void>;
  key(e: Element | null, key: string): Promise<void>;
  type(e: HTMLInputElement | HTMLTextAreaElement, text: string): void;
  named(root: ParentNode, words: string): HTMLButtonElement | undefined;
  shown(e: Element | null | undefined): boolean;
  go(hash: string, mode: string): Promise<void>;
}

// HOLD is what serve answers for a reply the test gives later.
const HOLD = Symbol('hold');
// PASS is what serve answers for what the prelude's fake server answers.
const PASS = Symbol('pass');

// op runs run on the live page of ship.toml. A post or a read of content
// goes to the function serve set: what it answers is the body of a 200,
// [status, body] another status, HOLD a reply held in held, PASS the
// prelude's own answer, and a thrown error a fetch that reaches no server.
function op(run: (o: Op) => unknown, width?: number): Promise<void> {
  return live(
    'ship',
    async ({ w, document, tick }) => {
      const asked: Req[] = [];
      const held: Held[] = [];
      let serve: (r: Req) => unknown = () => PASS;
      const base = w.fetch;
      const respond = (status: number, body: unknown): Response => ({ ok: status === 200, status, json: async () => body }) as unknown as Response;
      w.fetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const url = String(input);
        let r: Req;
        if (url === 'reply') {
          const { reply, operator, ...body } = JSON.parse(String(init?.body)) as Record<string, unknown>;
          r = { is: String(reply === 'operator' ? operator : reply), body, params: new URLSearchParams(), init };
        } else if (url.startsWith('content?')) {
          const params = new URLSearchParams(url.slice(8));
          r = { is: params.get('of') ?? '', body: {}, params, init };
        } else r = { is: url, body: {}, params: new URLSearchParams(), init };
        let got: unknown;
        try {
          got = serve(r);
        } catch (e) {
          if (url === 'reply') asked.push(r);
          return Promise.reject(e);
        }
        if (got === PASS) return base(input, init);
        if (url === 'reply') asked.push(r);
        if (got === HOLD) {
          return new Promise((resolve, reject) => {
            const h: Held = {
              req: r,
              give: async (status, body) => {
                held.splice(held.indexOf(h), 1);
                resolve(respond(status, body));
                await tick(40);
              },
            };
            held.push(h);
            init?.signal?.addEventListener('abort', () => {
              held.splice(held.indexOf(h), 1);
              reject(new w.DOMException('The post was aborted.', 'AbortError'));
            });
          });
        }
        if (Array.isArray(got)) return Promise.resolve(respond(got[0], got[1]));
        return Promise.resolve(respond(200, got));
      }) as typeof fetch;
      const maybe = (s: string, root?: ParentNode | null): HTMLElement | null => (root || document).querySelector<HTMLElement>(s);
      const $ = (s: string, root?: ParentNode | null): HTMLElement => {
        const e = maybe(s, root);
        assert.ok(e, 'no ' + s);
        return e;
      };
      const $$ = (s: string, root?: ParentNode | null): HTMLElement[] => [...(root || document).querySelectorAll<HTMLElement>(s)];
      const o: Op = {
        w,
        document,
        tick,
        asked,
        held,
        $,
        maybe,
        $$,
        serve: (fn) => {
          serve = fn;
        },
        send: async (message) => {
          w.feed.onmessage({ data: JSON.stringify(message) });
          await tick(40);
        },
        click: async (e) => {
          assert.ok(e, 'nothing to click');
          e.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
          await tick(20);
        },
        key: async (e, key) => {
          assert.ok(e, 'nothing to press ' + key + ' on');
          e.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
          await tick(20);
        },
        type: (e, text) => {
          e.value = text;
          e.dispatchEvent(new w.Event('input', { bubbles: true }));
        },
        named: (root, words) => [...root.querySelectorAll('button')].find((b) => b.textContent === words),
        // shown says the page shows e: nothing hides it, the operator's
        // column is not left out of a modal with none, and a part of the
        // Ask Operator view shows while the view does, as requests.css says.
        shown: (e) => {
          if (!e || e.closest('[hidden]') || e.closest('.lrq-main.is-solo > .lrq-opcol')) return false;
          return !e.closest('.opview') || document.body.dataset.mode === 'operator';
        },
        go: async (hash, mode) => {
          w.location.hash = hash;
          for (let i = 0; i < 20 && document.body.dataset.mode !== mode; i++) await tick(20);
          assert.equal(document.body.dataset.mode, mode, 'the ' + mode + ' view of ' + hash);
          await tick(40);
        },
      };
      await run(o);
    },
    width,
  );
}

const RUN = { state: 'running', loop: 'ship', dir: '/tmp/runs/ship-1', operator: { state: 'running', ask: true, note: 'The run started.' } };
const FAILURE = (operator: unknown, choices: string[], id?: string) => ({
  type: 'request',
  request: { id: id || 'f1', kind: 'question', step: 'review', path: 'review', ask: 'Step review failed.', choices, failure: { error: 'exit 1: the tests failed', operator } },
});
const CHOICES = ['retry', 'skip', 'stop', 'feedback', 'ask'];
const RESPONSE = {
  verdict: 'answer',
  what_happened: 'The tests read a fixture that is not there.',
  likely_cause: 'testdata/fixture.json was never copied\n\n' + MARKDOWN,
  confidence: 'high',
  recommended: { choice: 'retry', text: 'after the fix\n\n' + MARKDOWN, evidence: 'test.log line 12' },
  access_missing: [],
  looked_at: [],
  fix: {
    number: 1,
    kind: 'shell',
    description: 'copy the fixture',
    commands: ['cp testdata/fixture.json .tmp/'],
    verify: ['test -f .tmp/fixture.json'],
    reverts: 'rm .tmp/fixture.json',
    checked: ['the fixture is in testdata'],
  },
  would_help: ['the CI log'],
};

test("the operator's note shows under its step's row, and a tap opens it whole", () =>
  op(async ({ document, send, serve, $, maybe, click, shown }) => {
    const notes: string[] = [];
    serve((r) => {
      if (r.is !== 'note') return PASS;
      notes.push(r.params.get('step') ?? '');
      return { note: 'code passed in 40s, and wrote the whole change.\n\n' + MARKDOWN, issues: ['one flaky test'] };
    });
    await send({
      type: 'snapshot',
      run: RUN,
      steps: [
        { name: 'code', path: 'code', kind: 'agent', status: 'passed', note: 'code passed in 40s.' },
        { name: 'review', path: 'review', kind: 'agent', status: 'failed' },
      ],
      requests: [],
      limits: {},
    });
    const item = (path: string) => $('.railhost .rl-item[data-path="' + path + '"]');
    const line = () => $(':scope > .rl-op', item('code'));
    assert.ok(shown(line()));
    assert.equal(line().dataset.el, 'notes');
    assert.equal($('.rl-optext', line()).textContent, 'code passed in 40s.');
    assert.equal($('.op-mark', line()).textContent, 'operator');
    assert.equal(maybe(':scope > .rl-op', item('review')), null, 'review shows a note it has none of');
    assert.equal(line().previousElementSibling, $(':scope > .rl-row', item('code')), 'the note is not under the row');

    // A note message reaches its step.
    await send({ type: 'note', name: 'review', note: 'review failed: a fixture is missing.' });
    assert.equal($('.rl-optext', $(':scope > .rl-op', item('review'))).textContent, 'review failed: a fixture is missing.');

    // Tapping the note opens it whole, with its issues; again closes it.
    const b = $('.rl-opnote', line());
    assert.equal(b.getAttribute('aria-expanded'), 'false');
    await click(b);
    assert.deepEqual(notes, ['code']);
    assert.ok($('.rl-opall', line()).textContent?.includes('wrote the whole change'));
    assert.equal($('.rl-opissues', line()).textContent, 'one flaky test');
    markdownShows($('.rl-opall', line()), 'the whole note');
    assert.equal($('.rl-opnote', line()).getAttribute('aria-expanded'), 'true');
    await click($('.rl-opnote', line()));
    assert.equal(maybe('.rl-opbody', line()), null);
    assert.equal($('.rl-opnote', line()).getAttribute('aria-expanded'), 'false');
    // Opened again, it is read once.
    await click($('.rl-opnote', line()));
    assert.deepEqual(notes, ['code']);

    // The Line view holds no ask box: the Ask Operator view does.
    assert.equal(document.body.dataset.mode, 'line');
    assert.ok(!shown($('.opview')) && !shown($('.lop-box')), 'the ask box shows on the Line view');
  }));

test("the failure modal shows the operator's response, keeps an edit to its fix, and runs it", () =>
  op(async ({ document, send, $, maybe, $$, click, key, type, shown, asked, serve }) => {
    serve((r) => (r.is === 'answer' ? { ok: true } : PASS));
    await send({ type: 'snapshot', run: RUN, steps: [{ name: 'review', path: 'review', kind: 'agent', status: 'failed' }], requests: [], limits: {} });
    const ov = $('.lrq-ov');
    const col = $('.lrq-opcol');
    const btns = () => $$('.lrq-foot .lrq-btn');
    const words = (b: HTMLElement) => $(':scope > span:not(.lrq-star)', b).textContent;
    const choice = (w: string) => btns().find((b) => words(b) === w);

    // A failure opens the modal with no operator's column before it
    // investigated; its revision brings the operator's response.
    await send(FAILURE(undefined, CHOICES));
    assert.ok(!ov.hidden);
    assert.ok(!shown(col) && $('.lrq-main').classList.contains('is-solo'), "the operator's column shows before the operator investigated");
    await click(choice('Feedback…'));
    const text = () => $('#lrq-text') as HTMLTextAreaElement;
    type(text(), 'look at the fixture');
    await send(FAILURE(RESPONSE, CHOICES.concat('fix')));
    assert.ok(shown(col));
    assert.equal($('.op-mark', col).textContent, 'operator');
    assert.equal($('.lrq-diag', col).textContent, 'The tests read a fixture that is not there.');
    assert.equal($('.lrq-conf', col).textContent, 'high confidence');
    assert.ok($('.lrq-conf', col).classList.contains('is-high'));
    assert.ok(col.textContent?.includes('testdata/fixture.json was never copied'));
    markdownShows(maybe('.lrq-optext', col), 'the likely cause');
    markdownShows(maybe('.lrq-recbox .lrq-optext', col), 'what the operator recommends');
    assert.ok(maybe('.lrq-diag.md', col) && maybe('.lrq-evid.md', col), 'what happened and the evidence are not in the Markdown box');
    assert.ok(!col.textContent?.includes('Access it did not have') && !col.textContent?.includes('Looked at') && !/\bnone\b/.test(col.textContent ?? ''), 'empty sections show: ' + col.textContent);
    const more = $('.lrq-more', col) as HTMLDetailsElement;
    assert.ok(!more.open);
    assert.equal($('summary', more).textContent, 'What it checked1 what else would help');
    assert.equal($('.lrq-rech', col).textContent, '★ Recommends Retry review');
    assert.ok($('.lrq-recbox', col).textContent?.includes('after the fix'));
    assert.equal($('.lrq-evid', col).textContent, 'Evidence: test.log line 12');
    assert.deepEqual(btns().map(words), ['Retry review', 'Skip', 'Feedback…', 'Ask the agent…', 'Run fix-1', 'Stop the run']);
    assert.ok(btns()[0].classList.contains('primary') && maybe('.lrq-star', btns()[0]), 'the recommended choice is not first');
    assert.equal(text().value, 'look at the fixture', 'the revision lost what was typed');
    assert.match($('.lrq-row .lrq-chip').textContent ?? '', /^★ ?operator recommends Retry review$/);
    const fix = () => $('#lrq-fix', col) as HTMLTextAreaElement;
    const undo = () => $('[data-lrq-undo]', col);
    assert.equal(fix().value, 'cp testdata/fixture.json .tmp/');
    assert.equal(fix().rows, 2);
    assert.equal($('label[for="lrq-fix"]', col).textContent, 'Its commands. Edit them before you run it, if they need to.');
    assert.ok(!shown(undo()));
    const box = $('.lrq-fixbox', col).textContent ?? '';
    assert.ok(box.includes('fix-1') && box.includes('shell step') && box.includes('copy the fixture'), box);
    assert.ok(box.includes('Then it verifies, in the same step:test -f .tmp/fixture.json'), box);
    assert.ok(box.includes('To revert it:rm .tmp/fixture.json'), box);
    assert.ok(box.includes('What it checked before proposing it:the fixture is in testdata'), box);

    // An edit to the fix survives another revision and can be undone, and
    // Run fix posts it.
    type(fix(), 'cp testdata/fixture.json .tmp/fixture.json');
    assert.ok(shown(undo()), 'Undo my edit does not show once the fix was edited');
    more.open = true;
    await send(FAILURE({ ...RESPONSE, would_help: ['the CI log', 'the runner'] }, CHOICES.concat('fix')));
    assert.equal(fix().value, 'cp testdata/fixture.json .tmp/fixture.json', 'the revision lost the edit to the fix');
    assert.ok(shown(undo()));
    assert.ok(($('.lrq-more', col) as HTMLDetailsElement).open, 'the revision folded what it checked');
    await click(undo());
    assert.equal(fix().value, 'cp testdata/fixture.json .tmp/');
    assert.ok(!shown(undo()));
    type(fix(), 'cp testdata/fixture.json .tmp/fixture.json');
    await click(choice('Run fix-1'));
    assert.deepEqual(
      asked.map((r) => r.body),
      [{ id: 'f1', action: 'fix', text: 'cp testdata/fixture.json .tmp/fixture.json' }],
    );
    await send({ type: 'closed', id: 'f1' });

    // F runs the fix as proposed, with no text.
    await send(FAILURE(RESPONSE, CHOICES.concat('fix'), 'f2'));
    await key(document.activeElement, 'f');
    assert.deepEqual(asked[1].body, { action: 'fix', id: 'f2' });
    await send({ type: 'closed', id: 'f2' });

    // A response that found no answer says what would help first, open.
    await send(FAILURE({ verdict: 'give_up', what_happened: 'The investigation found no answer.', would_help: ['the CI log'], looked_at: ['test.log'] }, CHOICES, 'f3'));
    assert.equal($('.lrq-opstate', col).textContent, 'Found no answer');
    assert.equal($('.lrq-help', col).textContent, 'What would helpthe CI log');
    assert.equal(maybe('.lrq-more', col), null);
    assert.ok(col.textContent?.includes('test.log'));
    assert.equal($('.lrq-row .lrq-chip').textContent, 'operator found no answer');
    assert.equal(maybe('.lrq-star', $('.lrq-foot')), null);
    await key(document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'f3' });
    assert.ok(ov.hidden && $('#requests').hidden, 'the failures stay');
  }));

test('the Ask Operator view asks a question, shows it waiting, then under Past questions with its transcript', () =>
  op(async ({ document, send, serve, asked, $, maybe, click, named, shown, go }) => {
    serve((r) => {
      if (r.is === 'ask') return { answer: 'It waits on **review**.', path: '/tmp/runs/ship-1/operator/answers/1.md' };
      if (r.is === 'transcript' && r.params.get('n') === '7') return { transcript: '### thought\n\nThe run waits on review.\n\n' + MARKDOWN };
      return PASS;
    });
    await send({ type: 'snapshot', run: RUN, steps: [{ name: 'review', path: 'review', kind: 'agent', status: 'running' }], requests: [], limits: {} });
    await go('#overview~operator', 'operator');
    const panel = $('.opview');
    assert.ok(shown(panel));
    assert.equal(panel.dataset.el, 'operator');
    assert.equal(panel.getAttribute('aria-label'), "The run's operator");
    assert.equal(document.body.dataset.rail, 'off', 'the Ask Operator view does not replace the Line');
    assert.equal($('.lop-head', panel).textContent, 'operator watches the run');
    assert.equal($('.lop-note', panel).textContent, 'The run started.');
    assert.ok($('.lop-idle', panel).textContent?.includes('idle'));
    assert.ok(!shown(named(panel, 'Self-reflect')), 'Self-reflect shows while the run goes');
    const box = $('.lop-box', panel) as HTMLTextAreaElement;
    assert.ok(shown(box));
    assert.equal($('label[for="lop-box"]', panel).textContent, 'Ask the operator about the run');
    assert.ok(!shown($('.lop-queue', panel)) && !shown($('.lop-past', panel)) && !shown($('.lop-hist', panel)), 'empty sections show');

    // An empty question posts nothing.
    box.value = '  ';
    await click($('.lop-ask button[type="submit"]', panel));
    assert.equal(asked.length, 0);

    // A question asked shows one status line under the box while its turn
    // waits, never in Queued, then only its answer under Past questions.
    box.value = 'why is the run slow?';
    await click($('.lop-ask button[type="submit"]', panel));
    assert.deepEqual(
      asked.map((r) => r.body),
      [{ question: 'why is the run slow?' }],
    );
    assert.equal(box.value, '', 'the answered question stays in the box');
    const queued = { id: 't3', kind: 'answer', ask: 'why is the run slow?', queued: iso(0) };
    await send({ type: 'op_work', work: { queue: [queued] } });
    assert.equal($('.lop-pending .lop-q', panel).textContent, 'why is the run slow?');
    const status = $('.lop-pending .lop-status.is-queued', panel);
    assert.equal(status.getAttribute('role'), 'status');
    assert.equal($('.lop-now', status).textContent, 'queued');
    assert.equal($('.lop-pop', status).textContent, 'It waits for the turn before it.');
    assert.ok(!shown($('.lop-queue', panel)), 'the waiting question shows under Queued as well');
    await send({ type: 'op_turn', turn: { ...queued, id: '', n: 7, started: queued.queued, ended: iso(0), outcome: 'done', result: 'It waits on **review**.' } });
    await send({ type: 'op_work', work: {} });
    assert.equal(maybe('.lop-pending .lop-status', panel), null, 'the status line stays once the answer came');
    const past = $('.lop-past details', panel) as HTMLDetailsElement;
    assert.ok(shown(past));
    assert.equal($('.lop-what', past).textContent, 'why is the run slow?');
    assert.equal($('.lop-out', past).textContent, 'answered');
    assert.ok(past.classList.contains('is-done'));
    past.open = true;
    assert.ok($('.lop-a', past).textContent?.includes('It waits on review.'));
    assert.ok(maybe('.lop-a .op-mark', past));
    const how = $('.lop-how', past) as HTMLDetailsElement;
    assert.ok(!how.open, 'the answer has no closed fold of how the operator got there');
    assert.equal($('summary', how).textContent, 'How the operator got there');
    how.open = true;
    how.dispatchEvent(new document.defaultView!.Event('toggle'));
    await send({ type: 'op_work', work: {} });
    assert.ok($('.lop-howbody', how).textContent?.includes('The run waits on review.'));
    markdownShows(maybe('.lop-howbody > .md', how), 'the transcript');

    // A question the operator could not answer says why under the box,
    // and stays in it.
    serve((r) => (r.is === 'ask' ? [409, { error: 'the operator is busy' }] : PASS));
    box.value = 'again?';
    await click($('.lop-ask button[type="submit"]', panel));
    assert.equal($('.lop-ask .lrq-msg', panel).textContent, 'the operator is busy');
    assert.equal(box.value, 'again?');
    // Ctrl+Enter asks too.
    serve((r) => (r.is === 'ask' ? { answer: 'ok' } : PASS));
    box.dispatchEvent(new document.defaultView!.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    await send({ type: 'op_work', work: {} });
    assert.equal(asked.length, 3);
    assert.equal(box.value, '');
    assert.equal($('.lop-ask .lrq-msg', panel).textContent, '');
  }));

test('once the run ended, Self-reflect and a question wait with a Stop that ends them, and once looprail stopped serving the page both are greyed out', () =>
  op(async ({ w, send, serve, asked, held, $, $$, maybe, click, named, shown, go, tick }) => {
    let ended = false;
    let reflected = 0;
    const done = (n: number, kind: string, more: object) => ({ n, kind, queued: iso(0), started: iso(0), ended: iso(0), outcome: 'done', ...more });
    serve((r) => {
      if (r.is === 'reflect') {
        reflected++;
        return HOLD;
      }
      if (r.is === 'ask' && ended) return HOLD;
      if (r.is === 'ask') return { answer: 'It waits on **review**.' };
      if (r.is === 'transcript') return { transcript: 'It looked.' };
      return PASS;
    });
    await send({ type: 'snapshot', run: RUN, steps: [{ name: 'review', path: 'review', kind: 'agent', status: 'running' }], requests: [], limits: {} });
    await go('#overview~operator', 'operator');
    const panel = $('.opview');
    const box = $('.lop-box', panel) as HTMLTextAreaElement;
    const submit = () => $('.lop-ask button[type="submit"]', panel) as HTMLButtonElement;
    const what = (sel: string) => $$(sel + ' .lop-done', panel).map((d) => $('.lop-what', d).textContent + ':' + $('.lop-out', d).textContent);

    // Self-reflect shows once the run ended. The run's events ended with
    // it, so the page shows the reflection waiting until its reply comes,
    // and then the reflection the reply's turn holds.
    await send({ type: 'run', run: { ...RUN, state: 'done', exit: 1, verdict: 'a step failed' } });
    ended = true;
    const reflect = named(panel, 'Self-reflect');
    assert.ok(reflect && shown(reflect), 'Self-reflect does not show once the run ended');
    assert.equal(reflect.title, 'Have the operator look back at the run and say how the looprail could be faster or more reliable');
    await click(reflect);
    assert.equal(reflected, 1);
    assert.equal(held.length, 1);
    assert.ok(maybe('.lop-reflect .lop-status', panel), "the reflection's status line");
    assert.ok(maybe('.lop-reflect .lop-stop', panel) && !shown($('.lop-reflection', panel)) && reflect.disabled);
    // A second click while it waits posts nothing.
    await click(reflect);
    assert.equal(reflected, 1);
    // Its Stop aborts the post, which ends the turn, and it shows as stopped.
    await click($('.lop-reflect .lop-stop', panel));
    assert.equal(held.length, 0);
    assert.equal(maybe('.lop-reflect .lop-status', panel), null);
    assert.ok(!reflect.disabled);
    assert.equal($('.lop-reflect .lrq-msg', panel).textContent, '');
    assert.deepEqual(what('.lop-hist'), ['reflection on the run:stopped']);
    $('.lop-hist .lop-done', panel).setAttribute('open', '');
    assert.equal($('.lop-hist .lop-donebody', panel).textContent, 'Stopped by you before it answered.');
    await click(reflect);
    assert.equal(reflected, 2);
    assert.ok(maybe('.lop-reflect .lop-status', panel));
    const result = '# Reflection\n\nreview failed twice on a missing fixture.';
    await held[0].give(200, { reflection: result, path: '/tmp/runs/ship-1/operator/reflection.md', turn: done(8, 'reflection', { result }) });
    assert.ok(shown($('.lop-reflection', panel)));
    assert.equal(maybe('.lop-reflect .lop-status', panel), null, 'the reflection keeps its status line');
    assert.ok(maybe('.lop-reflection :is(h1, h2, h3, h4)', panel) && $('.lop-reflection', panel).textContent?.includes('missing fixture'));
    assert.ok(maybe('.lop-reflection > .op-mark', panel));
    assert.ok(maybe('.lop-reflection .lop-how', panel), 'the reflection folds no transcript');
    assert.deepEqual(what('.lop-hist'), ['reflection on the run:done', 'reflection on the run:stopped']);

    // A question asked once the run ended shows waiting with its Stop,
    // which ends it; asked again, its answer.
    box.value = 'and now?';
    await click(submit());
    assert.equal(held.length, 1);
    assert.equal($('.lop-pending .lop-q', panel).textContent, 'and now?');
    assert.ok(submit().disabled, 'Ask stays pressable while the question waits');
    await click($('.lop-pending .lop-stop', panel));
    assert.equal(maybe('.lop-pending .lop-status', panel), null);
    assert.equal($('.lop-out', $('.lop-past details', panel)).textContent, 'stopped');
    assert.equal(box.value, 'and now?');
    assert.equal($('.lop-ask .lrq-msg', panel).textContent, '');
    await click(submit());
    assert.ok(maybe('.lop-pending .lop-status', panel));
    await held[0].give(200, { answer: 'It failed on review.', path: '/tmp/runs/ship-1/operator/answers/2.md', turn: done(9, 'answer', { ask: 'and now?', result: 'It failed on **review**.' }) });
    assert.equal(maybe('.lop-pending .lop-status', panel), null);
    const newest = $('.lop-past details', panel) as HTMLDetailsElement;
    assert.equal($('.lop-what', newest).textContent, 'and now?');
    assert.equal($('.lop-out', newest).textContent, 'answered');
    assert.equal($$('.lop-past .lop-done', panel).length, 2);
    newest.open = true;
    assert.ok($('.lop-a', newest).textContent?.includes('It failed on review.'));
    // With no turn in the reply, the page keeps the turn the reply stands for.
    await click(reflect);
    await held[0].give(200, { reflection: 'Faster next time.' });
    assert.equal($('.lop-reflection', panel).textContent?.includes('Faster next time.'), true);
    assert.deepEqual(what('.lop-hist')[0], 'reflection on the run:done');

    // Once looprail stopped serving the page, its events drop: Self-reflect
    // and the ask box are greyed out, with a tooltip and a note that name
    // looprail runs reflect and looprail runs ask, and nothing posts.
    const gone = $('.lop-gone', panel);
    assert.ok(!shown(gone) && !reflect.disabled && !box.disabled, 'the page is greyed out while looprail serves it');
    assert.equal(gone.getAttribute('role'), 'status');
    const feed = w.feed as unknown as { onerror(): void };
    feed.onerror();
    await tick(40);
    assert.ok(reflect.disabled && shown(reflect));
    assert.ok(reflect.title.includes('looprail runs reflect /tmp/runs/ship-1'), reflect.title);
    assert.ok(shown(box) && box.disabled && submit().disabled && submit().title.includes('looprail runs ask'));
    assert.ok($('.lop-ask', panel).classList.contains('is-gone'));
    assert.ok(shown(gone));
    assert.equal(gone.textContent, 'looprail stopped serving this page. Run looprail runs reflect /tmp/runs/ship-1 (or looprail runs ask) instead.');
    assert.deepEqual(
      [...gone.querySelectorAll('code')].map((c) => c.textContent),
      ['looprail runs reflect /tmp/runs/ship-1', 'looprail runs ask'],
    );
    const before = asked.length;
    box.value = 'still there?';
    await click(reflect);
    await click(submit());
    box.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    await tick(40);
    assert.equal(asked.length, before, 'a greyed-out button posted');
    assert.ok(!panel.textContent?.includes('TypeError'));
  }));

test('a post that reaches no server once the run ended marks looprail gone, and greys out Self-reflect, the ask box and the title', () =>
  op(async ({ w, document, send, serve, asked, $, maybe, click, named, shown, go }) => {
    serve((r) => {
      if (r.is === 'transcript' || r.is === 'note') return PASS;
      throw new w.TypeError('Failed to fetch');
    });
    const live = w.looprail.live;
    const run = { ...RUN, state: 'done', exit: 1, verdict: 'a step failed', retitle: true };
    await send({ type: 'snapshot', run, steps: [{ name: 'code', path: 'code', kind: 'agent', status: 'failed' }], requests: [], limits: {} });
    const feed = w.feed as unknown as { readyState: number };
    assert.ok(live.over() && !live.gone() && feed.readyState === 1, "the ended run's page does not follow looprail");
    const pen = () => $('.vtitle .retitle') as HTMLButtonElement;
    assert.ok(shown(pen()) && !pen().disabled, 'the pencil does not show on the ended run');

    await go('#overview~operator', 'operator');
    const panel = $('.opview');
    const reflect = named(panel, 'Self-reflect');
    assert.ok(reflect && shown(reflect) && !reflect.disabled);
    await click(reflect);
    assert.ok(live.gone(), 'the failed post did not mark looprail gone');
    assert.ok(reflect.disabled);
    assert.equal(asked.length, 1);
    assert.equal(feed.readyState, 2, 'the page still follows looprail once it is gone');
    assert.ok(document.body.classList.contains('gone'));
    assert.ok(!document.body.textContent?.includes('TypeError'));
    assert.equal($('.lop-reflect .lrq-msg', panel).textContent, '');
    assert.ok(reflect.title.includes('looprail runs reflect /tmp/runs/ship-1'));
    const box = $('.lop-box', panel) as HTMLTextAreaElement;
    const ask = $('.lop-ask button[type="submit"]', panel) as HTMLButtonElement;
    assert.ok(box.disabled && ask.disabled && ask.title.includes('looprail runs ask'));
    assert.ok(shown($('.lop-gone', panel)) && $('.lop-gone', panel).textContent?.includes('looprail runs reflect /tmp/runs/ship-1'));
    assert.equal(maybe('.lop-reflect .lop-status', panel), null, 'the failed reflection still waits');
    assert.ok($('#runbar .runtext').textContent?.includes('looprail stopped serving this page.'));

    // The title no longer opens, and its pencil is greyed out.
    await go('#overview~line', 'line');
    assert.ok(shown(pen()) && pen().disabled);
    assert.ok(pen().title.includes('looprail stopped serving this page'));
    assert.equal(pen().getAttribute('aria-label'), pen().title);
    const title = $('.vtitle .runtitle');
    assert.equal(title.getAttribute('role'), null);
    assert.equal(title.title, pen().title);
    await click(pen());
    await click(title);
    assert.ok(!shown(maybe('.vtitle .titlefield')), 'the title field opened once looprail stopped');
    assert.equal(asked.length, 1, 'a greyed-out control posted');
  }));

test("the Ask Operator view shows the operator's latest status update, the earlier ones folded, and a status turn in words", () =>
  op(async ({ w, send, $, $$, maybe, shown, go }) => {
    const run = (o: object) => ({ ...RUN, operator: { state: 'running', ask: true, ...o } });
    await send({ type: 'snapshot', run: run({}), steps: [{ name: 'code', path: 'code', kind: 'agent', status: 'running' }], requests: [], limits: {} });
    await go('#overview~operator', 'operator');
    const panel = $('.opview');

    // A run with no update shows no block for one.
    const block = $('.lop-update', panel);
    assert.equal(block.dataset.el, 'operator-update');
    assert.equal(block.getAttribute('aria-label'), "The operator's latest status update");
    assert.ok(!shown(block) && !block.children.length);

    // The first update, with no estimate, shows as the operator's, its
    // detail as Markdown and its worries as text.
    const first = { headline: 'Coding the parser.', detail: 'The coder is on its **second** try.\n\n' + MARKDOWN, worries: ['<b>a flaky test</b>', 'the disk fills'], confidence: 'medium' };
    await send({ type: 'run', run: run({ status: first }) });
    const now = () => $('.lop-upnow', block);
    assert.ok(shown(block));
    assert.equal($('.op-mark', now()).textContent, 'operator');
    assert.equal($('.lop-headline', now()).textContent, 'Coding the parser.');
    markdownShows(maybe('.lop-detail', now()), "the update's detail");
    assert.deepEqual(
      $$('.lop-worries li', now()).map((li) => li.textContent),
      ['<b>a flaky test</b>', 'the disk fills'],
    );
    assert.equal(maybe('.lop-worries b', now()), null);
    assert.equal($('.lop-worries .lop-upsub', now()).textContent, 'What worries it');
    assert.equal($('.lop-etaw', now()).textContent, 'unknown');
    assert.equal($('.lop-conf', now()).textContent, 'medium confidence');
    assert.equal(maybe('.lop-etamore', now()), null);
    assert.equal(maybe('.lop-earlier', block), null);

    // A second update says the time left as of now, and folds the first
    // under it.
    const at = w.Date.now();
    const eta = {
      from: new Date(at + 12 * 60e3 - 5000).toISOString(),
      to: new Date(at + 20 * 60e3 - 5000).toISOString(),
      basis: 'two steps left, each about 5 min',
      source: 'operator',
      check: 'looprail counts 40 to 70 min',
    };
    const second = { headline: 'Testing the parser.', worries: [], eta, confidence: 'high' };
    await send({ type: 'run', run: run({ status: second, statuses: [first] }) });
    assert.equal($('.lop-headline', now()).textContent, 'Testing the parser.');
    assert.equal(maybe('.lop-detail', now()), null);
    assert.equal(maybe('.lop-worries', now()), null);
    assert.equal($('.lop-etaw', now()).textContent, 'about 12 to 20 min more');
    assert.equal($('.lop-etaw', now()).dataset.to, eta.to);
    assert.equal($('.lop-conf', now()).textContent, 'high confidence');
    assert.equal($('.lop-basis', now()).textContent, 'two steps left, each about 5 min');
    assert.equal($('.lop-by', now()).textContent, "operator's own");
    assert.equal($('.lop-check', now()).textContent, 'Check: looprail counts 40 to 70 min');
    const fold = () => $('.lop-earlier', block) as HTMLDetailsElement;
    assert.ok(!fold().open);
    assert.equal($('summary', fold()).textContent, 'Earlier updates 1');
    fold().open = true;
    const olds = () => $$('.lop-upold', fold());
    assert.equal($('.lop-headline', olds()[0]).textContent, 'Coding the parser.');
    assert.equal($('.lop-etaw', olds()[0]).textContent, 'unknown');
    assert.equal(maybe('.op-mark', olds()[0]), null);

    // A third keeps the fold open, newest first.
    await send({ type: 'run', run: run({ status: { headline: 'Reviewing.' }, statuses: [first, second] }) });
    assert.ok(fold().open);
    assert.deepEqual(
      olds().map((e) => $('.lop-headline', e).textContent),
      ['Testing the parser.', 'Coding the parser.'],
    );
    assert.match($('.lop-etaw', olds()[0]).textContent ?? '', /^ends \d\d:\d\d to \d\d:\d\d$/);
    assert.equal($('.lop-etaw', now()).textContent, 'unknown');
    assert.equal(maybe('.lop-conf', now()), null);

    // Once the run ended the latest estimate says finished.
    await send({ type: 'run', run: { ...run({ status: second, statuses: [first] }), state: 'done', exit: 0 } });
    assert.equal($('.lop-etaw', now()).textContent, 'finished');

    // A status turn is named in words where the operator's turns are.
    await send({ type: 'run', run: run({ status: second, statuses: [first] }) });
    const started = iso(0);
    const turn = { id: 's1', kind: 'status', queued: started, started, lines: [] };
    await send({ type: 'op_work', work: { running: [turn] } });
    assert.equal($('.lop-turn strong', panel).textContent, 'writing a status update');
    await send({ type: 'op_turn', turn: { ...turn, id: '', n: 3, lines: undefined, ended: iso(0), outcome: 'done' } });
    await send({ type: 'op_work', work: {} });
    assert.equal($('.lop-hist .lop-what', panel).textContent, 'status update');
    assert.equal($('.lop-hist .lop-out', panel).textContent, 'done');
  }));

test('the estimate of the latest update counts down, then runs out', () =>
  op(async ({ w, send, $, go, tick }) => {
    const at = w.Date.now();
    const eta = { from: new Date(at + 30e3).toISOString(), to: new Date(at + 2 * 60e3).toISOString(), basis: 'one step left', source: 'computed' };
    await send({ type: 'snapshot', run: { ...RUN, operator: { state: 'running', ask: true, status: { headline: 'Testing.', eta } } }, steps: [], requests: [], limits: {} });
    await go('#overview~operator', 'operator');
    const words = () => $('.lop-upnow .lop-etaw').textContent;
    assert.equal(words(), 'up to 2 min more');
    assert.equal($('.lop-upnow .lop-by').textContent, 'computed');
    assert.equal($('.lop-upnow .lop-basis').textContent, 'one step left');
    await tick(75e3);
    assert.equal(words(), 'up to 1 min more');
    assert.ok(!$('.lop-upnow .lop-etamore').hidden);
    await tick(60e3);
    assert.equal(words(), 'unknown');
    assert.ok($('.lop-upnow .lop-etamore').hidden, 'what the estimate rested on shows once it ran out');
  }));

test('the operator at work: the column and the chip while it investigates, starts or waits, Stop, Now and Queued, and the swap to its response', () =>
  op(async ({ send, serve, asked, $, $$, maybe, click, named, shown, go, tick }) => {
    serve((r) => {
      if (r.is === 'stop') return { ok: true };
      if (r.is === 'transcript' && r.params.get('n') === '5') return { transcript: '### tool\n\ncall: log_read\n\n### message\n\nThe build ran out of memory.\n' };
      return PASS;
    });
    const stops = () => asked.filter((r) => r.is === 'stop').map((r) => r.body.id);
    const opview = '#overview~operator';
    const ov = $('.lrq-ov');
    const sheet = $('.lrq-sheet');
    const col = $('.lrq-opcol');
    const row = (id: string) => $('.lrq-row[data-lrq-open="' + id + '"]');
    const chip = (id: string) => $('.lrq-chip', row(id));
    const labels = () => $$('.lrq-foot .lrq-btn').map((b) => $(':scope > span:not(.lrq-star)', b).textContent);

    // The run starts with no operator.
    await send({ type: 'snapshot', run: { state: 'running', loop: 'ship' }, steps: [{ name: 'code', path: 'code', kind: 'agent', status: 'running' }], requests: [], limits: {} });

    // A page that opens mid-turn gets the trail so far, and the new
    // failure's modal opens with the operator at work beside the evidence.
    const started = iso(-42000);
    const failure = (operator: unknown) => ({ id: 'f1', kind: 'question', step: 'code', path: 'code', ask: 'Step code failed.', choices: ['retry', 'skip', 'stop'], failure: { error: 'exit 137', operator } });
    const turn = { id: 't1', kind: 'investigation', step: 'code', queued: started, started, n: 5, lines: [{ n: 0, kind: 'thought', text: 'Looking at the log first. Then the memory.' }] };
    const run = { state: 'running', loop: 'ship', dir: '/tmp/runs/ship-1', operator: { state: 'running', ask: true, stop: true } };
    await send({ type: 'snapshot', run, steps: [{ name: 'code', path: 'code', kind: 'agent', status: 'failed' }], requests: [failure(undefined)], limits: {}, work: { current: turn } });
    assert.ok(!ov.hidden && shown(col) && !$('.lrq-main').classList.contains('is-solo'), "the modal does not show the operator's column");
    assert.ok($('.lrq-opstate', col).textContent?.startsWith('Investigating'));
    assert.ok(maybe('.lrq-opstate .lrq-spin', col));
    assert.match($('.lrq-clock', col).textContent ?? '', /^4\ds$/);
    assert.equal($('.lrq-now', col).textContent, 'Looking at the log first.');
    assert.equal($$('.lrq-st', col).length, 1);
    assert.equal($('.lrq-st.is-thought .lrq-stt', col).textContent, 'Looking at the log first. Then the memory.');
    assert.equal($('.lrq-st.is-thought .lrq-stm', col).textContent, '“');
    assert.equal($('.lrq-steps', col).getAttribute('aria-label'), 'What the operator did so far');
    assert.match(col.textContent ?? '', /answer below whenever you are ready/);
    // Its clock ticks.
    const clock = $('.lrq-clock', col).textContent;
    await tick(10000);
    assert.notEqual($('.lrq-clock', col).textContent, clock);

    // A tool call shows as plain words, live, in the column and on the chip.
    const first = $('.lrq-st', col);
    await send({ type: 'op_line', id: 't1', op_line: { n: 1, kind: 'tool', text: 'call: mcp__looprail-operator__log_read' } });
    assert.equal($('.lrq-now', col).textContent, 'Reading the log of code');
    assert.equal($$('.lrq-st', col).length, 2);
    assert.equal($('.lrq-st', col), first, 'the first step was drawn anew');
    assert.equal($('.lrq-st.is-now .lrq-stt', col).textContent, 'Reading the log of code');
    assert.equal($('.lrq-st.is-now .lrq-stm', col).textContent, '…');
    await send({ type: 'op_line', id: 't1', op_line: { n: 1, kind: 'tool', text: 'done: mcp__looprail-operator__log_read' } });
    assert.equal($$('.lrq-st', col).length, 2);
    assert.equal($('.lrq-st.is-now .lrq-stm', col).textContent, '✓');
    const watch = $('[data-lrq-watch]', col);
    assert.equal(watch.getAttribute('href'), opview);
    assert.equal(watch.textContent, 'Watch it work');

    // Answer later leaves the failure in the bar with the operator's chip.
    await click($('.lrq-x', sheet));
    assert.ok(ov.hidden);
    assert.match(chip('f1').textContent ?? '', /^operator · reading the log of code/);
    assert.ok(maybe('.lrq-spin', chip('f1')) && chip('f1').classList.contains('is-working'));

    // Stop investigating posts the turn's id.
    await click(row('f1'));
    await click(named(col, 'Stop investigating'));
    assert.deepEqual(stops(), ['t1']);

    // A turn that left the queue but has not started shows as starting,
    // and stops by its id; one queued behind another shows as queued.
    await send({ type: 'op_work', work: { current: { id: 't9', kind: 'investigation', step: 'code', queued: started } } });
    assert.equal($('.lrq-opstate', col).textContent, 'Starting to investigate');
    assert.ok(maybe('.lrq-opstate .lrq-ring', col));
    assert.equal(chip('f1').textContent, 'operator · starting');
    await click(named(col, 'Stop investigating'));
    assert.deepEqual(stops(), ['t1', 't9']);
    await send({ type: 'op_work', work: { current: { id: 't8', kind: 'note', step: 'review', queued: started, started }, queue: [{ id: 't9', kind: 'investigation', step: 'code', queued: started }] } });
    assert.equal($('.lrq-opstate', col).textContent, 'Queued behind writing a note on review');
    assert.equal(chip('f1').textContent, 'operator · queued');
    // An investigation that runs beside a note is found among the running
    // turns, and works.
    const beside = { id: 't8', kind: 'note', step: 'review', queued: started, started };
    await send({ type: 'op_work', work: { current: beside, running: [beside, { id: 't9', kind: 'investigation', step: 'code', queued: started, started }] } });
    assert.ok($('.lrq-opstate', col).textContent?.startsWith('Investigating'));
    assert.ok(maybe('.lrq-spin', chip('f1')));
    await send({ type: 'op_work', work: { current: turn } });
    await click(maybe('[data-lrq-watch]', col));
    assert.ok(ov.hidden, 'Watch it work did not close the modal');

    // The Ask Operator view shows Now with the live trail, the tool line
    // ending in place, and Queued with its own Stop.
    await go(opview, 'operator');
    const view = $('.opview');
    assert.ok($('.lop-turn', view).textContent?.includes('investigating code'));
    const feed = () => $('.lop-feed', view);
    assert.equal(feed().getAttribute('aria-label'), 'What the operator does');
    assert.ok(maybe('.lv-thought', feed()));
    await send({ type: 'op_line', id: 't1', op_line: { n: 2, kind: 'tool', text: 'call: mcp__looprail-operator__fs_read' } });
    await send({ type: 'op_line', id: 't1', op_line: { n: 2, kind: 'tool', text: 'done: mcp__looprail-operator__fs_read' } });
    assert.equal($$('.lv-tool', feed()).length, 1);
    assert.ok(maybe('.lv-tool.lv-done', feed()), 'the tool line did not end in place');
    // A message shows as Markdown once a line after it says it is whole.
    await send({ type: 'op_line', id: 't1', op_line: { n: 3, kind: 'message', text: MARKDOWN } });
    assert.equal(maybe('.lv-message .md', feed()), null, 'a message still streaming shows as Markdown');
    assert.ok(maybe('.lv-thought .md', feed()), 'a whole thought does not show as Markdown');
    await send({ type: 'op_line', id: 't1', op_line: { n: 4, kind: 'tool', text: 'call: mcp__looprail-operator__fs_tree' } });
    markdownShows(maybe('.lv-message .md', feed()), "the operator's message");
    await send({ type: 'op_work', work: { current: { ...turn, lines: undefined }, queue: [{ id: 't2', kind: 'note', step: 'review', queued: iso(0) }] } });
    assert.equal($$('.lv-l', feed()).length, 4, 'the trail lost its lines when the queue changed');
    const queued = $('.lop-queue', view);
    assert.ok(shown(queued));
    assert.ok(queued.textContent?.includes('writing a note on review · queued'));
    await click(named(queued, '✕ stop'));
    assert.deepEqual(stops(), ['t1', 't9', 't2']);

    // Every turn the operator takes at once shows in Now, each with its own
    // trail and Stop, a note on several steps with those steps; Stop ends
    // only the turn it is on.
    const runs = () => $$('.lop-run', view);
    const had = $$('.lv-l', runs()[0]).length;
    const note = { id: 't3', kind: 'note', step: 'review', steps: ['review', 'docs'], queued: started, started };
    await send({ type: 'op_work', work: { current: { ...turn, lines: undefined }, running: [{ ...turn, lines: undefined }, note] } });
    assert.equal(runs().length, 2);
    assert.ok(runs()[1].textContent?.includes('writing a note on review, docs'));
    assert.deepEqual(
      $$('.lop-steps li', runs()[1]).map((l) => l.textContent),
      ['review', 'docs'],
    );
    assert.equal($('.lop-steps', runs()[1]).getAttribute('aria-label'), 'The steps it writes a note on');
    assert.equal($('.lv-more', runs()[1]).textContent, 'It is starting the turn.');
    assert.equal($$('.lv-l', runs()[0]).length, had, 'the first turn lost its lines when a second started');
    await send({ type: 'op_line', id: 't3', op_line: { n: 0, kind: 'thought', text: 'Both steps passed.' } });
    assert.ok(maybe('.lv-thought', runs()[1]));
    assert.equal($$('.lv-l', runs()[0]).length, had, "the note's line went to the first turn");
    await click(named(runs()[1], '✕ stop'));
    assert.deepEqual(stops(), ['t1', 't9', 't2', 't3']);
    await send({ type: 'op_work', work: { current: { ...turn, lines: undefined }, running: [{ ...turn, lines: undefined }] } });
    assert.equal(runs().length, 1);
    assert.ok(runs()[0].textContent?.includes('investigating code'));
    assert.equal($$('.lv-l', runs()[0]).length, had);

    // The response takes the column's place, with how it got there folded.
    await go('#overview~line', 'line');
    await click(row('f1'));
    const response = { verdict: 'answer', what_happened: 'The build ran out of memory.', likely_cause: 'a leak', confidence: 'medium', recommended: { choice: 'retry' } };
    await send({ type: 'op_turn', turn: { ...turn, id: '', lines: undefined, ended: new Date(Date.parse(started) + 14000).toISOString(), outcome: 'done', verdict: 'answer', result: 'The build ran out of memory.' } });
    await send({ type: 'op_work', work: {} });
    await send({ type: 'request', request: failure(response) });
    assert.equal(maybe('.lrq-steps', col), null);
    assert.equal($('.lrq-diag', col).textContent, 'The build ran out of memory.');
    assert.equal($('.lrq-opstate', col).textContent, 'Looked into it in 14s');
    assert.match(chip('f1').textContent ?? '', /^★ ?operator recommends Retry code$/);
    const how = $('.lop-how', col) as HTMLDetailsElement;
    assert.ok(!how.open);
    assert.equal($('summary', how).textContent, 'How the operator got there');
    how.open = true;
    how.dispatchEvent(new (how.ownerDocument.defaultView as Window & typeof globalThis).Event('toggle'));
    await tick(40);
    assert.ok($('.lop-howbody', how).textContent?.includes('The build ran out of memory.'));

    // A stopped investigation leaves the choices as they are, saying so.
    await send({ type: 'request', request: { ...failure({ verdict: 'stopped', what_happened: 'A person stopped the operator before it answered.' }), id: 'f2', step: 'review', path: 'review' } });
    assert.equal(chip('f2').textContent, 'operator stopped');
    await click($('.lrq-tab[data-value="f2"]', sheet));
    assert.equal($('#lrq-title').textContent, 'review failed');
    assert.equal($('.lrq-opstate', col).textContent, 'You stopped it');
    assert.equal(maybe('.lrq-star', $('.lrq-foot')), null);
    assert.deepEqual(labels(), ['Retry review', 'Skip', 'Stop the run']);
    await click($('.lrq-x', sheet));

    // History lists the investigation with how it ended.
    await go(opview, 'operator');
    const hist = $('.lop-hist details', view);
    assert.ok(shown(hist));
    assert.equal($('.lop-what', hist).textContent, 'investigation of code');
    assert.equal($('.lop-out', hist).textContent, 'answered');
    assert.ok(maybe('.lop-idle', view), 'the view does not say the operator is idle');
  }));

test("a status line's popover shows the turn's last lines, and a tap on the line opens it", () =>
  op(async ({ send, serve, $, $$, maybe, click, go, held }) => {
    serve((r) => (r.is === 'ask' ? HOLD : PASS));
    await send({ type: 'snapshot', run: RUN, steps: [], requests: [], limits: {} });
    await go('#overview~operator', 'operator');
    const box = $('.lop-box') as HTMLTextAreaElement;
    box.value = 'how far?';
    await click($('.lop-ask button[type="submit"]'));
    const lines = Array.from({ length: 7 }, (_, n) => ({ n, kind: 'thought', text: 'Thinking ' + n + '.' }));
    const t = { id: 't4', kind: 'answer', ask: 'how far?', queued: iso(0), started: iso(0), lines };
    await send({ type: 'op_work', work: { running: [t] } });
    const status = $('.lop-pending .lop-status');
    assert.equal($('.lop-now', status).textContent, 'thinking 6');
    assert.deepEqual(
      $$('.lop-pop .lv-l', status).map((l) => /Thinking \d\./.exec(l.textContent ?? '')?.[0]),
      ['Thinking 2.', 'Thinking 3.', 'Thinking 4.', 'Thinking 5.', 'Thinking 6.'],
    );
    assert.equal(maybe('.lop-stop', status), null, 'a question of a run whose operator does not stop shows Stop');
    assert.ok(!status.classList.contains('is-open'));
    await click($('.lop-doing', status));
    assert.ok(status.classList.contains('is-open'));
    await click($('.lop-doing', status));
    assert.ok(!status.classList.contains('is-open'));
    assert.equal(held.length, 1);
  }));
