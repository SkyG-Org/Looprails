// The component tests of live-outputs.ts, which TestLiveComponents in
// render runs in jsdom on the live page of ship.toml: what the run
// produced shows once it is over, and not while it goes nor in the page's
// flow; the run bar's Outputs (n) button and the Outputs modal, a green
// dialog of the shell with a row per output, by name, its value whole, an
// agent's prose as Markdown, a log or a path as it is, a list or an object
// as looprail.json draws it, Copy and Copy all; a failed run's partial
// outputs; a secret output masked as Copy and Copy all copy it; the modal
// that waits while another modal is open and opens by itself once it
// closes, at most once per page; a page opened on a run already over, and
// a run that starts and ends with no paint between; no button for a run
// with none; and the button that stays once looprail is gone. Its size,
// focus and the value viewer, a native modal dialog, stay in
// testdata/checks/live-outputs.ts, and its green edge in
// TestTheModalTintsColourTheEdgeAndTheHead.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Case, type ComponentWindow, live } from '../../dom.ts';

// Outputs is a case on the live page of ship.toml with what it copies.
interface Outputs extends Case {
  copied: string[];
  send(message: unknown): Promise<void>;
  $(selector: string, root?: ParentNode): HTMLElement;
  maybe(selector: string, root?: ParentNode): HTMLElement | null;
  $$(selector: string, root?: ParentNode): HTMLElement[];
  // markdown is the prelude's MARKDOWN, agent text with each block the
  // page renders, and markdownShows its check that a box shows it.
  markdown: string;
  markdownShows(box: Element | null, what: string): void;
}

// The agent's report renders as Markdown; the shell step's log, which
// reads as words, does not. The reviewer's earlier try and its last reply
// are text an output a template composes is made of.
const LOG = 'Build *1.2.3* done | ok\n- 2 warnings';
const EARLIER = 'Two **nits** left:\n\n- a.go\n- b.go';
const LAST = 'Looks good now, ship it.';

function outputs(run: (c: Outputs) => Promise<void>): Promise<void> {
  return live('ship', async (c) => {
    const { w, document, tick } = c;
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
    const send = async (message: unknown) => {
      w.feed.onmessage({ data: JSON.stringify(message) });
      await tick(40);
    };
    const maybe = (selector: string, root: ParentNode = document) => root.querySelector<HTMLElement>(selector);
    const $ = (selector: string, root: ParentNode = document) => {
      const e = maybe(selector, root);
      assert.ok(e, 'no ' + selector);
      return e;
    };
    const $$ = (selector: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(selector)];
    await run({ ...c, copied, send, $, maybe, $$, markdown: prelude(w, 'MARKDOWN'), markdownShows: prelude(w, 'markdownShows') });
  });
}

// prelude is the top-level name of the page's live-prelude.ts, which a
// classic script declares in the window's global scope, not on window.
function prelude<T>(w: ComponentWindow, name: string): T {
  return (w as ComponentWindow & { eval(code: string): T }).eval(name);
}

function steps(markdown: string) {
  return [
    { name: 'code', path: 'code', kind: 'agent', status: 'passed', output: markdown + '\n' },
    { name: 'build', path: 'build', kind: 'shell', status: 'passed', output: LOG },
    { name: 'review', path: 'review', kind: 'agent-gate', status: 'passed', output: LAST, attempts: [{ status: 'failed', output: EARLIER }] },
  ];
}

function ended(exit: number, more: Record<string, unknown> = {}) {
  return { type: 'run', run: { state: 'done', loop: 'ship', dir: '/tmp/runs/ship-1', exit, verdict: exit ? 'a step failed' : 'every step passed', ...more } };
}

const running = { state: 'running', loop: 'ship', dir: '/tmp/runs/ship-1' };

// parts are the Outputs modal and the run bar's button, read off c.
function parts({ w, $, $$ }: Outputs) {
  const M = w.looprail.modal;
  const ov = () => $('.lm-ov[data-el="run-outputs"]');
  return {
    M,
    ov,
    button: () => $('#runbar .runouts-open') as HTMLButtonElement,
    close: () => $('.rout-close', ov()),
    all: () => $('.rout-all', ov()),
    rows: () => $$('.rout', ov()).map((r) => r.dataset.output + '=' + $('.rout-value, .rout-json', r).textContent),
    shown: () => M.openName() === 'run-outputs' && !ov().hidden,
  };
}

test('a page opened on a run already over shows the button only', () =>
  outputs(async (c) => {
    const { send, markdown } = c;
    const { M, ov, button, rows, shown } = parts(c);
    assert.equal(c.maybe('#runouts') ?? c.maybe('.runouts'), null, 'the page has an Outputs section in its flow');
    assert.ok(ov().hidden);
    assert.ok(!button().matches('[data-el]'));
    assert.ok(button().hidden);
    await send({ type: 'snapshot', run: ended(1, { outputs: { report: markdown, artifact: 'out/app', files: ['a', 'b'], log: LOG } }).run, steps: steps(markdown), requests: [], limits: {} });
    assert.ok(!button().hidden);
    assert.equal(button().textContent, 'Outputs (4)');
    assert.equal(M.open(), null);
    assert.ok(!M.queue.has('run-outputs'));
    button().click();
    assert.ok(shown());
    assert.equal(rows().length, 4);
  }));

test('a run that starts and ends with no paint between still opens the modal by itself', () =>
  outputs(async (c) => {
    const { w, tick, markdown } = c;
    const { button, rows, shown } = parts(c);
    w.feed.onmessage({ data: JSON.stringify({ type: 'snapshot', run: running, steps: steps(markdown), requests: [], limits: {} }) });
    w.feed.onmessage({ data: JSON.stringify(ended(0, { outputs: { report: markdown, artifact: 'out/app', files: ['a', 'b'], log: LOG } })) });
    await tick(40);
    assert.ok(shown(), 'the Outputs modal of a run that ended within a frame');
    assert.equal(button().textContent, 'Outputs (4)');
    assert.equal(rows().length, 4);
  }));

test('the Outputs modal shows, copies and masks what the run produced', () =>
  outputs(async (c) => {
    const { w, document, tick, send, copied, $, maybe, $$, markdown, markdownShows } = c;
    const { M, ov, button, close, all, rows, shown } = parts(c);
    const mask = w.looprail.values.mask;
    await send({ type: 'snapshot', run: running, steps: steps(markdown), requests: [], limits: {} });
    assert.ok(button().hidden && !M.open(), 'the outputs show while the run goes');

    // The run ends while another modal is open: the button shows at once,
    // and the Outputs modal waits its turn.
    const other = M.make({ el: 'demo', label: 'demo-t' });
    assert.ok(other);
    other.head.innerHTML = '<h2 id="demo-t">Another</h2>';
    assert.ok(other.open(null));
    await send(ended(1, { outputs: { report: markdown, artifact: 'out/app', files: ['a', 'b'], log: LOG } }));
    assert.ok(!button().hidden);
    assert.equal(button().textContent, 'Outputs (4)');
    assert.equal(M.openName(), 'demo');
    assert.ok(M.queue.has('run-outputs'));
    other.close();
    assert.ok(shown(), 'the Outputs modal once the other one closed');
    assert.ok(!M.queue.has('run-outputs'));

    // A green dialog with a labelled title, Close and Copy all in its foot,
    // and the words of a failed run's outputs.
    const sheet = $('.lm-sheet', ov());
    const title = document.getElementById(sheet.getAttribute('aria-labelledby') ?? '');
    assert.equal(sheet.getAttribute('role'), 'dialog');
    assert.equal(sheet.getAttribute('aria-modal'), 'true');
    assert.equal(title?.textContent, 'Outputs');
    assert.ok(sheet.contains(title));
    assert.equal(ov().dataset.size, 'default');
    assert.equal(ov().dataset.tint, 'out');
    assert.equal(document.activeElement, close());
    assert.ok(close().closest('.lm-foot') && all().closest('.lm-foot'));
    assert.ok($('.rout-sub', ov()).textContent?.includes('before the run failed'), $('.rout-sub', ov()).textContent ?? '');

    // A row per output, by name, its value whole, and Copy.
    const got = rows();
    assert.deepEqual(got.slice(0, 3), ['artifact=out/app', 'files=2 items: a, b', 'log=' + LOG]);
    assert.equal(got.length, 4);
    assert.ok(got[3].startsWith('report='), got[3]);
    markdownShows(maybe('.rout[data-output="report"] .rout-value', ov()), 'a prose output');
    assert.ok(maybe('.rout[data-output="artifact"] .rout-json .jv-line', ov()) && maybe('.rout[data-output="files"] .rout-json .jv-line', ov()));
    assert.ok(maybe('.rout[data-output="log"] .rout-json .jv-line', ov()));
    assert.equal(maybe('.rout[data-output="log"] .md', ov()), null, "a shell step's log renders as Markdown");
    const copies = $$('.rout-copy', ov());
    assert.equal(copies.length, 4);
    copies[1].click();
    await tick(40);
    assert.deepEqual(copied, ['[\n  "a",\n  "b"\n]']);
    assert.equal(copies[1].textContent, 'Copied');
    all().click();
    await tick(40);
    assert.equal(copied[1], JSON.stringify({ artifact: 'out/app', files: ['a', 'b'], log: LOG, report: markdown }, null, 2));

    // Close closes it, and the button opens it again.
    close().click();
    assert.equal(M.open(), null);
    assert.equal(document.activeElement, button());
    button().click();
    assert.ok(shown());
    close().click();

    // An output a template makes of agent texts, an earlier try's among
    // them, renders as Markdown; a log that quotes an agent's line does not.
    await send(ended(0, { outputs: { summary: '## Review\n\n' + markdown + '\n\n' + EARLIER + '\n\n' + LAST, quoted: LOG + '\nreviewer: ' + LAST + '\n' + LOG } }));
    button().click();
    markdownShows(maybe('.rout[data-output="summary"] .rout-value', ov()), 'a composed output');
    assert.ok($$('.rout[data-output="summary"] .rout-value strong', ov()).some((s) => s.textContent === 'nits'), "a composed output lacks the earlier try's part");
    assert.ok(maybe('.rout[data-output="quoted"] .rout-json .jv-chip', ov()), 'a long log is no chip');
    assert.equal(maybe('.rout[data-output="quoted"] .md', ov()), null, 'a log that quotes an agent renders as Markdown');
    close().click();

    // A secret's output shows masked, also when it is an agent's prose, a
    // chip of the mask; Copy and Copy all copy it, whole or nested, as the
    // mask.
    await send(ended(0, { outputs: { api_token: LAST, config: { db: { password: 'hunter2' }, user: 'me' } } }));
    button().click();
    const tok = $('.rout[data-output="api_token"]', ov());
    assert.equal(maybe('.rout-value', tok), null);
    assert.equal($('.rout-json .jv-chip', tok).textContent, mask);
    assert.ok(!tok.textContent?.includes(LAST), 'a secret agent text shows in the clear');
    const secrets = $$('.rout-copy', ov());
    const before = copied.length;
    secrets[0].click();
    await tick(40);
    assert.equal(copied[before], mask);
    secrets[1].click();
    await tick(40);
    assert.equal(copied[before + 1], JSON.stringify({ db: { password: mask }, user: 'me' }, null, 2));
    all().click();
    await tick(40);
    assert.equal(copied[before + 2], JSON.stringify({ api_token: mask, config: { db: { password: mask }, user: 'me' } }, null, 2));
    close().click();

    // A run with no outputs has no button; with them again, the modal does
    // not open by itself a second time.
    await send(ended(0));
    assert.ok(button().hidden && !M.open(), 'a run with no outputs shows the button');
    await send(ended(0, { outputs: { artifact: 'out/app' } }));
    assert.ok(!button().hidden);
    assert.equal(button().textContent, 'Outputs (1)');
    assert.equal(M.open(), null);
    assert.ok(!M.queue.has('run-outputs'), 'the modal opened by itself twice');

    // Once looprail stopped serving the page, the button stays and opens it.
    (w.feed as unknown as { onerror(e: Event): void }).onerror(new w.Event('error'));
    await tick(40);
    assert.ok(w.looprail.live.gone());
    assert.ok(!button().hidden && !button().disabled, 'the button left once looprail was gone');
    button().click();
    assert.ok(shown());
    assert.deepEqual(rows(), ['artifact=out/app']);
  }));
