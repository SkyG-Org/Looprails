// Tests of source.ts: the view of a stop's lines holds as many lines as
// its span, numbered from its start, each as the file writes it.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { source } = require('../load.js').load('common/escape', 'linemap/data', 'linemap/syntax', 'linemap/source').linemap;

const text = (html) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const f = { path: 'dir/a.toml', format: 'toml', source: '[metadata]\nname = "a"\n\n[step.x]\nkind = "shell"\nrun = ["echo <1>"]\n' };

test('a span is its lines, numbered, under a caption', () => {
  const html = source.block(f, [{ start: 4, end: 6 }], 'The step');
  assert.equal(text(/<figcaption>([\s\S]*?)<\/figcaption>/.exec(html)[1]), 'dir/a.toml · lines 4 to 6');
  assert.equal(/<pre class="gut"[^>]*>([\s\S]*?)<\/pre>/.exec(html)[1], '4\n5\n6');
  assert.equal(text(/<pre class="code"[^>]*>([\s\S]*?)<\/pre>/.exec(html)[1]), '[step.x]\nkind = "shell"\nrun = ["echo <1>"]');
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
