// Tests of card.ts: the rows a card writes of the keys a step sets, in
// their order, each value as written, and a masked value as the
// placeholder with what it takes.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { card } = load('common/escape', 'linemap/data', 'linemap/syntax', 'linemap/source', 'linemap/layout', 'linemap/words', 'common/kit', 'linemap/marks', 'linemap/card').linemap;

type StepDef = looprail.linemap.data.StepDef;

const hidden = '‹hidden›';
const step = (extra: Partial<StepDef>): StepDef => ({
  name: 'x',
  kind: 'shell',
  number: 1,
  needs: [],
  gate: false,
  limit_keys: [],
  keys: [],
  reads: [],
  reads_state_file: false,
  outputs: [],
  state_update: [],
  ...extra,
});
const text = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('a step with none of the keys has no remark', () => {
  assert.deepEqual(card.remarks(step({}), hidden), []);
});

test('each key the step sets is one row, in the card order, as written', () => {
  const s = step({
    runs: { file: 'b.toml', path: 'sub/b.toml' },
    brief: { path: 'briefs/x.md', text: '' },
    agent: 'coder',
    keys: [
      { key: 'cwd', role: 'path', text: '{{ inputs.dir }}' },
      { key: 'accept_exit', role: 'toml', text: 'accept_exit = [0, 1]' },
    ],
    for_each: { text: '{{ steps.a.outputs.items }}' },
    on_fail: { step: 'a', max_loops: 2, ahead: false },
    timeout: '10m',
    until: { condition: 'command', text: 'until = { command = "test -f done" }' },
    when: "{{ inputs.go == 'yes' }}",
  });
  const rows = card.remarks(s, hidden);
  assert.deepEqual(
    rows.map((r) => r[0]),
    ['when', 'until', 'timeout', 'accept_exit', 'on_fail', 'for_each', 'cwd', 'agent', 'brief', 'looprail'],
  );
  assert.deepEqual(
    rows.map((r) => text(r[1])),
    ["{{ inputs.go == 'yes' }}", '{ command = "test -f done" }', '"10m"', '[0, 1]', 'a · max_loops 2', '{{ steps.a.outputs.items }}', '{{ inputs.dir }}', 'coder', 'briefs/x.md', 'sub/b.toml'],
  );
});

test('an empty when is still a row', () => {
  assert.deepEqual(card.remarks(step({ when: '' }), hidden).map((r) => r[0]), ['when']);
});

test('a masked value is the placeholder, with what it takes beside it', () => {
  const s = step({
    keys: [{ key: 'cwd', role: 'toml', text: '# ‹hidden›' }],
    reads: [{ scope: 'env', name: 'HOME', in: ['cwd'] }],
    until: { condition: 'api', text: '[step.x.until.api]\nurl = "https://example.test"\nheaders = { Authorization = "‹hidden›" }' },
  });
  const rows = Object.fromEntries(card.remarks(s, hidden));
  assert.match(rows.cwd, /^<span class="t-hid" title="looprail render does not write this value into the page">‹hidden›<\/span> · takes <code>env\.HOME<\/code>$/);
  assert.equal((rows.until.match(/t-hid/g) || []).length, 1);
  assert.ok(text(rows.until).includes('Authorization = "‹hidden›"'));
});

test('a value of the document is written back as TOML', () => {
  assert.equal(card.tomlOf('x "y"'), '"x \\"y\\""');
  assert.equal(card.tomlOf(3), '3');
  assert.equal(card.tomlOf([1, 'a', true]), '[1, "a", true]');
  assert.equal(card.tomlOf({ provider: 'claude', 'a b': 1, n: { m: [] } }), '{ provider = "claude", "a b" = 1, n = { m = [] } }');
  assert.equal(card.tomlOf({}), '{}');
});
