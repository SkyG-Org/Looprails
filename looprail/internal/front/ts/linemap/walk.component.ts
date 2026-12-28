import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ComponentWindow, fixtures, page } from '../dom.ts';

type Definition = looprail.linemap.data.Definition;
type FileDef = looprail.linemap.data.FileDef;
type Layout = typeof looprail.linemap.layout;

// Walked is the window of a page with testdata/checks/any.ts and keys.ts
// of linemap in its head: keys.ts leaves its walk to run as afterAny.
type Walked = ComponentWindow & { afterAny(): Promise<void> };

// keys is testdata/checks/keys.ts of linemap, compiled with the testkit.
const page0 = fixtures.page as string;
const html = page0.replace('<head>', () => '<head><script>' + (fixtures.keys as string) + '</script>');
const definitions = fixtures.definitions as Record<string, Definition>;
// walks are the files of the table of walks of VISUALS.md.
const walks = fixtures.walks as string[];
// dives are, by looprail, a route to each file of its document that no
// looprail draws at its root.
const dives = fixtures.dives as Record<string, string[]>;
const layers = ['cond', 'state', 'life', 'facts'];

// one is the element selector finds in root, and fails when there is none.
function one(root: ParentNode, selector: string): HTMLElement {
  const el = root.querySelector<HTMLElement>(selector);
  assert.ok(el, 'no ' + selector);
  return el;
}

// Check the marks on the current line, including combinations that
// change whether the map fits wide.
function checkLayers(document: Document, layout: Layout, f: FileDef, selected: string[]): void {
  const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#lmap-mhost ' + selector)];
  const wide = one(document, '#lmap-mhost').dataset.map === 'wide';
  const on = (id: string): boolean => selected.includes(id);
  const pressed = [...document.querySelectorAll<HTMLElement>('#lmap-layers [aria-pressed="true"]')];
  assert.deepEqual(
    pressed.map((b) => b.dataset.layer),
    selected,
  );
  assert.equal(all('.si .no').length, on('facts') ? f.steps.length : 0);
  assert.equal(all(wide ? 'rect.zone' : '.vzone').length, on('cond') ? layout.groups(f).length : 0);
  const lives = on('life') ? layout.lives(f) : [];
  const rails = all(wide ? '.lf' : 'path.rail');
  assert.equal(new Set(rails.map((r) => r.dataset.life)).size, wide ? lives.length : Math.min(5, lives.length));
  if (wide) {
    const keys = on('state') ? f.state || [] : [];
    const rows = all('button.srow');
    assert.deepEqual(
      rows.map((r) => r.dataset.state),
      Array.from(keys, (k) => k.name),
    );
    for (const [i, k] of keys.entries()) {
      const count =
        k.set_by.length +
        k.appended_by.length +
        k.read_by.length +
        k.file_read_by.filter((id) => !k.read_by.includes(id)).length +
        Number(k.outputs.length > 0);
      assert.equal(rows[i].querySelectorAll('.sm').length, count, k.name);
    }
  } else {
    const chips: string[] = [];
    if (on('state'))
      for (const step of f.steps) {
        chips.push(...step.state_update.map((u) => u.name));
        chips.push(...new Set(step.reads.filter((r) => r.scope === 'state').map((r) => r.name)));
        if (step.reads_state_file) chips.push('$LOOPRAIL_STATE');
      }
    assert.deepEqual(all('.stop .sc').map((c) => c.dataset.state || c.textContent).sort(), chips.sort());
  }
}

// lineInOrder fails unless the stops come in the line's order: both
// termini at the ends and no stop before one of an earlier stage, as
// Chromium finds them on the page for the files of its walks.
function lineInOrder(layout: Layout, f: FileDef, order: string[]): void {
  assert.equal(order[0], 'inputs');
  assert.equal(order.at(-1), 'outputs');
  const stage = layout.stages(f);
  const at = (id: string): number => (id === 'inputs' ? 0 : id === 'outputs' ? Infinity : (stage.get(id) ?? NaN));
  for (let i = 1; i < order.length; i++) assert.ok(at(order[i - 1]) <= at(order[i]), order[i] + ' comes after ' + order[i - 1] + ' but is of an earlier stage');
}

for (const size of fixtures.widths as string[]) {
  // A looprail with no step, which no file can be since spec refuses one,
  // still draws both termini, joined by one track, with no script error.
  test('a looprail with no step at ' + size, () => {
    const [name, d] = Object.entries(definitions)[0];
    const empty = structuredClone(d);
    const key = empty.folder ? empty.folder.entries.find((e) => e.key && empty.files[e.key])?.key : empty.root;
    assert.ok(key, 'no file of ' + name);
    Object.assign(empty.files[key], { steps: [], outputs: undefined });
    return page(
      page0,
      async ({ w, document }) => {
        const stops = (): (string | undefined)[] => [...document.querySelectorAll<HTMLElement>('#lmap-page-map .lmap-map .st.stop')].map((b) => b.dataset.step);
        assert.deepEqual(stops(), ['inputs', 'outputs'], name);
        const tracks = [...document.querySelectorAll<HTMLElement>('#lmap-page-map .lmap-map path.e.main')].map((p) => p.dataset.a + '>' + p.dataset.b);
        assert.deepEqual(tracks, ['inputs>outputs']);
        one(document, '#lmap-page-map .lmap-map .st.stop').click();
        assert.equal(w.looprail.linemap.app.current().sel, 'inputs');
        assert.deepEqual(stops(), ['inputs', 'outputs']);
      },
      Number(size.split(',')[0]),
      empty,
    );
  });

  // Every looprail draws on its page, which the maps draw by measuring it:
  // with no script error, its stops in the line's order, with no layer on
  // and none of their marks, with its first stop picked and its card, and
  // with every layer on and their marks, the zones and the rails among
  // them. What the maps write for each set of layers, the order of the
  // line and every address are line/line.component.ts's, with no page.
  // The files of the walks hold all this in their walk, in one window.
  for (const [name, d] of Object.entries(definitions)) {
    if (walks.includes(name)) continue;
    test(name + ' draws at ' + size, () =>
      page(
        page0,
        async ({ w, document, tick }) => {
          const { address, app, data, layout } = w.looprail.linemap;
          const f = d.files[d.root];
          const stops = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#lmap-page-map .lmap-map .st.stop')];
          assert.deepEqual(
            stops().map((b) => b.dataset.step),
            [...layout.of(f).order],
          );
          checkLayers(document, layout, f, []);
          stops()[0].click();
          assert.equal(app.current().sel, 'inputs');
          assert.equal(document.querySelectorAll('#lmap-page-map .spot').length, 1, 'the spotlight cards');
          assert.deepEqual(
            stops()
              .filter((b) => b.getAttribute('aria-pressed') === 'true')
              .map((b) => b.dataset.step),
            ['inputs'],
          );
          w.location.hash = address.write({ ...address.start(d), layers }, d);
          await tick(0);
          assert.equal(app.current().sel, null);
          checkLayers(document, layout, f, layers);
          // A file no looprail draws at its root draws where a dive shows it.
          for (const route of dives[name] || []) {
            const at = route.split('/');
            const g = data.at(d, d.root, at);
            assert.ok(g, route);
            w.location.hash = address.write({ ...address.start(d), at, layers }, d);
            await tick(0);
            assert.equal(app.shown()?.path, g.path, route);
            assert.deepEqual(
              stops().map((b) => b.dataset.key),
              [...layout.of(g).order].map((id) => [...at, id].join('/')),
              route,
            );
            checkLayers(document, layout, g, layers);
          }
        },
        Number(size.split(',')[0]),
        d,
      ));
  }

  // The files of the walks, which Chromium walks too, are walked in full:
  // the keys and the spotlight from keys.ts, every set of layers by its
  // chips, and every route of their looprail steps by their nested chips,
  // with the keys there too, and Back. A shared child can occur at many
  // nested paths: the sixteen sets of layers draw once per distinct file.
  const drawn = new Set<string>();
  for (const [name, d] of Object.entries(definitions)) {
    if (!walks.includes(name)) continue;
    test(name + ' walked at ' + size, () =>
      page(
        html,
        async (c) => {
          const document = c.document;
          const w = c.w as Walked;
          const { address, app, data, layout } = w.looprail.linemap;
          const stops = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('#lmap-page-map .lmap-map .st.stop')];
          const focused = (): HTMLElement => {
            const el = document.activeElement;
            assert.ok(el instanceof w.HTMLElement, 'nothing has the focus');
            return el;
          };
          // Reproduce the pick left by any.ts and run the same controls as Chromium.
          stops()[0].click();
          await w.afterAny();
          assert.deepEqual([...address.layers], layers);
          const files = new Set<string>();
          const ancestors = new Set<string>();
          const visited = new Set<string>();
          let nestedToggled = false;
          function visit(file: string, at: string[]): void {
            assert.ok(!ancestors.has(file), 'cycle at ' + at.join('/'));
            ancestors.add(file);
            files.add(file);
            visited.add(at.join('/'));
            const f = d.files[file];
            assert.equal(app.shown()?.path, f.path);
            assert.deepEqual([...app.current().at], at);
            const order = stops().map((b) => b.dataset.step ?? '');
            assert.deepEqual(order.slice().sort(), ['inputs', ...f.steps.map((s) => s.name), 'outputs'].sort());
            lineInOrder(layout, f, order);
            if (at.length) {
              const press = (key: string, step: string | undefined): void => {
                focused().dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
                assert.equal(focused().dataset.step, step, key);
              };
              stops()[0].focus();
              press('ArrowLeft', 'inputs');
              for (let i = 1; i < order.length; i++) press(i % 2 ? 'ArrowRight' : 'ArrowDown', order[i]);
              press('ArrowRight', 'outputs');
              press('ArrowLeft', order.at(-2));
              press('ArrowUp', order.at(-3) || 'inputs');
              press('End', 'outputs');
              press('Home', 'inputs');
              focused().click();
              press('ArrowRight', order[1]);
              assert.equal(app.current().sel, [...at, order[1]].join('/'));
              assert.deepEqual(
                stops()
                  .filter((b) => b.getAttribute('aria-pressed') === 'true')
                  .map((b) => b.dataset.step),
                [order[1]],
              );
              press('Escape', order[1]);
              assert.equal(app.current().sel, null);
            }
            const toggle = (layer: string): void => one(document, '#lmap-layers button[data-layer="' + layer + '"]').click();
            const checkAddress = (selected: string[]): void => {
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
            for (const s of f.steps) {
              if (!s.runs) continue;
              const path = [...at, s.name];
              const chip = [...document.querySelectorAll<HTMLElement>('button.nest')].find((b) => b.dataset.nest === path.join('/'));
              assert.ok(chip, path.join('/'));
              chip.click();
              visit(s.runs.file, path);
              one(document, '#lmap-trail .lmap-back').click();
              assert.deepEqual([...app.current().at], at);
              assert.equal(app.shown()?.path, f.path);
              checkAddress([]);
            }
            ancestors.delete(file);
          }
          visit(d.root, []);
          assert.deepEqual([...files].sort(), Object.keys(d.files).sort());
          if (name === 'testdata/nested/root.toml') {
            assert.ok(visited.has('one/down') && visited.has('two/down'), 'both routes to the shared leaf');
          }
        },
        Number(size.split(',')[0]),
        d,
      ),
    );
  }
}
