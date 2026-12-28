// The component tests of a typed question, live-ask.ts and live-grid.ts,
// which TestLiveComponents in render runs in jsdom on the live page of
// ship.toml: a question of each kind a step's agent asks, and a human
// step's, each opening by itself in the request modal with the keys on its
// first control, answered in its kind's shape. A refusal shows in the modal
// and again after a close and a reopen, with what was picked or typed; the
// prompt's HTML adds no element; the files the question shows, a file sent
// with the answer and the operator's proposal; a form's fields and its
// lists as grids, with their keys, their problems flagged in place and the
// JSON editor; and Let the agent decide. A human step's question offers no
// files and no decline. The value viewer that opens over the modal is a
// native dialog, which testdata/checks/ask.ts checks in Chromium.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Ship, ship } from '../../dom.ts';

function need<T extends Element = HTMLElement>(root: ParentNode | null, selector: string): T {
  assert.ok(root, 'nothing to find ' + selector + ' in');
  const e = root.querySelector<T>(selector);
  assert.ok(e, 'no ' + selector);
  return e;
}

function all<T extends Element = HTMLElement>(root: ParentNode | null, selector: string): T[] {
  return root ? [...root.querySelectorAll<T>(selector)] : [];
}

function words(e: Element | null | undefined): string {
  return e ? (e.textContent ?? '').trim() : '';
}

interface Page extends Ship {
  ov(): HTMLElement;
  sheet(): HTMLElement;
  body(): HTMLElement;
  foot(): HTMLElement;
  msg(): string;
  acts(): string[];
  row(id: string): HTMLElement | null;
  named(root: ParentNode | null, label: string): HTMLButtonElement;
  key(target: EventTarget | null, k: string, mods?: KeyboardEventInit): void;
  type(input: HTMLInputElement | HTMLTextAreaElement, text: string): void;
  check(box: HTMLInputElement): void;
  ask(id: string, extra: object): Promise<void>;
  closed(id: string): Promise<void>;
  posted(want: object): Promise<void>;
  answered(want: object, status?: number, body?: unknown): Promise<void>;
}

function page(run: (p: Page) => Promise<void>): Promise<void> {
  return ship(async (s) => {
    const { w, send, posts, answer, tick } = s;
    const ov = () => need(w.document, '.lrc-ov');
    const foot = () => need(w.document, '.lrc-foot');
    const p: Page = {
      ...s,
      ov,
      sheet: () => need(w.document, '.lrc-sheet'),
      body: () => need(w.document, '.lrc-main'),
      foot,
      msg: () => words(need(foot(), '.lrq-msg')),
      acts: () => all(foot(), '.lrq-acts button').map(words),
      row: (id) => need(w.document, '#requests').querySelector<HTMLElement>('.lrq-qrow[data-lrq-req="' + id + '"]'),
      named: (root, label) => {
        const b = all<HTMLButtonElement>(root ?? w.document, 'button').find((x) => words(x) === label);
        assert.ok(b, 'no button ' + label);
        return b;
      },
      key: (target, k, mods = {}) => {
        assert.ok(target, 'no target for ' + k);
        target.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods }));
      },
      type: (input, text) => {
        input.value = text;
        input.dispatchEvent(new w.Event('input', { bubbles: true }));
      },
      check: (box) => {
        box.checked = true;
        box.dispatchEvent(new w.Event('change', { bubbles: true }));
      },
      ask: (id, extra) => send({ type: 'request', request: { id, kind: 'question', step: 'review', path: 'review', source: 'agent', ask: 'The legacy ask of ' + id, ...extra } }),
      closed: async (id) => {
        await send({ type: 'closed', id });
        assert.equal(p.row(id), null, id + ' left its row');
        assert.ok(ov().hidden, id + ' left its modal');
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
    await send({
      type: 'snapshot',
      run: { state: 'running', loop: 'ship' },
      steps: [
        { name: 'code', path: 'code', kind: 'agent', status: 'passed' },
        { name: 'review', path: 'review', kind: 'agent', status: 'running', started: '2026-11-12T01:00:00Z' },
        { name: 'approve', path: 'approve', kind: 'human', status: 'running', started: '2026-11-12T01:00:00Z' },
      ],
      requests: [],
      limits: {},
    });
    await run(p);
  });
}

const MARKDOWN =
  '**Found** two bugs.\n\n| file | bug |\n|---|---|\n| a.go | nil |\n\n- one\n  - nested\n\nfirst\nsecond ~~old~~\n\n```\nx := 1\n```\n\n' +
  '<b>raw</b> ![chart](http://example.invalid/c.png) [bad](javascript:alert(1)) [doc](https://example.com/doc)';
function markdownShows(box: Element | null, what: string): void {
  assert.ok(box, what + ' is not there');
  for (const sel of ['strong', 'table th', 'td', 'ul ul li', 'br', 's', 'pre code']) assert.ok(box.querySelector(sel), what + ' lacks ' + sel);
  assert.equal(box.querySelector('b, img, script'), null, what + ' holds raw HTML');
  assert.ok((box.textContent ?? '').includes('<b>raw</b> chart [bad](javascript:alert(1))'), what + ' says ' + box.textContent);
  assert.ok(box.closest('.md'), what + ' is not in the Markdown box');
  const links = all<HTMLAnchorElement>(box, 'a');
  assert.equal(links.length, 1);
  assert.equal(links[0].getAttribute('href'), 'https://example.com/doc');
  assert.equal(links[0].target, '_blank');
  assert.equal(links[0].rel, 'noopener noreferrer');
}

test("a yes-or-no question lands the keys on its default, or on the close button, and its prompt and proposal are Markdown", () =>
  page(async ({ w, $, ov, sheet, body, foot, acts, row, named, key, ask, closed, answered }) => {
    await ask('a1', { question_kind: 'confirm', prompt: 'Ship **it**?', choices: ['yes', 'no'], default: true });
    assert.equal(ov().hidden, false);
    assert.ok(need(w.document, '.lrq-ov').hidden, 'the failure modal opened');
    assert.equal(words($('#lrc-title')), 'review asks');
    assert.equal(words($('#lrc-sub')), 'Its agent asks, and the run waits for your answer.');
    assert.equal(sheet().getAttribute('aria-labelledby'), 'lrc-title');
    assert.equal(words(need(row('a1'), '.lrq-rowask')), 'Ship **it**?');
    assert.equal(w.document.querySelector('#requests :is(form, textarea, input, .lrq-acts)'), null);
    assert.equal(words(need(body(), '.lra-prompt strong')), 'it');
    assert.ok(!words(sheet()).includes('The legacy ask'));
    assert.deepEqual(acts(), ['Yes', 'No', 'Let the agent decide']);
    assert.ok(named(foot(), 'Yes').classList.contains('primary'));
    assert.ok(!named(foot(), 'No').classList.contains('primary'));
    assert.equal(w.document.activeElement, named(foot(), 'Yes'));
    named(foot(), 'No').click();
    await answered({ id: 'a1', values: false });
    assert.ok(ov().hidden);
    assert.equal(words($('.lm-toast')), 'Sent: No.');
    await closed('a1');

    await ask('am', { question_kind: 'text', prompt: MARKDOWN, proposal: { value: 'staging', text: MARKDOWN, evidence: MARKDOWN } });
    markdownShows(need(body(), '.lra-prompt'), 'the prompt');
    markdownShows(need(body(), '.lra-pnote'), "the proposal's note");
    markdownShows(need(body(), '.lra-pwhy'), "the proposal's why");
    await closed('am');

    // With no default, focus lands on the close button.
    await ask('a0', { question_kind: 'confirm', prompt: 'Merge it?' });
    assert.equal(ov().hidden, false);
    assert.equal(w.document.activeElement, need(sheet(), '.lrc-x'));
    key(w.document.activeElement, 'Escape');
    assert.ok(ov().hidden);
    await closed('a0');
  }));

test('a choice keeps its pick and its refusal across a close, and the proposal that comes later answers it with one click', () =>
  page(async ({ w, posts, ov, body, foot, msg, acts, row, named, key, check, ask, closed, answered }) => {
    const options = [{ id: 'pg', label: 'Postgres', description: 'The one we run.' }, { id: 'lite', label: 'SQLite' }];
    await ask('a2', { question_kind: 'choice', prompt: 'Which database?', options, choices: ['pg', 'lite'], default: 'pg' });
    const radios = () => all<HTMLInputElement>(body(), 'input[type="radio"]');
    assert.equal(radios().length, 2);
    assert.ok(radios()[0].checked && !radios()[1].checked);
    assert.deepEqual(
      all(body(), '.lra-opt').map((o) => o.textContent),
      ['PostgresThe one we run.', 'SQLite'],
    );
    assert.equal(w.document.activeElement, radios()[0]);
    assert.deepEqual(acts(), ['Send the answer', 'Let the agent decide']);
    check(radios()[1]);
    named(foot(), 'Send the answer').click();
    await answered({ id: 'a2', values: 'lite' }, 409, { error: 'the agent moved on' });
    assert.equal(msg(), 'the agent moved on');
    assert.equal(ov().hidden, false);
    assert.equal(named(foot(), 'Send the answer').disabled, false);
    key(w.document.activeElement, 'Escape');
    assert.ok(ov().hidden && row('a2'));
    row('a2')?.click();
    assert.ok(radios()[1].checked);
    assert.equal(msg(), 'the agent moved on');
    const n = posts.length;
    await ask('a2', { question_kind: 'choice', prompt: 'Which database?', options, choices: ['pg', 'lite'], default: 'pg', proposal: { value: 'pg', evidence: 'go.mod names pgx.' } });
    const prop = need(body(), '.lra-proposal');
    assert.equal(words(need(prop, '.lra-pvalue')), 'Postgres');
    assert.ok(words(prop).includes('go.mod names pgx.'));
    assert.ok(radios()[1].checked, 'the proposal changed the pick');
    assert.equal(posts.length, n, 'the proposal sent something');
    named(prop, 'Use this answer').click();
    await answered({ id: 'a2', values: 'pg' });
    await closed('a2');

    await ask('a3', { question_kind: 'multi_choice', prompt: 'Which checks?', options: [{ id: 'lint' }, { id: 'unit' }, { id: 'race', description: 'Slow.' }], default: ['lint'] });
    const boxes = all<HTMLInputElement>(body(), 'input[type="checkbox"]');
    assert.equal(boxes.length, 3);
    assert.ok(boxes[0].checked && !boxes[2].checked);
    assert.equal(w.document.activeElement, boxes[0]);
    check(boxes[2]);
    named(foot(), 'Send the answer').click();
    await answered({ id: 'a3', values: ['lint', 'race'] });
    await closed('a3');
  }));

test("a form draws a control per field, flags a required one left out, and keeps the server's error and what was typed", () =>
  page(async ({ w, posts, tick, body, foot, row, named, key, type, ask, closed, answered }) => {
    await ask('a4', {
      question_kind: 'form',
      prompt: 'Fill in the release.',
      form: [
        { name: 'name', type: 'string', title: 'Name', required: true },
        { name: 'count', type: 'integer', description: 'How many.' },
        { name: 'env', type: 'string', enum: ['dev', 'prod'], default: 'dev' },
        { name: 'ok', type: 'boolean' },
        { name: 'tags', type: 'array', enum: ['x', 'y'] },
      ],
    });
    const fields = () => all(body(), '.lrq-field');
    const control = <T extends HTMLElement = HTMLInputElement>(i: number) => need<T>(fields()[i], '.lrq-input, .lrg');
    const err = (i: number) => words(need(fields()[i], '.lrq-ferr'));
    assert.deepEqual(
      fields().map((_, i) => control(i).tagName),
      ['INPUT', 'INPUT', 'SELECT', 'SELECT', 'DIV'],
    );
    assert.ok(fields()[0].querySelector('.lrq-req'));
    assert.equal(control(1).inputMode, 'numeric');
    assert.equal(control(2).value, 'dev');
    assert.equal(w.document.activeElement, control(0));
    const n = posts.length;
    type(control(1), '3');
    named(foot(), 'Send the answer').click();
    await tick(1);
    assert.equal(posts.length, n, 'a form missing a required field posted');
    assert.equal(err(0), 'is required');
    assert.equal(control(0).getAttribute('aria-invalid'), 'true');
    assert.equal(w.document.activeElement, control(0));
    type(control(0), 'v2');
    const ok = control<HTMLSelectElement>(3);
    ok.value = 'true';
    ok.dispatchEvent(new w.Event('change', { bubbles: true }));
    type(need(fields()[4], '.lrg-in'), 'x');
    control(0).focus();
    key(control(0), 'Enter');
    await answered({ id: 'a4', values: { name: 'v2', count: '3', env: 'dev', ok: true, tags: ['x'] } }, 422, { errors: [{ field: 'count', msg: '3 is too many' }] });
    assert.equal(err(1), '3 is too many');
    assert.equal(err(0), '');
    assert.equal(control(0).value, 'v2');
    key(w.document.activeElement, 'Escape');
    row('a4')?.click();
    assert.equal(control(0).value, 'v2');
    assert.equal(control(1).value, '3');
    assert.equal(control<HTMLSelectElement>(3).value, 'true');
    assert.equal(need<HTMLInputElement>(fields()[4], '.lrg-in').value, 'x');
    assert.equal(err(1), '3 is too many');
    key(w.document.activeElement, 'Escape');
    await closed('a4');
  }));

test("a form's lists are grids: their keys, a pasted block, Choice cells, Add from list, the JSON editor and the server's problem in place", () =>
  page(async ({ w, posts, tick, ov, body, foot, row, named, key, type, check, ask, closed, answered }) => {
    await ask('a8', {
      question_kind: 'form',
      prompt: 'List the hosts.',
      form: [
        { name: 'ports', type: 'array', items: { type: 'integer' }, unique_items: true, min_items: 1 },
        { name: 'envs', type: 'array', enum: ['dev', 'prod'], items: { type: 'string', enum: ['dev', 'prod'] }, unique_items: true },
        {
          name: 'hosts',
          type: 'array',
          items: {
            type: 'object',
            columns: [
              { name: 'name', type: 'string', title: 'Host', required: true },
              { name: 'port', type: 'integer' },
              { name: 'tls', type: 'boolean' },
              { name: 'env', type: 'string', enum: ['dev', 'prod'] },
            ],
          },
        },
      ],
    });
    const grid = (name: string) => need(body(), '.lrq-field[data-field="' + name + '"] .lrg');
    const cells = (name: string) => all<HTMLInputElement>(grid(name), '.lrg-in');
    const cell = (name: string, r: number, c: number) => need<HTMLInputElement>(grid(name), '.lrg-in[data-r="' + r + '"][data-c="' + c + '"]');
    const problems = (name: string) => all(grid(name), '.lrg-problems li').map(words);
    const json = (name: string) => words(need(grid(name), '.lrg-outcode'));
    const heads = (name: string) => all(grid(name), 'thead th').map((th) => th.textContent).join('|');
    const shown = () => !ov().hidden;
    assert.equal(w.document.activeElement, cell('ports', 0, 0));
    assert.equal(heads('ports'), '#|Whole number|Remove');
    assert.equal(heads('envs'), '#|Choice|Remove');
    assert.equal(heads('hosts'), '#|HostTextrequired|portWhole number|tlsYes/No|envChoice|Remove');
    assert.equal(cell('ports', 0, 0).inputMode, 'numeric');
    assert.ok(named(grid('envs'), '+ Add from list'));
    assert.equal(
      all(grid('hosts'), 'button').find((b) => words(b) === '+ Add from list'),
      undefined,
    );
    type(cell('ports', 0, 0), '80');
    key(cell('ports', 0, 0), 'Enter');
    assert.equal(cells('ports').length, 2);
    assert.equal(w.document.activeElement, cell('ports', 1, 0));
    assert.ok(shown(), 'Enter on the last row sent the answer');
    type(cell('ports', 1, 0), '80');
    assert.equal(cell('ports', 1, 0).getAttribute('aria-invalid'), 'true');
    assert.deepEqual(problems('ports'), ['Item 2: repeats item 1: the items must be unique']);
    type(cell('ports', 1, 0), 'http');
    assert.equal(cell('ports', 1, 0).title, '"http" is not a number');
    assert.equal(cell('ports', 0, 0).hasAttribute('aria-invalid'), false);
    let n = posts.length;
    named(foot(), 'Send the answer').click();
    await tick(1);
    assert.equal(posts.length, n, 'a grid with a problem sent');
    assert.equal(words(need(grid('ports').parentElement, '.lrq-ferr')), 'has a problem to fix, listed under it');
    type(cell('ports', 1, 0), '443');
    assert.deepEqual(problems('ports'), []);
    assert.equal(json('ports'), '[80,443]');
    cell('ports', 1, 0).focus();
    key(cell('ports', 1, 0), 'ArrowUp');
    assert.equal(w.document.activeElement, cell('ports', 0, 0));
    assert.equal(cell('ports', 0, 0).selectionStart, 0);
    assert.equal(cell('ports', 0, 0).selectionEnd, 2);
    key(cell('ports', 0, 0), 'Delete');
    assert.deepEqual(
      cells('ports').map((i) => i.value),
      ['443'],
    );
    assert.equal(w.document.activeElement, cell('ports', 0, 0));
    key(cell('ports', 0, 0), 'Enter');
    const paste = new w.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { getData: (kind: string) => (kind === 'text/plain' ? '8080\n9090\n' : '') } });
    cell('ports', 1, 0).dispatchEvent(paste);
    assert.equal(json('ports'), '[443,8080,9090]');

    // A Choice cell: a value outside the enum is flagged, its list filters,
    // Enter picks, Esc closes the list and not the modal.
    const pop = (name: string) => need(grid(name), '.lrg-pop');
    type(cell('envs', 0, 0), 'qa');
    assert.deepEqual(problems('envs'), ['Item 1: "qa" is not one of "dev", "prod"']);
    assert.ok(pop('envs').hidden);
    type(cell('envs', 0, 0), 'p');
    assert.equal(pop('envs').hidden, false);
    assert.deepEqual(
      all(pop('envs'), '.lrg-opt').map(words),
      ['prod'],
    );
    assert.equal(cell('envs', 0, 0).getAttribute('aria-expanded'), 'true');
    key(cell('envs', 0, 0), 'Escape');
    assert.ok(pop('envs').hidden);
    assert.ok(shown(), 'Esc in the list closed the modal');
    type(cell('envs', 0, 0), 'p');
    key(cell('envs', 0, 0), 'Enter');
    assert.equal(cell('envs', 0, 0).value, 'prod');
    assert.ok(pop('envs').hidden);
    assert.deepEqual(problems('envs'), []);
    assert.ok(shown());
    named(grid('envs'), '+ Add from list').click();
    const picks = all<HTMLInputElement>(grid('envs'), '.lrg-picker input');
    assert.equal(picks.length, 2);
    assert.ok(picks[1].disabled && !picks[0].disabled);
    assert.equal(w.document.activeElement, picks[0]);
    check(picks[0]);
    named(grid('envs'), 'Add the ticked').click();
    assert.equal(json('envs'), '["prod","dev"]');
    assert.ok(need(grid('envs'), '.lrg-picker').hidden);

    // An object item: a cell per property, Right at the end of a cell moves
    // on, and a required property left blank is flagged.
    type(cell('hosts', 0, 1), '22');
    assert.deepEqual(problems('hosts'), ['Item 1, Host: needs Host']);
    type(cell('hosts', 0, 0), 'db');
    cell('hosts', 0, 0).setSelectionRange(2, 2);
    key(cell('hosts', 0, 0), 'ArrowRight');
    assert.equal(w.document.activeElement, cell('hosts', 0, 1));
    type(cell('hosts', 0, 2), 'yes');
    assert.equal(json('hosts'), '[{"name":"db","port":22,"tls":true}]');
    cell('hosts', 0, 3).focus();
    key(cell('hosts', 0, 3), 'Delete');
    assert.equal(json('hosts'), '[{"name":"db","port":22,"tls":true}]', 'Delete in an empty cell removed its item');
    assert.equal(w.document.activeElement, cell('hosts', 0, 3));

    // Edit as JSON: the editor's badge names the error's line and column,
    // and Format indents a valid list; the grid takes back a list it can
    // show.
    named(grid('hosts'), 'Edit as JSON').click();
    const area = () => grid('hosts').querySelector<HTMLTextAreaElement>('.lje-area');
    const badge = () => words(need(grid('hosts'), '.lje-badge'));
    const editing = area();
    assert.ok(editing);
    assert.equal(w.document.activeElement, editing);
    assert.equal(JSON.parse(editing.value)[0].name, 'db');
    assert.equal(badge(), 'Valid JSON');
    assert.equal(all(grid('hosts'), '.lje-ln').length, 7);
    type(editing, '[{"name": "db",\n  "port": 22,]');
    assert.equal(badge(), 'Invalid JSON: line 2, column 14: Expected a property name in double quotes, not "]"');
    assert.equal(words(need(grid('hosts'), '.lje-ln.is-bad')), '2');
    assert.ok(named(grid('hosts'), 'Format').disabled);
    assert.ok(problems('hosts')[0].startsWith('The list is not valid JSON: line 2, column 14'));
    type(editing, '[{"name":"db","more":{"x":1}}]');
    assert.deepEqual(problems('hosts'), ['Item 1: has "more", which is not one of its properties']);
    named(grid('hosts'), 'Edit as a grid').click();
    assert.ok(area());
    assert.equal(words(need(grid('hosts'), '.lrg-note')), 'The grid cannot show this JSON: keep editing it as JSON.');
    type(editing, '[{"name":"db","port":22,"tls":true,"env":"dev"}]');
    named(grid('hosts'), 'Format').click();
    assert.equal(editing.value, '[\n  {\n    "name": "db",\n    "port": 22,\n    "tls": true,\n    "env": "dev"\n  }\n]');
    assert.equal(words(need(grid('hosts'), '.lje-hl .lje-key')), '"name"');
    assert.equal(words(need(grid('hosts'), '.lje-hl .lje-lit')), 'true');
    n = posts.length;
    named(foot(), 'Send the answer').click();
    await answered(
      { id: 'a8', values: { ports: [443, 8080, 9090], envs: ['prod', 'dev'], hosts: [{ name: 'db', port: 22, tls: true, env: 'dev' }] } },
      422,
      { errors: [{ field: 'ports', msg: '[1]: 8080 is taken' }] },
    );
    assert.equal(posts.length, n + 1);
    assert.equal(cell('ports', 1, 0).getAttribute('aria-invalid'), 'true');
    assert.equal(cell('ports', 1, 0).title, '8080 is taken');
    assert.deepEqual(problems('ports'), ['Item 2: 8080 is taken']);
    named(grid('hosts'), 'Edit as a grid').click();
    assert.equal(area(), null);
    assert.equal(cell('hosts', 0, 3).value, 'dev');
    assert.equal(cells('hosts').length, 4);
    key(w.document.activeElement, 'Escape');
    row('a8')?.click();
    assert.deepEqual(
      cells('ports').map((i) => i.value),
      ['443', '8080', '9090'],
    );
    assert.equal(cell('hosts', 0, 0).value, 'db');
    assert.equal(cell('ports', 1, 0).getAttribute('aria-invalid'), 'true');
    key(w.document.activeElement, 'Escape');
    await closed('a8');
  }));

test('a list of free keys: Add column, its type, Choice values, a JSON cell in the editor, typed other keys and the bounds of an item', () =>
  page(async ({ w, posts, tick, ov, body, foot, row, named, key, type, ask, closed, answered }) => {
    await ask('a9', {
      question_kind: 'form',
      prompt: 'Tag the hosts.',
      form: [
        { name: 'tags', type: 'array', items: { type: 'object', extra: { type: '' } } },
        { name: 'limits', type: 'array', items: { type: 'object', columns: [{ name: 'name', type: 'string', required: true }], extra: { type: 'integer', minimum: 0 } } },
        { name: 'codes', type: 'array', items: { type: 'string', max_length: 3, pattern: '^[a-z]+$' } },
      ],
    });
    const grid = (name: string) => need(body(), '.lrq-field[data-field="' + name + '"] .lrg');
    const cells = (name: string) => all<HTMLInputElement>(grid(name), '.lrg-in');
    const cell = (name: string, r: number, c: number) => need<HTMLInputElement>(grid(name), '.lrg-in[data-r="' + r + '"][data-c="' + c + '"]');
    const problems = (name: string) => all(grid(name), '.lrg-problems li').map(words);
    const json = (name: string) => words(need(grid(name), '.lrg-outcode'));
    const heads = (name: string) => all(grid(name), 'thead th').map((th) => th.textContent).join('|');
    const keyOf = (name: string, c: number) => need<HTMLInputElement>(grid(name), '.lrg-key[data-c="' + c + '"]');
    const typeOf = (name: string, c: number) => grid(name).querySelector<HTMLSelectElement>('.lrg-type[data-c="' + c + '"]');
    const pick = (name: string, c: number, v: string) => {
      const sel = typeOf(name, c);
      assert.ok(sel);
      sel.value = v;
      sel.dispatchEvent(new w.Event('change', { bubbles: true }));
    };
    assert.ok(keyOf('tags', 0));
    assert.equal(typeOf('tags', 0)?.value, 'auto');
    assert.ok(named(grid('tags'), '+ Add column') && named(grid('limits'), '+ Add column'));
    assert.equal(typeOf('limits', 0), null);
    assert.equal(
      all(grid('codes'), 'button').find((b) => words(b) === '+ Add column'),
      undefined,
    );
    type(keyOf('tags', 0), 'env');
    type(cell('tags', 0, 0), '3');
    assert.equal(json('tags'), '[{"env":3}]');
    pick('tags', 0, 'string');
    assert.equal(json('tags'), '[{"env":"3"}]');
    assert.equal(w.document.activeElement, typeOf('tags', 0));
    type(cell('tags', 0, 0), 'dev');
    key(cell('tags', 0, 0), 'Enter');
    type(cell('tags', 1, 0), 'prod');
    pick('tags', 0, 'choice');
    const vals = () => need<HTMLInputElement>(grid('tags'), '.lrg-vals');
    assert.equal(vals().value, 'dev, prod');
    assert.equal(cell('tags', 0, 0).getAttribute('role'), 'combobox');
    type(vals(), 'dev');
    assert.equal(cell('tags', 1, 0).getAttribute('aria-invalid'), 'true');
    assert.deepEqual(problems('tags'), ['Item 2, env: "prod" is not one of "dev"']);
    type(vals(), 'dev, prod');
    named(grid('tags'), '+ Add column').click();
    assert.equal(w.document.activeElement, keyOf('tags', 1));
    assert.equal(cells('tags').length, 4);
    assert.equal(typeOf('tags', 1)?.value, 'auto');
    type(cell('tags', 0, 1), '1');
    assert.deepEqual(problems('tags'), ['Column 2: needs a key']);
    assert.equal(keyOf('tags', 1).getAttribute('aria-invalid'), 'true');
    type(keyOf('tags', 1), 'env');
    assert.deepEqual(problems('tags'), ['Column 2 (env): repeats the key "env" of column 1']);
    type(keyOf('tags', 1), 'deep');
    pick('tags', 1, 'json');
    assert.ok(grid('tags').querySelector('.lrg-jsonbtn'));
    assert.equal(cell('tags', 0, 1).value, '1');
    cell('tags', 0, 1).focus();
    key(cell('tags', 0, 1), 'ArrowDown', { altKey: true });
    const celled = () => grid('tags').querySelector<HTMLElement>('.lrg-celled');
    const cellArea = () => need<HTMLTextAreaElement>(celled(), '.lje-area');
    assert.ok(celled());
    assert.equal(w.document.activeElement, cellArea());
    assert.equal(cellArea().value, '1');
    type(cellArea(), '{"x": [1,');
    assert.ok(words(need(celled(), '.lje-badge')).startsWith('Invalid JSON: line 1, column 10'));
    assert.ok(named(celled(), 'Done').disabled);
    type(cellArea(), '{"x": [1, 2]}');
    let n = posts.length;
    key(cellArea(), 'Enter', { ctrlKey: true });
    await tick(1);
    assert.equal(celled(), null);
    assert.equal(cell('tags', 0, 1).value, '{"x":[1,2]}');
    assert.equal(w.document.activeElement, cell('tags', 0, 1));
    assert.equal(posts.length, n, 'Ctrl+Enter in the cell sent the answer');
    assert.equal(ov().hidden, false);
    assert.equal(json('tags'), '[{"env":"dev","deep":{"x":[1,2]}},{"env":"prod"}]');
    type(cell('limits', 0, 0), 'a');
    named(grid('limits'), '+ Add column').click();
    type(keyOf('limits', 1), 'cpu');
    type(cell('limits', 0, 1), '-1');
    assert.equal(heads('limits'), '#|nameTextrequired|Whole number×|Remove');
    assert.equal(cell('limits', 0, 1).title, '-1 is below minimum 0');
    type(cell('limits', 0, 1), '2');
    type(cell('codes', 0, 0), 'ABCD');
    assert.equal(cell('codes', 0, 0).title, '"ABCD" is 4 characters, above maxLength 3');
    type(cell('codes', 0, 0), 'AB');
    assert.equal(cell('codes', 0, 0).title, '"AB" does not match pattern "^[a-z]+$"');
    n = posts.length;
    named(foot(), 'Send the answer').click();
    await tick(1);
    assert.equal(posts.length, n, 'a broken bound sent the answer');
    type(cell('codes', 0, 0), 'ab');
    named(foot(), 'Send the answer').click();
    await answered(
      { id: 'a9', values: { tags: [{ env: 'dev', deep: { x: [1, 2] } }, { env: 'prod' }], limits: [{ name: 'a', cpu: 2 }], codes: ['ab'] } },
      422,
      { errors: [{ field: 'limits', msg: '[0].cpu: 2 is over the quota' }] },
    );
    assert.equal(cell('limits', 0, 1).getAttribute('aria-invalid'), 'true');
    assert.deepEqual(problems('limits'), ['Item 1, cpu: 2 is over the quota']);
    key(w.document.activeElement, 'Escape');
    row('a9')?.click();
    assert.equal(keyOf('limits', 1).value, 'cpu');
    assert.equal(typeOf('tags', 0)?.value, 'choice');
    assert.equal(vals().value, 'dev, prod');
    assert.equal(typeOf('tags', 1)?.value, 'json');
    assert.equal(cell('tags', 0, 1).value, '{"x":[1,2]}');
    key(w.document.activeElement, 'Escape');
    await closed('a9');
  }));

test("a form's proposal shows its value with its secret field masked", () =>
  page(async ({ body, ask, closed }) => {
    await ask('a7', { question_kind: 'form', prompt: 'Configure it.', form: [{ name: 'name', type: 'string' }], proposal: { value: { db: { host: 'db.internal', ports: [5432, 5433] }, api_key: 'sk-1' } } });
    const prop = need(body(), '.lra-proposal');
    assert.ok(need(prop, '.lra-pvalue .jv-chip'));
    assert.ok(!words(prop).includes('[object Object]'));
    assert.ok(words(prop).includes('"host"'));
    assert.ok(!words(prop).includes('sk-1'), 'the secret field shows');
    await closed('a7');
  }));

test("a text question shows the prompt's HTML as text, its files, sends a file with the answer and the proposal's text", () =>
  page(async ({ w, tick, body, named, ask, closed, answered }) => {
    Reflect.set(w, 'pwned', 0);
    await ask('a5', {
      question_kind: 'text',
      prompt:
        'Look <script>window.pwned = 1</script> <img src=http://example.invalid/x.png onerror="window.pwned = 2">\n\n![a chart](http://example.invalid/c.png) and [the doc](https://example.com/doc)',
      attachments: [
        { name: 'plan.md', label: 'The plan', size: 2048, type: 'text/markdown' },
        { name: 'shot.png', type: 'image/png', image: true },
      ],
      proposal: { text: 'Use the staging bucket.', evidence: 'The config names staging.' },
    });
    const prompt = need(body(), '.lra-prompt');
    assert.equal(prompt.querySelector('script, img'), null);
    assert.ok(words(prompt).includes('<script>window.pwned = 1</script>'));
    assert.ok(words(prompt).includes('a chart and the doc'));
    const doc = all<HTMLAnchorElement>(prompt, 'a').find((a) => words(a) === 'the doc');
    assert.equal(doc?.getAttribute('href'), 'https://example.com/doc');
    assert.ok(all<HTMLAnchorElement>(prompt, 'a').every((a) => a.target === '_blank' && a.rel === 'noopener noreferrer'));
    assert.ok(prompt.classList.contains('md'));
    assert.ok(body().querySelector('.lra-pwhy.md'));
    assert.equal(Reflect.get(w, 'pwned'), 0, 'the prompt ran a script');
    const files = need(body(), '.lra-files');
    assert.equal(files.getAttribute('aria-label'), 'Files the agent shows');
    const links = all<HTMLAnchorElement>(body(), '.lra-flink');
    assert.deepEqual(
      links.map((a) => a.getAttribute('href')),
      ['content?of=attachment&id=a5&index=0', 'content?of=attachment&id=a5&index=1'],
    );
    assert.equal(words(links[0]), 'The plan');
    assert.ok(links[0].hasAttribute('download'));
    const previews = all<HTMLImageElement>(body(), 'img');
    assert.equal(previews.length, 1);
    assert.equal(previews[0].getAttribute('src'), 'content?of=attachment&id=a5&index=1');
    assert.ok(words(need(body(), '.lra-fabout')).includes('2 KB'));
    assert.equal(w.document.activeElement, need(body(), 'textarea'));
    assert.equal(words(need(body(), '.lra-pvalue')), 'Use the staging bucket.');
    assert.ok(words(need(body(), '.lra-proposal')).includes('The config names staging.'));

    // A file picked goes as itself, before the answer, and shows as sent.
    const sent: { url: string; kind: string; name: string }[] = [];
    const base = w.fetch;
    Object.defineProperty(w, 'fetch', {
      configurable: true,
      value: (url: string, init: RequestInit) => {
        if (!url.startsWith('upload?')) return base(url, init);
        const headers = new w.Headers(init.headers);
        const file = init.body;
        sent.push({ url, kind: headers.get('Content-Type') ?? '', name: file instanceof w.File ? file.name : '' });
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, files: ['logo.png'] }) });
      },
    });
    const pick = need<HTMLInputElement>(body(), 'input[type="file"]');
    Object.defineProperty(pick, 'files', { configurable: true, value: [new w.File(['PNG'], 'logo.png', { type: 'image/png' })] });
    pick.dispatchEvent(new w.Event('change', { bubbles: true }));
    await tick(40);
    Object.defineProperty(w, 'fetch', { configurable: true, value: base });
    assert.deepEqual(sent, [{ url: 'upload?id=a5&name=logo.png', kind: 'application/octet-stream', name: 'logo.png' }]);
    assert.deepEqual(
      all(body(), '.lra-sent li').map(words),
      ['logo.png'],
    );
    named(body(), 'Use this answer').click();
    await answered({ id: 'a5', values: 'Use the staging bucket.' });
    await closed('a5');
  }));

test('an empty text answer sends nothing, what was typed stays, only Ctrl+Enter sends, and Let the agent decide declines', () =>
  page(async ({ w, $, posts, tick, ov, body, foot, msg, row, named, key, type, ask, closed, answered }) => {
    await ask('a6', { question_kind: 'text', prompt: 'Anything else?' });
    let n = posts.length;
    named(foot(), 'Send the answer').click();
    await tick(1);
    assert.equal(posts.length, n);
    assert.equal(msg(), 'Write an answer first, or let the agent decide.');
    type(need(body(), 'textarea'), 'No, ship it.');
    key(w.document.activeElement, 'Escape');
    row('a6')?.click();
    assert.equal(need<HTMLTextAreaElement>(body(), 'textarea').value, 'No, ship it.');
    assert.equal(w.document.activeElement, need(body(), 'textarea'));
    n = posts.length;
    key(need(body(), 'textarea'), 'Enter');
    await tick(1);
    assert.equal(posts.length, n, 'a plain Enter in the text box sent the answer');
    assert.equal(ov().hidden, false);
    key(need(body(), 'textarea'), 'Enter', { ctrlKey: true });
    await answered({ id: 'a6', values: 'No, ship it.' }, 409, { error: 'the run is not waiting for that' });
    assert.equal(msg(), 'the run is not waiting for that');
    named(foot(), 'Let the agent decide').click();
    await answered({ id: 'a6', action: 'decline' });
    assert.ok(ov().hidden);
    assert.equal(words($('.lm-toast')), 'Sent: Let the agent decide.');
    await closed('a6');
    assert.ok(need(w.document, '#requests').hidden);
    assert.ok(need(w.document, '.lrq-ov').hidden);
  }));

test("a human step's typed question is worded for the step, groups its options and starts on those selected, with no files or decline", () =>
  page(async ({ w, $, posts, tick, ov, sheet, body, foot, msg, acts, named, type, closed, answered, send }) => {
    const human = (id: string, extra: object) => send({ type: 'request', request: { id, kind: 'question', step: 'approve', path: 'approve', ask: 'The legacy ask of ' + id, ...extra } });
    const alone = (what: string) => {
      assert.deepEqual(acts(), ['Send the answer'], what + ' offers more than its answer');
      assert.equal(sheet().querySelector('input[type="file"]'), null, what + ' takes files');
      assert.ok(!words(sheet()).includes('Add files') && !words(sheet()).includes('agent'), what + ' names the agent: ' + words(sheet()));
    };
    await human('h1', {
      question_kind: 'multi_choice',
      prompt: 'Which tickets **ship**?',
      default: ['b', 'd'],
      options: [{ id: 'a', group: 'Now' }, { id: 'b', label: 'Bee', group: 'Later', selected: true }, { id: 'c', description: 'No group.' }, { id: 'd', group: 'Now', selected: true }],
      attachments: [{ name: 'tickets.md', label: 'The tickets', type: 'text/markdown' }],
    });
    assert.equal(ov().hidden, false);
    assert.equal(words($('#lrc-title')), 'approve asks');
    assert.equal(words(need(sheet(), '.lrc-sub')), 'The step asks, and the run waits for your answer.');
    assert.equal(words(need(body(), '.lra-prompt strong')), 'ship');
    assert.ok(!words(sheet()).includes('The legacy ask'));
    assert.deepEqual(
      all(body(), '.lra-glabel').map(words),
      ['Now', 'Later'],
    );
    const boxes = () => all<HTMLInputElement>(body(), 'input[type="checkbox"]');
    assert.deepEqual(
      boxes().map((b) => b.value + (b.checked ? '+' : '')),
      ['c', 'a', 'd+', 'b+'],
    );
    assert.deepEqual(
      all(body(), '.lra-group').map((g) => all<HTMLInputElement>(g, 'input').map((b) => b.value).join(' ')),
      ['a d', 'b'],
    );
    assert.equal(w.document.activeElement, boxes()[0]);
    const files = need(body(), '.lra-files');
    assert.equal(files.getAttribute('aria-label'), 'Files the question shows');
    assert.equal(need(files, '.lra-flink').getAttribute('href'), 'content?of=attachment&id=h1&index=0');
    alone('a multi_choice');
    named(foot(), 'Send the answer').click();
    await answered({ id: 'h1', values: ['d', 'b'] });
    await closed('h1');

    await human('h2', { question_kind: 'choice', prompt: 'Which branch?', options: [{ id: 'main' }, { id: 'next', selected: true }], choices: ['main', 'next'] });
    const radios = all<HTMLInputElement>(body(), 'input[type="radio"]');
    assert.equal(radios.length, 2);
    assert.ok(!radios[0].checked && radios[1].checked);
    assert.equal(body().querySelector('.lra-glabel'), null);
    alone('a choice');
    named(foot(), 'Send the answer').click();
    await answered({ id: 'h2', values: 'next' });
    await closed('h2');

    await human('h3', { question_kind: 'text', prompt: 'Why?' });
    alone('a text question');
    const n = posts.length;
    named(foot(), 'Send the answer').click();
    await tick(1);
    assert.equal(posts.length, n);
    assert.equal(msg(), 'Write an answer first.');
    type(need(body(), 'textarea'), 'It is ready.');
    named(foot(), 'Send the answer').click();
    await answered({ id: 'h3', values: 'It is ready.' });
    await closed('h3');
    assert.ok(need(w.document, '#requests').hidden);
  }));
