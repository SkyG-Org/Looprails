'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fixtures, page } = require('../../dom');

const html = fixtures.page.replace('<head>', () => '<head><script>' + fixtures.checks + '</script>');
for (const size of fixtures.widths) {
  test('visual rows at ' + size, async t => {
    let dives = 0;
    for (const [name, d] of Object.entries(fixtures.definitions)) {
      await t.test(name, () => page(html, async ({ document, tick }) => {
        const result = document.body.dataset;
        for (let i = 0; i < 30 && !result.rows; i++) await tick(50);
        assert.ok(result.rows, 'no row results');
        const rows = JSON.parse(result.rows);
        assert.deepEqual(Object.keys(rows).sort(), fixtures.ids.slice().sort());
        for (const [id, error] of Object.entries(rows)) assert.equal(error, '', id + ': ' + error);
        if (result.dived) dives++;
      }, Number(size.split(',')[0]), d));
    }
    assert.ok(dives > 0, 'no nested dive');
  });
}
