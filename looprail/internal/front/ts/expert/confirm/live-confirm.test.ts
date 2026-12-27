// Tests of live-confirm.ts that need no page: what is wrong with a limit's
// text. The cases are front/confirm/testdata/limits.json, which the
// confirmation's Draft.Check runs too, so the page and the terminal say the
// same of the same text.
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { test } from 'node:test';
import { load } from '../../load.ts';

const C = load('common/escape', 'common/kit', 'expert/requests/live-answer', 'expert/confirm/live-confirm').confirm;

type LimitCase = {
  text: string;
  capped: boolean;
  error: string;
};

const cases = JSON.parse(fs.readFileSync(new URL('../../../confirm/testdata/limits.json', import.meta.url), 'utf8')) as LimitCase[];

test("a limit's text is checked by the confirmation's cases", () => {
  assert.ok(cases.length > 0);
  for (const c of cases) {
    assert.equal(C.limitProblem(c.text, c.capped), c.error, JSON.stringify(c));
  }
});
