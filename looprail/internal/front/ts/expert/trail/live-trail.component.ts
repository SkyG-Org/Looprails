// The trail's flat view and its links to the margin notes in jsdom: each
// runs its live scenario of render/testdata, live-flat.ts and
// live-link.ts, on the page TestLiveComponents drew, and the scenario
// checks all it can with no browser. Each boots once:
//
//   flat  At a desktop's width. jsdom lays nothing out, so its panel is
//         narrow at either width and a phone changes none of what it
//         checks; which panel shows every column is TM.wide's, held at
//         both widths by live-trail-walk.test.ts, and the columns each
//         width shows are TestLiveFlat's, in Chromium.
//   link  At a phone's width: the tap that pins the peek bar, then what a
//         desktop checks, which no width changes. The pin and the lights
//         are live-link-model.test.ts's, at both widths.
//
// A replay of the group (LOOPRAIL_BROWSER_REPLAY) boots it at both
// widths, as before, for parity.
import { test } from 'node:test';
import { live } from '../../dom.ts';

// widths is the width a group boots at, and both under its replay.
const widths = (group: string, width: number): number[] => ((process.env.LOOPRAIL_BROWSER_REPLAY || '').split(',').includes(group) ? [390, 1440] : [width]);

for (const [scenario, width0] of [
  ['flat', 1440],
  ['link', 390],
] as const) {
  for (const width of widths(scenario, width0)) {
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
