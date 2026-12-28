// The component test of the wait steps of testdata/looprails/waits.toml,
// which TestLiveComponents in render runs in jsdom: three wait steps that
// wait, on an api, a signal and a file. The run bar says waiting, each stop
// says the condition it waits on, an api wait shows its last status, the
// details show the facts and the settings as the design writes them, and
// only the wait on until.signal offers Release… and Fail…, which ask in a
// modal first, post the signal and say what became of it: refused with the
// run's reason, then taken. Once the step settled the buttons go and the
// details say how it ended.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { live } from '../../dom.ts';

// need is what selector finds under root, which the case cannot go
// without.
function need<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const e = root.querySelector<T>(selector);
  assert.ok(e, 'no ' + selector);
  return e;
}

function words(e: Element | null): string {
  return e ? (e.textContent ?? '').trim() : '';
}

const since = '2026-12-10T10:00:00Z';
const ci = {
  name: 'ci',
  path: 'ci',
  kind: 'wait',
  status: 'running',
  started: since,
  loops: 1,
  wait: {
    description: 'The CI build',
    until: 'api',
    since,
    waited: '3m',
    left: '1h27m',
    facts: ['1h27m left of its timeout of 90m', '4 requests sent', 'last status 503', '2 of 5 unanswered in a row', 'next request in 20s'],
  },
};
const go = {
  name: 'go',
  path: 'go',
  kind: 'wait',
  status: 'running',
  started: since,
  loops: 1,
  wait: { description: 'A go-ahead', until: 'signal', since, waited: '3m', signal: 'go', facts: ['23h57m left of its timeout of 24h', 'takes a signal: release or fail'] },
};
const ready = { name: 'ready', path: 'ready', kind: 'wait', status: 'running', started: since, loops: 1, wait: { description: 'The build is out', until: 'file', since, waited: '3m' } };

test('a wait shows what it waits on, and only a wait on a signal is released or failed, after it asks', () =>
  live('waits', async ({ w, document, tick }) => {
    // The fake server answers the signals the page posts: the first it
    // refuses, the second the run takes.
    const signals: unknown[] = [];
    const base = w.fetch;
    Object.defineProperty(w, 'fetch', {
      value: (url: string, init?: RequestInit) => {
        if (url !== 'reply' || typeof init?.body !== 'string') return base(url, init);
        const { reply, ...body } = JSON.parse(init.body);
        if (reply !== 'signal') return base(url, init);
        signals.push(body);
        const refused = signals.length === 1;
        const said = refused
          ? { outcome: 'refused', said: 'the run refused the failure to step go: it does not take it now', error: 'it does not take it now' }
          : { outcome: 'taken', said: 'step go took the release' };
        return Promise.resolve({ ok: !refused, status: refused ? 409 : 200, json: async () => said });
      },
    });
    const send = async (message: unknown) => {
      w.feed.onmessage({ data: JSON.stringify(message) });
      await tick(40);
    };
    const $ = (selector: string) => document.querySelector<HTMLElement>(selector);
    const row = (path: string, part: string) => words($('.rl-item[data-path="' + path + '"] > .rl-row ' + part));
    const lv = (path: string) => need(document, '.view:not([hidden]) .panel > .card[data-path="' + path + '"] > .lv');
    const at = async (path: string) => {
      w.location.hash = '#step-' + path;
      await tick(40);
      return lv(path);
    };

    assert.equal(document.body.dataset.rail, 'on');
    await send({ type: 'snapshot', run: { state: 'running', loop: 'waits', idle: true }, steps: [ci, go, ready], requests: [], limits: {} });
    assert.equal(words($('#runbar .runstate')), 'waiting');
    assert.deepEqual(
      ['ci', 'go', 'ready'].map((p) => row(p, '.rl-stw')),
      ['waits on api', 'waits on signal', 'waits on file'],
    );
    assert.ok(row('ci', '.rl-live').includes('last status 503 · 2 of 5 unanswered in a row'), row('ci', '.rl-live'));

    // The details: the facts and the settings, a template as its text; no
    // Release or Fail on a wait on an api or a file.
    const api = await at('ci');
    const facts = [...api.querySelectorAll('.lv-waitfacts li')].map(words).join(' | ');
    assert.ok(facts.includes('until.api | waited 3m') && facts.includes('last status 503 | 2 of 5 unanswered in a row'), facts);
    assert.ok(words(need(api, '.lv-waitset')).includes('https://ci.example.com/api/builds/{{ env.BUILD }}'));
    assert.equal(api.querySelector('button[data-signal]'), null);
    const file = await at('ready');
    assert.ok(file.querySelector('.lv-wait'));
    assert.equal(file.querySelector('button[data-signal]'), null);

    // The wait on until.signal offers both; each asks first.
    let signal = await at('go');
    const release = () => need<HTMLButtonElement>(signal, 'button.lv-release[data-signal="go"]');
    const fail = () => need<HTMLButtonElement>(signal, 'button.lv-fail[data-signal="go"]');
    assert.deepEqual([words(release()), words(fail())], ['Release…', 'Fail…']);
    const ov = () => need(document, '.lm-ov[data-el="signal"]');
    const answer = (label: string) => {
      const b = [...ov().querySelectorAll<HTMLButtonElement>('.lm-foot .btn')].find((x) => words(x) === label);
      assert.ok(b, 'no ' + label);
      return b;
    };
    const said = () => need(ov(), '.signalsaid');
    const input = () => need<HTMLInputElement>(ov(), 'input');
    const field = () => need(ov(), '.signalmsg');

    fail().click();
    await tick(40);
    assert.equal(ov().hidden, false);
    assert.equal(words(need(ov(), 'h2')), 'Fail step go?');
    assert.equal(field().hidden, false);
    assert.equal(document.activeElement, input(), 'Fail puts the keys on its message');
    answer('Keep waiting').click();
    await tick(40);
    assert.equal(ov().hidden, true);
    assert.deepEqual(signals, [], 'Keep waiting sends nothing');

    fail().click();
    await tick(40);
    input().value = 'not today';
    answer('Fail the step').click();
    await tick(40);
    assert.deepEqual(signals, [{ signal: 'go', fail: true, message: 'not today' }]);
    assert.equal(said().hidden, false);
    assert.ok(said().classList.contains('refused'));
    assert.ok(words(said()).includes('it does not take it now'), words(said()));
    assert.equal(answer('Fail the step').hidden, true);
    signal = lv('go');
    assert.ok(release() && fail(), 'a refused signal changed the step');
    answer('Close').click();
    await tick(40);
    assert.equal(ov().hidden, true);

    release().click();
    await tick(40);
    assert.equal(words(need(ov(), 'h2')), 'Release step go?');
    assert.equal(field().hidden, true, 'Release asks for no message');
    input().value = 'kept out';
    answer('Release the step').click();
    await tick(40);
    assert.deepEqual(signals[1], { signal: 'go', fail: false, message: '' });
    assert.equal(said().classList.contains('refused'), false);
    assert.equal(words(said()), 'step go took the release');
    answer('Close').click();
    await tick(40);

    // Settled, it offers nothing and says how it ended.
    await send({ type: 'step', step: { name: 'go', path: 'go', kind: 'wait', status: 'passed', started: since, finished: '2026-12-10T10:04:00Z', loops: 1 } });
    signal = lv('go');
    assert.equal(signal.querySelector('button[data-signal]'), null);
    assert.ok(words(signal).includes('How it ended') && words(signal).includes('its condition held'), words(signal));
  }));
