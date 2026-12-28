import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Ship, ship } from '../../dom.ts';

// reader is how a case reads the review on the page of ship: the element a
// selector finds, in root or the page, a button by its label, a field by
// its name and the refusal beside it, each of which fails when there is
// none.
function reader({ w, button }: Ship) {
  const need = <T extends Element = HTMLElement>(selector: string, root: ParentNode = w.document): T => {
    const e = root.querySelector<T>(selector);
    assert.ok(e, 'no ' + selector);
    return e;
  };
  const press = (label: string, root?: ParentNode | null): HTMLButtonElement => {
    const b = button(label, root);
    assert.ok(b, 'no button ' + label);
    return b;
  };
  const field = <T extends Element = HTMLInputElement>(name: string): T => need<T>('[data-field="' + name + '"]');
  const around = (name: string): Element => {
    const f = field(name).closest('.lrc-field');
    assert.ok(f, name + ' is in no .lrc-field');
    return f;
  };
  const refusal = (name: string): string | null => need('.lrq-ferr', around(name)).textContent;
  return { need, press, field, around, refusal };
}

test('review validates edits and preserves them after refusal', () =>
  ship(async (s) => {
    const { button, edit, posts, send, answer, tick } = s;
    const { need, press, field, around, refusal } = reader(s);
    const request = (id: string) => ({
      type: 'request',
      request: {
        id,
        kind: 'confirm',
        confirm: {
          file: 'ship.toml',
          inputs: [
            { name: 'task', schema: { type: 'string' }, describe: 'string', description: 'What to build.', required: true, value: 'fix login', source: 'given' },
            { name: 'count', schema: { type: 'integer', minimum: 1 }, describe: 'integer, minimum 1', required: false, default: '2', value: '2', source: 'default' },
            { name: 'mode', schema: { type: 'string', enum: ['fast', 'slow'] }, describe: 'one of fast, slow', required: false, default: 'fast', value: 'fast', source: 'default' },
          ],
          agents: [
            { name: 'coder', models: ['claude opus-5-5', 'codex gpt-5'] },
            { name: 'reviewer', models: ['claude sonnet-5-5'] },
          ],
          limits: [
            { key: 'agent.claude-agent-acp', max: 2, source: 'file' },
            { key: 'shell', source: 'none' },
          ],
          kinds: [{ key: 'agent', max: 30, source: 'default' }],
        },
      },
    });
    const start = (): HTMLButtonElement => press('Start the run');
    const open = (key: string): void => press('Change', need('[data-sec="' + key + '"]')).click();
    await send({ type: 'snapshot', run: { state: 'starting', loop: 'ship' }, steps: [], requests: [], limits: {} });
    await send(request('c2'));
    open('inputs');
    edit(field('count'), '5');
    assert.equal(need('[data-sec="inputs"] .lrc-count').textContent, '1 edited');
    need('.lrc-reset', around('count')).click();
    assert.equal(field('count').value, '2');
    edit(field('task'), 'fix logout');
    edit(field<HTMLSelectElement>('mode'), 'slow');
    press('Reset section', need('[data-sec="inputs"]')).click();
    assert.equal(field('task').value, 'fix login');
    assert.equal(field<HTMLSelectElement>('mode').value, 'fast');
    open('models');
    edit(need<HTMLSelectElement>('[data-part="how"]'), 'pin');
    const pin = (): HTMLSelectElement => need<HTMLSelectElement>('[data-part="pin"]');
    assert.deepEqual(
      [...pin().options].map((o) => o.textContent),
      ['claude opus-5-5', 'codex gpt-5'],
    );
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
    assert.ok(start().disabled && press('Cancel').disabled);
    start().click();
    await tick(1);
    assert.deepEqual(posts, [
      {
        reply: 'answer',
        id: 'c2',
        confirm: {
          start: true,
          inputs: { task: 'fix login', count: '2', mode: 'fast' },
          models: { coder: 1 },
          limits: { 'agent.claude-agent-acp': '3', shell: '4' },
          kinds: { agent: '12' },
        },
      },
    ]);
    await answer(422, { errors: [{ field: 'task', msg: 'task is too short' }] });
    assert.equal(start().disabled, false);
    await send(request('c2'));
    need('.lrc-x').click();
    need('.lrq-qrow[data-lrq-req="c2"]').click();
    assert.equal(field('limits.shell').value, '4');
    assert.equal(pin().value, '1');
    assert.equal(refusal('task'), 'task is too short');
    press('Cancel').click();
    await tick(1);
    assert.deepEqual(posts.slice(1), [{ reply: 'answer', id: 'c2', confirm: { start: false } }]);
    await answer(200, { ok: true });
    await send({ type: 'closed', id: 'c2' });
    await send(request('c11'));
    start().click();
    await tick(1);
    assert.equal((posts[2] as { id?: string }).id, 'c11');
    await send({ type: 'request', request: { id: 'checkpoint', kind: 'checkpoint', dir: '/runs/ship', saved: '2026-11-09T10:00:00Z', finished: ['build'] } });
    assert.equal(need('#lrc-title').textContent, 'Review the run before it starts');
    await send({ type: 'closed', id: 'c11' });
    await answer(200, { ok: true });
    assert.equal(need('#lrc-title').textContent, 'Continue from the checkpoint?');
    assert.equal(button('Start the run'), undefined);
  }));

test('required and structured inputs validate and preserve the submitted JSON', () =>
  ship(async (s) => {
    const { edit, posts, send, answer, tick } = s;
    const { need, press, field, refusal } = reader(s);
    const start = (): HTMLButtonElement => press('Start the run');
    const review = (id: string, inputs: object[]): Promise<void> => send({ type: 'request', request: { id, kind: 'confirm', confirm: { file: 'ship.toml', inputs } } });
    await send({ type: 'snapshot', run: { state: 'starting', loop: 'ship' }, steps: [], requests: [], limits: {} });
    await review('c3', [
      { name: 'meta', schema: { type: 'object' }, describe: 'object', required: true, value: '{"a":1}', source: 'given' },
      { name: 'tags', schema: { type: 'array', items: { type: 'string' } }, describe: 'array of string', required: false, default: '[]', value: '["x"]', source: 'given' },
      { name: 'depth', schema: { type: 'integer' }, describe: 'integer', required: false, default: '3', value: '3', source: 'default' },
    ]);
    press('Change', need('[data-sec="inputs"]')).click();
    assert.equal(field('meta').tagName, 'TEXTAREA');
    assert.equal(field('tags').tagName, 'TEXTAREA');
    assert.equal(field('depth').tagName, 'INPUT');
    edit(field<HTMLTextAreaElement>('meta'), '{"a": 2, "b": [1]}');
    edit(field<HTMLTextAreaElement>('tags'), 'x');
    start().click();
    await tick(1);
    assert.deepEqual(posts, [
      {
        reply: 'answer',
        id: 'c3',
        confirm: {
          start: true,
          inputs: { meta: '{"a": 2, "b": [1]}', tags: 'x', depth: '3' },
          models: {},
          limits: {},
          kinds: {},
        },
      },
    ]);
    await answer(422, { errors: [{ field: 'tags', msg: 'x is not an array' }] });
    assert.equal(field<HTMLTextAreaElement>('tags').value, 'x');
    assert.equal(refusal('tags'), 'x is not an array');
    await send({ type: 'closed', id: 'c3' });
    await review('c4', [{ name: 'task', schema: { type: 'string' }, describe: 'string', required: true, value: '', source: 'required' }]);
    assert.match(need('.lrc-sheet').textContent ?? '', /required/);
    assert.equal(start().getAttribute('aria-disabled'), 'true');
    start().click();
    await tick(1);
    assert.equal(posts.length, 1);
    assert.equal(refusal('task'), 'is required');
  }));
