// Tests of syntax.ts: each tokenizer gives its text escaped, inside one
// element of class hl, every character once and in order; each token is
// the span of its class; and a masked value is one span.t-hid.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { syntax } = load('common/escape', 'linemap/syntax').linemap;

// text is the text of HTML as a browser reads it.
const text = (html: string): string =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

// tokens are the [class, text] of each span of html that holds no other
// span.
const tokens = (html: string): [string, string][] => [...html.matchAll(/<span class="t-([\w-]+)"[^>]*>([^<]*)<\/span>/g)].map((m) => [m[1], text(m[2])]);
const has = (html: string, cls: string, t: string): boolean => tokens(html).some(([c, x]) => c === cls && x === t);

const hidden = '‹hidden›';
const tokenizers = ['text', 'str', 'path', 'shell', 'toml', 'json', 'markdown', 'words', 'expr'] as const;

const samples = [
  '',
  'a <b> & "{{ c }}"',
  "grep -n --count \"$HOME/x\" '{{ inputs.a }}' 3 | wc -l && echo ${N} $? >> out.txt",
  'make 2>&1 &> log >&2 <&- & echo',
  '[step.x]\nkind = "shell" # a comment\nrun = ["echo {{ steps.a.outputs.b }}"]\nn = 3\nok = true\n[[step.y.llm]]\nmodel = """long\nlines"""',
  '{ "a": [1, 2.5, -3e2], "b": null, "c": "{{ each.item }}" }',
  '# A heading\n\nSome **bold** and `code` with {{ inputs.x }}.\n- one\n1. two\n```sh\necho hi\n```',
  'array (at least 1, at most 8) of { issue: integer ≥ 1, title: string }',
  "steps.a.outputs.b == 'yes' && !inputs.c",
  'unbalanced {{ and " quote \' and ${ and [ and `',
  'x = "' + hidden + '"\ny = { Authorization = "' + hidden + '" }',
];

test('each tokenizer keeps every character of its text, once and in order', () => {
  for (const mask of ['', hidden]) {
    syntax.hide(mask);
    for (const name of tokenizers) {
      for (const s of samples) {
        const html = syntax[name](s);
        assert.match(html, /^<span class="hl">[\s\S]*<\/span>$/, name);
        assert.equal(text(html), s, name + ' of ' + JSON.stringify(s));
      }
    }
  }
  syntax.hide('');
});

test('each tokenizer escapes its text', () => {
  for (const name of tokenizers) assert.ok(!/<b>|"\{\{/.test(syntax[name]('a <b> & "{{ c }}"').replace(/<\/?span[^>]*>/g, '')), name);
});

test('a shell command: its command words, flags, variables, strings, numbers, operators and placeholders', () => {
  const html = syntax.shell('grep -n --count "$HOME/x" 3 {{ inputs.a }} | wc -l && echo ${N} plain');
  for (const [cls, t] of [
    ['cmd', 'grep'],
    ['flag', '-n'],
    ['flag', '--count'],
    ['var', '$HOME'],
    ['num', '3'],
    ['op', '|'],
    ['cmd', 'wc'],
    ['flag', '-l'],
    ['op', '&&'],
    ['cmd', 'echo'],
    ['var', '${N}'],
    ['brace', '{{'],
    ['scope', 'inputs'],
    ['prop', 'a'],
  ])
    assert.ok(has(html, cls, t), cls + ' ' + t + ' in ' + html);
  assert.match(html, /<span class="t-str">&quot;<span class="t-var">\$HOME<\/span>\/x&quot;<\/span>/);
  assert.match(html, /<span class="t-ph">/);
  assert.ok(!tokens(html).some(([, t]) => t === 'plain'), 'a bare argument is plain');
});

test('a shell redirect is one operator and starts no command', () => {
  const s = 'make test 2>&1 -v && go vet &> out.log -x >&2 <&- 2> err.txt & echo done';
  const html = syntax.shell(s);
  assert.equal(text(html), s);
  for (const [cls, t] of [
    ['op', '2>&1'],
    ['op', '&>'],
    ['op', '>&2'],
    ['op', '<&-'],
    ['op', '2>'],
    ['op', '&'],
    ['flag', '-v'],
    ['flag', '-x'],
    ['cmd', 'make'],
    ['cmd', 'go'],
    ['cmd', 'echo'],
  ])
    assert.ok(has(html, cls, t), cls + ' ' + t + ' in ' + html);
  assert.deepEqual(
    tokens(html)
      .filter(([c]) => c === 'cmd')
      .map(([, t]) => t),
    ['make', 'go', 'echo'],
  );
});

test('TOML: table headers, keys, strings, numbers, constants, comments and punctuation', () => {
  const html = syntax.toml('[step.x]\nkind = "shell" # why\nn = 3\nok = true\na.b = [1, 2]');
  assert.match(html, /^<span class="hl"><span class="t-tbl"><span class="t-pun">\[<\/span><span class="t-key">step<\/span><span class="t-pun">\.<\/span><span class="t-key">x<\/span><span class="t-pun">\]<\/span><\/span>/);
  for (const [cls, t] of [
    ['key', 'kind'],
    ['op', '='],
    ['str', '"shell"'],
    ['com', '# why'],
    ['key', 'n'],
    ['num', '3'],
    ['lit', 'true'],
    ['key', 'a'],
    ['key', 'b'],
    ['num', '1'],
    ['pun', ','],
  ])
    assert.ok(has(html, cls, t), cls + ' ' + t + ' in ' + html);
});

test('a template string: each placeholder with its braces, its scope, its step and its property', () => {
  const html = syntax.text('Fix {{ steps.list.outputs.issues }} now');
  assert.ok(has(html, 'scope', 'steps') && has(html, 'ref', 'list') && has(html, 'prop', 'issues'), html);
  assert.equal((html.match(/class="t-brace"/g) || []).length, 2);
  assert.ok(html.includes('>Fix <span class="t-ph">'), 'the prose stays plain');
});

test('JSON: keys, strings, numbers, constants and punctuation', () => {
  const html = syntax.json('{ "a": 1, "b": "x", "c": null }');
  for (const [cls, t] of [
    ['key', '"a"'],
    ['num', '1'],
    ['str', '"x"'],
    ['lit', 'null'],
    ['pun', '{'],
    ['pun', ':'],
  ])
    assert.ok(has(html, cls, t), cls + ' ' + t + ' in ' + html);
});

test('Markdown: a heading, a fenced line, a code span, bold and a list mark', () => {
  const html = syntax.markdown('# Title\n- one **two** `three`\n```\nx\n```');
  assert.match(html, /<span class="t-mdh">/);
  assert.ok(has(html, 'com', '```'));
  assert.ok(has(html, 'mdb', '**two**'));
  assert.ok(has(html, 'op', '- '));
  assert.match(html, /<span class="t-mdc">`three`<\/span>/);
});

test('a schema in words: names as keys, type words, bounds as numbers', () => {
  const html = syntax.words('array (at least 1) of { issue: integer ≥ 2, title: string }');
  for (const [cls, t] of [
    ['type', 'array'],
    ['num', '1'],
    ['key', 'issue'],
    ['type', 'integer'],
    ['num', '2'],
    ['key', 'title'],
    ['type', 'string'],
  ])
    assert.ok(has(html, cls, t), cls + ' ' + t + ' in ' + html);
});

test('a path: its folders apart from its file name', () => {
  assert.equal(syntax.path('briefs/fix.md'), '<span class="hl"><span class="t-path"><span class="t-dir">briefs/</span><span class="t-file">fix.md</span></span></span>');
});

test('a masked value is one span.t-hid, which no tokenizer looks into', () => {
  syntax.hide(hidden);
  try {
    for (const name of tokenizers) {
      const html = syntax[name]('a = "' + hidden + '" {{ ' + hidden + ' }}');
      assert.equal((html.match(/<span class="t-hid" title="looprail render does not write this value into the page">‹hidden›<\/span>/g) || []).length, 2, name + ': ' + html);
    }
    assert.match(syntax.toml('x = "' + hidden + '"'), /<span class="t-str">&quot;<span class="t-hid"[^>]*>‹hidden›<\/span>&quot;<\/span>/);
  } finally {
    syntax.hide('');
  }
  assert.ok(!syntax.toml('x = "' + hidden + '"').includes('t-hid'), 'with no mask set, the text is a string like any other');
});
