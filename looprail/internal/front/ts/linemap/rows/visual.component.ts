import * as assert from 'node:assert/strict';
import { availableParallelism } from 'node:os';
import { test } from 'node:test';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { fixtures, page } from '../../dom.ts';

// Each check of rows.ts runs on the page of every fixture at both widths,
// each page a jsdom of its own, which takes a second or more of one CPU:
// the pages are drawn in a few worker threads, each of which answers what
// the checks wrote, and the test reads the answers in order.
const html = (fixtures.page as string).replace('<head>', () => '<head><script>' + (fixtures.checks as string) + '</script>');
const definitions = fixtures.definitions as Record<string, unknown>;
const widths = fixtures.widths as string[];
const ids = fixtures.ids as string[];

// Drawn is what the checks wrote on a page: the error of each row check by
// its id, whether a check dived, or the error the page threw.
interface Drawn {
  rows?: Record<string, string> | null;
  dived?: boolean;
  error: string;
}

// A page is the name of a definition and the size it is drawn at.
type Page = [name: string, size: string];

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

if (!isMainThread) {
  for (const [name, size] of (workerData as { pages: Page[] }).pages) {
    parentPort?.postMessage({ name, size, ...(await drawn(definitions[name], Number(size.split(',')[0]))) });
  }
} else {
  const pages = widths.flatMap((size) => Object.keys(definitions).map((name): Page => [name, size]));
  // answers holds, for each page, the promise of what its worker found;
  // a worker that fails or ends early answers its error for every page
  // it has not drawn.
  const answers = new Map(
    pages.map(([name, size]) => {
      let resolve: (d: Drawn) => void = () => {};
      const p = new Promise<Drawn>((r) => {
        resolve = r;
      });
      return [size + ' ' + name, { p, resolve }];
    }),
  );
  const answer = (name: string, size: string) => {
    const a = answers.get(size + ' ' + name);
    if (!a) throw new Error('no page ' + name + ' at ' + size);
    return a;
  };
  const rawCap = Number(process.env.LOOPRAIL_NODE_WORKERS || process.env.GOMAXPROCS || 0);
  const cpuCap = Number.isFinite(rawCap) && rawCap > 0 ? Math.floor(rawCap) : availableParallelism();
  const threads = Math.max(1, Math.min(4, cpuCap, availableParallelism()));
  for (let i = 0; i < threads; i++) {
    const mine = pages.filter((_, j) => j % threads === i);
    const execArgv = process.execArgv.filter((a) => !a.startsWith('--test') && !a.startsWith('--max-old-space-size'));
    const w = new Worker(new URL(import.meta.url), {
      workerData: { pages: mine },
      execArgv,
      resourceLimits: { maxOldGenerationSizeMb: 256 },
    });
    const fail = (why: string): void => {
      for (const [name, size] of mine) answer(name, size).resolve({ error: why });
    };
    w.on('message', (m: Drawn & { name: string; size: string }) => answer(m.name, m.size).resolve(m));
    w.on('error', (e: unknown) => fail('the worker failed: ' + String(e instanceof Error && e.stack ? e.stack : e)));
    w.on('exit', (code: number) => fail('the worker ended with ' + code + ' before it drew the page'));
  }
  for (const size of widths) {
    test('visual rows at ' + size, async (t) => {
      let dives = 0;
      for (const name of Object.keys(definitions)) {
        await t.test(name, async () => {
          const got = await answer(name, size).p;
          if (got.error) throw new Error(got.error);
          assert.ok(got.rows, 'no row results');
          assert.deepEqual(Object.keys(got.rows).sort(), ids.slice().sort());
          for (const [id, error] of Object.entries(got.rows)) assert.equal(error, '', id + ': ' + error);
          if (got.dived) dives++;
        });
      }
      assert.ok(dives > 0, 'no nested dive');
    });
  }
}
