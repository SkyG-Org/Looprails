import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixtures, page } from '../dom.js';

// The page's shell, at both widths, on the page of testdata/shape/a.toml of
// linemap, which TestLineComponents hands one of its batches: the address
// names the page that opens, and the page writes it back; the menu marks
// the page shown and the tab names it; a click on the menu is one entry of
// the history, Back and Forward come back, and the name opens the Line map.
// No element of a run's progress is drawn, and nothing is fetched (dom.js
// refuses every request). TestTheShell measures the shell on a phone in
// Chromium; the page each other address opens is a case of address.test.ts.
const name = 'testdata/shape/a.toml';
const d = fixtures.definitions[name];
const names = { map: 'Line map', state: 'State', setup: 'Setup' };

for (const size of fixtures.widths) {
  test('the shell of ' + name + ' at ' + size, { skip: !d && 'not in this batch' }, () =>
    page(fixtures.page, async ({ w, document, tick }) => {
      const showing = (want, when) => {
        const open = [...document.querySelectorAll('[data-page-of]')].filter(el => !el.hidden);
        assert.deepEqual(open.map(el => el.dataset.pageOf), [want], when);
        const marked = [...document.querySelectorAll('nav.lmap-menu a[aria-current="page"]')].map(a => a.dataset.page);
        assert.deepEqual(marked, [want], when + ': the menu');
        assert.ok(document.title.includes(': ' + names[want] + ' - looprail'), when + ': the title is ' + document.title);
        assert.equal(w.location.hash.split('&')[0], '#' + want, when + ': the address');
      };
      // hashchange and popstate reach the page as tasks of the window.
      const settle = () => tick(10);
      showing('map', 'on load');
      assert.equal(w.location.hash, '#map');
      assert.deepEqual([...document.querySelectorAll('progress, meter, time, input[type="range"]')].map(el => el.tagName), []);
      const move = async page => {
        const before = w.history.length;
        document.querySelector('nav.lmap-menu a[data-page="' + page + '"]').click();
        await settle();
        showing(page, 'after a click on ' + page);
        assert.equal(w.history.length, before + 1, 'a click on ' + page + ' is one entry of the history');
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
      document.querySelector('.lmap-head h1 a').click();
      await settle();
      showing('map', 'after a click on the name');
    }, Number(size.split(',')[0]), d));
}
