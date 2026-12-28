// The component tests of the review of a new run and of the inputs a run
// asks for, live-confirm.ts, which TestLiveComponents in render runs in
// jsdom on the live page of ship.toml: the review opens by itself with the
// keys on Start, the inputs, the models and the limits filled in, each
// section opened with Change, an edit marked and reset, Failover and Pin
// model with only the configured models, an error that keeps Start from
// sending and puts the keys on its field, a refusal beside its field or in
// the foot, kept across a close, a reopen and a redraw, Start, Cancel and
// the command line the choices make; the inputs in the same modal with only
// Inputs; a request answered elsewhere read-only; and the modal never over
// another. Its layout, the foot in view and the body that scrolls on a
// phone, stays in testdata/checks/confirm.ts, in Chromium.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Ship, ship } from '../../dom.js';

function need<T extends Element = HTMLElement>(root: ParentNode | null, selector: string): T {
  assert.ok(root, 'nothing to find ' + selector + ' in');
  const e = root.querySelector<T>(selector);
  assert.ok(e, 'no ' + selector);
  return e;
}

function words(e: Element | null | undefined): string {
  return e ? (e.textContent ?? '').trim() : '';
}

interface Page extends Ship {
  ov(): HTMLElement;
  sheet(): HTMLElement;
  row(id: string): HTMLElement | null;
  says(id: string): string;
  named(root: ParentNode | null, label: string): HTMLButtonElement;
  maybe(label: string): HTMLButtonElement | undefined;
  start(): HTMLButtonElement;
  section(key: string): HTMLElement;
  field<T extends HTMLElement = HTMLInputElement>(name: string): T;
  ferr(name: string): string;
  msg(): string;
  sum(key: string): string;
  key(target: EventTarget | null, k: string): void;
  answered(want: object, status?: number, body?: unknown): Promise<void>;
  posted(want: object): Promise<void>;
}

function page(run: (p: Page) => Promise<void>): Promise<void> {
  return ship(async (s) => {
    const { w, posts, answer, tick } = s;
    const sheet = () => need(w.document, '.lrc-sheet');
    const named = (root: ParentNode | null, label: string) => {
      const b = [...(root ?? w.document).querySelectorAll<HTMLButtonElement>('button')].find((x) => words(x) === label);
      assert.ok(b, 'no button ' + label);
      return b;
    };
    const field = <T extends HTMLElement = HTMLInputElement>(name: string) => need<T>(sheet(), '[data-field="' + name + '"]');
    const section = (key: string) => need(sheet(), '[data-sec="' + key + '"]');
    const p: Page = {
      ...s,
      ov: () => need(w.document, '.lrc-ov'),
      sheet,
      row: (id) => need(w.document, '#requests').querySelector<HTMLElement>('.lrq-qrow[data-lrq-req="' + id + '"]'),
      says: (id) => words(need(p.row(id), '.lrq-rowopen')),
      named,
      maybe: (label) => [...sheet().querySelectorAll<HTMLButtonElement>('button')].find((x) => words(x) === label),
      start: () => named(sheet(), 'Start the run'),
      section,
      field,
      ferr: (name) => words(need(field(name).closest('.lrc-field'), '.lrq-ferr')),
      msg: () => words(need(sheet(), '.lrq-msg')),
      sum: (key) =>
        [...section(key).querySelectorAll('.lrc-row')]
          .map((r) => words(r.querySelector('dt')) + '=' + words(r.querySelector('.lrc-val')))
          .join(';'),
      key: (target, k) => {
        assert.ok(target, 'no target for ' + k);
        target.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      },
      posted: async (want) => {
        await tick(1);
        assert.deepEqual(posts[posts.length - 1], { reply: 'answer', ...want });
      },
      answered: async (want, status = 200, body: unknown = { ok: true }) => {
        await p.posted(want);
        await answer(status, body);
      },
    };
    await run(p);
  });
}

const snapshot = { type: 'snapshot', run: { state: 'starting', loop: 'ship' }, steps: [], requests: [], limits: {} };
const request = (id: string, extra: object = {}) => ({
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
    ...extra,
  },
});
const started = { start: true, inputs: { task: 'fix login', count: '2', mode: 'fast' }, models: { coder: null }, limits: { 'agent.claude-agent-acp': '2', shell: '' }, kinds: { agent: '30' } };

test('the review opens filled in with the keys on Start, which starts the run as shown', () =>
  page(async ({ w, $, send, ov, sheet, row, says, named, start, sum, answered }) => {
    await send(snapshot);
    const opener = need(w.document, '#theme-open');
    opener.focus();
    await send(request('confirm'));
    assert.equal(ov().hidden, false);
    assert.equal(sheet().getAttribute('role'), 'dialog');
    assert.equal(sheet().getAttribute('aria-modal'), 'true');
    assert.equal(sheet().getAttribute('aria-labelledby'), 'lrc-title');
    assert.equal(words($('#lrc-title')), 'Review the run before it starts');
    assert.ok(words($('#lrc-sub')).includes('Nothing runs until you start'));
    assert.ok(words($('#lrc-sub')).startsWith('ship.toml ·'));
    assert.equal(ov().dataset.el, 'requests');
    assert.equal(ov().dataset.tint, 'ask');
    assert.ok(words(row('confirm')).includes('The run waits for you to start it'));
    assert.equal(says('confirm'), 'Open');
    assert.deepEqual(
      [...sheet().querySelectorAll('.lrc-sec')].map((x) => words(x.querySelector('.lrc-title'))),
      ['Inputs', 'Models', 'Limits'],
    );
    assert.equal(sum('inputs'), 'task=fix login;count=2;mode=fast');
    assert.equal(sum('models'), 'coder=Failover: claude opus-5-5 → codex gpt-5;reviewer=claude sonnet-5-5 (one model)');
    assert.equal(sum('limits'), 'agent.claude-agent-acp=2;shell=no cap;agent (all runs)=30');
    assert.ok([...sheet().querySelectorAll<HTMLElement>('.lrc-body')].every((b) => b.hidden), 'a section is open before Change');
    assert.equal(w.document.activeElement, start());
    const foot = need(w.document, '.lrc-foot');
    assert.ok(foot.contains(start()) && named(foot, 'Cancel') && named(foot, 'Copy as command line'));

    start().click();
    await answered({ id: 'confirm', confirm: started });
    assert.ok(ov().hidden);
    assert.equal(words($('.lm-toast')), 'Sent: Start the run.');
    assert.equal(w.document.activeElement, opener);
    assert.equal(says('confirm'), 'Sending…');
    await send({ type: 'closed', id: 'confirm' });
    assert.equal(row('confirm'), null);
    assert.ok(need(w.document, '#requests').hidden);
  }));

test('each section opens in place, an edit is marked and reset, a model is pinned, and a wrong limit keeps Start from sending', () =>
  page(async ({ w, $, send, edit, posts, tick, ov, sheet, row, named, start, section, field, ferr, sum, key, answered }) => {
    await send(snapshot);
    await send(request('c2'));
    named(section('inputs'), 'Change').click();
    assert.equal(need(section('inputs'), '.lrc-body').hidden, false);
    assert.ok(named(section('inputs'), 'Done'));
    assert.ok(section('inputs').querySelector('[aria-expanded="true"]'));
    edit(field('count'), '5');
    assert.equal(words(need(section('inputs'), '.lrc-count')), '1 edited');
    const reset = () => need(field('count').closest('.lrc-field'), '.lrc-reset');
    assert.equal(reset().hidden, false);
    named(section('inputs'), 'Done').click();
    assert.equal(sum('inputs'), 'task=fix login;count=5;mode=fast');
    assert.equal(need(section('inputs').querySelectorAll('.lrc-row')[1], '.lrc-edited').hidden, false);
    named(section('inputs'), 'Change').click();
    reset().click();
    assert.equal(field('count').value, '2');
    assert.equal(words(need(section('inputs'), '.lrc-count')), '');
    edit(field<HTMLSelectElement>('mode'), 'slow');
    edit(field('task'), 'fix logout');
    named(section('inputs'), 'Reset section').click();
    assert.equal(field<HTMLSelectElement>('mode').value, 'fast');
    assert.equal(field('task').value, 'fix login');

    // Models: Failover or Pin model, and only the configured models.
    named(section('models'), 'Change').click();
    const how = need<HTMLSelectElement>(section('models'), '[data-part="how"]');
    const pin = need<HTMLSelectElement>(section('models'), '[data-part="pin"]');
    assert.deepEqual(
      [...how.options].map(words),
      ['Failover', 'Pin model'],
    );
    assert.equal(how.value, 'failover');
    assert.ok(pin.hidden, 'a pin shows while the agent fails over');
    edit(how, 'pin');
    assert.equal(pin.hidden, false);
    assert.deepEqual(
      [...pin.options].map(words),
      ['claude opus-5-5', 'codex gpt-5'],
    );
    edit(pin, '1');
    assert.ok(sum('models').startsWith('coder=Pin model: codex gpt-5;'), sum('models'));
    assert.equal(section('models').querySelectorAll('select').length, 2);
    assert.equal(section('models').querySelectorAll('.lrc-field').length, 2);
    assert.equal(section('models').querySelectorAll('input').length, 0);
    assert.ok(words(section('models')).includes('claude sonnet-5-5 · one model, read-only'));

    // Limits, an error that stops Start, and the keys on its field.
    named(section('limits'), 'Change').click();
    edit(field('limits.shell'), '4');
    edit(field('limits.agent.claude-agent-acp'), '0');
    assert.equal(start().getAttribute('aria-disabled'), 'true');
    let n = posts.length;
    start().click();
    await tick(1);
    assert.equal(posts.length, n, 'Start sent a wrong limit');
    assert.equal(w.document.activeElement, field('limits.agent.claude-agent-acp'));
    assert.equal(field('limits.agent.claude-agent-acp').getAttribute('aria-invalid'), 'true');
    assert.ok(ferr('limits.agent.claude-agent-acp').includes('whole number of at least 1'));
    edit(field('limits.agent.claude-agent-acp'), '3');
    edit(field('kinds.agent'), '12');
    assert.equal(start().getAttribute('aria-disabled'), 'false');

    // The run refuses a value: its error shows beside the field, and the
    // modal stays open.
    start().click();
    await answered(
      { id: 'c2', confirm: { start: true, inputs: { task: 'fix login', count: '2', mode: 'fast' }, models: { coder: 1 }, limits: { 'agent.claude-agent-acp': '3', shell: '4' }, kinds: { agent: '12' } } },
      422,
      { errors: [{ field: 'task', msg: 'task is too short' }] },
    );
    assert.equal(ferr('task'), 'task is too short');
    assert.equal(ov().hidden, false);
    assert.equal(need(section('inputs'), '.lrc-body').hidden, false, "the run's error did not open its section");
    assert.equal(w.document.activeElement, field('task'));
    assert.equal(start().disabled, false);

    // The request again keeps what was typed.
    await send(request('c2'));
    assert.equal(field('limits.shell').value, '4');
    assert.equal(need<HTMLSelectElement>(section('models'), '[data-part="pin"]').value, '1');
    assert.equal(ferr('task'), 'task is too short');

    // Esc closes it, sends nothing, and leaves the run waiting; its row
    // opens it again as it was left, and the close button closes it too.
    n = posts.length;
    key(w.document.activeElement, 'Escape');
    assert.ok(ov().hidden);
    assert.equal(posts.length, n);
    row('c2')?.click();
    assert.equal(ov().hidden, false);
    assert.equal(w.document.activeElement, start());
    assert.equal(field('limits.shell').value, '4');
    assert.equal(field('kinds.agent').value, '12');
    assert.equal(need<HTMLSelectElement>(section('models'), '[data-part="pin"]').value, '1');
    assert.equal(ferr('task'), 'task is too short');
    assert.equal(field('task').getAttribute('aria-invalid'), 'true');
    need(sheet(), '.lrc-x').click();
    assert.ok(ov().hidden);
    assert.equal(w.document.activeElement, row('c2'));
    row('c2')?.click();

    // The command line reflects the choices, and no secret configuration.
    named(sheet(), 'Copy as command line').click();
    await tick(1);
    const cmd = need(sheet(), '.lrc-cmd');
    assert.equal(cmd.hidden, false);
    assert.equal(
      words(cmd),
      "looprail run ship.toml '{\"task\":\"fix login\",\"count\":2,\"mode\":\"fast\"}' --limit agent.claude-agent-acp=3 --limit shell=4 --kind-limit agent=12 --set @coder llm=1",
    );
    assert.ok(!words(cmd).includes('env.') && !words(cmd).includes('--set-file'));

    // Cancel sends no start.
    named(sheet(), 'Cancel').click();
    await answered({ id: 'c2', confirm: { start: false } });
    assert.ok(ov().hidden);
    assert.equal(words($('.lm-toast')), 'Sent: Cancel the run.');
    await send({ type: 'closed', id: 'c2' });
  }));

test('an object or an array input is entered in the JSON editor, and the command line carries it as JSON', () =>
  page(async ({ send, edit, tick, ov, sheet, named, start, section, field, ferr, sum, answered }) => {
    await send(snapshot);
    await send(
      request('c3', {
        confirm: {
          file: 'ship.toml',
          inputs: [
            { name: 'meta', schema: { type: 'object' }, describe: 'object', required: true, value: '{"a":1}', source: 'given' },
            { name: 'tags', schema: { type: 'array', items: { type: 'string' } }, describe: 'array of string', required: false, default: '[]', value: '["x"]', source: 'given' },
            { name: 'depth', schema: { type: 'integer' }, describe: 'integer', required: false, default: '3', value: '3', source: 'default' },
          ],
        },
      }),
    );
    assert.equal(sum('inputs'), 'meta={"a":1};tags=["x"];depth=3');
    named(section('inputs'), 'Change').click();
    assert.equal(field('meta').tagName, 'TEXTAREA');
    assert.equal(field('tags').tagName, 'TEXTAREA');
    assert.equal(field('depth').tagName, 'INPUT');
    const editor = (name: string) => {
      const e = field(name).closest('.lje');
      assert.ok(e, name + ' has no JSON editor');
      return e;
    };
    const badge = (name: string) => words(need(editor(name), '.lje-badge'));
    assert.equal(field('depth').closest('.lje'), null);
    assert.equal(badge('meta'), 'Valid JSON');
    assert.equal(words(need(editor('meta'), '.lje-hl .lje-key')), '"a"');
    edit(field<HTMLTextAreaElement>('meta'), '{"a": 2, "b": [1]}');
    assert.equal(badge('meta'), 'Valid JSON');
    assert.equal(need(editor('meta'), '.lje-hl').textContent, '{"a": 2, "b": [1]}\n');
    edit(field<HTMLTextAreaElement>('tags'), '["x",\n "y"');
    assert.equal(badge('tags'), 'Invalid JSON: line 2, column 5: Expected , or ] after an item, not the end of the text');
    assert.ok(need<HTMLButtonElement>(editor('tags'), '.lje-fmt').disabled);
    edit(field<HTMLTextAreaElement>('tags'), '["x"]');
    named(sheet(), 'Copy as command line').click();
    await tick(1);
    assert.equal(words(need(sheet(), '.lrc-cmd')), "looprail run ship.toml '{\"meta\":{\"a\":2,\"b\":[1]},\"tags\":[\"x\"],\"depth\":3}'");
    edit(field<HTMLTextAreaElement>('tags'), 'x');
    start().click();
    await answered({ id: 'c3', confirm: { start: true, inputs: { meta: '{"a": 2, "b": [1]}', tags: 'x', depth: '3' }, models: {}, limits: {}, kinds: {} } }, 422, {
      errors: [{ field: 'tags', msg: 'x is not an array' }],
    });
    assert.equal(ferr('tags'), 'x is not an array');
    await send({ type: 'closed', id: 'c3' });
    assert.ok(ov().hidden);
  }));

test('a refusal that names no field, and a plain error, show again after a close, a reopen and a redraw, but no note of Copy', () =>
  page(async ({ w, send, tick, ov, sheet, row, named, start, msg, key, answered }) => {
    await send(snapshot);
    await send(request('c5'));
    start().click();
    await answered({ id: 'c5', confirm: started }, 422, { errors: [{ field: '', msg: 'the inputs do not agree' }] });
    assert.equal(msg(), 'the inputs do not agree');
    key(w.document.activeElement, 'Escape');
    row('c5')?.click();
    assert.equal(msg(), 'the inputs do not agree');
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'c5' });
    await send(request('c5'));
    row('c5')?.click();
    assert.equal(ov().hidden, false);
    assert.equal(msg(), 'the inputs do not agree', 'the refusal did not show once the request was drawn anew');
    start().click();
    await answered({ id: 'c5', confirm: started }, 409, { error: 'the run no longer waits for this answer' });
    assert.equal(msg(), 'the run no longer waits for this answer');
    assert.equal(start().disabled, false);
    assert.equal(w.document.activeElement, start());
    key(w.document.activeElement, 'Escape');
    row('c5')?.click();
    assert.equal(msg(), 'the run no longer waits for this answer');
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'c5' });
    await send(request('c5'));
    row('c5')?.click();
    assert.equal(msg(), 'the run no longer waits for this answer');
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'c5' });

    // A looprail read from stdin is named by a placeholder path in the
    // command line, and an input of a string or more types carries its text
    // as the run reads it. The note of Copy is gone once the modal closes
    // and opens again, or the request is drawn anew.
    const either = (name: string, value: string, extra: object = {}) => ({
      name,
      schema: { type: ['string', 'integer'], ...extra },
      describe: 'string or integer',
      required: false,
      value,
      source: 'given',
    });
    await send(request('c9', { confirm: { file: '-', inputs: [either('n', '1.5'), either('m', '7'), either('b', '5', { minimum: 10 }), either('g', '9007199254740993')] } }));
    assert.ok(words(need(w.document, '#lrc-sub')).includes('the looprail on stdin'));
    const copied: string[] = [];
    Object.defineProperty(w.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          copied.push(text);
          return Promise.resolve();
        },
      },
    });
    named(sheet(), 'Copy as command line').click();
    await tick(1);
    assert.equal(msg(), 'Copied the command line.');
    const stdin = "looprail run path/to/looprail.toml '{\"n\":\"1.5\",\"m\":7,\"b\":\"5\",\"g\":9007199254740993}'";
    assert.equal(words(need(sheet(), '.lrc-cmd')), stdin);
    assert.deepEqual(copied, [stdin]);
    key(w.document.activeElement, 'Escape');
    row('c9')?.click();
    assert.equal(msg(), '', 'the note of Copy showed again after a close and an open');
    named(sheet(), 'Copy as command line').click();
    await tick(1);
    assert.equal(msg(), 'Copied the command line.');
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'c9' });
    await send(request('c9', { confirm: { file: '-', inputs: [] } }));
    row('c9')?.click();
    assert.equal(msg(), '', 'the note of Copy showed once the request was drawn anew');
    assert.ok(words(sheet()).includes('This looprail takes no inputs.'));
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'c9' });

    // A request drawn anew with errors of its own shows them, though none
    // were kept for it.
    await send(request('c10'));
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'c10' });
    await send(request('c10', { errors: [{ field: 'task', msg: 'task is too short' }] }));
    row('c10')?.click();
    assert.equal(words(need(need(sheet(), '[data-field="task"]').closest('.lrc-field'), '.lrq-ferr')), 'task is too short');
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'c10' });
  }));

test('a busy review closes on Esc, and one the run took as it asked about a checkpoint gives the modal to that question', () =>
  page(async ({ w, $, send, answer, ov, sheet, says, named, maybe, start, row, key, posted }) => {
    await send(snapshot);
    await send(request('c6'));
    start().click();
    await posted({ id: 'c6', confirm: started });
    assert.ok(start().disabled && named(sheet(), 'Cancel').disabled);
    assert.equal(sheet().getAttribute('aria-busy'), 'true');
    assert.equal(w.document.activeElement, need(sheet(), '.lrc-x'));
    key(w.document.activeElement, 'Escape');
    assert.ok(ov().hidden);
    assert.equal(says('c6'), 'Sending…');
    await answer(200, { ok: true });
    assert.equal(words($('.lm-toast')), 'Sent: Start the run.');
    assert.ok($('.lm-toast')?.classList.contains('is-on'));
    await send({ type: 'closed', id: 'c6' });

    // On a run with a checkpoint, the server sends that question, then
    // closes the review, then answers the post.
    await send(request('c11'));
    start().click();
    await posted({ id: 'c11', confirm: started });
    await send({ type: 'request', request: { id: 'checkpoint', kind: 'checkpoint', dir: '/runs/ship', saved: '2026-11-09T10:00:00Z', finished: ['build'] } });
    assert.equal(words($('#lrc-title')), 'Review the run before it starts', 'the checkpoint question replaced the review before it closed');
    await send({ type: 'closed', id: 'c11' });
    await answer(200, { ok: true });
    assert.equal(ov().hidden, false);
    assert.equal(words($('#lrc-title')), 'Continue from the checkpoint?');
    assert.equal(row('c11'), null);
    assert.equal(maybe('Start the run'), undefined);
    assert.equal(w.document.activeElement, named(sheet(), 'Continue'));
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'checkpoint' });
  }));

test('the inputs a run asks for open in the same modal with only Inputs, and post their values or a cancel', () =>
  page(async ({ w, $, send, edit, posts, tick, ov, sheet, row, says, named, start, section, field, ferr, msg, sum, answered }) => {
    await send(snapshot);
    await send({
      type: 'request',
      request: {
        id: 'in1',
        kind: 'inputs',
        fields: [
          { name: 'task', schema: { type: 'string' }, describe: 'string', description: 'What to build.', required: true },
          { name: 'branch', schema: { type: 'string' }, describe: 'string', default: 'main', required: false },
          { name: 'mode', schema: { type: 'string', enum: ['fast', 'slow'] }, describe: 'one of fast, slow', given: 'slow', required: false },
        ],
      },
    });
    assert.equal(ov().hidden, false);
    assert.equal(words($('#lrc-title')), 'The run needs its inputs');
    assert.equal(words($('#lrc-sub')), 'An input is missing or not valid. Give it to start the run, or cancel it.');
    assert.deepEqual(
      [...sheet().querySelectorAll('.lrc-sec .lrc-title')].map(words),
      ['Inputs'],
    );
    assert.equal(sum('inputs'), 'task=—;branch=main;mode=slow');
    assert.equal(words(need(section('inputs').querySelectorAll('.lrc-row')[1], '.lrc-tag')), 'default');
    assert.equal(w.document.activeElement, start());
    assert.ok(named(sheet(), 'Cancel') && named(sheet(), 'Copy as command line'));
    assert.ok(words(row('in1')).includes('The run needs its inputs'));
    assert.equal(says('in1'), 'Open');
    assert.equal(need(w.document, '#requests').querySelectorAll('.lrq-field').length, 0);
    const n = posts.length;
    start().click();
    await tick(1);
    assert.equal(posts.length, n, 'Start sent an empty required input');
    assert.equal(ferr('task'), 'is required');
    assert.equal(w.document.activeElement, field('task'));
    const task = field('task').closest('.lrc-field');
    assert.ok(task?.querySelector('.lrq-req'));
    assert.equal(words(need(task, '.lrq-desc')), 'What to build.');
    assert.equal(field('mode').tagName, 'SELECT');
    assert.equal(field<HTMLSelectElement>('mode').value, 'slow');
    assert.equal(field('branch').placeholder, 'main');
    edit(field('task'), 'x');
    edit(field('branch'), 'dev');
    start().click();
    await answered({ id: 'in1', values: { task: 'x', branch: 'dev', mode: 'slow' } }, 422, {
      errors: [
        { field: 'task', msg: 'task is too short' },
        { field: '', msg: 'the inputs do not agree' },
      ],
    });
    assert.equal(ferr('task'), 'task is too short');
    assert.equal(msg(), 'the inputs do not agree');
    assert.equal(start().disabled, false);
    assert.equal(w.document.activeElement, field('task'));
    named(sheet(), 'Copy as command line').click();
    await tick(1);
    assert.equal(words(need(sheet(), '.lrc-cmd')), "looprail run path/to/looprail.toml '{\"task\":\"x\",\"branch\":\"dev\",\"mode\":\"slow\"}'");
    named(sheet(), 'Cancel').click();
    await answered({ id: 'in1', cancel: true });
    assert.ok(ov().hidden);
    await send({ type: 'closed', id: 'in1' });
  }));

test('a review answered elsewhere shows read-only from its row, and none opens over another modal', () =>
  page(async ({ w, send, ov, sheet, row, says, maybe, key }) => {
    await send(snapshot);
    await send(request('c7', { elsewhere: true }));
    assert.ok(ov().hidden);
    assert.equal(says('c7'), 'Show');
    row('c7')?.click();
    assert.equal(ov().hidden, false);
    assert.ok(words(sheet()).includes('Answer it where the run was started'));
    assert.equal(maybe('Start the run'), undefined);
    assert.equal(maybe('Cancel'), undefined);
    assert.equal(maybe('Change'), undefined);
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'c7' });

    await send({ type: 'request', request: { id: 'f1', kind: 'question', step: 'review', path: 'review', ask: 'Step review failed.', choices: ['retry', 'stop'], failure: { error: 'exit 1' } } });
    const failure = () => need(w.document, '.lrq-ov');
    assert.equal(failure().hidden, false);
    await send(request('c8'));
    assert.ok(ov().hidden, 'the review opened over the failure modal');
    key(w.document.activeElement, 'Escape');
    assert.ok(failure().hidden);
    assert.equal(ov().hidden, false, 'the review did not open once the failure modal closed');
    key(w.document.activeElement, 'Escape');
    await send({ type: 'closed', id: 'c8' });
    await send({ type: 'closed', id: 'f1' });
  }));
