'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ship } = require('../../dom');

test('a refused reply belongs to its question and keeps its draft', () => ship(async ({ w, $, button, edit, posts, send, answer, tick }) => {
  const box = () => $('.lrc-sheet textarea');
  const submit = () => button('Send the answer');
  await send({ type: 'snapshot', run: { state: 'running', loop: 'ship' }, steps: [
    { name: 'code', path: 'code', kind: 'agent', status: 'passed' },
    { name: 'review', path: 'review', kind: 'agent', status: 'failed', started: '2026-11-12T01:00:00Z', finished: '2026-11-12T01:00:42Z' }
  ], requests: [], limits: {} });
  for (const id of ['q1', 'q2']) await send({ type: 'request', request: { id, kind: 'question', step: 'review', path: 'review', ask: 'Ship it?' } });
  edit(box(), 'yes, ship it');
  submit().click();
  await tick(1);
  assert.ok(submit().disabled);
  assert.equal($('.lrc-sheet').getAttribute('aria-busy'), 'true');
  const retry = new w.KeyboardEvent('keydown', {
    key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true,
  });
  box().dispatchEvent(retry);
  assert.ok(retry.defaultPrevented);
  await tick(1);
  assert.deepEqual(posts, [{ reply: 'answer', id: 'q1', text: 'yes, ship it' }]);
  await answer(409, { error: 'the run no longer waits for this answer' });
  assert.equal(submit().disabled, false);
  assert.equal(box().value, 'yes, ship it');
  $('.lrc-x').click();
  $('.lrq-qrow[data-lrq-req="q1"]').click();
  assert.equal(box().value, 'yes, ship it');
  assert.equal($('.lrc-foot .lrq-msg').textContent, 'the run no longer waits for this answer');

  submit().click();
  await tick(1);
  assert.deepEqual(posts, Array(2).fill({ reply: 'answer', id: 'q1', text: 'yes, ship it' }));
  await send({ type: 'closed', id: 'q1' });
  $('.lrq-qrow[data-lrq-req="q2"]').click();
  edit(box(), 'second');
  await answer(409, { error: 'stale' });
  assert.equal(box().value, 'second');
  assert.equal($('.lrc-foot .lrq-msg').textContent, '');
}));

function questions(run) {
  return ship(async ctx => {
    const { button, posts, send, answer, tick } = ctx;
    const ask = async (id, step, extra) => {
      await send({ type: 'request', request: { id, kind: 'question', step, path: step, ask: 'The legacy ask of ' + id, ...extra } });
    };
    const submit = async (label, id, values) => {
      button(label).click();
      await tick(1);
      assert.deepEqual(posts.splice(0), [{ reply: 'answer', id, values }]);
      await answer(200, { ok: true });
      await send({ type: 'closed', id });
    };
    await run({ ...ctx, ask, submit });
  });
}

test('agent choices and form fields survive a refusal and reopening', () => questions(async ({ $, button, edit, posts, send, answer, tick, ask, submit }) => {
  await send({ type: 'snapshot', run: { state: 'running', loop: 'ship' }, steps: [
    { name: 'code', path: 'code', kind: 'agent', status: 'passed' },
    { name: 'review', path: 'review', kind: 'agent', status: 'running', started: '2026-11-12T01:00:00Z' },
  ], requests: [], limits: {} });
  await ask('a1', 'review', { source: 'agent', question_kind: 'confirm', prompt: 'Ship **it**?', choices: ['yes', 'no'], default: true });
  assert.equal($('.lra-prompt strong').textContent, 'it');
  await submit('No', 'a1', false);
  await ask('a2', 'review', { source: 'agent', question_kind: 'choice', prompt: 'Which database?', options: [{ id: 'pg', label: 'Postgres', description: 'The one we run.' }, { id: 'lite', label: 'SQLite' }], choices: ['pg', 'lite'], default: 'pg' });
  assert.ok($('.lrc-main input[value="pg"]').checked);
  $('.lrc-main input[value="lite"]').click();
  button('Send the answer').click();
  await tick(1);
  assert.deepEqual(posts.splice(0), [{ reply: 'answer', id: 'a2', values: 'lite' }]);
  await answer(409, { error: 'the agent moved on' });
  $('.lrc-x').click();
  $('.lrq-qrow[data-lrq-req="a2"]').click();
  assert.ok($('.lrc-main input[value="lite"]').checked);
  assert.equal($('.lrc-foot .lrq-msg').textContent, 'the agent moved on');
  await send({ type: 'closed', id: 'a2' });

  await ask('a4', 'review', { source: 'agent', question_kind: 'form', prompt: 'Fill in the release.', form: [
    { name: 'name', type: 'string', title: 'Name', required: true },
    { name: 'count', type: 'integer', description: 'How many.' },
    { name: 'env', type: 'string', enum: ['dev', 'prod'], default: 'dev' },
    { name: 'ok', type: 'boolean' },
    { name: 'tags', type: 'array', enum: ['x', 'y'] },
  ] });
  const field = i => $('.lrc-main').querySelectorAll('.lrq-field')[i];
  const input = i => field(i).querySelector('.lrq-input, .lrg-in');
  edit(input(1), '3');
  button('Send the answer').click();
  await tick(1);
  assert.deepEqual(posts, []);
  assert.equal(input(0).getAttribute('aria-invalid'), 'true');
  assert.equal(field(0).querySelector('.lrq-ferr').textContent, 'is required');
  edit(input(0), 'v2');
  edit(input(3), 'true');
  edit(input(4), 'x');
  button('Send the answer').click();
  await tick(1);
  assert.deepEqual(posts, [{ reply: 'answer', id: 'a4', values: { name: 'v2', count: '3', env: 'dev', ok: true, tags: ['x'] } }]);
  await answer(422, { errors: [{ field: 'count', msg: '3 is too many' }] });
  $('.lrc-x').click();
  $('.lrq-qrow[data-lrq-req="a4"]').click();
  assert.deepEqual([0, 1, 2, 3, 4].map(i => input(i).value), ['v2', '3', 'dev', 'true', 'x']);
  assert.equal(field(1).querySelector('.lrq-ferr').textContent, '3 is too many');
}));

test('human answers follow display order and reject empty text', () => questions(async ({ $, button, edit, posts, send, tick, ask, submit }) => {
  await send({ type: 'snapshot', run: { state: 'running', loop: 'ship' }, steps: [
    { name: 'review', path: 'review', kind: 'agent-gate', status: 'passed' },
    { name: 'approve', path: 'approve', kind: 'human', status: 'running', started: '2026-11-12T01:00:00Z' },
  ], requests: [], limits: {} });
  await ask('h1', 'approve', { question_kind: 'multi_choice', prompt: 'Which tickets **ship**?', default: ['b', 'd'],
    options: [{ id: 'a', group: 'Now' }, { id: 'b', label: 'Bee', group: 'Later', selected: true }, { id: 'c', description: 'No group.' }, { id: 'd', group: 'Now', selected: true }],
    attachments: [{ name: 'tickets.md', label: 'The tickets', type: 'text/markdown' }] });
  assert.equal(button('Let the agent decide'), undefined);
  await submit('Send the answer', 'h1', ['d', 'b']);
  await ask('h2', 'approve', { question_kind: 'choice', prompt: 'Which branch?', options: [{ id: 'main' }, { id: 'next', selected: true }], choices: ['main', 'next'] });
  assert.ok($('.lrc-main input[value="next"]').checked);
  await submit('Send the answer', 'h2', 'next');
  await ask('h3', 'approve', { question_kind: 'text', prompt: 'Why?' });
  button('Send the answer').click();
  await tick(1);
  assert.deepEqual(posts, []);
  assert.equal($('.lrc-foot .lrq-msg').textContent, 'Write an answer first.');
  edit($('.lrc-main textarea'), 'It is ready.');
  await submit('Send the answer', 'h3', 'It is ready.');
}));

test('Start over declines the checkpoint, a late success leaves the next question open', () => ship(async ({ $, button, edit, posts, send, answer, tick }) => {
  await send({ type: 'snapshot', run: { state: 'running', loop: 'ship' }, steps: [
    { name: 'code', path: 'code', kind: 'agent', status: 'passed' },
    { name: 'review', path: 'review', kind: 'agent', status: 'failed', started: '2026-11-12T01:00:00Z', finished: '2026-11-12T01:00:42Z' },
  ], requests: [], limits: {} });
  await send({ type: 'request', request: { id: 'c2', kind: 'checkpoint', dir: '/tmp/runs/ship-1', saved: '2026-11-12T01:00:00Z' } });
  button('Start over').click();
  await tick(1);
  assert.deepEqual(posts, [{ reply: 'answer', id: 'c2', continue: false }]);
  await answer(200, { ok: true });
  await send({ type: 'closed', id: 'c2' });

  const ask = (id, step, ask) => send({ type: 'request', request: { id, kind: 'question', step, path: step, ask } });
  await ask('q6', 'review', 'First?');
  await ask('q7', 'approve', 'Second?');
  const question = () => $('.lrc-sheet .lrq-ask').textContent;
  assert.equal(question(), 'First?');
  edit($('.lrc-sheet textarea'), 'one');
  button('Send the answer').click();
  await tick(1);
  assert.deepEqual(posts.slice(1), [{ reply: 'answer', id: 'q6', text: 'one' }]);
  await send({ type: 'closed', id: 'q6' });
  assert.equal(question(), 'Second?');
  const next = $('.lrc-sheet textarea');
  edit(next, 'two');
  await answer(200, { ok: true });
  assert.equal($('.lm-toast').textContent, 'Sent: your answer.');
  assert.equal($('.lrc-ov').hidden, false);
  assert.equal(question(), 'Second?');
  assert.equal($('.lrc-sheet textarea'), next);
  assert.equal(next.value, 'two');
}));
