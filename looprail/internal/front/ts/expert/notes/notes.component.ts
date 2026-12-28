// The component tests of the margin notes of the Line view, which
// TestLiveComponents runs in jsdom on rows.toml: what each note line
// says and carries, a settled stop's summary, the newest line a parent
// rolls up from inside it with its path, a click on a note line that opens
// its node, the pulse of a node once per record with the notes on and off,
// and the toggle that hides them and stores the choice. Where the notes
// sit for a width, the pulse under prefers-reduced-motion, Follow live and
// the choice kept over a reload need a real browser:
// render/testdata/checks/live-notes.ts.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Case, live } from '../../dom.ts';

const at = (s: number): string => new Date(Date.UTC(2026, 10, 12, 1, 0, 0) + s * 1000).toISOString();

// Notes is what a case gets: the window, the records fed, and helpers.
interface Notes extends Case {
  send(message: unknown): Promise<void>;
  feed(record: object): Promise<void>;
  rec(step: string, source: string, kind: string, text: string, more?: object): object;
  $(selector: string, root?: ParentNode | null): HTMLElement;
  maybe(selector: string, root?: ParentNode | null): HTMLElement | null;
  $$(selector: string, root?: ParentNode | null): HTMLElement[];
  node(key: string, sel?: string): HTMLElement;
  noteOf(e: HTMLElement): HTMLElement | null;
  said(e: HTMLElement): string;
  pinged: string[];
  animated: string[];
}

function notes(run: (c: Notes) => unknown): Promise<void> {
  return live('notes', async (c) => {
    const { w, document, tick } = c;
    let seq = 0;
    let clock = 0;
    const maybe = (s: string, root?: ParentNode | null): HTMLElement | null => (root || document).querySelector<HTMLElement>(s);
    const $ = (s: string, root?: ParentNode | null): HTMLElement => {
      const e = maybe(s, root);
      assert.ok(e, 'no ' + s);
      return e;
    };
    const $$ = (s: string, root?: ParentNode | null): HTMLElement[] => [...(root || document).querySelectorAll<HTMLElement>(s)];
    const send = async (message: unknown) => {
      w.feed.onmessage({ data: JSON.stringify(message) });
      await tick(60);
    };
    const node = (k: string, sel?: string): HTMLElement => {
      const e = $$('.railhost .line ' + (sel || '') + '[data-node="' + k + '"]').filter((x) => !x.closest('[hidden]'))[0];
      assert.ok(e, 'no node ' + k);
      return e;
    };
    const noteOf = (e: HTMLElement) => (e.matches('.rl-item') ? maybe(':scope > .rl-row > .rl-tx > .ln-note', e) : maybe(':scope > .ln-note', e));
    const said = (e: HTMLElement) => {
      const n = noteOf(e);
      return n ? $$('.ln-l', n).map((l) => l.textContent).join(' | ') : '';
    };
    const pinged: string[] = [];
    const animated: string[] = [];
    const line = $('.railhost > .line');
    new w.MutationObserver((ms) => {
      for (const m of ms) {
        const e = m.target as HTMLElement;
        if (m.attributeName === 'data-ping') pinged.push(e.dataset.node ?? '');
        else if (e.classList.contains('ln-ping') && !/(^|\s)ln-ping(\s|$)/.test(m.oldValue || '')) animated.push(e.dataset.node ?? '');
      }
    }).observe(line, { attributes: true, attributeFilter: ['data-ping', 'class'], attributeOldValue: true, subtree: true });
    await run({
      ...c,
      send,
      feed: (record) => send({ type: 'record', record }),
      rec: (step, source, kind, text, more) => {
        seq++;
        clock += 0.5;
        return { v: 1, id: 'r' + seq, seq, at: at(clock), session: 1, source, kind, step, loop: 1, item: null, block: '', text, data: null, ...more };
      },
      $,
      maybe,
      $$,
      node,
      noteOf,
      said,
      pinged,
      animated,
    });
  });
}

const view = (name: string, status: string, more?: object) => ({
  name,
  path: name,
  kind: name === 'check' ? 'shell-gate' : 'shell',
  status,
  loops: 1,
  started: at(0),
  ...(status === 'running' ? {} : { finished: at(5) }),
  ...more,
});
const STEPS = [
  view('plan', 'passed'),
  view('check', 'running', {
    labels: ['"dns"', '"tls"', '"disk"'],
    items: [{ index: 0, status: 'passed', ended: at(3) }],
    lines: { 0: [{ item: 0, kind: 'log', text: 'dns is fine' }], 1: [{ item: 1, kind: 'log', text: 'tls checking' }], 2: [{ item: 2, kind: 'log', text: 'disk checking' }] },
  }),
];

test('the notes say each node newest records, a settled stop its summary, and a parent the newest line from inside it', () =>
  notes(async ({ w, send, feed, rec, $, $$, maybe, node, noteOf, said }) => {
    const R = w.looprail.records;
    const toggle = $('.ln-toggle');
    assert.equal(toggle.getAttribute('aria-pressed'), 'true');
    assert.equal(toggle.textContent, 'Notes on');
    assert.equal(toggle.title, "Each node's newest records beside it");
    assert.ok($('.railhost > .line').classList.contains('ln-on'));
    assert.ok($('.railhost > .line').classList.contains('ln-has'));
    assert.equal(toggle.parentElement, $('.railhost .rl-hin'), 'the toggle is not in the head of the Line');
    const seeds = [rec('plan', 'shell', 'call', 'sh plan.sh', { data: { index: 0 } }), rec('plan', 'shell', 'result', 'exit 0', { data: { index: 0, exit: 0 } })];
    await send({ type: 'snapshot', run: { state: 'running', loop: 'rows', inputs: { '': {} } }, requests: [], steps: STEPS, records: seeds });

    // A settled stop says its summary, a line of its own.
    const plan = node('plan', '.rl-item');
    const summary = R.summary('plan', 1);
    assert.ok(summary);
    assert.ok(said(plan).includes(summary) && said(plan).includes('✓'), 'the plan stop says ' + said(plan));
    const sum = $('.ln-l.is-sum', noteOf(plan));
    assert.equal(sum.tagName, 'BUTTON');
    assert.equal(sum.getAttribute('type'), 'button');
    assert.equal(sum.dataset.rowKey, 'plan');
    assert.equal(sum.dataset.rowLoop, '1');
    assert.equal(sum.title, summary);
    assert.equal($('.ln-tg', sum).textContent, '∑');
    assert.equal($('.ln-tx', sum).textContent, summary);
    const note = noteOf(plan);
    assert.ok(note);
    assert.equal(note.dataset.el, 'margin-notes');
    assert.equal(note.dataset.noteKey, 'plan');
    assert.equal(note.dataset.noteLoop, '1');
    const scope = $(':scope > .ln-sc', note);
    assert.equal(scope.dataset.scope, 'plan');
    assert.equal(scope.title, 'Show only this in the trail');
    assert.equal(scope.getAttribute('aria-label'), 'Show only plan in the trail');
    assert.equal(scope.textContent, '⟩');
    assert.equal(note.firstElementChild, scope, 'the ⟩ is not first in the note');
    // Where a note goes: at the end of the stop's text, before its actions.
    const tx = $(':scope > .rl-row > .rl-tx', plan);
    const acts = maybe(':scope > .rl-acts', tx);
    if (acts) assert.equal(note.nextElementSibling, acts, 'the note is not before the stop actions');

    // A tool call and its result are one line, and the check stop rolls up
    // the newest line from inside it, with its path.
    await feed(rec('check', 'agent', 'call', 'Read deploy.yaml', { item: 1, block: '9', data: { id: 't1', name: 'Read' } }));
    let l = $('.ln-l', noteOf(node('check[1]', '.rl-r')));
    assert.equal($('.ln-end', l).textContent, '⋯');
    assert.ok(!$('.ln-end', l).className.includes('is-'), 'an open call ends with a class');
    await feed(rec('check', 'agent', 'result', 'done: Read deploy.yaml', { item: 1, block: '9', data: { id: 't1' } }));
    l = $('.ln-l', noteOf(node('check[1]', '.rl-r')));
    assert.match(said(node('check[1]', '.rl-r')), /Read deploy\.yaml.*✓/);
    assert.equal(l.className, 'ln-l o0');
    assert.equal(l.dataset.record, 'r3');
    assert.equal(l.dataset.rowKey, 'check[1]');
    assert.equal(l.dataset.rowLoop, '1');
    assert.equal(l.dataset.what, 'stream');
    assert.equal(l.dataset.file, undefined);
    assert.equal(l.title, 'Read deploy.yaml');
    assert.equal($('.ln-tg', l).textContent, 'tool');
    assert.equal($('.ln-tx', l).textContent, 'Read deploy.yaml');
    assert.equal(maybe('.ln-path', l), null, 'a row of the node itself has a path');
    assert.equal($('.ln-end', l).className, 'ln-end is-ok');
    assert.deepEqual(
      [...l.children].map((e) => e.className),
      ['ln-tg', 'ln-tx', 'ln-end is-ok'],
    );
    assert.equal(R.latest('check')?.path, 'tls');
    const check = noteOf(node('check', '.rl-item'));
    assert.ok(check);
    const up = $$('.ln-l', check).pop();
    assert.ok(up);
    assert.equal($('.ln-path', up).textContent, 'tls');
    assert.equal($('.ln-tx', up).firstElementChild, $('.ln-path', up), 'the path is not first in the text');
    assert.ok(up.title.startsWith('tls: '), up.title);
    // Lines are aged oldest first: the newest is o0.
    const ages = $$('.ln-l', check).map((e) => /\bo(\d)\b/.exec(e.className)?.[1]);
    assert.equal(ages[ages.length - 1], '0');
    assert.deepEqual(ages, ages.slice().sort().reverse());

    // A failed call shows how it failed, and opens the failure.
    await feed(rec('check', 'shell', 'call', 'df -h', { item: 2, data: { index: 0 } }));
    await feed(rec('check', 'shell', 'result', 'exit 1\nno space', { item: 2, data: { index: 0, exit: 1 } }));
    const bad = $$('.ln-l', noteOf(node('check[2]', '.rl-r'))).pop();
    assert.ok(bad);
    assert.ok(bad.classList.contains('is-failed'), bad.className);
    assert.equal(bad.dataset.what, 'failure');
    assert.equal($('.ln-end', bad).className, 'ln-end is-bad');
    assert.match($('.ln-end', bad).textContent ?? '', /^✗ /);
    assert.equal($('.ln-tg', bad).textContent, '$');
  }));

test('a click on a note line opens its node, and a node pulses once per record with the notes on and off', () =>
  notes(async ({ w, tick, send, feed, rec, $, $$, maybe, node, noteOf, pinged, animated }) => {
    const N = w.looprail.nodes;
    const seeds = [rec('plan', 'shell', 'call', 'sh plan.sh', { data: { index: 0 } }), rec('plan', 'shell', 'result', 'exit 0', { data: { index: 0, exit: 0 } })];
    await send({ type: 'snapshot', run: { state: 'running', loop: 'rows', inputs: { '': {} } }, requests: [], steps: STEPS, records: seeds });
    await feed(rec('check', 'agent', 'call', 'Read deploy.yaml', { item: 1, block: '9', data: { id: 't1', name: 'Read' } }));

    // A click on a note line opens its node.
    const opened: string[] = [];
    const noted: string[] = [];
    const open = N.open;
    N.open = (k, loop, what, file) => {
      opened.push([k, loop, what].join());
      return open(k, loop, what, file);
    };
    w.document.addEventListener('looprail-note', (e) => noted.push((e as CustomEvent<{ key: string }>).detail.key));
    const l = $('.ln-l', noteOf(node('check[1]', '.rl-r')));
    const click = new w.MouseEvent('click', { bubbles: true, cancelable: true });
    l.dispatchEvent(click);
    await tick(40);
    assert.ok(click.defaultPrevented);
    assert.deepEqual(opened, ['check[1],1,stream']);
    assert.deepEqual(noted, ['check[1]']);
    assert.ok(maybe('.lio-ov:not([hidden])'), "the node's modal did not open");
    N.open = open;
    w.looprail.io.close(false);
    await tick(40);

    // A node pulses once per record, with the notes on.
    pinged.length = 0;
    animated.length = 0;
    await feed(rec('check', 'shell', 'call', 'echo disk', { item: 2, data: { index: 0 } }));
    assert.ok(pinged.includes('check[2]') && pinged.includes('check'), 'the pulse of the row and its stop: ' + pinged.join());
    assert.equal(pinged.filter((k) => k === 'check[2]').length, 1, 'a record pulsed its row more than once');
    assert.ok(animated.includes('check[2]') && animated.includes('check'), 'the pulse animated only ' + animated.join(', '));
    assert.equal(node('check[2]', '.rl-r').dataset.ping, '1');
    // The animation's end takes the class off.
    const row = node('check[2]', '.rl-r');
    const end = new w.Event('animationend', { bubbles: true }) as Event & { animationName: string };
    Object.defineProperty(end, 'animationName', { value: 'ln-ping' });
    row.dispatchEvent(end);
    assert.ok(!row.classList.contains('ln-ping'));

    // Off: no notes, the choice stored, and a record still pulses its node.
    const toggle = $('.ln-toggle');
    toggle.click();
    await tick(60);
    assert.equal(toggle.getAttribute('aria-pressed'), 'false');
    assert.equal(toggle.textContent, 'Notes off');
    assert.equal($$('.ln-note').length, 0);
    assert.ok(!$('.railhost > .line').classList.contains('ln-on'));
    assert.equal(w.localStorage.getItem('looprail-notes'), '0');
    pinged.length = 0;
    await feed(rec('check', 'shell', 'call', 'echo again', { item: 0, data: { index: 9 } }));
    assert.ok(pinged.includes('check[0]') && pinged.includes('check'), 'the pulse with the notes off');
    assert.equal(maybe('.ln-note'), null, 'a record drew a note with the notes off');
    toggle.click();
    await tick(60);
    assert.equal(toggle.getAttribute('aria-pressed'), 'true');
    assert.equal(w.localStorage.getItem('looprail-notes'), '1');
    assert.ok($$('.ln-note').length > 0);
  }));
