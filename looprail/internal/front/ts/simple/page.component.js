import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { page, fixtures } from '../dom.js';
const { page: html, same, chips, heads, running, update, estimate, estimateSame, modals, signal } = fixtures;

test('the running page follows its view stream and swaps in a partial update and its title', () => page(running, ({ w, document }) => {
  assert.equal(w.viewFeed.url, 'view');
  const first = document.querySelector('[data-part="now"]').firstElementChild;
  w.viewFeed.onmessage({ data: JSON.stringify(update) });
  const now = document.querySelector('[data-part="now"]');
  assert.notEqual(now.firstElementChild, first);
  assert.equal(now.textContent, 'swapped in');
  assert.equal(document.title, 'Needs you · demo');
}));

test('identical update preserves every part, a change replaces only now', () => page(html, async ({ w, document, tick }) => {
  const parts = [...document.querySelectorAll('[data-part]')];
  assert.ok(parts.length >= 8);
  const children = parts.map(p => p.firstElementChild);
  const swapped = [];
  const watch = new w.MutationObserver(ms => swapped.push(...ms.map(m => m.target.dataset.part)));
  for (const p of parts) watch.observe(p, { childList: true });
  const send = async data => {
    w.viewFeed.onmessage({ data: JSON.stringify(data) });
    await tick(50);
  };
  await send(same);
  assert.deepEqual(swapped, []);
  parts.forEach((p, i) => assert.equal(p.firstElementChild, children[i]));
  await send({ ...same, parts: { ...same.parts, now: '<p>swapped in</p>' } });
  assert.deepEqual(swapped, ['now']);
  const i = parts.findIndex(p => p.dataset.part === 'now');
  assert.notEqual(parts[i].firstElementChild, children[i]);
  assert.equal(parts[i].textContent, 'swapped in');
  watch.disconnect();
}));

test('copy, announce and defer header replacement through feedback', () => page(chips, async ({ w, document, tick }) => {
  const copied = [];
  w.navigator.clipboard = { async writeText(text) { copied.push(text); } };
  const $ = s => document.querySelector(s);
  const chip = () => $('.pathchip[data-chip="run"]');
  const tip = () => $('.chiptip');
  const said = () => $('.chipsaid').textContent;
  const title = () => $('.runtitle').textContent;
  const send = head => w.viewFeed.onmessage({ data: JSON.stringify({ parts: { head }, title: 'demo', icon: '', end: '', needs: 0 }) });
  const before = chip();
  assert.ok(before instanceof w.HTMLButtonElement);
  assert.equal(before.type, 'button');
  assert.match(before.getAttribute('aria-label'), /^run: copy the absolute path of the run folder/);
  before.focus();
  assert.equal(tip().hidden, false);
  assert.equal(tip().textContent, '.looprail/runs/x-0123456789ab');
  before.click();
  await tick(50);
  assert.deepEqual(copied, ['/home/a/proj/.looprail/runs/x-0123456789ab']);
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
  assert.equal(chip(), flashed);
  assert.equal(chip().textContent, 'copied');
  assert.equal(title(), 'Second');
  assert.equal(said(), 'Copied the absolute path of the run folder.');
  await tick(1200);
  assert.equal(title(), 'Third');
  assert.notEqual(chip(), flashed);
  assert.equal(chip().textContent, 'run');
  assert.equal(said(), '');
}));

// The estimate's tip shows, as page.css says, while the estimate has the
// keyboard's focus, until Escape hushes it, which holds as the part is
// drawn anew, and once a click or a tap opens it, as the part is drawn
// anew, until a click outside closes it; drawn with no tip, it forgets it
// was open. jsdom lays nothing out, so this holds the state the sheet
// reads: aria-expanded and the wrap's data-hush.
test('the estimate opens, hushes and forgets its tip through redraws', () => page(estimate, async ({ w, document, tick }) => {
  const eta = () => document.querySelector('.time1 [data-eta-tip]');
  const tip = () => document.getElementById(eta().getAttribute('aria-describedby'));
  const hushed = () => eta().closest('.etawrap').dataset.hush !== undefined;
  const open = () => eta().getAttribute('aria-expanded') === 'true';
  const send = async parts => {
    w.viewFeed.onmessage({ data: JSON.stringify({ ...estimateSame, parts: { ...estimateSame.parts, ...parts } }) });
    await tick(20);
  };
  assert.ok(eta() && tip());
  assert.match(tip().textContent, /Repeat of code/);
  assert.ok(!open() && !hushed());
  eta().focus();
  eta().dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await tick(20);
  assert.ok(hushed() && !open(), 'Escape hushes the tip the focus shows');
  const time = estimateSame.parts.time;
  await send({ time: time.replace('Excludes', 'Omits') });
  assert.match(tip().textContent, /Omits/);
  assert.ok(hushed(), 'the hush holds as the part is drawn anew');
  eta().blur();
  assert.ok(!hushed(), 'the hush ends once the focus leaves the estimate');
  eta().click();
  await tick(20);
  assert.ok(open(), 'a click opens the tip');
  await send({ time: '<section class="time1" aria-label="Time"><p class="eta1">Can’t tell yet</p></section>' });
  assert.equal(eta(), null);
  await send({ time: time.replace('Excludes', 'Omits') });
  assert.ok(!open(), 'a tip drawn away and back opens by itself');
  eta().click();
  await tick(20);
  assert.ok(open(), 'a click opens the tip again');
  await send({ time: time.replace('Excludes', 'Leaves out') });
  assert.match(tip().textContent, /Leaves out/);
  assert.ok(open(), 'the tip stays open as the part is drawn anew');
  document.querySelector('.clockrow').click();
  await tick(20);
  assert.ok(!open(), 'a click outside closes the tip');
  eta().click();
  eta().click();
  await tick(20);
  assert.ok(!open(), 'a second click closes the tip');
}));

// served runs a page whose Expert scripts render's live-prelude.js feeds:
// send hands them one of the run's events, and replies answers each post
// to reply, kept in posts, with what the test says, ok by default.
function served(html, run, replies = () => ({ ok: true })) {
  return page(html, async ({ w, document, tick }) => {
    // jsdom has no modal dialog, which the value viewer opens.
    w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
    const posts = [];
    const fetch = w.fetch;
    w.fetch = (url, init) => {
      if (url !== 'reply') return fetch(url, init);
      const body = JSON.parse(init.body);
      posts.push(body);
      return Promise.resolve({ ok: true, status: 200, json: async () => replies(body) });
    };
    const send = async message => {
      w.feed.onmessage({ data: JSON.stringify(message) });
      await tick(40);
    };
    const $ = (s, root = document) => root.querySelector(s);
    const $$ = (s, root = document) => [...root.querySelectorAll(s)];
    const button = (words, root = document) => $$('button', root).find(b => b.textContent === words);
    const edit = (el, value) => {
      el.value = value;
      el.dispatchEvent(new w.Event('input', { bubbles: true }));
    };
    await run({ w, document, $, $$, button, edit, posts, send, tick });
  });
}

const snapshot = {
  type: 'snapshot', run: { state: 'running', loop: 'demo', controls: true }, steps: [
    { name: 'build', path: 'build', kind: 'shell', status: 'failed', started: '2026-11-12T01:00:00Z', finished: '2026-11-12T01:00:42Z' },
    { name: 'ask', path: 'ask', kind: 'agent', status: 'running', started: '2026-11-12T01:00:00Z' }], requests: [], limits: {},
};

test('the Expert page\'s controls and requests answer the run on the Simple page', () => served(modals, async ({ w, $, $$, button, posts, send, tick }) => {
  assert.equal($('form[data-reply-form], dialog[data-op-sheet], dialog[data-stop-dialog], dialog[data-value-dialog]'), null);
  assert.ok($('#requests').hidden);

  // The run's controls are the Expert page's, in the status bar, and
  // Stop… asks in the Stop modal.
  await send(snapshot);
  const kill = $('header.top .nowbox .runcontrols .runkill');
  assert.ok(kill);
  kill.click();
  await tick(20);
  const controls = $('.lm-ov[data-el="controls"]');
  assert.ok(controls && !controls.hidden);
  button('Stop the run', controls).click();
  await tick(40);
  assert.deepEqual(posts.splice(0), [{ reply: 'control', action: 'kill' }]);

  // A question opens by itself in the request modal, and leaves a row;
  // its proposal's value is a chip that opens the viewer.
  await send({ type: 'request', request: { id: 'q1', kind: 'question', source: 'agent', question_kind: 'text', step: 'ask', path: 'ask', ask: 'Which way?',
    proposal: { value: { plan: 'the long way round, through every town on the coast and back again by the hills', steps: [1, 2, 3] }, text: 'it is safer' } } });
  const rov = () => $('.lrc-ov');
  const rsheet = () => $('.lrc-sheet');
  assert.ok(!rov().hidden);
  assert.ok($('#requests .lrq-qrow[data-lrq-req="q1"]'));
  $('.jv-chip', rsheet()).click();
  await tick(20);
  const viewer = $('dialog.jv-dlg[open]');
  assert.ok(viewer && viewer.textContent.includes('through every town'));
  assert.equal(w.looprail.modal.openName(), 'requests');
  assert.ok(!w.looprail.modal.queue.has('jv'));
  $('.jv-close', viewer).click();
  await tick(20);
  assert.equal($('dialog.jv-dlg[open]'), null);
  assert.ok(!rov().hidden, 'closing the viewer closed the request modal');
  button('Use this answer', rsheet()).click();
  await tick(40);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].id, 'q1');
  posts.length = 0;
  await send({ type: 'closed', id: 'q1' });
  assert.ok(rov().hidden);

  // A failure opens by itself, and from the Steps panel's row again.
  await send({ type: 'request', request: { id: 'f1', kind: 'question', step: 'build', path: 'build', ask: 'Step build failed.', choices: ['retry', 'skip', 'stop'], failure: { error: 'exit 1' } } });
  const fov = () => $('.lm-ov[data-el="failure"]');
  assert.ok(fov() && !fov().hidden);
  w.looprail.modal.open().close();
  await tick(40);
  assert.ok(fov().hidden);
  $('#steps .lv-answer').click();
  await tick(20);
  assert.ok(!fov().hidden, 'the Steps panel\'s row opened no failure modal');
  const more = $('header.top [data-inputs-all-open]');
  assert.ok(more && !more.closest('[inert]'));
  more.click();
  await tick(20);
  const inputs = $('dialog.jv-dlg[open]');
  assert.equal($$('dt', inputs).length, 5);
  assert.ok(inputs.textContent.includes('••••') && !inputs.textContent.includes('hunter2'));
  assert.equal(w.looprail.modal.openName(), 'failure');
  $('.jv-close', inputs).click();
  await tick(20);
  assert.ok(!fov().hidden, 'closing the inputs modal closed the failure modal');
  w.looprail.modal.open().close();
  await send({ type: 'closed', id: 'f1' });

  // A form's list is the Expert page's grid, with its JSON editor: a wrong
  // type is flagged on its cell and holds the answer back.
  await send({ type: 'request', request: { id: 'q2', kind: 'question', source: 'agent', question_kind: 'form', step: 'ask', path: 'ask', ask: 'Which ports?',
    form: [{ name: 'ports', type: 'array', items: { type: 'integer' } }] } });
  assert.ok(!rov().hidden && $('.lrg', rsheet()));
  const cell = () => $('.lrg-in', rsheet());
  cell().value = 'x';
  cell().dispatchEvent(new w.Event('input', { bubbles: true }));
  button('Send the answer', rsheet()).click();
  await tick(20);
  assert.deepEqual(posts, []);
  assert.equal(cell().getAttribute('aria-invalid'), 'true');
  button('Edit as JSON', rsheet()).click();
  await tick(20);
  const area = $('.lje-area', rsheet());
  assert.equal($('.lje-badge', rsheet()).textContent, 'Valid JSON');
  assert.equal(area.value, '[\n  "x"\n]');
  area.value = '[80, 443]';
  area.dispatchEvent(new w.Event('input', { bubbles: true }));
  button('Send the answer', rsheet()).click();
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
  const many = (group, ids) => ids.map(id => ({ id, group, description: 'what ' + id + ' means' }));
  await send({ type: 'request', request: { id: 'q3', kind: 'question', question_kind: 'multi_choice', step: 'build', path: 'build', ask: 'Which ship?', default: ['b'],
    options: many('Now', ['a', 'c']).concat(many('Later', ['b', 'j'])) } });
  assert.ok(!rov().hidden && $('.lra-choices', rsheet()));
  assert.deepEqual($$('.lra-glabel', rsheet()).map(l => l.textContent), ['Now', 'Later']);
  assert.ok($$('.lra-glabel', rsheet()).every(g => g.tagName === 'LEGEND' && g.parentElement.matches('fieldset.lra-group')));
  assert.deepEqual($$('.lra-choices input:checked', rsheet()).map(b => b.value), ['b']);
  assert.equal(button('Let the agent decide', rsheet()), undefined);
  assert.equal($('input[type="file"]', rsheet()), null);
  button('Send the answer', rsheet()).click();
  await tick(40);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].id, 'q3');
  assert.deepEqual(posts[0].values, ['b']);
  posts.length = 0;
  await send({ type: 'closed', id: 'q3' });

  // A sign-in to agent harnesses opens by itself in the request modal and
  // answers as on the Expert page: a method, the terminal's lines with a
  // password field that sending clears, and Skip it.
  const harness = h => ({ type: 'request', request: { id: 'a1', kind: 'authorize', authorize: { id: 'a1', file: 'demo.toml', redirect: '', servers: [], intake: 'http://127.0.0.1:33419/intake', harnesses: [
    { name: 'pi', command: ['pi', '--acp'], agents: ['coder'], skippable: true,
      methods: [{ id: 'browser', name: 'Browser', type: 'agent' }, { id: 'login', name: 'Log in', type: 'terminal', args: ['login'] }], ...h }] } } });
  const secret = () => $('input.lrq-secret', rsheet());
  const sent = want => {
    assert.equal(posts.length, 1);
    assert.equal(posts[0].id, 'a1');
    assert.deepEqual(posts.splice(0)[0].authorize, want);
  };
  await send(harness({ state: 'choose' }));
  assert.ok(!rov().hidden && button('Log in', rsheet()) && button('Browser', rsheet()) && button('Skip it', rsheet()));
  assert.equal(secret(), null);
  assert.ok($('#requests .lrq-qrow[data-lrq-req="a1"]'));
  button('Log in', rsheet()).click();
  await tick(40);
  sent({ action: 'method', method: 'login' });
  await send(harness({ state: 'open', method: 'login', terminal: ['Welcome to pi', 'Code:'] }));
  assert.equal($('.lrq-signin-term', rsheet()).textContent, 'Welcome to pi\nCode:');
  assert.equal(secret().type, 'password');
  secret().value = '42';
  secret().dispatchEvent(new w.Event('input', { bubbles: true }));
  button('Send', rsheet()).click();
  assert.equal(secret().value, '');
  await tick(40);
  sent({ action: 'input', text: '42' });
  button('Skip it', rsheet()).click();
  await tick(40);
  sent({ action: 'skip' });
  await send({ type: 'closed', id: 'a1' });
  assert.ok(rov().hidden);

  // The run ends with outputs: the Outputs modal opens by itself.
  await send({ type: 'run', run: { state: 'done', loop: 'demo', exit: 0, verdict: 'every step passed', outputs: { report: 'done' } } });
  const outs = $('.lm-ov[data-el="run-outputs"]');
  assert.ok(outs && !outs.hidden);
  assert.ok($('#runbar .runouts-open'));
}));

test('Release… on the Steps panel asks in the Expert page\'s modal and posts the signal', () => served(signal, async ({ $, $$, posts, send, tick }) => {
  await send({ type: 'snapshot', run: { state: 'running', loop: 'demo' }, steps: [], requests: [], limits: {} });
  const release = $('#steps button.lv-release[data-signal="go"]');
  assert.ok(release && $('#steps button.lv-fail[data-signal="go"]'));
  release.click();
  await tick(20);
  const ov = $('.lm-ov[data-el="signal"]');
  assert.ok(ov && !ov.hidden);
  $$('.lm-foot .btn', ov).find(b => b.textContent === 'Release the step').click();
  await tick(40);
  assert.deepEqual(posts, [{ reply: 'signal', signal: 'go', fail: false, message: '' }]);
  assert.equal($('.signalsaid', ov).textContent, 'step go took the release');
}, body => body.reply === 'signal' ? { outcome: 'taken', said: 'step go took the release' } : { ok: true }));
