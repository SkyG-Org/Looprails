// The rows of VISUALS.md that the renderers write as markup, held on every
// file of every definition TestLineModels draws, from each file a page
// can start from, at every route a dive reaches it by, with no page, no
// window and no event: the strips (B3, B5), the trail (T1-T3), the key to
// the map (G1-G5), the State page (SP1-SP9), the Setup page (U1-U17), and
// the full card of every stop and of the overview in both views (K2-K12,
// V1-V5). Each renderer is given the document and the place it draws
// from, as the page gives them (address.Here), and jsdom's parser, with
// no window and no script, reads what it wrote.
//
// What each row expects is worked out from the document on its own, not by
// the module that draws it: the stages from the needs, the blocks from the
// tables, the lines from the source. Every step link's address is read
// back to the stop it names, at its own route, so a leaf two routes reach
// has two addresses, and no masked value shows but as the placeholder.
// examples holds some rows to values written out by hand. TestLineModels
// fails a row no input exercises, and TestEveryRowHasAnOwner reads the ids
// of the table checks.
//
// What only a page holds, the clicks, the keys, the focus and what the
// maps draw by measuring, is walk.component.ts's and rows.ts's.
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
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
type StepDef = looprail.linemap.data.StepDef;
type Span = looprail.linemap.data.Span;
type Here = looprail.linemap.address.Here;
type Place = looprail.linemap.address.Place;

const file = process.env.LOOPRAIL_FIXTURES;
if (!file) throw Error('LOOPRAIL_FIXTURES must name the fixtures the Go test drew');
const definitions = (JSON.parse(fs.readFileSync(file, 'utf8')) as { definitions: Record<string, Definition> }).definitions;

// lm is the line map's modules, loaded once with no document and a theme
// that fills every kind; LOOPRAIL_FAULT changes one of them, as load.ts
// says.
const root = load(
  'common/escape',
  'common/kit',
  'linemap/data',
  'linemap/syntax',
  'linemap/source',
  'linemap/address',
  'linemap/nav',
  'linemap/layout',
  'linemap/words',
  'linemap/marks',
  'linemap/card',
  'linemap/spotlight',
  'linemap/trail',
  'linemap/state-page',
  'linemap/setup-page',
  'linemap/legend',
);
Object.assign(globalsOf(root), { document: { documentElement: {} }, getComputedStyle: () => ({ getPropertyValue: () => '#123456' }) });
const lm = root.linemap;
const { address } = lm;

// parse reads markup with jsdom's parser, in a document of its own in
// which no script runs.
const modules = process.env.LOOPRAIL_PAGE_MODULES;
if (!modules || !path.isAbsolute(modules)) throw Error('LOOPRAIL_PAGE_MODULES must be an absolute directory');
const { JSDOM } = createRequire(import.meta.url)(path.join(modules, 'jsdom')) as { JSDOM: { fragment(html: string): DocumentFragment } };
const parse = (html: string): DocumentFragment => JSDOM.fragment(html);
const $$ = (el: ParentNode, sel: string): Element[] => [...el.querySelectorAll(sel)];
const one = (el: ParentNode, sel: string, what: string): Element => {
  const got = el.querySelector(sel);
  assert.ok(got, what + ': no ' + sel);
  return got;
};
const text = (el: Element | null | undefined): string => el?.textContent ?? '';
const flat = (el: Element | null | undefined): string => text(el).replace(/\s+/g, ' ').trim();

// What a row expects, from the document alone.
const base = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() || p;
const many = (n: number, one: string, more: string): string => n + ' ' + (n === 1 ? one : more);
const some = (n: number, one: string, more: string): string => (n ? many(n, one, more) : '');
const stepOf = (f: FileDef | null | undefined, name: string): StepDef | undefined => f?.steps.find((s) => s.name === name);
const label = (f: FileDef): string => (f.format === 'json' ? 'JSON' : 'TOML');

// stagesOf is the stage of each step of f, from its needs alone: one past
// the last of those that are steps of f.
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

// capOf is the lowest max_parallel of the limits s counts against, and
// atOnceOf what the file says a for_each of s runs at once, else null.
function capOf(f: FileDef, s: StepDef): number | null {
  const caps = (f.limits || []).filter((l) => s.limit_keys.includes(l.key) && l.max_parallel > 0).map((l) => l.max_parallel);
  return caps.length ? Math.min(...caps) : null;
}
function atOnceOf(f: FileDef, s: StepDef): number | null {
  if (!s.for_each || s.runs || s.kind === 'looprail') return null;
  const caps = [capOf(f, s), s.for_each.max_items ?? null].filter((n): n is number => n !== null);
  return caps.length ? Math.min(...caps) : null;
}

// travels are the outputs of f that steps of two or more later stages
// read, as step.output.
function travels(f: FileDef): string[] {
  if (!f.steps.length) return [];
  const stage = stagesOf(f);
  return f.steps.flatMap((s) =>
    s.outputs
      .filter((o) => new Set(o.read_by.map((r) => stage.get(r)).filter((g) => g !== undefined && g > (stage.get(s.name) || 0))).size >= 2)
      .map((o) => s.name + '.' + o.name),
  );
}

// others are the tables of f the Setup page shows as their own lines.
const others = (f: FileDef): { name: string; source_span: Span }[] => (f.tables || []).filter((t) => t.name !== 'metadata' && t.name !== 'config');

// remarkKeys are the keys the cards list after a step's order, in order.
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

// confKeys are the rows of a step's Configuration, in order (K5, 7.1).
function confKeys(f: FileDef, s: StepDef): string[] {
  const out: string[] = [];
  const api = s.kind === 'api';
  for (const k of remarkKeys(s)) {
    if (api && k === 'timeout') continue;
    out.push(k);
    const a = k === 'agent' ? (f.agents || []).find((x) => x.name === s.agent) : undefined;
    if (a) out.push('lifetime', ...(a.llm.length ? ['llm'] : []));
  }
  const first = api ? ['method', 'url', 'headers', 'body', 'timeout', 'retries', 'retry_delay'] : ['method', 'url', 'run', 'input', 'ask'];
  const rest: string[] = [];
  for (const k of s.keys) if (!rest.includes(k.key) && k.key !== 'accept_exit' && k.key !== 'cwd') rest.push(k.key);
  if (api && s.timeout && !rest.includes('timeout')) rest.push('timeout');
  const at = (k: string): number => (first.includes(k) ? first.indexOf(k) : first.length);
  return out.concat(rest.sort((a, b) => at(a) - at(b)));
}

const refName = (r: StepDef['reads'][number]): string =>
  r.scope === 'steps' ? ['steps', r.step, r.field || 'outputs', r.name].filter(Boolean).join('.') : r.name ? r.scope + '.' + r.name : r.scope;

// Route is a file a page starts from, from, and the dive at that reaches
// the file f of it.
interface Route {
  name: string;
  d: Definition;
  from: string;
  at: string[];
  f: FileDef;
}

// fileAt is the file of d at the end of the dive at from the file from.
function fileAt(d: Definition, from: string, at: string[]): FileDef {
  let f = d.files[from];
  for (const name of at) f = d.files[stepOf(f, name)?.runs?.file ?? ''];
  assert.ok(f, 'no file at ' + at.join('/'));
  return f;
}

// routesOf are the routes of d: from each file its page can start from,
// the folder's loaded files or the root, every dive, depth first, a cycle
// failing.
function routesOf(name: string, d: Definition): Route[] {
  const out: Route[] = [];
  const starts = d.folder ? d.folder.entries.filter((e) => e.key && d.files[e.key]).map((e) => e.key!) : [d.root];
  for (const from of starts) {
    const ancestors = new Set<string>();
    const visit = (key: string, at: string[]): void => {
      assert.ok(!ancestors.has(key), name + ': a cycle at ' + at.join('/'));
      ancestors.add(key);
      out.push({ name, d, from, at, f: d.files[key] });
      for (const s of d.files[key].steps) if (s.runs && d.files[s.runs.file]) visit(s.runs.file, [...at, s.name]);
      ancestors.delete(key);
    };
    visit(from, []);
  }
  return out;
}

// loading holds what threw as the suite made its routes and ran its
// checks, outside any check: node --test --test-isolation=none, as the
// component tests run, passes a file that throws as it registers its
// tests, with every test after the throw left out.
const loading: string[] = [];
const routes = Object.entries(definitions).flatMap(([name, d]) => {
  try {
    return routesOf(name, d);
  } catch (e) {
    loading.push(name + ': ' + String(e instanceof Error ? e.stack : e));
    return [];
  }
});
const where = (r: Route): string => r.name + (r.d.folder ? ' from ' + r.from : '') + ' at ' + (r.at.join('/') || 'the root');
const placeOf = (r: Route, o: Partial<Place> = {}): Place => ({ ...address.start(r.d), file: r.from, at: [...r.at], ...o });
const hereOf = (r: Route, o: Partial<Place> = {}): Here => ({ d: r.d, place: placeOf(r, o) });
const key = (at: string[], id: string): string => [...at, id].join('/');
const order = (f: FileDef): string[] => ['inputs', ...[...f.steps].sort((a, b) => (stagesOf(f).get(a.name) || 0) - (stagesOf(f).get(b.name) || 0)).map((s) => s.name), 'outputs'];

// linked holds every step link in el to its address: the Line map, from
// the route's file, at the dive its key names, with its stop picked; and
// answers their keys, in order.
function linked(r: Route, el: ParentNode, what: string, sel = 'a.sl[data-key]'): string[] {
  return $$(el, sel).map((a) => {
    const k = a.getAttribute('data-key') || '';
    const href = a.getAttribute('href') || '';
    const got = address.read(href, r.d);
    const at = k.split('/').slice(0, -1);
    assert.equal(got.page, 'map', what + ': ' + href);
    assert.equal(got.file, r.from, what + ': ' + href);
    assert.deepEqual([...got.at], at, what + ': ' + href);
    assert.equal(got.sel, k, what + ': ' + href);
    return k;
  });
}

// unmasked fails when el shows the placeholder of a masked value other
// than as the placeholder's own span.
function unmasked(r: Route, el: ParentNode, what: string): void {
  const h = r.d.hidden;
  if (!h) return;
  const n = (t: string): number => t.split(h).length - 1;
  const all = n(el.textContent || '');
  if (!all) return;
  assert.equal($$(el, '.t-hid').reduce((m, x) => m + n(text(x)), 0), all, what + ': a masked value shows as text');
}

// figures holds the figures in el of the TOML view to spans of f, in file
// order: the caption, the gutter, and the lines of the masked source.
function figures(r: Route, el: ParentNode, spans: (Span | undefined)[], what: string): number {
  const f = r.f;
  const want = spans.filter((s): s is Span => !!s && s.start > 0 && s.end >= s.start).sort((a, b) => a.start - b.start);
  const got = $$(el, 'figure.srcf');
  assert.equal(got.length, want.length, what + ': the figures');
  const lines = f.source.split('\n');
  for (const [i, sp] of want.entries()) {
    const fig = got[i];
    assert.equal(flat(fig.querySelector('figcaption')), f.path + ' · lines ' + sp.start + ' to ' + sp.end, what + ': the caption');
    const mine = lines.slice(sp.start - 1, sp.end);
    const gut = one(fig, 'pre.gut', what);
    assert.equal(gut.getAttribute('aria-hidden'), 'true', what + ': the gutter');
    assert.equal(text(gut), mine.map((_, j) => sp.start + j).join('\n'), what + ': the gutter');
    const code = one(fig, 'pre.code', what);
    assert.equal(code.getAttribute('tabindex'), '0', what + ': the lines take no focus');
    assert.equal(text(code), mine.join('\n'), what + ': the lines');
    if (mine.join('').trim()) assert.ok(code.querySelector('.hl'), what + ': the lines are not coloured');
    const masks = mine.join('\n').split(r.d.hidden).length - 1;
    assert.equal(r.d.hidden ? $$(code, '.t-hid').length : 0, r.d.hidden ? masks : 0, what + ': the masked values');
  }
  return want.length;
}

// Card is the full card of a stop of a route, or its overview for id
// null, in a view, as the page writes it.
interface Card {
  r: Route;
  id: string | null;
  s?: StepDef;
  view: 'card' | 'toml';
  el: DocumentFragment;
  what: string;
}

// cards are the full cards of r: of each stop, then the overview, each
// in both views.
function* cards(r: Route): Generator<Card> {
  for (const view of ['card', 'toml'] as const) {
    for (const id of [...order(r.f), null]) {
      const h = hereOf(r, { sel: id ? key(r.at, id) : null, card: !!id, view });
      const el = parse(lm.card.of(h, r.f, id));
      yield { r, id, s: id ? stepOf(r.f, id) : undefined, view, el, what: where(r) + ', the ' + view + ' of ' + (id || 'the overview') };
    }
  }
}

// section is the section of the card titled title, or null.
const section = (c: Card, title: string): Element | null => $$(c.el, 'section.sec').find((s) => text(s.querySelector(':scope > h3')) === title) ?? null;
const dts = (el: Element | null): string[] => (el ? $$(el, ':scope > dl > div > dt').map(text) : []);
const dd = (el: Element, name: string): Element | undefined => $$(el, ':scope > dl > div').find((d) => text(d.querySelector('dt')) === name)?.querySelector('dd') ?? undefined;

// Each check holds its row on one route, or one card, and says whether
// the input had anything of the row to hold.
type RouteCheck = (r: Route) => boolean;
type CardCheck = (c: Card) => boolean;

const rows: Record<string, RouteCheck> = {
  // The glance, from the stages and the steps alone.
  B3: (r) => {
    const { f } = r;
    const strip = lm.spotlight.strip(f, r.at, null);
    assert.equal(strip.className, 'lmap-strip lmap-glance', where(r));
    const stage = stagesOf(f);
    const S = Math.max(0, ...stage.values());
    const per = [...stage.values()].reduce((m, g) => m.set(g, (m.get(g) || 0) + 1), new Map<number, number>());
    const most = Math.max(1, ...per.values(), ...f.steps.map((s) => atOnceOf(f, s) || 0));
    const kind = (k: string): number => f.steps.filter((s) => s.kind === k).length;
    const want = [
      f.steps.length ? many(f.steps.length, 'step', 'steps') + ' in ' + many(S, 'stage', 'stages') : 'no steps',
      most > 1 ? 'up to ' + most + ' at once' : '',
      some(f.steps.filter((s) => s.gate).length, 'gate', 'gates'),
      some(f.steps.filter((s) => s.on_fail && !s.on_fail.ahead).length, 'way back', 'ways back'),
      some(f.steps.filter((s) => s.on_fail?.ahead).length, 'way on', 'ways on'),
      some(kind('human'), 'ask of a person', 'asks of a person'),
      some(kind('looprail'), 'nested looprail', 'nested looprails'),
    ].filter(Boolean);
    assert.equal(text(parse(strip.html).querySelector('p.gl')), want.join(' · '), where(r) + ': the glance');
    return true;
  },
  B5: (r) => {
    for (const k of r.f.state || []) {
      const strip = lm.spotlight.strip(r.f, r.at, null, k.name);
      assert.ok(strip.className.includes('lmap-marked'), where(r) + ': ' + strip.className);
      const el = parse(strip.html);
      assert.equal(text(el.querySelector('.pk-n')), 'Marked' + 'the steps that set, append or read state.' + k.name, where(r) + ': the marked strip');
      assert.equal(one(el, 'button[data-role="clear"]', where(r)).getAttribute('aria-label'), 'Clear the marks', where(r));
    }
    return !!r.f.state?.length;
  },
  // The trail bar: Back to the level above, then the root and each level.
  T1: (r) => {
    const bar = lm.trail.bar(r.d, placeOf(r));
    if (!r.at.length) {
      assert.equal(bar, '', where(r) + ': a bar at the root');
      return false;
    }
    const back = one(parse(bar), 'button.lmap-back', where(r));
    const up = r.at.slice(0, -1);
    assert.equal(back.getAttribute('data-at'), up.join('/'), where(r) + ': Back');
    const above = up.length ? base(stepOf(fileAt(r.d, r.from, up.slice(0, -1)), up[up.length - 1])?.runs?.path || '') : r.d.files[r.from].name;
    assert.equal(back.getAttribute('aria-label'), 'Back to ' + above, where(r) + ': Back');
    return true;
  },
  T2: (r) => {
    if (!r.at.length) return false;
    const el = parse(lm.trail.bar(r.d, placeOf(r)));
    const crumbs = $$(el, 'nav.trail > .crumb, nav.trail > a.crumb');
    assert.equal(crumbs.length, r.at.length + 1, where(r) + ': the crumbs');
    assert.equal(text(crumbs[0]), r.d.files[r.from].name, where(r) + ': the root crumb');
    assert.equal(crumbs[0].getAttribute('data-at'), '', where(r) + ': the root crumb');
    for (const [i, name] of r.at.entries()) {
      const at = r.at.slice(0, i + 1);
      const c = crumbs[i + 1];
      assert.equal(text(c.querySelector('.tr-s')), name, where(r) + ': crumb ' + i);
      assert.equal(text(c.querySelector('.tr-f')), base(stepOf(fileAt(r.d, r.from, r.at.slice(0, i)), name)?.runs?.path || ''), where(r) + ': crumb ' + i);
      const last = i === r.at.length - 1;
      assert.equal(!!c.querySelector('b[aria-current="location"]'), last, where(r) + ': the current crumb');
      if (last) continue;
      const a = one(c, 'a[data-at]', where(r));
      assert.equal(a.getAttribute('data-at'), at.join('/'), where(r) + ': crumb ' + i);
      const got = address.read(a.getAttribute('href') || '', r.d);
      assert.deepEqual([...got.at], at, where(r) + ': crumb ' + i + ' goes to its level');
      assert.equal(got.sel, null, where(r) + ': crumb ' + i + ' picks nothing');
    }
    for (const a of [crumbs[0], ...$$(el, 'nav.trail a[data-at]')]) assert.equal(address.read(a.getAttribute('href') || '', r.d).file, r.from, where(r) + ': a crumb leaves its file');
    return true;
  },
  T3: (r) => {
    const head = lm.trail.childHead(r.d, r.from, r.at);
    if (!r.at.length) {
      assert.equal(head, '', where(r) + ': a child head at the root');
      return false;
    }
    const s = stepOf(fileAt(r.d, r.from, r.at.slice(0, -1)), r.at[r.at.length - 1]);
    assert.ok(s);
    const el = parse(head);
    const t = flat(el.querySelector('.lmap-child-t'));
    const often = s.for_each ? 'once for each item of ' + s.for_each.text + (s.for_each.max_items !== undefined ? ' (at most ' + s.for_each.max_items + ')' : '') + ', all at once' : 'once';
    assert.equal(t, s.name + ' runs ' + r.f.name + ' ' + often, where(r) + ': the child head');
    const statics = (r.f.inputs || []).filter((i) => i.group === 'static').length;
    assert.equal(flat(el.querySelector('.lmap-child-p')), r.f.path + ' · ' + many(r.f.steps.length, 'step', 'steps') + ' · ' + many(statics, 'input', 'inputs'), where(r) + ': the child head');
    return true;
  },
  // The key to the map.
  G1: (r) => {
    const el = parse(lm.legend.html(r.f, false));
    const det = one(el, 'details', where(r));
    assert.ok(!det.hasAttribute('open'), where(r) + ': the key is open');
    assert.equal(text(det.querySelector('summary')), 'Key to the map', where(r));
    assert.ok(parse(lm.legend.html(r.f, true)).querySelector('details[open]'), where(r) + ': the key does not stay open');
    return true;
  },
  G2: (r) => {
    const el = parse(lm.legend.html(r.f, false));
    const kinds = [...new Set(['inputs', ...r.f.steps.map((s) => s.kind)])];
    const items = $$(el, '.lg[data-group="Kinds"] .lgi');
    assert.deepEqual(items.map(text), kinds, where(r) + ': the kinds');
    for (const [i, k] of kinds.entries()) assert.ok(items[i].querySelector(':scope > span.k-' + k + ' svg'), where(r) + ': the shape of ' + k);
    return true;
  },
  G3: (r) => {
    const items = $$(parse(lm.legend.html(r.f, false)), '.lg[data-group="Tracks"] .lgi');
    assert.deepEqual(items.map((i) => i.querySelector('path')?.getAttribute('class')), ['e main', 'e thin', 'e skip', 'e fail'], where(r) + ': the tracks');
    return true;
  },
  G4: (r) => {
    const items = $$(parse(lm.legend.html(r.f, false)), '.lg[data-group="Marks"] .lgi').map(text);
    assert.deepEqual(items, ['fork: start together', 'join: needs all', 'gate: passes on what it accepts', 'dashed ring: has a when', "1the step's place in the file"], where(r) + ': the marks');
    return true;
  },
  G5: (r) => {
    const items = $$(parse(lm.legend.html(r.f, false)), '.lg[data-group="State"] .lgi .sm').map((m) => m.getAttribute('class'));
    assert.deepEqual(items, ['sm w', 'sm w', 'sm r', 'sm im', 'sm o'], where(r) + ': the state marks');
    return true;
  },
  // The State page of the looprail shown.
  SP1: (r) => {
    const el = statePage(r);
    const head = one(el, '.lmap-phead[data-head="state"]', where(r));
    assert.equal(text(head.querySelector('h2')), 'State', where(r));
    const want = (r.f.state || []).length ? 'The [state.*] keys ' + r.f.name + ' keeps across its steps, and the steps that touch each.' : r.f.name + ' keeps no state.';
    assert.equal(text(head.querySelector('p')), want, where(r) + ': the sentence');
    assert.deepEqual(
      $$(el, 'li.skey').map((li) => li.getAttribute('data-state')),
      (r.f.state || []).map((k) => k.name),
      where(r) + ': the keys',
    );
    return true;
  },
  SP2: (r) => stateKeys(r, (k, li, what) => assert.equal(text(li.querySelector('.inhead .inname')), 'state.' + k.name, what)),
  SP3: (r) =>
    stateKeys(r, (k, li, what) => {
      const b = one(li, 'button[data-touch]', what);
      assert.equal(b.getAttribute('data-touch'), k.name, what);
      assert.equal(text(b), 'Steps on the map', what);
    }),
  SP4: (r) => stateKeys(r, (k, li, what) => assert.equal(li.querySelector(':scope > .idesc')?.textContent ?? null, k.description ?? null, what + ': the description')),
  SP5: (r) =>
    stateKeys(r, (k, li, what) => {
      const row = one(li, '[data-row="written"] dd', what);
      const want = [...k.set_by, ...k.appended_by];
      assert.deepEqual(linked(r, row, what), want.map((n) => key(r.at, n)), what + ': written by');
      if (!want.length) assert.equal(flat(row), 'no step', what);
    }),
  SP6: (r) =>
    stateKeys(r, (k, li, what) => {
      const row = one(li, '[data-row="read"] dd', what);
      const want = [...k.read_by, ...k.file_read_by];
      assert.deepEqual(linked(r, row, what), want.map((n) => key(r.at, n)), what + ': read by');
      if (!want.length) assert.equal(flat(row), 'no step', what);
      assert.equal(text(row).includes('in a template'), k.read_by.length > 0, what);
      assert.equal(text(row).includes('read the whole state file'), k.file_read_by.length > 0, what);
    }),
  SP7: (r) =>
    stateKeys(r, (k, li, what) => {
      const row = li.querySelector('[data-row="output"] dd');
      assert.equal(!!row, k.outputs.length > 0, what + ': the output row');
      if (row) {
        assert.deepEqual(linked(r, row, what), k.outputs.map(() => key(r.at, 'outputs')), what + ': the outputs');
        assert.deepEqual($$(row, 'a.sl').map(text), k.outputs.map((o) => 'outputs.' + o), what + ': the outputs');
      }
    }),
  SP8: (r) =>
    stateKeys(r, (k, li, what) => {
      const det = one(li, ':scope > details.sch', what);
      assert.ok(!det.hasAttribute('open'), what + ': the lines are not folded');
      assert.equal(text(det.querySelector('summary')), label(r.f), what);
      figures(r, det, [k.source_span], what);
    }),
  SP9: (r) => {
    for (const k of r.f.state || []) {
      const html = lm.statePage.page(hereOf(r, { page: 'state', state: k.name }), r.f);
      assert.deepEqual(
        [...html.matchAll(/<li class="skey on" data-state="([^"]*)"/g)].map((m) => unescape(m[1])),
        [k.name],
        where(r) + ': the key ringed',
      );
      assert.equal(html.split('<li class="skey').length - 1, r.f.state?.length, where(r) + ': the keys');
    }
    return !!r.f.state?.length;
  },
  // The Setup page of the looprail shown.
  U1: (r) => {
    const el = setup(r);
    const want: string[] = [];
    if (r.f.tmpdirs?.length) want.push('Temp folders · [config.tmpdirs]');
    if (r.f.config?.length) want.push('Config · [config]');
    want.push('Environment and secrets');
    if (r.f.inputs?.length) want.push('Inputs · [inputs.*]');
    if (travels(r.f).length) want.push('Values that travel');
    if (r.f.limits?.length) want.push('Limits · [limits.*]');
    if (r.f.agents?.length) want.push('Named agents · [agents.*]');
    if (r.f.operator) want.push('Operator · [operator]');
    if (r.f.outputs?.length) want.push('Outputs · [outputs.*]');
    for (const t of others(r.f)) want.push('[' + t.name + ']');
    assert.deepEqual($$(el, '.groups > .group > h3').map(flat), want, where(r) + ': the blocks');
    const head = one(el, '.lmap-phead[data-head="setup"]', where(r));
    assert.equal(flat(head.querySelector('p')), 'What ' + r.f.name + ', ' + base(r.f.path) + ', sets up around its steps.', where(r));
    unmasked(r, el, where(r) + ', Setup');
    return true;
  },
  U2: (r) => {
    const g = block(r, 'config.tmpdirs');
    assert.equal(!!g, !!r.f.tmpdirs?.length, where(r) + ': the Temp folders block');
    if (g) assert.deepEqual($$(g, '.inname').map(text), r.f.tmpdirs, where(r) + ': the temp folders');
    return !!g;
  },
  U3: (r) => {
    const g = block(r, 'config');
    assert.equal(!!g, !!r.f.config?.length, where(r) + ': the Config block');
    if (g) assert.deepEqual(dts(g), (r.f.config || []).map((c) => c.key), where(r) + ': the config');
    return !!g;
  },
  U4: (r) => {
    const g = block(r, 'inputs');
    assert.equal(!!g, !!r.f.inputs?.length, where(r) + ': the Inputs block');
    if (!g) return false;
    const lis = $$(g, 'li.sitem[data-input]');
    assert.deepEqual(
      lis.map((li) => li.getAttribute('data-input')),
      (r.f.inputs || []).map((i) => i.name),
      where(r) + ': the inputs',
    );
    for (const [i, input] of (r.f.inputs || []).entries()) assert.deepEqual(linked(r, lis[i], where(r) + ': ' + input.name), input.read_by.filter((n) => stepOf(r.f, n)).map((n) => key(r.at, n)), where(r) + ': read by');
    return true;
  },
  U5: (r) => {
    const g = $$(setup(r), '.groups > .group').find((x) => text(x.querySelector('h3')) === 'Values that travel');
    const want = travels(r.f);
    assert.deepEqual(
      g ? $$(g, 'ol.life > li').map((li) => li.getAttribute('data-life')) : [],
      want,
      where(r) + ': the values that travel',
    );
    if (g) linked(r, g, where(r) + ': the values that travel');
    return want.length > 0;
  },
  U6: (r) => {
    const g = block(r, 'limits');
    assert.equal(!!g, !!r.f.limits?.length, where(r) + ': the Limits block');
    if (!g) return false;
    for (const l of r.f.limits || []) {
      const tr = one(g, 'tr[data-limit="' + l.key + '"]', where(r));
      assert.equal($$(tr, '.slots > i').length, Math.min(l.max_parallel, 16), where(r) + ': the slots of ' + l.key);
      if (l.max_parallel <= 0) assert.ok(text(tr).includes('nothing caps it'), where(r) + ': ' + l.key);
      assert.deepEqual(linked(r, tr, where(r) + ': ' + l.key), l.steps.filter((n) => stepOf(r.f, n)).map((n) => key(r.at, n)), where(r) + ': the steps of ' + l.key);
    }
    return true;
  },
  U7: (r) => {
    const g = block(r, 'agents');
    assert.equal(!!g, !!r.f.agents?.length, where(r) + ': the Named agents block');
    if (!g) return false;
    const lis = $$(g, 'li.agent');
    assert.deepEqual(
      lis.map((li) => li.getAttribute('data-agent')),
      (r.f.agents || []).map((a) => a.name),
      where(r) + ': the agents',
    );
    for (const [i, a] of (r.f.agents || []).entries()) {
      assert.ok(text(lis[i].querySelector('.inhead')).includes('lifetime ' + a.lifetime), where(r) + ': ' + a.name);
      assert.equal($$(lis[i], 'ol.llm > li').length, a.llm.length, where(r) + ': the llm rows of ' + a.name);
      assert.equal(text(lis[i]).includes("The run's operator"), a.operator, where(r) + ': ' + a.name);
      assert.deepEqual(linked(r, lis[i], where(r) + ': ' + a.name), a.steps.filter((n) => stepOf(r.f, n)).map((n) => key(r.at, n)), where(r) + ': used by');
    }
    return true;
  },
  U8: (r) => {
    const g = block(r, 'operator');
    assert.equal(!!g, !!r.f.operator, where(r) + ': the Operator block');
    if (!g || !r.f.operator) return false;
    if (r.f.operator.agent) assert.equal(flat(g.querySelector('.inname')), 'agent = ' + JSON.stringify(r.f.operator.agent), where(r) + ': the operator');
    figures(r, g, [r.f.operator.source_span], where(r) + ': the operator');
    return true;
  },
  U9: (r) => {
    const g = block(r, 'outputs');
    assert.equal(!!g, !!r.f.outputs?.length, where(r) + ': the Outputs block');
    if (!g) return false;
    assert.deepEqual(
      $$(g, 'li[data-output]').map((li) => li.getAttribute('data-output')),
      (r.f.outputs || []).map((o) => o.name),
      where(r) + ': the outputs',
    );
    for (const o of r.f.outputs || []) assert.equal(text(one(g, 'li[data-output="' + o.name + '"] .type code', where(r))), o.from, where(r) + ': ' + o.name);
    return true;
  },
  U10: (r) => {
    for (const t of others(r.f)) {
      const g = block(r, t.name);
      assert.ok(g, where(r) + ': no block of [' + t.name + ']');
      figures(r, g, [t.source_span], where(r) + ': [' + t.name + ']');
    }
    return others(r.f).length > 0;
  },
  U11: (r) => {
    const g = block(r, 'env');
    assert.ok(g, where(r) + ': no Environment and secrets block');
    assert.ok(g.classList.contains('wide'), where(r) + ': the Environment block is not across the page');
    const rows = r.f.env || [];
    const groups = ['set', 'request', 'environment', 'provided', 'command'].filter((x) => rows.some((e) => e.group === x));
    assert.deepEqual(
      $$(g, '.eg').map((e) => e.getAttribute('data-group')),
      groups,
      where(r) + ': the groups',
    );
    if (!rows.length) assert.equal(flat(g.querySelector('p.from')), r.f.name + ' sets no environment variable, sends no request header and reads none from the environment.', where(r));
    // Each table a row names links to its block, of this looprail or of
    // the nearest looprail above the route that holds the table's file,
    // worked out from the route and the files alone.
    for (const grp of groups) {
      const lis = $$(g, '.eg[data-group="' + grp + '"] li.env');
      for (const [i, e] of rows.filter((x) => x.group === grp).entries()) {
        const what = where(r) + ': ' + grp + ' ' + e.name;
        const want = e.at.filter((a) => !a.step).flatMap((a) => {
          const table = a.table || '';
          const at = a.file ? above(r, a.file) : r.at;
          if (!at || !blocksOf(fileAt(r.d, r.from, at)).includes(table)) return [];
          return [{ block: table, to: at.join('/'), of: at.join('/') === r.at.join('/') ? '' : ' of ' + base(fileAt(r.d, r.from, at).path) }];
        });
        const got = $$(lis[i], '[data-row="where"] a.bl');
        assert.deepEqual(
          got.map((a) => ({ block: a.getAttribute('data-block'), to: a.getAttribute('data-to'), of: text(a).slice(text(a.querySelector('code')).length) })),
          want.map((w) => ({ block: w.block, to: w.to, of: w.of })),
          what + ': the table links',
        );
        for (const [j, a] of got.entries()) {
          const to = address.read(a.getAttribute('href') || '', r.d);
          assert.equal(to.page, 'setup', what + ': a table link');
          assert.equal(to.block, want[j].block, what + ': a table link');
          assert.equal(to.file, r.from, what + ': a table link');
          assert.deepEqual([...to.at], want[j].to ? want[j].to.split('/') : [], what + ': a table link');
        }
      }
    }
    unmasked(r, g, where(r) + ', Environment and secrets');
    return rows.length > 0;
  },
  U12: (r) => envGroup(r, 'set'),
  U13: (r) => envGroup(r, 'request'),
  U14: (r) => envGroup(r, 'environment'),
  U15: (r) => envGroup(r, 'provided'),
  U16: (r) => envGroup(r, 'command'),
  U17: (r) => {
    const g = block(r, 'env');
    assert.ok(g);
    const want = (r.f.env_below || []).filter((b) => b.names > 0 && stepOf(r.f, b.step)?.runs);
    const got = $$(g, 'a.dive[data-below]');
    assert.deepEqual(
      got.map((a) => a.getAttribute('data-below')),
      want.map((b) => b.step),
      where(r) + ': the lines below',
    );
    for (const [i, b] of want.entries()) {
      assert.equal(flat(got[i]), b.step + ' runs ' + base(stepOf(r.f, b.step)?.runs?.path || '') + ': ' + many(b.names, 'name', 'names'), where(r) + ': ' + b.step);
      const to = address.read(got[i].getAttribute('href') || '', r.d);
      assert.deepEqual([...to.at], [...r.at, b.step], where(r) + ': the dive of ' + b.step);
      assert.equal(to.page, 'setup', where(r) + ': the dive of ' + b.step);
      assert.equal(to.block, 'env', where(r) + ': the dive of ' + b.step);
    }
    return want.length > 0;
  },
};

// keyAt is the key of the file at the end of the dive at from r's file.
function keyAt(r: Route, at: string[]): string {
  let k = r.from;
  for (const name of at) k = stepOf(r.d.files[k], name)?.runs?.file ?? '';
  return k;
}

// above is the dive, of those r's route passes through, nearest first, to
// the file keyed file, or null when the route passes through none.
function above(r: Route, file: string): string[] | null {
  for (let i = r.at.length; i >= 0; i--) if (keyAt(r, r.at.slice(0, i)) === file) return r.at.slice(0, i);
  return null;
}

// blocksOf are the blocks of f's Setup page a table link can go to.
function blocksOf(f: FileDef): string[] {
  return [
    ...(f.tmpdirs?.length ? ['config.tmpdirs'] : []),
    ...(f.config?.length ? ['config'] : []),
    'env',
    ...(f.inputs?.length ? ['inputs'] : []),
    ...(f.limits?.length ? ['limits'] : []),
    ...(f.agents?.length ? ['agents'] : []),
    ...(f.operator ? ['operator'] : []),
    ...(f.outputs?.length ? ['outputs'] : []),
    ...others(f).map((t) => t.name),
  ];
}

// stateKeys runs check on the card of each state key of r's State page.
function stateKeys(r: Route, check: (k: NonNullable<FileDef['state']>[number], li: Element, what: string) => void): boolean {
  const el = statePage(r);
  const lis = $$(el, 'li.skey');
  for (const [i, k] of (r.f.state || []).entries()) check(k, lis[i], where(r) + ', state.' + k.name);
  unmasked(r, el, where(r) + ', State');
  return !!r.f.state?.length;
}

// statePage is the State page of r, at no key.
const states = new Map<Route, DocumentFragment>();
function statePage(r: Route): DocumentFragment {
  let el = states.get(r);
  if (!el) {
    el = parse(lm.statePage.page(hereOf(r, { page: 'state' }), r.f));
    states.set(r, el);
  }
  return el;
}

// setup is the Setup page of r, and block its block of the name, or null.
const setups = new Map<Route, DocumentFragment>();
function setup(r: Route): DocumentFragment {
  let el = setups.get(r);
  if (!el) {
    el = parse(lm.setupPage.page(hereOf(r, { page: 'setup' }), r.f));
    setups.set(r, el);
  }
  return el;
}
const block = (r: Route, name: string): Element | null => $$(setup(r), '.groups > .group[data-block]').find((g) => g.getAttribute('data-block') === name) ?? null;

// envGroup holds the rows of the group g of "Environment and secrets":
// one per variable in order, a set or request value masked as the
// placeholder, a row found in a command's text dashed, each step a link.
function envGroup(r: Route, g: string): boolean {
  const want = (r.f.env || []).filter((e) => e.group === g);
  const el = block(r, 'env');
  assert.ok(el);
  const lis = $$(el, '.eg[data-group="' + g + '"] li.env');
  assert.deepEqual(
    lis.map((li) => li.getAttribute('data-name')),
    want.map((e) => e.name),
    where(r) + ': the rows of ' + g,
  );
  for (const [i, e] of want.entries()) {
    const li = lis[i];
    const what = where(r) + ': ' + g + ' ' + e.name;
    const found = e.group === 'command' || (e.group === 'provided' && e.at.some((a) => !!a.step));
    assert.equal(li.classList.contains('found'), found, what + ': the dashed outline');
    const value = li.querySelector('[data-row="value"] dd');
    assert.equal(!!value, g === 'set' || g === 'request', what + ': the value row');
    if (value) {
      const hidden = !!r.d.hidden && (e.value ?? '').includes(r.d.hidden);
      assert.equal(!!value.querySelector('.t-hid'), hidden, what + ': the value is masked');
      if (hidden && e.takes?.length) assert.ok(text(value).includes('takes ' + e.takes.join(', ')), what + ': ' + text(value));
      if (!hidden) assert.equal(text(value), e.value ?? '', what + ': the value');
    }
    const used = li.querySelector('[data-row="used by"] dd');
    assert.deepEqual(used ? linked(r, used, what) : [], e.used_by.filter((n) => stepOf(r.f, n)).map((n) => key(r.at, n)), what + ': used by');
    linked(r, li, what);
  }
  return want.length > 0;
}

const cardRows: Record<string, CardCheck> = {
  // The crumbs start at the file the page starts from, however deep.
  K2: (c) => {
    const nav = c.el.querySelector('nav.crumbs');
    if (!c.id && !c.r.at.length) {
      assert.equal(nav, null, c.what + ': crumbs on the root overview');
      return false;
    }
    assert.ok(nav, c.what + ': no crumbs');
    const parts = $$(nav, '.cr');
    assert.deepEqual(parts.map(text), [c.r.d.files[c.r.from].name, ...c.r.at, ...(c.id ? [c.id] : [])], c.what + ': the crumbs');
    assert.equal(!!parts[parts.length - 1].querySelector('[aria-current="location"]'), !!c.id, c.what + ': the current crumb');
    return true;
  },
  K3: (c) => {
    const head = one(c.el, '.chead', c.what);
    assert.equal(text(head.querySelector('h2.name')), c.id ?? c.r.f.name, c.what + ': the name');
    const kind = c.s ? c.s.kind : c.id;
    if (kind) assert.ok(head.querySelector('.pill.k-' + kind), c.what + ': no ' + kind + ' pill');
    const fe = head.querySelector('.pill.foreach');
    assert.equal(!!fe, !!c.s?.for_each, c.what + ': the for_each pill');
    if (fe) assert.ok(fe.querySelector('use[href="#icon-foreach"]'), c.what + ': the for_each pill has no #icon-foreach');
    const views = $$(head, '.vseg button[data-view]');
    assert.deepEqual(views.map(text), ['Card', label(c.r.f)], c.what + ': the switch');
    assert.deepEqual(
      views.map((b) => b.getAttribute('aria-pressed')),
      c.view === 'card' ? ['true', 'false'] : ['false', 'true'],
      c.what + ': the switch',
    );
    return true;
  },
  K4: (c) => {
    const sec = section(c, 'Order');
    if (c.view === 'toml' || !c.s) {
      assert.equal(sec, null, c.what + ': an Order section');
      return false;
    }
    const s = c.s;
    const f = c.r.f;
    assert.ok(sec, c.what + ': no Order section');
    const stage = stagesOf(f);
    const peers = f.steps.filter((o) => o.name !== s.name && stage.get(o.name) === stage.get(s.name));
    assert.deepEqual(dts(sec), ['step', 'needs', 'unlocks', ...(peers.length ? ['at once with'] : []), ...(s.for_each ? ['fan-out'] : []), 'limit'], c.what + ': the rows');
    const S = Math.max(0, ...stage.values());
    assert.equal(text(dd(sec, 'step')), s.number + ' of ' + f.steps.length + ', stage ' + stage.get(s.name) + ' of ' + S, c.what + ': the step row');
    const here = (names: string[]): string[] => names.filter((n) => stepOf(f, n)).map((n) => key(c.r.at, n));
    assert.deepEqual(linked(c.r, dd(sec, 'needs')!, c.what), here(s.needs), c.what + ': needs');
    assert.deepEqual(linked(c.r, dd(sec, 'unlocks')!, c.what), here(f.steps.filter((o) => o.needs.includes(s.name)).map((o) => o.name)), c.what + ': unlocks');
    if (peers.length) assert.deepEqual(linked(c.r, dd(sec, 'at once with')!, c.what), here(peers.map((p) => p.name)), c.what + ': at once with');
    const lim = capOf(f, s);
    if (s.for_each && !s.runs && s.kind !== 'looprail') assert.ok(text(dd(sec, 'fan-out')).includes(' for each item' + (lim !== null ? ', up to ' + lim + ' at once' : '')), c.what + ': the fan-out');
    const caps = (f.limits || []).filter((l) => s.limit_keys.includes(l.key) && l.max_parallel > 0);
    const limit = text(dd(sec, 'limit'));
    assert.ok(caps.length ? caps.every((l) => limit.includes('limits.' + l.key)) : limit.includes('takes no limit slot'), c.what + ': the limit reads ' + limit);
    return true;
  },
  K5: (c) => {
    const sec = section(c, 'Configuration');
    if (c.view === 'toml' || !c.s) {
      assert.equal(sec, null, c.what + ': a Configuration section');
      return false;
    }
    const want = confKeys(c.r.f, c.s);
    assert.deepEqual(dts(sec), want, c.what + ': the configuration');
    if (!sec) return false;
    for (const k of c.s.keys.filter((x) => x.role === 'shell' && (!c.r.d.hidden || !x.text.includes(c.r.d.hidden)))) {
      assert.ok(
        $$(dd(sec, k.key)!, 'pre').some((p) => text(p) === k.text),
        c.what + ': ' + k.key + ' does not read as written',
      );
    }
    unmasked(c.r, sec, c.what + ', Configuration');
    return true;
  },
  K6: (c) => {
    const sec = section(c, 'Reads');
    if (c.view === 'toml' || !c.s) {
      assert.equal(sec, null, c.what + ': a Reads section');
      return false;
    }
    assert.ok(sec, c.what + ': no Reads section');
    const want = [...c.s.reads.map(refName), ...(c.s.reads_state_file ? ['$LOOPRAIL_STATE'] : [])];
    if (!want.length) assert.equal(text(sec.querySelector('.empty')), "Reads no input and no other step's output.", c.what);
    const lis = $$(sec, 'ul.refs > li');
    assert.deepEqual(
      lis.map((li) => text(li.querySelector('code'))),
      want,
      c.what + ': the reads',
    );
    for (const [i, r] of c.s.reads.entries()) {
      if (r.in.length) assert.ok(text(lis[i]).includes('in ' + r.in.join(', ')), c.what + ': ' + refName(r) + ' does not say where it is read');
      if (r.scope === 'state') assert.ok(lis[i].querySelector('button.sk[data-state="' + r.name + '"]'), c.what + ': ' + refName(r) + ' is no button to the State page');
      const to = r.scope === 'inputs' ? 'inputs' : r.scope === 'steps' && r.step && stepOf(c.r.f, r.step) ? r.step : null;
      assert.deepEqual(linked(c.r, lis[i], c.what), to ? [key(c.r.at, to)] : [], c.what + ': the link of ' + refName(r));
    }
    return want.length > 0;
  },
  K7: (c) => {
    const sec = section(c, 'Writes');
    if (c.view === 'toml' || !c.s) {
      assert.equal(sec, null, c.what + ': a Writes section');
      return false;
    }
    assert.ok(sec, c.what + ': no Writes section');
    if (!c.s.outputs.length) {
      assert.equal(text(sec.querySelector('.empty')), 'Has no outputs.', c.what);
      return false;
    }
    const lis = $$(sec, 'ul.refs > li');
    assert.deepEqual(
      lis.map((li) => text(li.querySelector('code.ref'))),
      c.s.outputs.map((o) => o.name),
      c.what + ': the writes',
    );
    for (const [i, o] of c.s.outputs.entries()) {
      assert.equal(!!lis[i].querySelector('.type.own'), !o.own, c.what + ': ' + o.name + ' given');
      assert.deepEqual(linked(c.r, lis[i], c.what), o.read_by.filter((n) => stepOf(c.r.f, n)).map((n) => key(c.r.at, n)), c.what + ': ' + o.name + ' used by');
    }
    return true;
  },
  K8: (c) => {
    const sec = section(c, 'State');
    const s = c.s;
    const read = s ? [...new Set(s.reads.filter((r) => r.scope === 'state').map((r) => r.name))] : [];
    const want = s ? [...s.state_update.map((u) => (u.how === 'set' ? 'set' : 'append')), ...read.map(() => 'reads'), ...(s.reads_state_file ? ['reads'] : [])] : [];
    if (c.view === 'toml' || !s || !want.length) {
      assert.equal(sec, null, c.what + ': a State section');
      return false;
    }
    assert.deepEqual(dts(sec), want, c.what + ': the state rows');
    assert.deepEqual(
      $$(sec!, 'button.sk').map((b) => b.getAttribute('data-state')),
      [...s.state_update.map((u) => u.name), ...read],
      c.what + ': the state keys',
    );
    return true;
  },
  K9: (c) => {
    const sec = section(c, 'Runs a looprail');
    if (c.view === 'toml' || !c.s?.runs) {
      assert.equal(sec, null, c.what + ': a Runs a looprail section');
      return false;
    }
    assert.ok(sec, c.what + ': no Runs a looprail section');
    const child = c.r.d.files[c.s.runs.file];
    if (!child) {
      assert.ok(sec.querySelector('.empty'), c.what + ': a looprail not drawn here says nothing of it');
      return false;
    }
    const head = one(sec, '.runhead', c.what);
    assert.equal(text(head.querySelector('.inname')), child.name, c.what + ': the child');
    assert.equal(text(head.querySelector('.path')), child.path, c.what + ': the child');
    const inner = [...c.r.at, c.s.name];
    const links = $$(sec, '.substeps a.sl');
    assert.deepEqual(links.map(text), child.steps.map((x) => x.name), c.what + ': its steps');
    for (const [i, a] of links.entries()) {
      const got = address.read(a.getAttribute('href') || '', c.r.d);
      assert.deepEqual([...got.at], inner, c.what + ': ' + text(a) + ' does not dive');
      assert.equal(got.sel, key(inner, child.steps[i].name), c.what + ': ' + text(a));
      assert.equal(got.file, c.r.from, c.what + ': ' + text(a));
    }
    return true;
  },
  K10: (c) => {
    const sec = section(c, 'Brief');
    if (!c.s?.brief) {
      assert.equal(sec, null, c.what + ': a Brief section');
      return false;
    }
    assert.ok(sec, c.what + ': no Brief section');
    if (c.s.brief.path) assert.equal(text(sec.querySelector('p.path')), c.s.brief.path, c.what + ': the brief path');
    if (c.s.brief.text) assert.equal(text(sec.querySelector('pre.brieftext')), c.s.brief.text, c.what + ': the brief text');
    return true;
  },
  K11: (c) => {
    if (c.s || !c.id || c.view === 'toml') return false;
    const f = c.r.f;
    const ins = c.id === 'inputs';
    const sec = section(c, ins ? 'Inputs' : 'Outputs');
    assert.ok(sec, c.what + ': no section');
    const list: { name: string }[] = (ins ? f.inputs : f.outputs) || [];
    assert.deepEqual(
      $$(sec, 'ul.refs > li > code.ref').map(text),
      list.map((x) => c.id + '.' + x.name),
      c.what + ': the list',
    );
    if (!list.length) assert.ok(sec.querySelector('.empty'), c.what + ': an empty list says nothing');
    if (ins) {
      assert.equal(dts(section(c, '[config]')).length, (f.config || []).length + (f.tmpdirs?.length ? 1 : 0), c.what + ': [config]');
      for (const [i, li] of $$(sec, 'ul.refs > li').entries()) assert.deepEqual(linked(c.r, li, c.what), (f.inputs || [])[i].read_by.filter((n) => stepOf(f, n)).map((n) => key(c.r.at, n)), c.what + ': read by');
    } else for (const [i, li] of $$(sec, 'ul.refs > li').entries()) assert.equal(text(li.querySelector('.type code')), (f.outputs || [])[i].from, c.what + ': from');
    return true;
  },
  K12: (c) => {
    if (c.id) return false;
    const f = c.r.f;
    const card = one(c.el, 'article.card.k-overview', c.what);
    if (c.view === 'toml') return false;
    const kinds = [...new Set(f.steps.map((s) => s.kind))];
    assert.deepEqual(
      $$(card, '.counts .pill').map((p) => flat(p)),
      kinds.map((k) => k + ' ' + f.steps.filter((s) => s.kind === k).length),
      c.what + ': the counts',
    );
    assert.equal(text(card.querySelector('.counts .total')), many(f.steps.length, 'step', 'steps'), c.what + ': the total');
    assert.equal(flat(card.querySelector(':scope > p.path')), f.path + ' · spec_version ' + f.spec_version, c.what + ': the path');
    const inOrder = section(c, 'In order');
    assert.ok(inOrder);
    assert.deepEqual(linked(c.r, inOrder, c.what), f.steps.map((s) => key(c.r.at, s.name)), c.what + ': in order');
    return true;
  },
  // The TOML view: the stop's own lines, as the masked source has them.
  V1: (c) => {
    if (c.view !== 'toml') {
      assert.equal(c.el.querySelector('figure.srcf'), null, c.what + ': the Card view shows lines of the file');
      return false;
    }
    if (!c.s) return false;
    return figures(c.r, c.el, [c.s.source_span], c.what) > 0;
  },
  V2: (c) => {
    if (c.view !== 'toml') return false;
    for (const g of $$(c.el, 'pre.gut')) assert.equal(g.getAttribute('aria-hidden'), 'true', c.what + ': the gutter');
    return $$(c.el, 'pre.gut').length > 0;
  },
  V3: (c) => {
    if (c.view !== 'toml') return false;
    for (const code of $$(c.el, 'pre.code')) {
      assert.equal(code.getAttribute('tabindex'), '0', c.what + ': the lines take no focus');
      for (const t of $$(code, '.t-tbl')) assert.match(text(t), /^\[/, c.what + ': a table header');
    }
    unmasked(c.r, c.el, c.what);
    return $$(c.el, 'pre.code').length > 0;
  },
  V4: (c) => {
    if (c.view !== 'toml' || !c.s?.brief) return false;
    assert.ok(section(c, 'Brief'), c.what + ': the ' + label(c.r.f) + ' view has no brief');
    return true;
  },
  V5: (c) => {
    if (c.view !== 'toml' || c.s) return false;
    const f = c.r.f;
    const spans = c.id === 'inputs' ? (f.inputs || []).map((i) => i.source_span) : c.id === 'outputs' ? (f.outputs || []).map((o) => o.source_span) : (f.tables || []).filter((t) => t.name === 'metadata' || t.name === 'config').map((t) => t.source_span);
    const n = figures(c.r, c.el, spans, c.what);
    if (!n) assert.equal(text(c.el.querySelector('.card > .empty')), (c.id === 'inputs' ? 'The inputs' : c.id === 'outputs' ? 'The outputs' : 'The looprail') + ' has no table of its own in the file.', c.what);
    return n > 0;
  },
};

// examples are rows written out by hand for some inputs, at a route, so a
// rule the checks above and the renderers share cannot pass wrong on
// both. Each gives the input, the route and what the row reads.
const examples: { row: string; name: string; at: string[]; from?: string; got: (r: Route) => unknown; want: unknown }[] = [
  {
    row: 'B3',
    name: 'testdata/lines/lines.toml',
    at: [],
    got: (r) => lm.words.glance(r.f),
    want: ['8 steps in 6 stages', 'up to 4 at once', '2 gates', '1 way back', '1 way on', '1 ask of a person'],
  },
  {
    row: 'K2',
    name: 'testdata/nested/root.toml',
    at: ['one', 'down'],
    got: (r) => $$(parse(lm.card.of(hereOf(r, { sel: 'one/down/deeper', card: true }), r.f, 'deeper')), 'nav.crumbs .cr').map(text),
    want: ['Root', 'one', 'down', 'deeper'],
  },
  {
    row: 'V1',
    name: 'testdata/card/card.toml',
    at: [],
    got: (r) => flat(parse(lm.card.of(hereOf(r, { sel: 'tally', card: true, view: 'toml' }), r.f, 'tally')).querySelector('figcaption')),
    want: 'card.toml · lines 22 to 37',
  },
  {
    row: 'K12',
    name: 'testdata/nested/root.toml',
    at: ['one', 'down'],
    got: (r) => $$(parse(lm.card.of(hereOf(r), r.f, null)), 'a.sl').map((a) => a.getAttribute('href')),
    want: ['#map&at=one/down&sel=one/down/deeper'],
  },
  {
    row: 'K12',
    name: 'testdata/nested/root.toml',
    at: ['two', 'down'],
    got: (r) => $$(parse(lm.card.of(hereOf(r), r.f, null)), 'a.sl').map((a) => a.getAttribute('href')),
    want: ['#map&at=two/down&sel=two/down/deeper'],
  },
  {
    row: 'U1',
    name: 'testdata/env/env.toml',
    at: [],
    got: (r) => $$(setup(r), '.groups > .group').map((g) => g.getAttribute('data-block') || flat(g.querySelector('h3'))),
    want: ['config.tmpdirs', 'env', 'inputs', 'limits', 'agents', 'mcp-servers.tracker', 'decision-models.triage', 'decision-providers.local'],
  },
];

// Each row's failures and how many routes or cards had something of it.
const failures = new Map<string, string[]>();
const exercised = new Map<string, number>();
const run = (id: string, what: string, check: () => boolean): void => {
  try {
    if (check()) exercised.set(id, (exercised.get(id) || 0) + 1);
  } catch (e) {
    const list = failures.get(id) || [];
    if (list.length < 5) list.push(what + ': ' + (e instanceof Error ? e.message : String(e)));
    failures.set(id, list);
  }
};

// alike is what the pages of r draw from but the place: its file, the
// files its steps run and its agents are defined in, and what a masked
// value reads as. Routes alike draw the same but for what depends on the
// route, so the rows are held in full on the first of them, and on every
// route the addresses, the crumbs and a folder's chooser (addresses
// below) and the rows of everyRoute.
function alike(r: Route): string {
  const near = [...new Set([...r.f.steps.map((s) => s.runs?.file), ...(r.f.agents || []).map((a) => a.defined_in)])].filter((k): k is string => !!k);
  return JSON.stringify([r.f, near.map((k) => r.d.files[k] ?? null), r.d.hidden]);
}

// everyRoute are the rows whose markup depends on the route itself, held
// on every route: the strips, the trail, the child's head, and the table
// links and the dives of "Environment and secrets", which go to the
// looprails above the route and below it.
const everyRoute = new Set(['B3', 'B5', 'T1', 'T2', 'T3', 'U11', 'U17']);

// anchors are the links of html, each with its address and its key.
const anchors = (html: string): { href: string; key: string | null; cls: string }[] =>
  [...html.matchAll(/<a class="([^"]*)" href="([^"]*)"(?: data-key="([^"]*)")?/g)].map((m) => ({ cls: m[1], href: unescape(m[2]), key: m[3] === undefined ? null : unescape(m[3]) }));

// addresses holds every step link r's full cards, State page and Setup
// page write to its address: the Line map from the route's file, the stop
// of its key picked, at the dive its key names, which is the route's, or
// one step further in for a step of the looprail a card's step runs; and
// the crumbs of each card to the route.
function addresses(r: Route): number {
  let n = 0;
  const hold = (html: string, what: string): void => {
    for (const a of anchors(html)) {
      if (!a.cls.split(' ').includes('sl')) continue;
      const got = address.read(a.href, r.d);
      assert.equal(got.page, 'map', what + ': ' + a.href);
      assert.equal(got.file, r.from, what + ': ' + a.href);
      assert.ok(got.sel, what + ': ' + a.href + ' picks nothing');
      const at = got.sel.split('/').slice(0, -1);
      assert.deepEqual([...got.at], at, what + ': ' + a.href);
      if (a.key !== null) assert.equal(got.sel, a.key, what + ': ' + a.href);
      const inner = at.length === r.at.length + 1 && a.key === null && r.f.steps.some((s) => s.name === at[at.length - 1] && s.runs);
      assert.ok(inner || key(at, '') === key(r.at, ''), what + ': ' + a.href + ' is not at ' + (r.at.join('/') || 'the root'));
      n++;
    }
  };
  for (const view of ['card', 'toml'] as const) {
    for (const id of [...order(r.f), null]) {
      const html = lm.card.of(hereOf(r, { sel: id ? key(r.at, id) : null, card: !!id, view }), r.f, id);
      const what = where(r) + ', the ' + view + ' of ' + (id || 'the overview');
      hold(html, what);
      const crumbs = /<nav class="crumbs"[^>]*>(.*?)<\/nav>/.exec(html)?.[1];
      const want = !id && !r.at.length ? null : [r.d.files[r.from].name, ...r.at, ...(id ? [id] : [])];
      run('K2', what, () => {
        assert.deepEqual(crumbs === undefined ? null : [...crumbs.matchAll(/<span class="cr">(.*?)<\/span>(?=<span class="sep"|$)/g)].map((m) => unescape(m[1].replace(/<[^>]+>/g, ''))), want, what + ': the crumbs');
        return !!want;
      });
    }
  }
  hold(lm.statePage.page(hereOf(r, { page: 'state' }), r.f), where(r) + ', State');
  const setup = lm.setupPage.page(hereOf(r, { page: 'setup' }), r.f);
  hold(setup, where(r) + ', Setup');
  // U1: a folder's page chooses among its files, the one shown marked.
  run('U1', where(r) + ', the chooser', () => {
    const choose = [...setup.matchAll(/<a class="fl" href="([^"]*)" data-file="([^"]*)"( aria-current="page")?/g)];
    const want = r.d.folder ? r.d.folder.entries.filter((e) => e.key && r.d.files[e.key]).map((e) => e.key) : [];
    assert.deepEqual(
      choose.map((m) => unescape(m[2])),
      want,
      where(r) + ': the chooser',
    );
    assert.deepEqual(
      choose.filter((m) => m[3]).map((m) => unescape(m[2])),
      r.d.folder ? [r.from] : [],
      where(r) + ': the chooser marks the looprail shown',
    );
    for (const m of choose) {
      const got = address.read(unescape(m[1]), r.d);
      assert.equal(got.file, unescape(m[2]), where(r) + ': a chooser link');
      assert.equal(got.page, 'setup', where(r) + ': a chooser link');
    }
    return choose.length > 0;
  });
  return n;
}

const unescape = (s: string): string => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const first = new Map<string, Route>();
for (const r of routes) {
  const k = alike(r);
  if (!first.has(k)) first.set(k, r);
}
const held = new Set(first.values());
for (const r of routes) {
  try {
    // The page tells syntax.ts what a masked value reads as once it
    // starts.
    lm.syntax.hide(r.d.hidden);
    run('addresses', where(r), () => addresses(r) > 0);
    const whole = held.has(r);
    for (const [id, check] of Object.entries(rows)) if (whole || everyRoute.has(id)) run(id, where(r), () => check(r));
    if (whole) for (const c of cards(r)) for (const [id, check] of Object.entries(cardRows)) run(id, c.what, () => check(c));
  } catch (e) {
    loading.push(where(r) + ': ' + String(e instanceof Error ? e.stack : e));
  }
  setups.delete(r);
  states.delete(r);
}

test('every route is drawn and checked', () => {
  assert.deepEqual(loading, []);
});

// Routes are held in full only once for inputs that draw alike, and the
// inputs of TestLineModels are many routes of few files.
test('the routes alike are held in full once', () => {
  assert.ok(held.size < routes.length, held.size + ' of ' + routes.length + ' routes held in full');
  assert.ok(new Set([...held].map((r) => JSON.stringify(r.f))).size === new Set(routes.map((r) => JSON.stringify(r.f))).size, 'a file is held in full at no route');
});

test('every step link of every route reads back to its stop', () => {
  assert.deepEqual(failures.get('addresses') || [], []);
  assert.ok(exercised.get('addresses'));
});

test('every definition reaches at least one route', () => {
  for (const name of Object.keys(definitions)) assert.ok(routes.some((r) => r.name === name), name);
});

// The leaf two routes reach is drawn at both, with its own addresses.
test('a leaf two routes reach has an address at each', () => {
  const name = 'testdata/nested/root.toml';
  const at = routes.filter((r) => r.name === name).map((r) => r.at.join('/'));
  assert.ok(at.includes('one/down') && at.includes('two/down'), 'both routes to the shared leaf');
  const hrefs = ['one/down', 'two/down'].map((a) => {
    const r = routes.find((x) => x.name === name && x.at.join('/') === a)!;
    return $$(parse(lm.card.of(hereOf(r), r.f, null)), 'a.sl').map((x) => x.getAttribute('href'));
  });
  assert.ok(hrefs[0].length > 0, 'the leaf has step links');
  assert.notDeepEqual(hrefs[0], hrefs[1]);
});

for (const id of [...Object.keys(rows), ...Object.keys(cardRows)]) {
  if (id === 'addresses') continue;
  test(id + ' on every route of every definition', () => {
    const failed = failures.get(id) || [];
    assert.deepEqual(failed, []);
    assert.ok(exercised.get(id), id + ' found nothing to hold on any input: no fixture has what it draws');
  });
}

for (const x of examples) {
  test(x.row + ' reads as written out for ' + x.name + ' at ' + (x.at.join('/') || 'the root'), () => {
    const r = routes.find((y) => y.name === x.name && y.at.join('/') === x.at.join('/') && (!x.from || y.from === x.from));
    assert.ok(r, 'no route ' + x.at.join('/') + ' of ' + x.name);
    lm.syntax.hide(r.d.hidden);
    assert.deepEqual(x.got(r), x.want);
  });
}

registered = true;
