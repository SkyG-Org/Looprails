import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtures, page } from '../../dom.ts';

// The page's shell, at both widths, on the page of testdata/shape/a.toml of
// linemap, which TestShellComponents hands it: the address names the page
// that opens, and the page writes it back; the menu marks the page shown
// and the tab names it; a click on the menu is one entry of the history,
// Back and Forward come back, and the name opens the Line map. No element
// of a run's progress is drawn, and nothing is fetched (dom.ts refuses
// every request). TestTheShell measures the shell on a phone in Chromium;
// the page each other address opens is a case of address.test.ts.
const names = { map: 'Line map', state: 'State', setup: 'Setup' };
type Shown = keyof typeof names;

const html = fixtures.page as string;

for (const size of fixtures.widths as string[]) {
  test('the shell at ' + size, () =>
    page(
      html,
      async ({ w, document, tick }) => {
        const showing = (want: Shown, when: string): void => {
          const open = [...document.querySelectorAll<HTMLElement>('[data-page-of]')].filter((el) => !el.hidden);
          assert.deepEqual(
            open.map((el) => el.dataset.pageOf),
            [want],
            when,
          );
          const marked = [...document.querySelectorAll<HTMLElement>('nav.lmap-menu a[aria-current="page"]')].map((a) => a.dataset.page);
          assert.deepEqual(marked, [want], when + ': the menu');
          assert.ok(document.title.includes(': ' + names[want] + ' - looprail'), when + ': the title is ' + document.title);
          assert.equal(w.location.hash.split('&')[0], '#' + want, when + ': the address');
        };
        const link = (selector: string): HTMLElement => {
          const a = document.querySelector<HTMLElement>(selector);
          assert.ok(a, 'no ' + selector);
          return a;
        };
        // hashchange and popstate reach the page as tasks of the window.
        const settle = (): Promise<void> => tick(10);
        showing('map', 'on load');
        assert.equal(w.location.hash, '#map');
        assert.deepEqual(
          [...document.querySelectorAll('progress, meter, time, input[type="range"]')].map((el) => el.tagName),
          [],
        );
        const move = async (shown: Shown): Promise<void> => {
          const before = w.history.length;
          link('nav.lmap-menu a[data-page="' + shown + '"]').click();
          await settle();
          showing(shown, 'after a click on ' + shown);
          assert.equal(w.history.length, before + 1, 'a click on ' + shown + ' is one entry of the history');
        };
        await move('state');
        await move('setup');
        w.history.back();
        await settle();
        showing('state', 'after Back');
        w.history.back();
        await settle();
        showing('map', 'after Back twice');
        w.history.forward();
        await settle();
        showing('state', 'after Forward');
        link('.lmap-head h1 a').click();
        await settle();
        showing('map', 'after a click on the name');
      },
      Number(size.split(',')[0]),
      fixtures.definition,
    ),
  );
}
