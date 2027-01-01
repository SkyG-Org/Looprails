import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { test } from 'node:test';
import { fixtures, page } from '../../dom.ts';

// registered is set as the last line of this file runs. node --test
// --test-isolation=none, as the component tests run, passes a file that
// throws as it registers its tests and leaves out every test after the
// throw, so this first test fails when the file did not run to its end.
let registered = false;
test('the file registers every test', () => {
  assert.ok(registered, 'the file threw before it registered all its tests');
});

// Each check of rows.ts runs on the page of every fixture of the batch at
// both widths, each page a jsdom of its own, which takes a second or more
// of one CPU: TestRowComponents splits the fixtures into batches, each a
// Node process of its own, which draws its pages one after another.
const html = (fixtures.page as string).replace('<head>', () => '<head><script>' + (fixtures.checks as string) + '</script>');
const definitions = fixtures.definitions as Record<string, unknown>;
const widths = fixtures.widths as string[];
const ids = fixtures.ids as string[];
// report is the file each width's test adds a line to, of the fixtures it
// drew and those of them that dived into a looprail step, for
// TestRowComponents to check that some fixture of any batch dived.
const report = typeof fixtures.report === 'string' ? fixtures.report : '';
if (!report) throw new Error('no report file');

// Drawn is what the checks wrote on a page: the error of each row check by
// its id, whether a check dived, or the error the page threw.
interface Drawn {
  rows?: Record<string, string> | null;
  dived?: boolean;
  error: string;
}

// drawn is what the checks wrote on the page of definition d at width, or
// the error the page threw.
async function drawn(d: unknown, width: number): Promise<Drawn> {
  const out: Drawn = { rows: null, dived: false, error: '' };
  try {
    await page(
      html,
      async ({ document, tick }) => {
        const result = document.body.dataset;
        // Every check of rows.ts runs, each of its waits on the fake clock,
        // so the run takes as long as its waits add up to: a minute of fake
        // time at most.
        for (let i = 0; i < 1200 && !result.rows; i++) await tick(50);
        out.rows = result.rows ? (JSON.parse(result.rows) as Record<string, string>) : null;
        out.dived = !!result.dived;
      },
      width,
      d,
    );
  } catch (e) {
    out.error = String(e instanceof Error && e.stack ? e.stack : e);
  }
  return out;
}

for (const size of widths) {
  test('visual rows at ' + size, async (t) => {
    const dived: string[] = [];
    const names = Object.keys(definitions);
    for (const name of names) {
      await t.test(name, async () => {
        const got = await drawn(definitions[name], Number(size.split(',')[0]));
        if (got.error) throw new Error(got.error);
        assert.ok(got.rows, 'no row results');
        assert.deepEqual(Object.keys(got.rows).sort(), ids.slice().sort());
        for (const [id, error] of Object.entries(got.rows)) assert.equal(error, '', id + ': ' + error);
        if (got.dived) dived.push(name);
      });
    }
    fs.appendFileSync(report, JSON.stringify({ size, names, dived }) + '\n');
  });
}

registered = true;
