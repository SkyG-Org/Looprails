// The Expert page's Keys and Trail scenarios in jsdom, which
// TestLiveComponents in render draws as the fixtures keys and trail, at a
// phone's width and a desktop's: each passes once it marks the body
// data-test="passed".
import { test } from 'node:test';
import { live } from '../../dom.ts';

for (const scenario of ['keys', 'trail']) {
  for (const width of [390, 1440]) {
    test(scenario + ' at ' + width, () =>
      live(
        scenario,
        async ({ document, tick }) => {
          for (let i = 0; i < 500; i++) {
            await tick(50);
            if (document.body.dataset.test === 'passed') return;
          }
          throw Error('scenario did not finish');
        },
        width,
      ));
  }
}
