// The trail's flat view and its links to the margin notes in jsdom: each
// runs its live scenario of render/testdata, live-flat.ts and
// live-link.ts, on the page TestLiveComponents drew, at a phone's width
// and a desktop's, and the scenario checks all it can with no browser.
import { test } from 'node:test';
import { live } from '../../dom.js';

for (const scenario of ['flat', 'link']) {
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
      ),
    );
  }
}
