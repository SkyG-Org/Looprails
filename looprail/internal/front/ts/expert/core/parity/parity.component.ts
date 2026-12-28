// front/parity's replay of a recorded run on the live page, in jsdom: the
// page front/parity's pageFacts drew, with render/testdata/checks/
// live-prelude.ts and live-parity.ts in its head, which feed it the run
// and read the facts each element shows. Once the check passed, the suite
// writes the facts it put on the body, data-facts, to the file facts names,
// for the replay to compare with the TUI's. A page error, a data-failure or
// a check that has not passed after a minute of the page's clock fails it.
import * as fs from 'node:fs';
import { test } from 'node:test';
import { fixtures, live } from '../../../dom.ts';

const out = fixtures.facts as string;

test('the facts the page shows', () =>
  live(
    'page',
    async ({ document, tick }) => {
      for (let i = 0; i < 1200; i++) {
        if (document.body.dataset.test === 'passed') {
          fs.writeFileSync(out, document.body.dataset.facts ?? '');
          return;
        }
        await tick(50);
      }
      throw Error('the replay did not pass after a minute of its clock');
    },
    1440,
  ));
