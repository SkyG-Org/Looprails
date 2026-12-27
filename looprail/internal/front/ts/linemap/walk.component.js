'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { fixtures, page } = require('../dom');

const html = fixtures.page.replace('<head>', () => '<head><script>' + fixtures.keys + '</script>');
const layers = ['cond', 'state', 'life', 'facts'];

// Check the marks on the current line, including combinations that
// change whether the map fits wide.
function checkLayers(document, layout, f, selected) {
  const all = selector => [...document.querySelectorAll('#lm-mhost ' + selector)];
  const wide = document.querySelector('#lm-mhost').dataset.map === 'wide';
  const on = id => selected.includes(id);
  const pressed = [...document.querySelectorAll('#lm-layers [aria-pressed="true"]')];
  assert.deepEqual(pressed.map(b => b.dataset.layer), selected);
  assert.equal(all('.si .no').length, on('facts') ? f.steps.length : 0);
  assert.equal(all(wide ? 'rect.zone' : '.vzone').length, on('cond') ? layout.groups(f).length : 0);
  const lives = on('life') ? layout.lives(f) : [];
  const rails = all(wide ? '.lf' : 'path.rail');
  assert.equal(new Set(rails.map(r => r.dataset.life)).size, wide ? lives.length : Math.min(5, lives.length));
  if (wide) {
    const keys = on('state') ? f.state || [] : [];
    const rows = all('button.srow');
    assert.deepEqual(rows.map(r => r.dataset.state), Array.from(keys, k => k.name));
    for (const [i, k] of keys.entries()) {
      const count = k.set_by.length + k.appended_by.length + k.read_by.length +
        k.file_read_by.filter(id => !k.read_by.includes(id)).length + Number(k.outputs.length > 0);
      assert.equal(rows[i].querySelectorAll('.sm').length, count, k.name);
    }
  } else {
    const chips = [];
    if (on('state')) for (const step of f.steps) {
      chips.push(...step.state_update.map(u => u.name));
      chips.push(...new Set(step.reads.filter(r => r.scope === 'state').map(r => r.name)));
      if (step.reads_state_file) chips.push('$LOOPRAIL_STATE');
    }
    assert.deepEqual(all('.stop .sc').map(c => c.dataset.state || c.textContent).sort(), chips.sort());
  }
}

for (const size of fixtures.widths) {
  // A shared child can occur at many nested paths and across documents.
  // Visit every route and check every address, but render the full 16-layer
  // DOM matrix once per distinct file definition at each width in this batch.
  const drawn = new Set();
  for (const [name, d] of Object.entries(fixtures.definitions)) {
    test(name + ' at ' + size, () => page(html, async ({ w, document }) => {
      const { address, app, data, layout } = w.looprail.linemap;
      const stops = () => [...document.querySelectorAll('#lm-page-map .lm-map .st.stop')];
      // Reproduce the pick left by any.js and run the same controls as Chromium.
      stops()[0].click();
      await w.afterAny();
      assert.deepEqual([...address.layers], layers);
      const files = new Set();
      const ancestors = new Set();
      const visited = new Set();
      let nestedToggled = false;
      function visit(file, at) {
        assert.ok(!ancestors.has(file), 'cycle at ' + at.join('/'));
        ancestors.add(file);
        files.add(file);
        visited.add(at.join('/'));
        const f = d.files[file];
        assert.equal(app.shown().path, f.path);
        assert.deepEqual([...app.current().at], at);
        const order = stops().map(b => b.dataset.step);
        assert.deepEqual(order.slice().sort(), ['inputs', ...f.steps.map(s => s.name), 'outputs'].sort());
        if (at.length) {
          const press = (key, step) => {
            document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
            assert.equal(document.activeElement.dataset.step, step, key);
          };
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
        }
        const toggle = layer => document.querySelector('#lm-layers button[data-layer="' + layer + '"]').click();
        const checkAddress = selected => {
          const got = address.read(w.location.hash, d);
          assert.deepEqual([...got.at], at, w.location.hash);
          assert.deepEqual([...got.layers], selected, w.location.hash);
          assert.equal(data.at(d, got.file, got.at), f);
          assert.equal(w.location.hash, address.write({ ...address.start(d), at, layers: selected }, d));
        };
        const signature = JSON.stringify(f);
        const fullLayers = !drawn.has(signature);
        drawn.add(signature);
        if (fullLayers) {
          if (at.length) nestedToggled = true;
          // Gray code changes a single layer per redraw.
          for (let i = 0; i < 16; i++) {
            const mask = i ^ (i >> 1);
            const selected = layers.filter((_, j) => mask & (1 << j));
            if (i) toggle(layers[Math.log2(i & -i)]);
            checkAddress(selected);
            checkLayers(document, layout, f, selected);
          }
          toggle('facts');
          checkAddress([]);
        } else {
          checkAddress([]);
          checkLayers(document, layout, f, []);
          if (at.length && !nestedToggled) {
            nestedToggled = true;
            toggle('cond');
            checkAddress(['cond']);
            toggle('cond');
            checkAddress([]);
          }
        }
        for (let mask = 0; mask < 16; mask++) {
          const selected = layers.filter((_, j) => mask & (1 << j));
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
        for (const s of f.steps.filter(s => s.runs)) {
          const path = [...at, s.name];
          const chip = [...document.querySelectorAll('button.nest')].find(b => b.dataset.nest === path.join('/'));
          assert.ok(chip, path.join('/'));
          chip.click();
          visit(s.runs.file, path);
          document.querySelector('#lm-trail .lm-back').click();
          assert.deepEqual([...app.current().at], at);
          assert.equal(app.shown().path, f.path);
          checkAddress([]);
        }
        ancestors.delete(file);
      }
      visit(d.root, []);
      assert.deepEqual([...files].sort(), Object.keys(d.files).sort());
      if (name === 'testdata/nested/root.toml') {
        assert.ok(visited.has('one/down') && visited.has('two/down'), 'both routes to the shared leaf');
      }
    }, Number(size.split(',')[0]), d));
  }
}
