// The component tests of live-outline.ts, which TestLiveComponents in
// render runs in jsdom on the live page of ship.toml: the page draws no
// graph, an address of the Graph view opens the Line, which shows the run,
// and the list of the steps beside a step's details shows each step's
// state, in words, and finds a step by it. That those words read in both
// themes is detail.css's, which TestTheStepListStatesRead checks.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { live } from '../../dom.js';

const kinds: Record<string, string> = { code: 'agent', lint: 'shell', join: 'shell-gate', review: 'agent-gate', 'docs/stale': 'decision-model' };

test('the Line stands for the graph, and the step list shows and finds each state', () =>
  live('ship', async ({ w, document, tick }) => {
    const says = w.looprail.live.says;
    const $ = (selector: string) => document.querySelector<HTMLElement>(selector);
    const entry = (path: string) => {
      const li = $('.tree li[data-path="' + path + '"]');
      assert.ok(li, 'no entry for ' + path);
      return li;
    };
    const send = async (message: unknown) => {
      w.feed.onmessage({ data: JSON.stringify(message) });
      await tick(40);
    };
    const step = (path: string, status: string) => send({ type: 'step', step: { name: path, path, kind: kinds[path], status, loops: 1 } });
    const go = async (hash: string) => {
      w.location.hash = hash;
      await tick(40);
    };

    assert.equal($('svg.flow') ?? $('.stage') ?? $('button[data-mode]'), null);
    assert.ok(!('graph' in w.looprail));
    await send({ type: 'snapshot', run: { state: 'running', loop: 'ship' }, steps: [], requests: [] });
    assert.equal($('.tree .entry .st'), null, 'a step shows a state before the run reached it');

    // An address of the Graph view opens the Line, and the Line shows the run.
    await go('#overview~graph');
    assert.equal(document.body.dataset.mode, 'line');
    assert.equal(document.body.dataset.rail, 'on');
    await step('code', 'running');
    assert.ok($('.rl-item[data-path="code"]')?.classList.contains('st-running'));

    // Each state shows in the step list beside a step's details.
    await go('#step-code');
    assert.equal(document.body.dataset.mode, 'detail');
    for (const path of ['code', 'join', 'review', 'lint', 'docs/stale']) {
      const li = entry(path);
      for (const st of ['pending', 'running', 'passed', 'failed', 'skipped']) {
        await step(path, st);
        const tag = li.querySelector('.entry .st');
        assert.equal(tag?.textContent, says(st), path + ' ' + st);
        assert.ok(tag.classList.contains('st-' + st), path + ' ' + st + ': ' + tag.className);
        assert.equal(li.dataset.status, st);
        assert.equal(li.dataset.state, says(st));
      }
    }
    // A step that asks shows it too, and leaves it once the request closes.
    await send({ type: 'request', request: { id: 'q', kind: 'question', step: 'lint', path: 'lint', ask: 'Go on?' } });
    assert.ok(entry('lint').querySelector('.entry .st')?.classList.contains('st-asking'));
    assert.equal(entry('lint').dataset.status, 'asking');
    await send({ type: 'closed', id: 'q' });
    assert.equal(entry('lint').dataset.status, 'skipped');

    // The filter finds a step by its state.
    await step('join', 'failed');
    const filter = $('.view:not([hidden]) .filter');
    assert.ok(filter instanceof w.HTMLInputElement);
    filter.value = says('failed').toLowerCase();
    filter.dispatchEvent(new w.Event('input'));
    assert.equal(entry('join').hidden, false);
    assert.ok([...document.querySelectorAll<HTMLElement>('.view:not([hidden]) .tree li')].some((li) => li.hidden), 'the filter hides no step');
  }));
