// The Spec page's search, site/ts/guide/guide.ts, from typed entries with
// no page: the words a query asks for, how well an entry matches them, the
// order and the cap of the results, and the line under a result.
// guide.test.ts holds the search box on the built page, on its real
// entries: what it lists, marks, picks and goes to.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from './scripts.ts';

const { guide } = load('guide/guide').site;

// Typed is an entry as the search reads it, with no node.
type Typed = Pick<looprail.site.guide.Entry, 'kind' | 'title' | 'where' | 'text' | 'rank' | 'lt' | 'lx'>;

// entry is an entry of kind, at rank 0 for a card, 1 for a section, 2 for
// a row, with its title and text in lower case beside them.
function entry(kind: string, title: string, where: string, text: string, rank: number): Typed {
  return { kind, title, where, text, rank, lt: title.toLowerCase(), lx: text.toLowerCase() };
}

const index: Typed[] = [
  entry('Section', 'validate', 'Commands', 'Checks a looprail file and prints what is wrong.', 1),
  entry('Command', 'validate', 'Commands', 'Checks a looprail file.', 0),
  // Validating holds no validate: it finds nothing for it.
  entry('Section', 'Validating a file', 'Guides', 'Run it before you commit.', 1),
  entry('Row', 'pre-validate', 'Hooks', 'Runs before a step.', 2),
  entry('Row', 'prevalidate', 'Hooks', 'A hook run first.', 2),
  entry('Section', 'Steps', 'Format', 'A step may validate its inputs.', 1),
  entry('Section', 'Limits', 'Format', 'How many run at once.', 1),
];

test('a query asks for its words, in lower case, and a blank one for none', () => {
  assert.deepEqual([...guide.words('  Validate   A File ')], ['validate', 'a', 'file'], 'a query asks for other words');
  assert.deepEqual([...guide.words(' \t ')], [], 'a blank query asks for words');
});

test('an entry scores most for its whole title, then a word it starts, then a part of its title, then its text, and nothing when a word is missing', () => {
  const card = index[1];
  assert.equal(guide.score(card, ['validate']), 100, 'the whole title does not score most');
  assert.equal(guide.score(index[3], ['validate']), 60 - 16, 'a word the title starts after a dash scores otherwise');
  assert.equal(guide.score(index[4], ['validate']), 40 - 16, 'a part of the title scores otherwise');
  assert.equal(guide.score(index[5], ['validate']), 10 - 8, 'a word in the text alone scores otherwise');
  assert.equal(guide.score(index[6], ['validate']), 0, 'an entry that holds no word scores');
  assert.equal(guide.score(card, ['validate', 'nowhere']), 0, 'an entry that misses one word of two scores');
  assert.equal(guide.score(card, ['validate', 'file']), 110, 'a second word adds nothing to the score');
});

test('the results are the entries that match, a card before its section, best first, at most 40', () => {
  assert.deepEqual(
    Array.from(guide.rank(index, ['validate']), (e) => e.kind + ' ' + e.title),
    ['Command validate', 'Section validate', 'Row pre-validate', 'Row prevalidate', 'Section Steps'],
    'the results for validate are not in their order',
  );
  assert.equal(guide.rank(index, ['zqxjvw']).length, 0, 'a word no entry holds finds something');
  const many = Array.from({ length: 50 }, (_, i) => entry('Row', 'step ' + i, 'Format', '', 2));
  assert.equal(guide.rank(many, ['step']).length, 40, 'the results are not cut at 40');
});

test('the line under a result starts a little before its first word, and says where it is when its text holds none', () => {
  const long = entry('Section', 'Limits', 'Format', 'x'.repeat(100) + ' how many validate at once ' + 'y'.repeat(200), 1);
  const line = guide.snippet(long, ['validate']);
  assert.ok(line.startsWith('…'), 'a line cut at its start has no ellipsis');
  assert.equal(line.length, 141, 'the line is not the ellipsis and 140 characters');
  assert.ok(line.includes('how many validate'), 'the line leaves out the word');
  assert.equal(guide.snippet(index[1], ['validate']), 'Commands', 'a text without the word gives not where the entry is');
  assert.equal(guide.snippet(index[5], ['validate']), 'A step may validate its inputs.', 'a short text is not given whole');
});
