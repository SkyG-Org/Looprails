// The component tests of the run's controls, live-control.ts, which
// TestLiveComponents in render runs in jsdom: on the live page of ship.toml
// they show only while the run goes and the server offers them, Pause and
// Resume post their action and follow the run's pause, the pill says
// pausing and paused, Stop… asks in a modal of the page and posts only from
// its Stop the run, focus goes back to Stop… and stays there while the kill
// is sent, a refused action shows the server's reason, and the controls
// leave once the run is over, the Stop… modal with them. On the Expert page
// run --web serves, the status bar holds them while the view stream has
// drawn no Now strip, and the selector of the views carries the sections a
// person opens. That the empty status bar shows nothing is shell.css's
// rule, which TestTheEmptyStatusBarHides checks.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Case, type ComponentWindow, live } from '../../dom.js';

// Reply is how the fake server answers a control: its status and body.
interface Reply {
  status: number;
  body: unknown;
}

// Controls is a case on a live page whose posts to reply it keeps: the
// actions posted, oldest first, and the reply each next one gets, or a
// held reply the case gives with release.
interface Controls extends Case {
  posted: string[];
  next: (Reply | 'held')[];
  release(r: Reply): Promise<void>;
  send(message: unknown): Promise<void>;
  find<T extends Element = HTMLElement>(selector: string, root?: ParentNode): T;
}

// controls runs run on the page fixture, at width, keeping its controls.
function controls(fixture: string, run: (c: Controls) => Promise<void>, width?: number): Promise<void> {
  return live(
    fixture,
    async (c) => {
      const { w, document, tick } = c;
      const posted: string[] = [];
      const next: (Reply | 'held')[] = [];
      const held: ((r: Response) => void)[] = [];
      const plain = w.fetch;
      w.fetch = ((url: string, init?: RequestInit) => {
        if (url !== 'reply') return plain(url, init);
        const body = JSON.parse(String(init?.body)) as { reply: string; action: string };
        assert.equal(body.reply, 'control');
        posted.push(body.action);
        const r = next.shift() ?? { status: 200, body: { ok: true } };
        if (r === 'held') return new Promise<Response>((resolve) => held.push(resolve));
        return Promise.resolve(response(r));
      }) as typeof fetch;
      const release = async (r: Reply) => {
        const resolve = held.shift();
        assert.ok(resolve, 'no reply is held');
        resolve(response(r));
        await tick(40);
      };
      const send = async (message: unknown) => {
        w.feed.onmessage({ data: JSON.stringify(message) });
        await tick(40);
      };
      const find = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T => {
        const e = root.querySelector<T>(selector);
        assert.ok(e, 'no ' + selector);
        return e;
      };
      await run({ ...c, posted, next, release, send, find });
    },
    width,
  );
}

function response(r: Reply): Response {
  return { ok: r.status === 200, status: r.status, json: () => Promise.resolve(r.body) } as unknown as Response;
}

// shown says e and every element it sits in are not hidden, as jsdom,
// which lays nothing out, tells it.
function shown(e: Element | null): boolean {
  for (let x = e; x; x = x.parentElement) if (x.hasAttribute('hidden')) return false;
  return !!e;
}

function key(w: ComponentWindow, target: Element, k: string): void {
  target.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}

const run = { state: 'running', loop: 'ship', dir: '/tmp/runs/ship-1' };
const code = { name: 'code', path: 'code', kind: 'agent', status: 'running', started: '2026-11-12T01:00:00Z' };
const offered = { ...run, controls: true, control_note: 'Kill asks the process to end the run.' };

test('the run bar offers Pause, Resume and Stop… while the run goes, and posts each', () =>
  controls('ship', async ({ w, document, tick, posted, next, release, send, find }) => {
    const pill = () => find('#runbar .runstate');
    const words = () => find('#runbar .runtext').textContent ?? '';
    const box = () => find('#runbar .runcontrols');
    const toggle = () => find<HTMLButtonElement>('#runbar .runpause');
    const kill = () => find<HTMLButtonElement>('#runbar .runkill');
    const note = () => find('#runbar .runcontrolnote');
    const ask = () => find('.lm-ov[data-el="controls"]');
    const sheet = () => find('[role="dialog"]', ask());
    const answer = (label: string) => {
      const b = [...ask().querySelectorAll<HTMLButtonElement>('.lm-foot .btn')].find((e) => e.textContent === label);
      assert.ok(b, 'no answer ' + label);
      return b;
    };
    const keep = () => answer('Keep running');
    const open = () => {
      kill().click();
      assert.ok(shown(sheet()), 'Stop… opened no modal');
      assert.equal(document.activeElement, keep());
    };
    const closed = (how: string) => {
      assert.ok(!shown(ask()), how + ' left the modal open');
      assert.equal(document.activeElement, kill(), 'focus after ' + how);
      assert.deepEqual(posted, ['pause', 'resume'], how + ' posted');
    };

    // A run the server offers no control of shows none.
    await send({ type: 'snapshot', run, steps: [code], requests: [], limits: {} });
    assert.ok(toggle() && !shown(toggle()) && !shown(kill()));

    // Offered, Pause and Stop… show beside the server's note.
    await send({ type: 'run', run: offered });
    assert.ok(shown(toggle()) && shown(kill()));
    assert.equal(box().dataset.el, 'controls');
    assert.equal(toggle().textContent, 'Pause');
    assert.equal(kill().textContent, 'Stop…');
    assert.ok(shown(note()));
    assert.equal(note().textContent, offered.control_note);

    // Pause posts pause; the pill reads pausing, then paused, and the
    // toggle Resume.
    toggle().click();
    await tick(40);
    assert.deepEqual(posted, ['pause']);
    await send({ type: 'run', run: { ...offered, pause: 'pausing' } });
    assert.equal(pill().textContent, 'pausing');
    assert.ok(words().includes('no new step starts'), words());
    await send({ type: 'run', run: { ...offered, pause: 'paused' } });
    assert.equal(pill().textContent, 'paused');
    assert.ok(pill().classList.contains('st-asking'), pill().className);
    assert.equal(toggle().disabled, false);
    assert.equal(toggle().textContent, 'Resume');

    // Resume posts resume, and the pill goes back to the run's state.
    toggle().click();
    await tick(40);
    assert.deepEqual(posted, ['pause', 'resume']);
    await send({ type: 'run', run: offered });
    assert.equal(pill().textContent, 'running');
    assert.equal(toggle().textContent, 'Pause');

    // Stop… asks in a labelled modal of the page, with focus on Keep running.
    open();
    const title = document.getElementById(sheet().getAttribute('aria-labelledby') ?? '');
    assert.equal(sheet().getAttribute('aria-modal'), 'true');
    assert.equal(title?.textContent, 'Stop the run?');
    assert.ok(sheet().textContent?.includes('The run keeps its checkpoint'), sheet().textContent ?? '');

    // Keep running, Esc and the scrim post nothing, and give focus back to
    // Stop….
    keep().click();
    closed('Keep running');
    open();
    key(w, keep(), 'Escape');
    closed('Esc');
    open();
    find('.lm-scrim', ask()).click();
    closed('the scrim');

    // Stop the run posts kill once, and focus stays on Stop… while it is
    // sent, which takes no click.
    next.push('held');
    open();
    answer('Stop the run').click();
    assert.ok(!shown(ask()), 'Stop the run left the modal open');
    await tick(40);
    assert.deepEqual(posted, ['pause', 'resume', 'kill']);
    assert.equal(document.activeElement, kill());
    assert.equal(kill().disabled, false);
    assert.equal(kill().getAttribute('aria-disabled'), 'true');
    kill().click();
    assert.ok(!shown(ask()), 'Stop… asked again while the kill was sent');
    await release({ status: 200, body: { ok: true } });
    assert.equal(kill().hasAttribute('aria-disabled'), false);
    assert.equal(document.activeElement, kill());
    assert.deepEqual(posted, ['pause', 'resume', 'kill']);

    // A refused action shows the server's reason.
    next.push({ status: 409, body: { error: 'the run is already paused' } });
    assert.equal(toggle().disabled, false);
    toggle().click();
    await tick(40);
    assert.equal(note().textContent, 'the run is already paused');
    assert.ok(note().classList.contains('refused'));

    // The server takes the controls away, and gives them back.
    await send({ type: 'run', run });
    assert.ok(!shown(toggle()) && !shown(kill()));
    await send({ type: 'run', run: { ...offered, pause: 'paused' } });
    assert.ok(shown(toggle()));

    // The Stop… modal closes itself when the run ends while it is open,
    // and a run that is over shows no control.
    open();
    await send({ type: 'run', run: { state: 'done', loop: 'ship', exit: 1, verdict: 'stopped', resume: 'looprail resume /tmp/runs/ship-1', controls: true } });
    assert.ok(!shown(ask()), 'the Stop… modal stays open once the run is over');
    assert.equal(posted.length, 4);
    assert.ok(!shown(toggle()) && !shown(kill()));
    assert.equal(pill().textContent, 'failed');
  }));

for (const width of [390, 1440])
  test('the served status bar holds Stop… before the view stream draws, and the selector keeps the open sections, at ' + width, () =>
    controls(
      'served',
      async ({ send, find }) => {
        const bar = () => find('header.top .nowbox');
        const href = (to: string) => find('.pageswitch a[data-to="' + to + '"]').getAttribute('href');
        const fold = (name: string) => find('header.top .fold[data-fold="' + name + '"]').click();

        // The Now strip is empty and no control shows, so the bar hides.
        await send({ type: 'snapshot', run, steps: [code], requests: [], limits: {} });
        assert.equal(bar().querySelector('[data-part="now"] > *'), null);
        assert.equal(bar().querySelector('.runcontrols:not([hidden])'), null);

        // Offered, Stop… shows in the bar before the view stream delivers.
        await send({ type: 'run', run: { ...run, controls: true } });
        const kill = find('.runkill', bar());
        assert.ok(shown(kill) && kill.closest('.runcontrols:not([hidden])'));
        assert.equal(kill.textContent, 'Stop…');

        // The selector carries the open sections, and none once they fold.
        assert.equal(href('simple'), 'simple');
        assert.equal(href('setup'), 'expert#overview~setup');
        fold('inputs');
        fold('now');
        assert.equal(href('simple'), 'simple?open=inputs,now');
        assert.equal(href('setup'), 'expert?open=inputs,now#overview~setup');
        fold('inputs');
        fold('now');
        assert.equal(href('simple'), 'simple');
        assert.equal(href('setup'), 'expert#overview~setup');
      },
      width,
    ));
