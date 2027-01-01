// The line of every looprail TestLineModels draws, with no page and no
// window: for each definition of the fixture definitions, each file at
// every route a dive reaches it by, the line's order, the address of
// every stop under every set of layers, the stops, badges, zones, chips,
// ledger rows and nested chips the wide and the narrow map write for each
// of the sixteen sets of layers, and the strip and the spotlight card of
// every stop (B4, P1-P8), with the address of each of its links read
// back, each worked out from the document on its own. The moves of the
// keys, Escape, a pick and a dive at every route are nav.ts's, held here
// with no page too. pages.component.ts holds the rest of the rows in the
// same way, and what only a page holds, the clicks, the keys, the dives
// and what the maps draw by measuring, is walk.component.ts's.
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { test } from 'node:test';
import { globalsOf, load } from '../../load.ts';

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

const file = process.env.LOOPRAIL_FIXTURES;
if (!file) throw Error('LOOPRAIL_FIXTURES must name the fixtures the Go test drew');
const definitions = (JSON.parse(fs.readFileSync(file, 'utf8')) as { definitions: Record<string, Definition> }).definitions;

// owns are the rows of VISUALS.md this file holds on every input, which
// TestEveryRowHasAnOwner reads with the tables of pages.component.ts.
const owns = ['B4', 'C1', 'C3', 'C5', 'F1', 'F2', 'F3', 'F4', 'L1', 'L2', 'L3', 'L4', 'L6', 'L7', 'L8', 'L9', 'L10', 'L11', 'L12', 'L13', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S8', 'X1', 'X2', 'X3'];
test('the rows this file owns are rows', () => {
  for (const id of owns) assert.match(id, /^[A-Z]+[0-9]+$/);
});

// lm is the modules, loaded once as the unit tests load them (load.ts,
// which puts LOOPRAIL_FAULT in one of them), with no document and a theme
// that fills every kind, the stub of map-wide.test.ts. Every renderer is
// given the document and the place it draws from, so every definition
// shares them.
const root = load('common/escape', 'common/kit', 'linemap/data', 'linemap/syntax', 'linemap/source', 'linemap/address', 'linemap/nav', 'linemap/layout', 'linemap/words', 'linemap/marks', 'linemap/card', 'linemap/spotlight', 'linemap/map-wide', 'linemap/map-narrow');
Object.assign(globalsOf(root), { document: { documentElement: {} }, getComputedStyle: () => ({ getPropertyValue: () => '#123456' }) });
const lm = root.linemap;

// hereOf is what the pages of d draw from at the end of the dive at, from
// the file from the page starts from, with nothing picked.
const hereOf = (d: Definition, from: string, at: string[]): looprail.linemap.address.Here => ({ d, place: { ...lm.address.start(d), file: from, at } });

const layers = ['cond', 'state', 'life', 'facts'];
// sets are the sixteen sets of layers, in the order address.ts writes
// them.
const sets = Array.from({ length: 16 }, (_, mask) => layers.filter((_, j) => mask & (1 << j)));

const unescape = (s: string): string => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const text = (html: string): string => unescape(html.replace(/<[^>]+>/g, ''));
const all = (html: string, re: RegExp): string[] => [...html.matchAll(re)].map((m) => unescape(m[1]));
// keysOf are the data-key of each stop of html, a map's markup, in order,
// and stepsOf their data-step.
const keysOf = (html: string): string[] => all(html, /<button class="st stop[^"]*" type="button" data-key="([^"]*)"/g);
const stepsOf = (html: string): string[] => all(html, /<button class="st stop[^"]*" type="button" data-key="[^"]*" data-step="([^"]*)"/g);
const count = (html: string, re: RegExp): number => [...html.matchAll(re)].length;
// linksOf are the address and the key of each step link of html.
const linksOf = (html: string): [string, string][] => [...html.matchAll(/<a class="(?:ref )?sl" href="([^"]*)" data-key="([^"]*)"/g)].map((m) => [unescape(m[1]), unescape(m[2])]);

// Route is a file of a definition, the file from its page starts from,
// and the dive that reaches it from there.
interface Route {
  file: string;
  from: string;
  at: string[];
}

// routes are every file of d at every route a dive reaches it by, from
// each file its page can start from, a folder's loaded files or the root,
// failing on a cycle of looprail steps.
function routes(d: Definition): Route[] {
  const out: Route[] = [];
  const starts = d.folder ? d.folder.entries.filter((e) => e.key && d.files[e.key]).map((e) => e.key!) : [d.root];
  for (const from of starts) {
    const ancestors = new Set<string>();
    const visit = (key: string, at: string[]): void => {
      assert.ok(!ancestors.has(key), 'cycle at ' + at.join('/'));
      ancestors.add(key);
      out.push({ file: key, from, at });
      for (const s of d.files[key].steps) if (s.runs && d.files[s.runs.file]) visit(s.runs.file, [...at, s.name]);
      ancestors.delete(key);
    };
    visit(from, []);
  }
  return out;
}

// guarded is what make answers, or null, with a failing test in its place
// when it throws: node --test --test-isolation=none, as the component
// tests run, passes a file that throws as it registers its tests, with
// every test after the throw left out.
function guarded<T>(name: string, make: () => T): T | null {
  try {
    return make();
  } catch (e) {
    test(name + ': the tests register', () => {
      throw e;
    });
    return null;
  }
}

// shared is the looprail whose walk reaches one leaf by two routes, which
// both this file and walk.component.ts check by its name: it must be
// among the definitions, or those checks would not run.
const shared = 'testdata/nested/root.toml';
test('the looprail that reaches one leaf by two routes is drawn', () => {
  assert.ok(shared in definitions, shared + ' is not among the definitions');
});

for (const [name, d] of Object.entries(definitions)) {
  const { address, data, layout, marks, wide, narrow } = lm;
  const reached = guarded(name, () => routes(d));
  if (!reached) continue;

  test(name + ': a dive reaches every file of the document, and each route its file', () => {
    assert.deepEqual([...new Set(reached.map((r) => r.file))].sort(), Object.keys(d.files).sort());
    for (const r of reached) assert.equal(data.at(d, r.from, r.at), d.files[r.file], r.at.join('/'));
    if (name === shared) {
      const at = reached.map((r) => r.at.join('/'));
      assert.ok(at.includes('one/down') && at.includes('two/down'), 'both routes to the shared leaf');
    }
  });

  test(name + ': the line holds both termini and every step once, in the order of its stages', () => {
    for (const { file: key } of reached) {
      const f = d.files[key];
      const order = [...layout.of(f).order];
      assert.deepEqual(order.slice().sort(), ['inputs', ...f.steps.map((s) => s.name), 'outputs'].sort(), key);
      assert.equal(order[0], 'inputs');
      assert.equal(order.at(-1), 'outputs');
      const stage = layout.stages(f);
      const of = (id: string): number => (id === 'inputs' ? 0 : id === 'outputs' ? Infinity : (stage.get(id) ?? NaN));
      for (let i = 1; i < order.length; i++) assert.ok(of(order[i - 1]) <= of(order[i]), key + ': ' + order[i] + ' comes after ' + order[i - 1] + ' but is of an earlier stage');
    }
  });

  test(name + ': every route, every set of layers and every stop of it reads back from its address', () => {
    for (const { file: key, from, at } of reached) {
      const f = d.files[key];
      for (const selected of sets) {
        const place = address.read(address.write({ ...address.start(d), file: from, at, layers: selected }, d), d);
        assert.equal(place.file, from);
        assert.deepEqual([...place.at], at);
        assert.deepEqual([...place.layers], selected);
        assert.equal(place.sel, null);
        assert.equal(data.at(d, place.file, place.at), f);
        for (const stop of layout.of(f).order) {
          const sel = [...at, stop].join('/');
          const got = address.read(address.write({ ...address.start(d), file: from, at, layers: selected, sel }, d), d);
          assert.deepEqual([...got.at], at, sel);
          assert.equal(got.sel, sel);
          assert.deepEqual([...got.layers], selected, sel);
          assert.equal(data.at(d, got.file, got.at), f, sel);
        }
      }
    }
  });

  test(name + ': with each set of layers the maps write each stop in the line order, and only the marks of the layers on', () => {
    for (const { file: key, from, at } of reached) {
      const f = d.files[key];
      const order = [...layout.of(f).order];
      const stopKeys = order.map((id) => marks.key(at, id));
      const groups = layout.groups(f).length;
      const lives = layout.lives(f).length;
      const nested = f.steps.filter((s) => s.runs && d.files[s.runs.file]).map((s) => marks.key(at, s.name));
      for (const selected of sets) {
        const shown = marks.shownOf(selected);
        const on = (l: string): boolean => selected.includes(l);
        const when = key + ' at ' + (at.join('/') || 'the root') + ' with ' + (selected.join('+') || 'no layer') + ': ';
        // room only moves the line right of the ledger's names, which the
        // page measures, so the stages sit at their least here.
        const C = wide.columns(f);
        const w = wide.stops(hereOf(d, from, at), f, at, C, wide.laneGap(f), null, shown);
        const n = narrow.rows(hereOf(d, from, at), f, at, null, shown);
        for (const [map, html] of [
          ['wide', w],
          ['narrow', n],
        ]) {
          assert.deepEqual(stepsOf(html), order, when + 'the ' + map + ' stops');
          // L2, L3, L9, L10, L11: the termini, the dashed ring of a when, and the
          // stacked ring or the capsule of a for_each.
          const looks = new Map([...html.matchAll(/<button class="st stop([^"]*)" type="button" data-key="[^"]*" data-step="([^"]*)"/g)].map((m) => [unescape(m[2]), m[1].split(' ')]));
          for (const id of order) {
            const s = f.steps.find((x) => x.name === id);
            const look = looks.get(id) ?? [];
            assert.equal(look.includes('term'), !s, when + 'the ' + map + ' stop ' + id + ' as a terminus');
            assert.equal(look.includes('cond'), s?.when !== undefined, when + 'the ' + map + ' dashed ring of ' + id);
            // A for_each stacks its ring unless it fans into a capsule.
            assert.equal(look.includes('each'), !!s?.for_each, when + 'the ' + map + ' for_each of ' + id);
            assert.equal(look.includes('fan'), !!s && fansOf(f, s) > 0, when + 'the ' + map + ' capsule of ' + id);
          }
          assert.deepEqual(keysOf(html), stopKeys, when + 'the ' + map + ' keys');
          assert.equal(count(html, /<span class="no" /g), on('facts') ? f.steps.length : 0, when + 'the ' + map + ' badges');
          assert.deepEqual(all(html, /<button class="nest" type="button" data-nest="([^"]*)"/g), nested, when + 'the ' + map + ' nested chips');
        }
        assert.equal(count(n, /<div class="vzone" /g), on('cond') ? groups : 0, when + 'the narrow zones');
        // A layer's marks show only while it is on: Conditions' whens and
        // ways back in words, Facts' short facts and descriptions.
        const alone = f.steps.filter((s) => s.when !== undefined && !layout.groups(f).some((g) => !g.fan && g.steps.includes(s.name))).length;
        for (const [map, html] of [
          ['wide', w],
          ['narrow', n],
        ])
          assert.equal(count(html, /<span class="wn" /g), on('cond') ? alone : 0, when + 'the ' + map + ' whens in words');
        assert.equal(count(n, /<span class="lpn" /g), on('cond') ? f.steps.filter((s) => s.on_fail).length : 0, when + 'the narrow ways back in words');
        assert.equal(count(w, /<span class="lpn" /g), 0, when + 'the wide stops write a way back in words');
        if (!on('facts')) for (const html of [w, n]) assert.equal(count(html, /<span class="(tg|vd)"/g), 0, when + 'facts with Facts off');
        const chips: string[] = [];
        if (on('state'))
          for (const s of f.steps) {
            chips.push(...s.state_update.map((u) => u.name));
            chips.push(...new Set(s.reads.filter((r) => r.scope === 'state').map((r) => r.name)));
            if (s.reads_state_file) chips.push('$LOOPRAIL_STATE');
          }
        const drawn = [...n.matchAll(/<span class="sc( imp)?"(?: data-state="([^"]*)")?/g)].map((m) => (m[1] ? '$LOOPRAIL_STATE' : unescape(m[2])));
        assert.deepEqual(drawn.sort(), chips.sort(), when + 'the narrow state chips');
        const ledger = wide.ledger(f, shown, C, 0).html;
        const keys = on('state') ? f.state || [] : [];
        const rows = ledger.split('<button class="srow" ').slice(1);
        assert.deepEqual(
          rows.map((r) => unescape(/^type="button" data-state="([^"]*)"/.exec(r)?.[1] ?? '')),
          keys.map((k) => k.name),
          when + 'the ledger rows',
        );
        for (const [i, k] of keys.entries()) {
          const want = k.set_by.length + k.appended_by.length + k.read_by.length + k.file_read_by.filter((id) => !k.read_by.includes(id)).length + Number(k.outputs.length > 0);
          assert.equal(count(rows[i].split('</button>')[0], /<span class="sm /g), want, when + 'the marks of state.' + k.name);
        }
        assert.equal(new Set(all(ledger, /<div class="lf(?: [^"]*)?" data-life="(\d+)"/g)).size, on('life') ? lives : 0, when + 'the lives of the ledger');
      }
    }
  });
}

// tracksOf are the tracks of f as a reader finds them, worked out from the
// needs alone: from each need a step has that no other of its needs
// already implies, else from inputs, and from each step no step needs to
// outputs; each as "a>b".
function tracksOf(f: FileDef): string[] {
  const names = new Set(f.steps.map((s) => s.name));
  const needs = new Map(f.steps.map((s) => [s.name, s.needs.filter((n) => names.has(n))]));
  const above = (name: string, seen = new Set<string>()): Set<string> => {
    const out = new Set<string>();
    if (seen.has(name)) return out;
    seen.add(name);
    for (const n of needs.get(name) || []) {
      out.add(n);
      for (const m of above(n, seen)) out.add(m);
    }
    return out;
  };
  const out: string[] = [];
  for (const s of f.steps) {
    const own = needs.get(s.name) || [];
    const drawn = own.filter((x) => !own.some((y) => y !== x && above(y).has(x)));
    if (!drawn.length) out.push('inputs>' + s.name);
    for (const x of drawn) out.push(x + '>' + s.name);
  }
  for (const s of f.steps) if (!f.steps.some((o) => o.needs.includes(s.name))) out.push(s.name + '>outputs');
  if (!f.steps.length) out.push('inputs>outputs');
  return [...new Set(out)].sort();
}

// fansOf is how many thin tracks the for_each of s fans into: what the
// file lets it run at once, at most 8 and at least 2, else 3; none for a
// looprail step or a step with no for_each.
function fansOf(f: FileDef, s: FileDef['steps'][number]): number {
  if (!s.for_each || s.runs || s.kind === 'looprail') return 0;
  const caps = (f.limits || []).filter((l) => s.limit_keys.includes(l.key) && l.max_parallel > 0).map((l) => l.max_parallel);
  const most = [...caps, ...(s.for_each.max_items !== undefined ? [s.for_each.max_items] : [])];
  return most.length ? Math.max(2, Math.min(8, Math.min(...most))) : 3;
}

// L4-L8, L10, L12: the tracks of both maps, from the needs alone, with
// their dots, gate bars, fans and ways back, on every file of every
// definition, with no page: where the wide map sets its stages and lanes,
// and where the rows of the narrow map put each disc.
for (const [name, d] of Object.entries(definitions)) {
  const { layout, narrow, wide, marks } = lm;
  test(name + ': the tracks of both maps, with their dots, gate bars, fans and ways back, as the needs say', () => {
    for (const [key, f] of Object.entries(d.files)) {
      const want = tracksOf(f);
      const outs = new Map<string, number>();
      const ins = new Map<string, number>();
      for (const t of want) {
        const [a, b] = t.split('>');
        outs.set(a, (outs.get(a) || 0) + 1);
        ins.set(b, (ins.get(b) || 0) + 1);
      }
      const forks = [...outs].filter(([, n]) => n > 1).map(([id]) => id).sort();
      const joins = [...ins].filter(([, n]) => n > 1).map(([id]) => id).sort();
      const g = narrow.gutter(f);
      const c = new Map([...layout.of(f).nodes.values()].map((nd) => [nd.id, { x: g.w / 2 + nd.pos * g.lane, y: nd.stage * 100 }]));
      const w = wide.lines(f, wide.columns(f), wide.laneGap(f));
      const n = narrow.lines(f, c, marks.shownOf([]));
      for (const [map, l] of [
        ['wide', w],
        ['narrow', n],
      ] as const) {
        const html = l.tracks + l.top;
        const at = name + ': ' + key + ', the ' + map + ' map: ';
        assert.deepEqual([...new Set(all(html, /<path class="e main" data-a="([^"]*" data-b="[^"]*)"/g).map((x) => x.replace('" data-b="', '>')))].sort(), want, at + 'the tracks');
        assert.deepEqual(all(html, /<circle class="jn fork" data-step="([^"]*)"/g).sort(), forks, at + 'the fork dots');
        assert.deepEqual(all(html, /<circle class="jn join" data-step="([^"]*)"/g).sort(), joins, at + 'the join dots');
        assert.deepEqual(all(html, /<path class="gate" data-step="([^"]*)"/g).sort(), f.steps.filter((s) => s.gate).map((s) => s.name).sort(), at + 'the gate bars');
        for (const s of f.steps) assert.equal(count(html, new RegExp('<path class="e thin" data-a="' + s.name.replace(/[^\w-]/g, '\\$&') + '"', 'g')), fansOf(f, s), at + 'the fan of ' + s.name);
      }
      // The narrow map draws each way back down its edge, and a way on.
      assert.deepEqual(
        [...n.tracks.matchAll(/<path class="e fail( ahead)?" data-a="([^"]*)" data-b="([^"]*)"/g)].map((m) => unescape(m[2]) + (m[1] ? '>' : '<') + unescape(m[3])).sort(),
        f.steps.filter((s) => s.on_fail).map((s) => s.name + (s.on_fail?.ahead ? '>' : '<') + s.on_fail?.step).sort(),
        name + ': ' + key + ': the ways back',
      );
    }
  });
}

// L1-L4: every file of every definition drawn with no step, which no file
// can be since spec refuses one, still writes both termini on both maps,
// joined by one track, with the glance, the strip and the spotlight card
// of each terminus. walk.component.ts draws one such file on its page.
for (const [name, d] of Object.entries(definitions)) {
  const { layout, marks, narrow, spotlight, wide, words } = lm;
  test(name + ': each file with no step draws both termini, joined by one track', () => {
    for (const [key, file] of Object.entries(d.files)) {
      const f = { ...file, steps: [], outputs: undefined };
      const at = name + ': ' + key + ' with no step: ';
      assert.deepEqual([...layout.of(f).order], ['inputs', 'outputs'], at + 'the line');
      const shown = marks.shownOf(['cond', 'state', 'life', 'facts']);
      const here = hereOf(d, d.folder ? key : d.root, []);
      assert.deepEqual(stepsOf(wide.stops(here, f, [], wide.columns(f), wide.laneGap(f), null, shown)), ['inputs', 'outputs'], at + 'the wide stops');
      assert.deepEqual(stepsOf(narrow.rows(here, f, [], 'inputs', shown)), ['inputs', 'outputs'], at + 'the narrow stops');
      const w = wide.lines(f, wide.columns(f), wide.laneGap(f));
      assert.deepEqual(all(w.tracks, /<path class="e main" data-a="([^"]*" data-b="[^"]*)"/g).map((x) => x.replace('" data-b="', '>')), ['inputs>outputs'], at + 'the track');
      assert.deepEqual(words.glance(f), ['no steps'], at + 'the glance');
      for (const id of ['inputs', 'outputs']) {
        assert.ok(spotlight.strip(f, [], id).html.includes('<b class="nm">' + id + '</b>'), at + 'the strip of ' + id);
        assert.ok(spotlight.card(here, f, [], id, true).startsWith('<div class="spot" data-spot="' + id + '"'), at + 'the card of ' + id);
      }
    }
  });
}

// keyTo is where the key k takes the focus from the stop at i of a line
// of n stops, worked out by hand: one along, held at the termini, or to a
// terminus.
const keyTo: Record<string, (i: number, n: number) => number> = {
  ArrowRight: (i, n) => Math.min(i + 1, n - 1),
  ArrowDown: (i, n) => Math.min(i + 1, n - 1),
  ArrowLeft: (i) => Math.max(i - 1, 0),
  ArrowUp: (i) => Math.max(i - 1, 0),
  Home: () => 0,
  End: (_i, n) => n - 1,
};

for (const [name, d] of Object.entries(definitions)) {
  const { address, layout, nav } = lm;

  test(name + ': at every route the keys walk the line, Escape ends what is picked in order, and a dive and Back come back, with no page', () => {
    const seen: string[] = [];
    for (const { from, at } of routes(d)) {
      seen.push(at.join('/'));
      const f = fileAt(d, from, at);
      const order = [...layout.of(f).order];
      const where = name + ' at ' + (at.join('/') || 'the root') + ': ';
      const here = { ...address.start(d), file: from, at };
      const k = (id: string): string => [...at, id].join('/');
      for (const [i, id] of order.entries()) {
        for (const [key, to] of Object.entries(keyTo)) {
          const want = k(order[to(i, order.length)]);
          const free = nav.step(d, here, order, { type: 'key', key, from: id });
          assert.deepEqual({ ...free?.focus }, { to: 'stop', key: want }, where + key + ' from ' + id);
          assert.equal(free?.draw, false, where + key + ' from ' + id + ' draws');
          const held = nav.step(d, { ...here, sel: k(id) }, order, { type: 'key', key, from: id });
          assert.equal(held?.place.sel, want, where + key + ' from the picked ' + id);
          assert.deepEqual([...(held?.place.at ?? [])], at, where + key + ' from the picked ' + id);
          assert.equal(held?.history, 'replace', where + key + ' from the picked ' + id);
          assert.equal(nav.step(d, here, order, { type: 'key', key, from: id, shift: true }), null, where + 'shift+' + key);
        }
        // Escape: the card, then the spotlight, with the address read
        // back at each.
        const card = nav.step(d, { ...here, sel: k(id), card: true }, order, { type: 'escape', dialog: false });
        assert.ok(card, where + 'Escape on the card of ' + id);
        assert.equal(card.place.sel, k(id), where + 'Escape on the card of ' + id);
        assert.equal(card.place.card, false, where + 'Escape on the card of ' + id);
        const end = nav.step(d, card.place, order, { type: 'escape', dialog: false });
        assert.equal(end?.place.sel, null, where + 'Escape on ' + id);
        assert.deepEqual({ ...end?.focus }, { to: 'stop', key: k(id) }, where + 'Escape on ' + id);
        assert.equal(address.read(address.write(card.place, d), d).sel, k(id), where + 'the address of ' + id);
      }
      // Each nested chip dives with the focus on Back, and Back comes
      // back with it on Back, or at the root on the chip.
      for (const s of f.steps) {
        if (!s.runs || !d.files[s.runs.file]) continue;
        const into = [...at, s.name];
        const m = nav.step(d, { ...here, sel: k('inputs') }, order, { type: 'dive', at: into });
        assert.ok(m, where + 'the dive into ' + s.name);
        assert.deepEqual([...m.place.at], into, where + 'the dive into ' + s.name);
        assert.equal(m.place.sel, null, where + 'the dive into ' + s.name);
        assert.deepEqual({ ...m.focus }, { to: 'back' }, where + 'the dive into ' + s.name);
        assert.deepEqual([...address.read(address.write(m.place, d), d).at], into, where + 'the address of the dive into ' + s.name);
        const back = nav.step(d, m.place, [...layout.of(fileAt(d, from, into)).order], { type: 'dive', at });
        assert.deepEqual([...(back?.place.at ?? [])], at, where + 'Back from ' + s.name);
        assert.deepEqual({ ...back?.focus }, at.length ? { to: 'back' } : { to: 'nest', key: into.join('/') }, where + 'Back from ' + s.name);
      }
    }
    if (name === shared) assert.ok(seen.includes('one/down') && seen.includes('two/down'), 'the moves at both routes to the shared leaf');
  });
}

// fileAt is the file of d at the end of the dive at from the file from,
// which the walk of routes found.
function fileAt(d: Definition, from: string, at: string[]): FileDef {
  let f = d.files[from];
  for (const name of at) f = d.files[f.steps.find((s) => s.name === name)?.runs?.file ?? ''];
  assert.ok(f, 'no file at ' + at.join('/'));
  return f;
}

type StepDef = looprail.linemap.data.StepDef;

// stagesOf are the stages of the steps of f, worked out from the needs
// alone, as rows.ts works them out for the same checks of a page: one
// past the last of the needs that are steps of f.
function stagesOf(f: FileDef): Map<string, number> {
  const byName = new Map(f.steps.map((s) => [s.name, s]));
  const out = new Map<string, number>();
  const of = (name: string, seen = new Set<string>()): number => {
    const known = out.get(name);
    if (known !== undefined) return known;
    if (seen.has(name)) return 1;
    seen.add(name);
    const g = 1 + Math.max(0, ...(byName.get(name)?.needs ?? []).filter((n) => byName.has(n)).map((n) => of(n, seen)));
    out.set(name, g);
    return g;
  };
  for (const s of f.steps) of(s.name);
  return out;
}

// remarkKeys are the keys a step's card lists after its order, in the
// card's order, and remarkText what the file wrote for each.
function remarkKeys(s: StepDef): string[] {
  const has = (k: string): boolean => s.keys.some((x) => x.key === k);
  return [
    s.when !== undefined && 'when',
    s.until && 'until',
    s.timeout && 'timeout',
    has('accept_exit') && 'accept_exit',
    s.on_fail && 'on_fail',
    s.for_each && 'for_each',
    has('cwd') && 'cwd',
    s.agent && 'agent',
    s.brief && 'brief',
    s.runs && 'looprail',
  ].filter((k): k is string => typeof k === 'string');
}
function remarkText(s: StepDef, k: string): string {
  const key = s.keys.find((x) => x.key === k);
  const written: Record<string, string | undefined> = { when: s.when, until: s.until?.text, timeout: s.timeout, for_each: s.for_each?.text, brief: s.brief?.path, looprail: s.runs?.path };
  return String(written[k] ?? (key ? key.text : ''));
}

for (const [name, d] of Object.entries(definitions)) {
  const { address, layout, marks, narrow, spotlight } = lm;
  const none = marks.shownOf([]);

  test(name + ': the strip and the spotlight card of every stop at every route', () => {
    for (const { file: key, from, at } of routes(d)) {
      const f = d.files[key];
      const order = [...layout.of(f).order];
      const byName = new Map(f.steps.map((s) => [s.name, s]));
      const stage = stagesOf(f);
      const k = (id: string): string => [...at, id].join('/');
      for (const [i, id] of order.entries()) {
        const s = byName.get(id);
        const when = key + ' at ' + (at.join('/') || 'the root') + ', ' + id + ': ';

        // B4: Spotlight, its shape, its name, where it sits, and ← → ✕,
        // with no stop before the first or after the last.
        const strip = spotlight.strip(f, at, id);
        assert.ok(strip.className.startsWith('lmap-strip lmap-now'), when + strip.className);
        const where = s ? 'step ' + s.number + ' of ' + f.steps.length : id === 'inputs' ? 'where the line starts' : 'where the line ends';
        assert.match(strip.html, /<span class="cap">Spotlight<\/span><span class="pk-i"><svg /, when + 'the strip');
        assert.ok(strip.html.includes('<b class="nm">' + id + '</b><span class="pk-w">' + where + '</span>'), when + 'the strip names ' + text(strip.html));
        const nav = (role: string): string => /<button class="lmap-btn" type="button" data-role="([a-z]+)"([^>]*)>([^<]*)<\/button>/g.exec(strip.html.slice(strip.html.indexOf('data-role="' + role + '"') - 50))?.[0] ?? '';
        const [prev, next, end] = ['prev', 'next', 'clear'].map(nav);
        assert.ok(prev.endsWith('>←</button>') && next.endsWith('>→</button>') && end.endsWith('>✕</button>'), when + 'the strip buttons ' + [prev, next, end].join(' '));
        assert.equal(/ data-key="([^"]*)"/.exec(prev)?.[1] ?? null, i ? k(order[i - 1]) : null, when + '←');
        assert.equal(prev.includes(' disabled'), i === 0, when + '← disabled');
        assert.equal(/ data-key="([^"]*)"/.exec(next)?.[1] ?? null, i < order.length - 1 ? k(order[i + 1]) : null, when + '→');
        assert.equal(next.includes(' disabled'), i === order.length - 1, when + '→ disabled');

        for (const named of [true, false]) {
          const card = spotlight.card(hereOf(d, from, at), f, at, id, named);
          const as = when + (named ? 'the named card: ' : 'the card: ');
          // P1, P3: a group of its stop, with ✕.
          assert.ok(card.startsWith('<div class="spot" data-spot="' + k(id) + '" role="group" aria-label="' + id + ', in the spotlight"'), as + card.slice(0, 120));
          assert.ok(card.includes('<button class="lmap-btn sp-x" type="button" data-clear aria-label="End the spotlight" title="End the spotlight (Esc)">✕</button>'), as + 'the ✕');
          // P2: the head row of shape, name and kind only when named.
          assert.equal(/<p class="sp-h k-[^"]*"><span class="pk-i"><svg [^]*?<\/span><b class="nm">([^<]*)<\/b><span class="pill /.exec(card)?.[1] ?? null, named ? id : null, as + 'the head row');
          // P4: the description, or what a terminus is.
          const describe = s ? s.description || '' : id === 'inputs' ? 'What ' + f.name + ' takes in.' : 'What a run gives back.';
          assert.equal(text(/<p class="sp-d">([^]*?)<\/p>/.exec(card)?.[1] ?? ''), describe, as + 'the description');
          // P5, P6: needs, unlocks and at once with, as links, then the
          // remarks; a terminus lists none.
          const dl = /<dl class="sp-f">([^]*)<\/dl>/.exec(card)?.[1] ?? '';
          const rows = dl
            .split('<div><dt>')
            .slice(1)
            .map((r): [string, string] => {
              const [dt, rest] = r.split('</dt><dd>');
              return [unescape(dt), rest.replace(/<\/dd><\/div>$/, '')];
            });
          if (!s) {
            assert.deepEqual(rows, [], as + 'a terminus lists rows');
          } else {
            const peers = f.steps.filter((o) => o.name !== id && stage.get(o.name) === stage.get(id)).map((o) => o.name);
            const want: [string, string[]][] = [
              ['needs', s.needs],
              ['unlocks', f.steps.filter((o) => o.needs.includes(id)).map((o) => o.name)],
              ...(peers.length ? [['at once with', peers] as [string, string[]]] : []),
            ];
            assert.deepEqual(
              rows.slice(0, want.length).map((r) => r[0]),
              want.map((r) => r[0]),
              as + 'the rows of its order',
            );
            for (const [j, [row, list]] of want.entries()) {
              const dd = rows[j][1];
              assert.deepEqual(text(dd) === 'nothing' ? [] : all(dd, /<a class="sl" [^>]*data-key="([^"]*)"/g), list.map(k), as + 'the links of ' + row);
              // Each link's address reads back to its stop, at this route:
              // a leaf reached by two routes has two addresses.
              for (const [href, key] of linksOf(dd)) {
                const got = address.read(href, d);
                assert.equal(got.sel, key, as + row + ': ' + href);
                assert.deepEqual([...got.at], at, as + row + ': ' + href);
                assert.equal(got.page, 'map', as + row + ': ' + href);
                assert.equal(got.file, from, as + row + ': ' + href);
              }
            }
            const remarks = rows.slice(want.length);
            assert.deepEqual(
              remarks.map((r) => r[0]),
              remarkKeys(s),
              as + 'the remarks',
            );
            for (const [r, dd] of remarks) {
              const t = remarkText(s, r);
              const masked = t.includes(d.hidden);
              assert.equal(dd.includes('class="t-hid"'), masked, as + r + ' shows its mask as ' + dd);
              if (r === 'on_fail') assert.equal(text(dd), (s.on_fail?.step ?? '') + (s.on_fail?.max_loops ? ' · max_loops ' + s.on_fail.max_loops : ''), as + r);
              else if (r === 'agent') assert.equal(text(dd), s.agent, as + r);
              else if (!masked) {
                assert.ok(t.includes(text(dd).replace(/^"|"$/g, '')), as + r + ' reads ' + JSON.stringify(text(dd)) + ', not as written: ' + JSON.stringify(t));
                assert.ok(dd.includes('<code class="hl"><span class="hl">'), as + r + ' does not go through syntax.ts');
              }
            }
          }
          // P7: the state chips are buttons, the whole state file a span.
          const chips = /<p class="chips">([^]*?)<\/p>/.exec(card)?.[1] ?? '';
          const got = [...chips.matchAll(/<button type="button" class="sc" data-state="([^"]*)"[^>]*>(<i>([^<]*)<\/i>|<svg)/g)].map((m) => (m[3] ?? 'eye') + unescape(m[1]));
          const want = s ? [...s.state_update.map((u) => (u.how === 'set' ? '=' : '+') + u.name), ...[...new Set(s.reads.filter((r) => r.scope === 'state').map((r) => r.name))].map((n) => 'eye' + n)] : [];
          assert.deepEqual(got, want, as + 'the state chips');
          assert.equal(count(chips, /<span class="sc imp"/g), s?.reads_state_file ? 1 : 0, as + 'the whole state file');
          // P8: Full card and TOML open its card.
          assert.ok(
            card.endsWith('<p class="sp-b"><button class="lmap-btn" type="button" data-card="' + k(id) + '">Full card</button><button class="lmap-btn" type="button" data-card="' + k(id) + '" data-view="toml">TOML</button></p></div>'),
            as + 'the card buttons',
          );
        }

        // P1: on the narrow map the card is the next sibling of its row.
        const rows = narrow.rows(hereOf(d, from, at), f, at, k(id), none);
        assert.equal(count(rows, /<div class="spot" /g), 1, when + 'the narrow spotlight cards');
        const own = rows.indexOf(' data-key="' + k(id) + '" data-step="');
        assert.ok(own > 0 && rows.slice(rows.indexOf('</button>', own) + 9).startsWith('<div class="spot" data-spot="' + k(id) + '"'), when + 'the narrow card is not right after its row');
      }
    }
  });
}

registered = true;
