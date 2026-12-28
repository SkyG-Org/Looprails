// The Expert page's scenarios in jsdom: a page render's Go test drew with
// the checks of one scenario of render/testdata/checks in its head, after
// render/testdata/checks/live-prelude.ts on a live page, which liveComponent in
// render/live_test.go hands it as the fixture scenario, at each of widths
// and at query in its address. The scenario passes once it marks the body
// data-test="passed"; a page error or data-failure fails it at once, and
// a scenario that has not passed after a minute of the page's clock
// fails. Layout, real focus and scrolling stay in render's Chromium tests.
import { test } from 'node:test';
import { fixtures, live } from '../../../dom.js';

const widths = fixtures.widths as number[];
const query = fixtures.query as string;

for (const width of widths) {
  test('the scenario at ' + width + (query ? ' at ' + query : ''), () =>
    live(
      'scenario',
      async ({ document, tick }) => {
        for (let i = 0; i < 1200; i++) {
          if (document.body.dataset.test === 'passed') return;
          await tick(50);
        }
        throw Error('the scenario did not pass after a minute of its clock');
      },
      width,
      query,
    ));
}
