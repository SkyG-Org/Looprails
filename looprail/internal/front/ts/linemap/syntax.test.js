// Tests of syntax.ts: each tokenizer gives its text escaped, inside one
// element of class hl.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { syntax } = require('../load.js').load('common/escape', 'linemap/syntax').linemap;

test('each tokenizer escapes its text, and changes nothing else of it', () => {
  for (const name of ['text', 'str', 'path', 'shell', 'toml', 'markdown', 'words']) {
    assert.equal(syntax[name]('a <b> & "{{ c }}"'), '<span class="hl">a &lt;b&gt; &amp; &quot;{{ c }}&quot;</span>', name);
  }
});
