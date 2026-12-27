// Tests of json.ts: the markup of each case of json.cases.json, which Go's
// TestJSONFollowsTheSharedCases in render holds render/json.go to too, and
// the helpers a line uses.
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { test } from 'node:test';
import { load } from '../load.ts';

const J = load('common/escape', 'common/dom', 'common/kit', 'common/values', 'common/json').json;

type JSONCase = {
  name: string;
  value: unknown;
  opts?: looprail.json.Opts;
  component?: looprail.json.ValueOpts;
  html: string;
};

const cases = JSON.parse(fs.readFileSync(new URL('./json.cases.json', import.meta.url), 'utf8')) as JSONCase[];

test('each shared case draws its markup', () => {
  for (const c of cases) assert.equal(c.component ? J.value(c.value, c.component) : J.html(c.value, c.opts), c.html, c.name);
});

test('nothing draws nothing', () => {
  assert.equal(J.html(undefined), '');
});

test('a value fits inline up to WIDE characters of compact JSON', () => {
  const fits = (n: number): boolean => J.html({ k: 'x'.repeat(n - 8) }).startsWith('<span class="jt jt-line"');
  assert.equal(fits(J.WIDE), true);
  assert.equal(fits(J.WIDE + 1), false);
});

test('folds start open to OPEN levels, and open says how many', () => {
  const deep = { a: { b: { c: { d: 'y'.repeat(90) } } } };
  const open = (o?: looprail.json.Opts): number => (J.html(deep, o).match(/<details class="jt-n"[^>]*\bopen>/g) || []).length;
  assert.equal(open(), J.OPEN);
  assert.equal(open({ open: 0 }), 0);
  assert.equal(open({ open: 9 }), 4);
});

test('compact writes JSON on one line with its keys sorted', () => {
  assert.equal(J.compact({ b: [1, undefined], a: 'x', c: undefined }), '{"a":"x","b":[1,null]}');
  assert.equal(J.compact(undefined), 'null');
});

test('parse reads JSON, and gives back what is not JSON', () => {
  assert.deepEqual(J.parse('{"a":[1]}'), { a: [1] });
  assert.equal(J.parse('not json'), 'not json');
});

test('hide masks the value of each secret key, at any depth', () => {
  assert.deepEqual(J.hide({ user: 'me', db: { password: 'p', rows: [{ api_key: { x: 1 } }] } }), { user: 'me', db: { password: '••••', rows: [{ api_key: '••••' }] } });
  assert.equal(J.hide({ a: 1 }, 'GITHUB_TOKEN'), '••••');
  assert.deepEqual(J.hide([1, 'x'], 'files'), [1, 'x']);
});

test('a secret never shows in the clear outside its Reveal', () => {
  const h = J.html({ db: { password: 'hunter2' }, filler: 'z'.repeat(90) });
  const shown = h.replace(/ data-v="[^"]*"/, '').replace(/<\/summary>.*?<\/details>/s, '</summary></details>');
  assert.equal(shown.includes('hunter2'), false);
});

test('Copy copies each secret masked until a reader reveals it', () => {
  assert.deepEqual(J.copied('t', { user: 'me', db: { password: 'p', rows: [{ api_key: { x: 1 } }] } }), { user: 'me', db: { password: '••••', rows: [{ api_key: '••••' }] } });
  assert.deepEqual(J.copied('t', [1, { a: 'b' }]), [1, { a: 'b' }]);
});

test('copiedAs masks a secret-named value whole, and its nested secrets', () => {
  assert.equal(J.copiedAs('t', 'hunter2', 'api_token'), '••••');
  assert.equal(J.copiedAs('t', { a: 1 }, 'GITHUB_TOKEN'), '••••');
  assert.deepEqual(J.copiedAs('t', { db: { password: 'p' } }, 'config'), { db: { password: '••••' } });
  assert.deepEqual(J.copiedAs('t', { db: { password: 'p' } }), { db: { password: '••••' } });
});

test('text is a string as it is, anything else as compact JSON, its keys sorted', () => {
  assert.equal(J.text('a <b>'), 'a <b>');
  assert.equal(J.text(3), '3');
  assert.equal(J.text(true), 'true');
  assert.equal(J.text({ b: 1, a: [1, '<'] }), '{"a":[1,"<"],"b":1}');
  assert.equal(J.text(null), 'null');
});

test('clip cuts at a word when it can, with an ellipsis', () => {
  assert.equal(J.clip('short', 24), 'short');
  assert.equal(J.clip('the quick brown fox jumps over the lazy dog', 24), 'the quick brown fox…');
  assert.equal(J.clip('abcdefghijklmnopqrstuvwxyz0123', 24), 'abcdefghijklmnopqrstuvw…');
});

test('words says a list by its size and nothing as empty', () => {
  assert.equal(J.words([]), 'empty list');
  assert.equal(J.words([1]), '1 item');
  assert.equal(J.words([1, 2]), '2 items');
  assert.equal(J.words(''), 'empty');
  assert.equal(J.words(null), 'empty');
  assert.equal(J.words('', { type: 'array' }), 'empty list');
  assert.equal(J.words(7), '7');
});

test('summary is a list by its count and its first items, cut to a line', () => {
  assert.equal(J.summary(['a', 'b', 'c'], 40), '3 items: a, b, c');
  assert.equal(J.summary(['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'], 30), '6 items: alpha, beta, gamma, …');
  assert.equal(J.summary([{ n: 1 }], 40), '1 item: {"n":1}');
  assert.equal(J.summary([], 40), 'empty list');
  assert.equal(J.summary('the quick brown fox jumps over the lazy dog', 24), 'the quick brown fox…');
});

test('a value is long when its line does not hold it whole, or it is a secret', () => {
  const long = (v: unknown, name?: string): boolean => J.long(J.lineOf(v, name), v, name);
  const word = 'word '.repeat(8) + 'x'.repeat(60);
  assert.equal(long([word, 'b']), true);
  assert.equal(long(['b', word]), true);
  assert.equal(long(['a', 'b']), false);
  assert.equal(long([]), false);
  assert.equal(long(['x…']), false);
  assert.equal(long('', 'api_token'), false);
  assert.equal(long('p', 'api_token'), true);
  assert.equal(J.lineOf('p', 'api_token'), '••••');
  assert.equal(long({ password: 'p' }), true);
});

test('the viewer gets a string cut to TEXT, and a value over MOST bounded, one level open', () => {
  const v = (h: string): unknown => {
    const m = h.match(/data-v="([^"]*)"/);
    assert.ok(m);
    return J.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
  };
  const text = 'word '.repeat(1000);
  const parsedText = v(J.value(text));
  assert.equal(typeof parsedText, 'string');
  assert.equal(Array.from(parsedText as string).length <= J.TEXT, true);
  const big = Array.from({ length: 3000 }, (_, i) => ({ n: i, s: 'y'.repeat(30) }));
  const h = J.value(big);
  assert.equal(h.includes('data-open="1"'), true);
  assert.equal(J.compact(v(h)).length <= J.MOST, true);
  assert.equal(J.value([1, 2]).includes('data-open'), false);
});

test('a Trail input follows the 80-character rule: its line inline when it fits, else a chip', () => {
  const given = 'what code was given';
  assert.equal(J.value({ each: 'tls' }, { label: given }), '<span class="jv jv-line">{&quot;each&quot;:&quot;tls&quot;}</span>');
  const fits = { s: 'x'.repeat(J.LINE - 8) };
  assert.equal(JSON.stringify(fits).length, J.LINE);
  assert.equal(J.value(fits, { label: given }).startsWith('<span class="jv jv-line">'), true);
  const over = { s: 'x'.repeat(J.LINE - 7) };
  assert.equal(JSON.stringify(over).length, J.LINE + 1);
  assert.equal(J.value(over, { label: given }).startsWith('<button type="button" class="jv jv-chip"'), true);
});

test('valueEl and view construct identical DOM via looprail.dom for every shared case', () => {
  const modules = process.env.LOOPRAIL_PAGE_MODULES;
  if (!modules) throw new Error('LOOPRAIL_PAGE_MODULES is required to run json DOM tests');
  const require = createRequire(import.meta.url);
  const { JSDOM } = require(path.join(modules, 'jsdom')) as {
    JSDOM: new (html: string) => {
      window: {
        document: Document;
        Node: typeof Node;
        Element: typeof Element;
        HTMLElement: typeof HTMLElement;
        HTMLInputElement: typeof HTMLInputElement;
        HTMLButtonElement: typeof HTMLButtonElement;
        HTMLSelectElement: typeof HTMLSelectElement;
        HTMLTextAreaElement: typeof HTMLTextAreaElement;
        HTMLDetailsElement: typeof HTMLDetailsElement;
        HTMLOptionElement: typeof HTMLOptionElement;
      };
    };
  };
  const w = new JSDOM('<!doctype html><html><body></body></html>').window;
  Object.assign(globalThis, {
    document: w.document,
    Node: w.Node,
    Element: w.Element,
    HTMLElement: w.HTMLElement,
    HTMLInputElement: w.HTMLInputElement,
    HTMLButtonElement: w.HTMLButtonElement,
    HTMLSelectElement: w.HTMLSelectElement,
    HTMLTextAreaElement: w.HTMLTextAreaElement,
    HTMLDetailsElement: w.HTMLDetailsElement,
    HTMLOptionElement: w.HTMLOptionElement,
  });
  for (const c of cases) {
    const el = c.component ? J.valueEl(c.value, c.component) : J.view(c.value, c.opts);
    const expected = new JSDOM('<!doctype html><html><body>' + c.html + '</body></html>').window.document.body.firstElementChild;
    assert.ok(expected, c.name);
    assert.equal(el.isEqualNode(expected), true, c.name + '\nactual:   ' + el.outerHTML + '\nexpected: ' + expected.outerHTML);
  }
});
