import * as assert from 'node:assert/strict';
import { availableParallelism } from 'node:os';
import { test } from 'node:test';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fixtures, page } from '../../dom.js';

// Each check of rows.ts runs on the page of every fixture at both widths,
// each page a jsdom of its own, which takes a second or more of one CPU:
// the pages are drawn in a few worker threads, each of which answers what
// the checks wrote, and the test reads the answers in order.
const html = fixtures.page.replace('<head>', () => '<head><script>' + fixtures.checks + '</script>');

// drawn is what the checks wrote on the page of definition d at width, or
// the error the page threw.
async function drawn(d, width) {
  const out = { rows: null, dived: false, error: '' };
  try {
    await page(html, async ({ document, tick }) => {
      const result = document.body.dataset;
      // Every check of rows.ts runs, each of its waits on the fake clock,
      // so the run takes as long as its waits add up to: a minute of fake
      // time at most.
      for (let i = 0; i < 1200 && !result.rows; i++) await tick(50);
      out.rows = result.rows ? JSON.parse(result.rows) : null;
      out.dived = !!result.dived;
    }, width, d);
  } catch (e) {
    out.error = String(e && e.stack ? e.stack : e);
  }
  return out;
}

if (!isMainThread) {
  for (const [name, size] of workerData.pages) {
    parentPort.postMessage({ name, size, ...(await drawn(fixtures.definitions[name], Number(size.split(',')[0]))) });
  }
} else {
  const pages = fixtures.widths.flatMap((size) => Object.keys(fixtures.definitions).map((name) => [name, size]));
  // answers holds, for each page, the promise of what its worker found;
  // a worker that fails or ends early answers its error for every page
  // it has not drawn.
  const answers = new Map(pages.map(([name, size]) => {
    let resolve;
    const p = new Promise((r) => (resolve = r));
    return [size + ' ' + name, { p, resolve }];
  }));
  const threads = Math.max(1, Math.min(4, availableParallelism()));
  for (let i = 0; i < threads; i++) {
    const mine = pages.filter((_, j) => j % threads === i);
    const execArgv = process.execArgv.filter((a) => !a.startsWith('--test'));
    const w = new Worker(new URL(import.meta.url), { workerData: { pages: mine }, execArgv });
    const fail = (why) => {
      for (const [name, size] of mine) answers.get(size + ' ' + name).resolve({ error: why });
    };
    w.on('message', (m) => answers.get(m.size + ' ' + m.name).resolve(m));
    w.on('error', (e) => fail('the worker failed: ' + (e && e.stack ? e.stack : e)));
    w.on('exit', (code) => fail('the worker ended with ' + code + ' before it drew the page'));
  }
  for (const size of fixtures.widths) {
    test('visual rows at ' + size, async (t) => {
      let dives = 0;
      for (const name of Object.keys(fixtures.definitions)) {
        await t.test(name, async () => {
          const got = await answers.get(size + ' ' + name).p;
          if (got.error) throw new Error(got.error);
          assert.ok(got.rows, 'no row results');
          assert.deepEqual(Object.keys(got.rows).sort(), fixtures.ids.slice().sort());
          for (const [id, error] of Object.entries(got.rows)) assert.equal(error, '', id + ': ' + error);
          if (got.dived) dives++;
        });
      }
      assert.ok(dives > 0, 'no nested dive');
    });
  }
}
