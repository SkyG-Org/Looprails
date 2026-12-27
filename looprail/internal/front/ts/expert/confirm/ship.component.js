'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ship } = require('../../dom');

test('review validates edits and preserves them after refusal', () => ship(async ({ $, button, edit, posts, send, answer, tick }) => {
  const request = id => ({ type: 'request', request: { id, kind: 'confirm', confirm: {
   file: 'ship.toml',
   inputs: [
    { name: 'task', schema: { type: 'string' }, describe: 'string', description: 'What to build.', required: true, value: 'fix login', source: 'given' },
    { name: 'count', schema: { type: 'integer', minimum: 1 }, describe: 'integer, minimum 1', required: false, default: '2', value: '2', source: 'default' },
    { name: 'mode', schema: { type: 'string', enum: ['fast', 'slow'] }, describe: 'one of fast, slow', required: false, default: 'fast', value: 'fast', source: 'default' }],
   agents: [{ name: 'coder', models: ['claude opus-5-5', 'codex gpt-5'] }, { name: 'reviewer', models: ['claude sonnet-5-5'] }],
   limits: [{ key: 'agent.claude-agent-acp', max: 2, source: 'file' }, { key: 'shell', source: 'none' }],
   kinds: [{ key: 'agent', max: 30, source: 'default' }] } } });
  const field = name => $('[data-field="' + name + '"]');
  const start = () => button('Start the run');
  const open = key => button('Change', $('[data-sec="' + key + '"]')).click();
  await send({ type: 'snapshot', run: { state: 'starting', loop: 'ship' }, steps: [], requests: [], limits: {} });
  await send(request('c2'));
  open('inputs');
  edit(field('count'), '5');
  assert.equal($('[data-sec="inputs"] .lrc-count').textContent, '1 edited');
  field('count').closest('.lrc-field').querySelector('.lrc-reset').click();
  assert.equal(field('count').value, '2');
  edit(field('task'), 'fix logout');
  edit(field('mode'), 'slow');
  button('Reset section', $('[data-sec="inputs"]')).click();
  assert.equal(field('task').value, 'fix login');
  assert.equal(field('mode').value, 'fast');
  open('models');
  edit($('[data-part="how"]'), 'pin');
  const pin = () => $('[data-part="pin"]');
  assert.deepEqual([...pin().options].map(o => o.textContent), ['claude opus-5-5', 'codex gpt-5']);
  edit(pin(), '1');
  open('limits');
  edit(field('limits.shell'), '4');
  edit(field('limits.agent.claude-agent-acp'), '0');
  start().click();
  await tick(1);
  assert.deepEqual(posts, []);
  assert.equal(field('limits.agent.claude-agent-acp').getAttribute('aria-invalid'), 'true');
  edit(field('limits.agent.claude-agent-acp'), '3');
  edit(field('kinds.agent'), '12');
  start().click();
  assert.ok(start().disabled && button('Cancel').disabled);
  start().click();
  await tick(1);
  assert.deepEqual(posts, [{ reply: 'answer', id: 'c2', confirm: { start: true, inputs: { task: 'fix login', count: '2', mode: 'fast' }, models: { coder: 1 },
    limits: { 'agent.claude-agent-acp': '3', shell: '4' }, kinds: { agent: '12' } } }]);
  await answer(422, { errors: [{ field: 'task', msg: 'task is too short' }] });
  assert.equal(start().disabled, false);
  await send(request('c2'));
  $('.lrc-x').click();
  $('.lrq-qrow[data-lrq-req="c2"]').click();
  assert.equal(field('limits.shell').value, '4');
  assert.equal(pin().value, '1');
  assert.equal(field('task').closest('.lrc-field').querySelector('.lrq-ferr').textContent, 'task is too short');
  button('Cancel').click();
  await tick(1);
  assert.deepEqual(posts.slice(1), [{ reply: 'answer', id: 'c2', confirm: { start: false } }]);
  await answer(200, { ok: true });
  await send({ type: 'closed', id: 'c2' });
  await send(request('c11'));
  start().click();
  await tick(1);
  assert.equal(posts[2].id, 'c11');
  await send({ type: 'request', request: { id: 'checkpoint', kind: 'checkpoint', dir: '/runs/ship', saved: '2026-11-09T10:00:00Z', finished: ['build'] } });
  assert.equal($('#lrc-title').textContent, 'Review the run before it starts');
  await send({ type: 'closed', id: 'c11' });
  await answer(200, { ok: true });
  assert.equal($('#lrc-title').textContent, 'Continue from the checkpoint?');
  assert.equal(start(), undefined);
}));

test('required and structured inputs validate and preserve the submitted JSON', () => ship(async ({ $, button, edit, posts, send, answer, tick }) => {
  const field = name => $('[data-field="' + name + '"]');
  const start = () => button('Start the run');
  const review = (id, inputs) => send({ type: 'request', request: { id, kind: 'confirm', confirm: { file: 'ship.toml', inputs } } });
  await send({ type: 'snapshot', run: { state: 'starting', loop: 'ship' }, steps: [], requests: [], limits: {} });
  await review('c3', [
    { name: 'meta', schema: { type: 'object' }, describe: 'object', required: true, value: '{"a":1}', source: 'given' },
    { name: 'tags', schema: { type: 'array', items: { type: 'string' } }, describe: 'array of string', required: false, default: '[]', value: '["x"]', source: 'given' },
    { name: 'depth', schema: { type: 'integer' }, describe: 'integer', required: false, default: '3', value: '3', source: 'default' },
  ]);
  button('Change', $('[data-sec="inputs"]')).click();
  assert.equal(field('meta').tagName, 'TEXTAREA');
  assert.equal(field('tags').tagName, 'TEXTAREA');
  assert.equal(field('depth').tagName, 'INPUT');
  edit(field('meta'), '{"a": 2, "b": [1]}');
  edit(field('tags'), 'x');
  start().click();
  await tick(1);
  assert.deepEqual(posts, [{ reply: 'answer', id: 'c3', confirm: {
    start: true, inputs: { meta: '{"a": 2, "b": [1]}', tags: 'x', depth: '3' }, models: {}, limits: {}, kinds: {},
  } }]);
  await answer(422, { errors: [{ field: 'tags', msg: 'x is not an array' }] });
  assert.equal(field('tags').value, 'x');
  assert.equal(field('tags').closest('.lrc-field').querySelector('.lrq-ferr').textContent, 'x is not an array');
  await send({ type: 'closed', id: 'c3' });
  await review('c4', [{ name: 'task', schema: { type: 'string' }, describe: 'string', required: true, value: '', source: 'required' }]);
  assert.match($('.lrc-sheet').textContent, /required/);
  assert.equal(start().getAttribute('aria-disabled'), 'true');
  start().click();
  await tick(1);
  assert.equal(posts.length, 1);
  assert.equal(field('task').closest('.lrc-field').querySelector('.lrq-ferr').textContent, 'is required');
}));
