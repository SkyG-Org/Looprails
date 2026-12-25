// Tests of words.ts: schemaWords writes a schema as written in a few
// words.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { words } = require('../load.js').load('linemap/data', 'linemap/layout', 'linemap/words').linemap;

test('a schema in words', () => {
  for (const [schema, want] of [
    [{ type: 'string', minLength: 1 }, 'string minLength 1'],
    [{ type: 'integer', minimum: 1 }, 'integer ≥ 1'],
    [{ type: 'number', minimum: 0, maximum: 1 }, 'number ≥ 0, ≤ 1'],
    [{ enum: ['a', 'b', 'c'] }, 'a | b | c'],
    [{ enum: [1, null] }, '1 | null'],
    [{ const: 'x' }, 'x'],
    [
      { type: 'array', minItems: 1, maxItems: 8, items: { type: 'object', properties: { issue: { type: 'integer' }, title: { type: 'string' } } } },
      'array (at least 1, at most 8) of { issue: integer, title: string }',
    ],
    [{ type: 'array' }, 'array'],
    [{ type: 'object' }, 'object'],
    [{ properties: { a: {} } }, '{ a: any }'],
    [{ type: 'string', pattern: '^x' }, 'string pattern'],
    [{ type: ['string', 'null'] }, 'string | null'],
    [{}, 'any'],
    [true, 'any'],
    [false, ''],
    [null, ''],
    ['string', ''],
  ])
    assert.equal(words.schemaWords(schema), want, JSON.stringify(schema));
});
