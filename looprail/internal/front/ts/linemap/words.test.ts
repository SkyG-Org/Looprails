// Tests of words.ts: schemaWords writes a schema as written in a few
// words.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../load.ts';

const { words } = load('linemap/data', 'linemap/layout', 'linemap/words').linemap;

test('a schema in words', () => {
  const cases: [unknown, string][] = [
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
  ];
  for (const [schema, want] of cases) assert.equal(words.schemaWords(schema), want, JSON.stringify(schema));
});
