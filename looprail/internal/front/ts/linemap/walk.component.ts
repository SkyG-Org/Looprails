import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ComponentWindow, fixtures, page } from '../dom.ts';

// registered is set as the last line of this file runs. node --test
// --test-isolation=none, as the component tests run, passes a file that
// throws as it registers its tests and leaves out every test after the
// throw, so this first test fails when the file did not run to its end.
let registered = false;
test('the file registers every test', () => {
  assert.ok(registered, 'the file threw before it registered all its tests');
});

type Definition = looprail.linemap.data.Definition;
type FileDef = looprail.linemap.data.FileDef;
type Layout = typeof looprail.linemap.layout;

// Walked is the window of a page with testdata/checks/any.ts and keys.ts
// of linemap in its head: keys.ts leaves its walk to run as afterAny.
type Walked = ComponentWindow & { afterAny(): Promise<void> };

// keys is testdata/checks/keys.ts of linemap, compiled with the testkit.
const page0 = fixtures.page as string;
const html = page0.replace('<head>', () => '<head><script>' + (fixtures.keys as string) + '</script>');
// definitions are every looprail TestLineComponents draws, the files of
// the table of walks, by name, order their names in its order, and batch
// the names of those this process walks.
const definitions = fixtures.definitions as Record<string, Definition>;
const order = fixtures.order as string[];
const batch = fixtures.batch as string[];
for (const name of batch) if (!definitions[name] || !order.includes(name)) throw new Error('no looprail ' + name);

// Route is a file of a looprail's document and the looprail steps dived
// into, one in another, to come to it.
interface Route {
  file: string;
  at: string[];
}

// routes are the routes of d, each once, in the order its walk comes to
// them: the root, then the file each looprail step runs, in step order,
// depth first.
function routes(d: Definition): Route[] {
  const out: Route[] = [];
  const ancestors = new Set<string>();
  const go = (file: string, at: string[]): void => {
    if (ancestors.has(file) || !d.files[file]) throw new Error('no file ' + file + ', or a cycle, at ' + at.join('/'));
    ancestors.add(file);
    out.push({ file, at });
    for (const s of d.files[file].steps) if (s.runs) go(s.runs.file, [...at, s.name]);
    ancestors.delete(file);
  };
  go(d.root, []);
  return out;
}

// full holds, for each looprail, the routes, joined by '/', at which its
// walk draws all sixteen sets of layers: the first route at which a file
// of the same definition comes, in the order of every looprail and then
// of the routes of each. Every batch works it out over all of them, so a
// file that looprails of many batches share is drawn in full once.
const full = new Map<string, Set<string>>();
{
  const seen = new Set<string>();
  for (const name of order) {
    const d = definitions[name];
    const mine = new Set<string>();
    for (const r of routes(d)) {
      const signature = JSON.stringify(d.files[r.file]);
      if (seen.has(signature)) continue;
      seen.add(signature);
      mine.add(r.at.join('/'));
    }
    full.set(name, mine);
  }
}

// empty is the first looprail of order, when the batch has it, whose
// first file is drawn with no step.
const empty = order.slice(0, 1).filter((name) => batch.includes(name));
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
  const host = document.getElementById('lmap-mhost');
  assert.ok(host, 'no #lmap-mhost');
  const all = (selector: string): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(selector)];
  const wide = host.dataset.map === 'wide';
  const on = (id: string): boolean => selected.includes(id);
  const layersEl = document.getElementById('lmap-layers');
  assert.ok(layersEl, 'no #lmap-layers');
  const pressed = [...layersEl.querySelectorAll<HTMLElement>('[aria-pressed="true"]')];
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
  for (const name of empty)
    test(name + ' with no step at ' + size, () => {
      const d = definitions[name];
      assert.ok(d, 'no looprail ' + name);
      const bare = structuredClone(d);
      const key = bare.folder ? bare.folder.entries.find((e) => e.key && bare.files[e.key])?.key : bare.root;
      assert.ok(key, 'no file of ' + name);
      Object.assign(bare.files[key], { steps: [], outputs: undefined });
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
      bare,
    );
  });

  // A shared child can occur at many nested paths and across documents.
  // Visit every route, but render the full 16-layer DOM matrix once per
  // distinct file definition at each width, at the routes of full.
  for (const name of batch) {
    const d = definitions[name];
    const drawFull = full.get(name) ?? new Set<string>();
    test(name + ' at ' + size, () =>
      page(
        html,
        async (c) => {
          const document = c.document;
          const w = c.w as Walked;
          const { address, app, data, layout } = w.looprail.linemap;
          const stops = (): HTMLElement[] => [...(document.getElementById('lmap-mhost')?.querySelectorAll<HTMLElement>('.lmap-map .st.stop') ?? [])];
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
          const walked: string[] = [];
          let nestedToggled = false;
          function visit(file: string, at: string[]): void {
            assert.ok(!ancestors.has(file), 'cycle at ' + at.join('/'));
            ancestors.add(file);
            files.add(file);
            visited.add(at.join('/'));
            walked.push(at.join('/'));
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
            const toggle = (layer: string): void => one(document.getElementById('lmap-layers') ?? document, 'button[data-layer="' + layer + '"]').click();
            const checkAddress = (selected: string[]): void => {
              const got = address.read(w.location.hash, d);
              assert.deepEqual([...got.at], at, w.location.hash);
              assert.deepEqual([...got.layers], selected, w.location.hash);
              assert.equal(data.at(d, got.file, got.at), f);
              assert.equal(w.location.hash, address.write({ ...address.start(d), at, layers: selected }, d));
            };
            const fullLayers = drawFull.has(at.join('/'));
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
            // The address of every stop under every set of layers reads
            // back as it was written: line/line.component.ts, with no page.
            for (const s of f.steps) {
              if (!s.runs) continue;
              const path = [...at, s.name];
              const chip = [...(document.getElementById('lmap-mhost')?.querySelectorAll<HTMLElement>('button.nest') ?? [])].find((b) => b.dataset.nest === path.join('/'));
              assert.ok(chip, path.join('/'));
              chip.click();
              visit(s.runs.file, path);
              one(document.getElementById('lmap-trail') ?? document, '.lmap-back').click();
              assert.deepEqual([...app.current().at], at);
              assert.equal(app.shown()?.path, f.path);
              checkAddress([]);
            }
            ancestors.delete(file);
          }
          assert.ok(full.has(name), 'no routes of ' + name + ' to draw in full');
          visit(d.root, []);
          // The walk came to the routes routes found for full, in order.
          assert.deepEqual(
            walked,
            routes(d).map((r) => r.at.join('/')),
          );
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

registered = true;
