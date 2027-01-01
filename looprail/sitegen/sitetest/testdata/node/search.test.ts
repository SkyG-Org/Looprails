// The Spec page's search, site/ts/guide/guide.ts, from typed entries with
// no page: the words a query asks for, how well an entry matches them, the
// order and the cap of the results, and the line under a result. What it
// finds in a page, entries, is read from a small document drawn from a
// typed fixture: which section each card, heading and row is under, and
// what text each holds.
// guide.test.ts holds the search box on the built page, on its real
// entries: what it lists, marks, picks and goes to.
import * as assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { test } from 'node:test';
import { load, loadIn } from './scripts.ts';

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

// The content a Spec page draws, as a typed fixture: its sections, each
// with its words, its cards, its table of named rows and its headings.
interface Card {
  kind: string;
  name: string;
  body: string;
  row?: string;
}
interface Heading {
  id: string;
  text: string;
  body: string;
}
interface Section {
  id: string;
  title: string;
  intro: string;
  cards: Card[];
  rows: { name: string; says: string }[];
  headings: Heading[];
}

const content: Section[] = [
  {
    id: 'commands',
    title: 'Commands',
    intro: 'What looprail runs.',
    cards: [{ kind: 'Command', name: 'validate', body: 'Checks a looprail file.', row: 'strict' }],
    rows: [{ name: 'run', says: 'Runs a looprail.' }],
    headings: [{ id: 'exit-codes', text: 'Exit codes', body: 'Zero when it passes.' }],
  },
  { id: 'format', title: 'Format', intro: 'The file.', cards: [], rows: [{ name: 'steps', says: 'What runs.' }], headings: [] },
];

// drawn is the page's main as the build draws content: a card holds its
// own table, which is its own, and the section ends with its pager.
function drawn(sections: Section[]): string {
  return (
    '<main>' +
    sections
      .map(
        (s) =>
          `<section id="${s.id}" data-title="${s.title}"><h2>${s.title}</h2><p>${s.intro}</p>` +
          s.cards
            .map(
              (c) =>
                `<div data-kind="${c.kind}" data-name="${c.name}"><h4 id="${s.id}-${c.name}">${c.name}</h4><div class="body"><p>${c.body}</p>` +
                (c.row ? `<table><tbody><tr><td><code>${c.row}</code></td><td>A flag.</td></tr></tbody></table>` : '') +
                '</div></div>',
            )
            .join('') +
          `<table><tbody>${s.rows.map((r) => `<tr><td><code>${r.name}</code></td><td>${r.says}</td></tr>`).join('')}</tbody></table>` +
          s.headings.map((h) => `<h3 id="${h.id}">${h.text}<a href="#${h.id}">#</a></h3><p>${h.body}</p>`).join('') +
          '<nav class="pager">Next page</nav></section>',
      )
      .join('') +
    '</main>'
  );
}

test('the search finds each card, section, heading and named row under its section, with its own text', () => {
  const modules = process.env.LOOPRAIL_PAGE_MODULES;
  if (!modules) throw new Error('LOOPRAIL_PAGE_MODULES must name the page tests\' modules');
  const { JSDOM } = createRequire(import.meta.url)(path.join(modules, 'jsdom')) as {
    JSDOM: new (html: string) => { window: Window & typeof globalThis };
  };
  const w = new JSDOM('<!doctype html><body>' + drawn(content) + '</body>').window;
  const { root } = loadIn({ document: w.document, NodeFilter: w.NodeFilter }, 'guide/guide');
  const main = w.document.querySelector('main');
  assert.ok(main, 'the fixture draws no main');
  const found = Array.from(root.site.guide.entries(main), (e) => ({ kind: e.kind, title: e.title, where: e.where, text: e.text, rank: e.rank }));
  assert.deepEqual(
    found.map((e) => e.kind + ' ' + e.title),
    ['Command validate', 'Section Commands', 'Section Exit codes', 'Section Format', 'Row run', 'Row steps'],
    'the search finds other entries, or in another order',
  );
  const by = (title: string) => {
    const e = found.find((x) => x.title === title);
    assert.ok(e, 'the search does not find ' + title);
    return e;
  };
  assert.deepEqual(by('validate'), { kind: 'Command', title: 'validate', where: 'Commands', text: 'Checks a looprail file. strict A flag.', rank: 0 }, 'a card is not under its section, with its body as its text');
  assert.deepEqual(by('Commands'), { kind: 'Section', title: 'Commands', where: '', text: 'What looprail runs. run Runs a looprail.', rank: 1 }, "a section's text is not its words and its table, without its cards, headings and pager");
  assert.deepEqual(by('Exit codes'), { kind: 'Section', title: 'Exit codes', where: 'Commands', text: 'Zero when it passes.', rank: 1 }, 'a heading is not under its section, with its link mark left out');
  assert.deepEqual(by('run'), { kind: 'Row', title: 'run', where: 'Commands', text: 'run Runs a looprail.', rank: 2 }, 'a named row is not under its section');
  assert.deepEqual(by('steps'), { kind: 'Row', title: 'steps', where: 'Format', text: 'steps What runs.', rank: 2 }, 'a named row of another section is not under it');
  assert.equal(found.filter((e) => e.title === 'strict').length, 0, "a card's own row is found again as a row");
  w.close();
});
