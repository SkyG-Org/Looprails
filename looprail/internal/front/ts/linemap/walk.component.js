'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fixtures, page } = require('../dom');

for (const [name, d] of Object.entries(fixtures.definitions)) {
  test(name, () => page(fixtures.page, ({ w, document }) => {
    const { address, app, data } = w.looprail.linemap;
    const stops = () => [...document.querySelectorAll('#lm-page-map .lm-map .st.stop')];
    const press = (key, expected) => {
      document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      assert.equal(document.activeElement.dataset.step, expected, key);
    };
    const seen = new Set();
    function visit(file, at) {
      const f = d.files[file];
      assert.equal(app.shown().path, f.path);
      assert.deepEqual([...app.current().at], at);
      const order = stops().map(b => b.dataset.step);
      assert.deepEqual(order.slice().sort(), ['inputs', ...f.steps.map(s => s.name), 'outputs'].sort());
      stops()[0].focus();
      press('ArrowLeft', 'inputs');
      for (let i = 1; i < order.length; i++) press(i % 2 ? 'ArrowRight' : 'ArrowDown', order[i]);
      press('ArrowRight', 'outputs');
      press('ArrowLeft', order.at(-2));
      press('ArrowUp', order.at(-3) || 'inputs');
      press('End', 'outputs');
      press('Home', 'inputs');
      document.activeElement.click();
      press('ArrowRight', order[1]);
      assert.equal(app.current().sel, [...at, order[1]].join('/'));
      assert.deepEqual(stops().filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.step), [order[1]]);
      press('Escape', order[1]);
      assert.equal(app.current().sel, null);
      const layers = ['cond', 'state', 'life', 'facts'];
      assert.deepEqual([...address.layers], layers);
      for (let mask = 0; mask < 16; mask++) {
        const selected = layers.filter((_, i) => mask & (1 << i));
        for (const stop of order) {
          const sel = [...at, stop].join('/');
          const place = { ...address.start(d), at, layers: selected, sel };
          const got = address.read(address.write(place, d), d);
          assert.deepEqual([...got.at], at);
          assert.equal(got.sel, sel);
          assert.deepEqual([...got.layers], selected);
          assert.equal(data.at(d, got.file, got.at), f);
        }
      }
      if (seen.has(file)) return;
      seen.add(file);
      for (const s of f.steps.filter(s => s.runs)) {
        const path = [...at, s.name];
        const chip = [...document.querySelectorAll('button.nest')].find(b => b.dataset.nest === path.join('/'));
        assert.ok(chip, path.join('/'));
        chip.click();
        visit(s.runs.file, path);
        document.querySelector('#lm-trail .lm-back').click();
        assert.deepEqual([...app.current().at], at);
        assert.equal(app.shown().path, f.path);
      }
    }
    visit(d.root, []);
    assert.deepEqual([...seen].sort(), Object.keys(d.files).sort());
  }, 1440, d));
}
