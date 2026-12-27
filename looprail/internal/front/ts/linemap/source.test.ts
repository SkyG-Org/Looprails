// Tests of source.ts: the view of a stop's lines holds as many lines as
// its span, numbered from its start, each as the file writes it.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { source } = load('common/escape', 'linemap/data', 'linemap/syntax', 'linemap/source').linemap;

const text = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const f: looprail.linemap.data.FileDef = {
  path: 'dir/a.toml',
  name: 'a',
  spec_version: '1.3.0',
  format: 'toml',
  source: '[metadata]\nname = "a"\n\n[step.x]\nkind = "shell"\nrun = ["echo <1>"]\n',
  steps: [],
};

test('a span is its lines, numbered, under a caption', () => {
  const html = source.block(f, [{ start: 4, end: 6 }], 'The step');
  const cap = /<figcaption>([\s\S]*?)<\/figcaption>/.exec(html);
  const gut = /<pre class="gut"[^>]*>([\s\S]*?)<\/pre>/.exec(html);
  const code = /<pre class="code"[^>]*>([\s\S]*?)<\/pre>/.exec(html);
  assert.ok(cap && gut && code);
  assert.equal(text(cap[1]), 'dir/a.toml · lines 4 to 6');
  assert.equal(gut[1], '4\n5\n6');
  assert.equal(text(code[1]), '[step.x]\nkind = "shell"\nrun = ["echo <1>"]');
});

test('spans are shown in file order, and none says so', () => {
  const html = source.block(f, [{ start: 4, end: 4 }, undefined, { start: 1, end: 2 }], 'The step');
  assert.deepEqual([...html.matchAll(/· lines (\d+) to/g)].map((m) => m[1]), ['1', '4']);
  assert.equal(source.block(f, [undefined], 'The step'), '<p class="empty">The step has no table of its own in the file.</p>');
});

test('the view is named for the format of the file', () => {
  assert.equal(source.label(f), 'TOML');
  assert.equal(source.label({ ...f, format: 'json' }), 'JSON');
});
