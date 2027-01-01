// The Expert page's Keys and Trail scenarios in jsdom, which
// TestLiveComponents in render draws as the fixtures keys and trail: each
// passes once it marks the body data-test="passed". Each boots once, at a
// phone's width, whose code path holds a desktop's: the phone adds the
// sheet and the peek bar and drops nothing. The decisions no width changes
// are live-trail-walk.test.ts's, and the rules a width changes are held
// there at both widths. A replay of the group (LOOPRAIL_BROWSER_REPLAY)
// boots it at a desktop's width too, as before, for parity.
import { test } from 'node:test';
import { live } from '../../dom.ts';

// widths is the width a group boots at, and both under its replay.
const widths = (group: string, width: number): number[] => ((process.env.LOOPRAIL_BROWSER_REPLAY || '').split(',').includes(group) ? [390, 1440] : [width]);

for (const scenario of ['keys', 'trail']) {
  for (const width of widths(scenario, 390)) {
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
