// The checks of VISUALS.md, one per row id, in the one table rows below,
// which TestEveryRowHasASubTest reads. Each takes what it expects from the
// page's definition document, and answers '' when its row is drawn so,
// else what is wrong. The body gets the answers as JSON, in data-rows, and
// data-dived when the page dived into a looprail step; in Chromium, at
// each of two sizes in one load, as run says. TestRowComponents
// runs every check in jsdom, on the pages of componentRowPages, which hold
// every feature of testdata/, all but what only a browser measures: layout
// boxes, computed style, SVG geometry, scrolling and the Theme dialog,
// which browser guards, and which the helpers big, fits, tallLinks, shown
// and tokensRight leave to it. TestLineModels holds what each row writes
// on every input, with no page. TestEachRowIsDrawn runs in Chromium, on a
// few pages, only the rows of measured, and of them only what a browser
// measures: there is, same and once, the text and markup jsdom held,
// answer ''.
addEventListener('load', () => {
  // $, $$ and maybe are the testkit's, but a selector that starts with
  // an id and has no comma is looked for under the element of that id:
  // jsdom's selector engine walks the whole document for an id, and for
  // the rightmost class of a selector, every time, and the checks query
  // the page some thousands of times on each fixture.
  const under = (sel: string, root: ParentNode): [HTMLElement, string] | null => {
    const m = root === document && !sel.includes(',') ? /^#([\w-]+)(\s.*)?$/.exec(sel) : null;
    const el = m && document.getElementById(m[1]);
    return m && el ? [el, m[2] ? ':scope' + m[2] : ''] : null;
  };
  const maybe = (sel: string, root: ParentNode = document): HTMLElement | null => {
    const at = under(sel, root);
    return !at ? looprailTest.maybe(sel, root) : at[1] ? looprailTest.maybe(at[1], at[0]) : at[0];
  };
  const $ = (sel: string, root: ParentNode = document): HTMLElement => {
    const el = maybe(sel, root);
    if (!el) throw new Error('missing element: ' + sel);
    return el;
  };
  const $$ = (sel: string, root: ParentNode = document): HTMLElement[] => {
    const at = under(sel, root);
    return !at ? looprailTest.$$(sel, root) : at[1] ? looprailTest.$$(at[1], at[0]) : [at[0]];
  };
  type FileDef = looprail.linemap.data.FileDef;
  type StepDef = looprail.linemap.data.StepDef;
  type StateDef = looprail.linemap.data.StateDef;
  type EnvDef = looprail.linemap.data.EnvDef;
  type Span = looprail.linemap.data.Span;
  type Row = () => string | Promise<string>;
  // El is an element of the map, which may be HTML or SVG.
  type El = HTMLElement | SVGElement;
  // Nested is a looprail step whose looprail the document holds.
  type Nested = StepDef & { runs: { file: string; path: string } };
  type Point = { x: number; y: number };

  const errs: string[] = [];
  addEventListener('error', (e) => {
    errs.push(e.message);
  });
  // jsdom marks its document; there is no layout, no stylesheet and no
  // SVG geometry there.
  const component = document.documentElement.hasAttribute('data-component');
  const browser = !component;
  const must = <T>(v: T | null | undefined, what: string): T => {
    if (v === null || v === undefined) throw new Error('missing ' + what);
    return v;
  };
  const words = (el: Element | null | undefined): string => (el ? el.textContent || '' : '');
  const focusName = () => (document.activeElement ? document.activeElement.outerHTML.slice(0, 60) : 'nothing');

  const d = looprail.linemap.data.parse($('#looprail-definition').textContent || '{}');
  const firstKey = d.folder ? d.folder.entries.find((e) => e.key && d.files[e.key])?.key || '' : d.root;
  const root: FileDef | undefined = d.files[firstKey];
  const theRoot = (): FileDef => must(root, 'the root looprail');
  const none = d.folder ? d.folder.path : '';
  // jsdom holds the text and markup of every row on every fixture, so in
  // Chromium is, same and once answer '' and the checks hold only what a
  // browser measures; measure compares such a value, there alone.
  const measure = (what: string, got: unknown, want: unknown) => (got === want ? '' : what + ' is ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
  const is = (what: string, got: unknown, want: unknown) => (browser ? '' : measure(what, got, want));
  const big = (el: Element) => {
    if (!browser) return '';
    const r = el.getBoundingClientRect();
    return r.width >= 40 && r.height >= 40 ? '' : (words(el).trim() || el.getAttribute('aria-label')) + ' is ' + Math.round(r.width) + ' by ' + Math.round(r.height);
  };
  // shown is whether el is drawn; jsdom draws nothing, so there it is
  // whether el is outside every hidden element.
  const shown = (el: Element | null | undefined): boolean => (browser ? !!el && el.getClientRects().length > 0 : !!el && !el.closest('[hidden]'));
  // tallLinks says which step or table link shown inside el is less than
  // 40 px high on a phone, where each may stand alone on its line.
  const tallLinks = (el: Element) => {
    if (!browser || innerWidth >= 900) return '';
    for (const a of el.querySelectorAll('a.sl, a.bl')) {
      const h = a.getBoundingClientRect().height;
      if (shown(a) && h < 40) return 'the link ' + words(a).trim() + ' is ' + Math.round(h) + ' px high';
    }
    return '';
  };
  const tick = () => looprailTest.tick(30);
  const foot = (path: string) => {
    const t = words($('.lmap-foot')).replace(/\s+/g, ' ');
    if (!t.includes('Rendered by looprail render from ' + path + '.')) return 'the footer reads ' + JSON.stringify(t) + ', and names no ' + path;
    if (!t.includes('A static reading of the file: what the looprail is set to do, not a run of it.')) return 'the footer lacks the static-reading sentence';
    return t.includes(d.version) ? '' : 'the footer lacks the version ' + d.version;
  };
  const nests = (s: StepDef): s is Nested => !!s.runs && !!d.files[s.runs.file];
  // dive is the first looprail step of the root whose looprail the
  // document holds.
  const dive = root?.steps.find(nests);

  // What the line of the root should be, worked out here from the
  // document on its own: the stages, the needs drawn, the tracks, the fans.
  const steps = root ? root.steps : [];
  const byName = new Map(steps.map((s) => [s.name, s]));
  const stepOf = (name: string) => must(byName.get(name), 'the step ' + name);
  const needsOf = (s: StepDef) => s.needs.filter((n) => byName.has(n));
  const stage = new Map<string, number>();
  const stageOf = (name: string, seen = new Set<string>()): number => {
    if (name === 'inputs') return 0;
    if (name === 'outputs') return Math.max(0, ...steps.map((s) => stageOf(s.name))) + 1;
    const known = stage.get(name);
    if (known !== undefined) return known;
    if (seen.has(name)) return 1;
    seen.add(name);
    const g = 1 + Math.max(0, ...needsOf(stepOf(name)).map((n) => stageOf(n, seen)));
    stage.set(name, g);
    return g;
  };
  const above = (name: string, seen = new Set<string>()): Set<string> => {
    const out = new Set<string>();
    if (seen.has(name)) return out;
    seen.add(name);
    for (const n of needsOf(stepOf(name))) {
      out.add(n);
      for (const m of above(n, seen)) out.add(m);
    }
    return out;
  };
  const drawnNeeds = (s: StepDef) => needsOf(s).filter((x) => !needsOf(s).some((y) => y !== x && above(y).has(x)));
  const tracks = new Set<string>();
  for (const s of steps) {
    const ds = drawnNeeds(s);
    if (!ds.length) tracks.add('inputs>' + s.name);
    for (const x of ds) tracks.add(x + '>' + s.name);
  }
  for (const s of steps) if (!steps.some((o) => o.needs.includes(s.name))) tracks.add(s.name + '>outputs');
  if (!steps.length) tracks.add('inputs>outputs');
  const limitOf = (s: StepDef) => {
    const caps = (theRoot().limits || []).filter((l) => s.limit_keys.includes(l.key) && l.max_parallel > 0).map((l) => l.max_parallel);
    return caps.length ? Math.min(...caps) : null;
  };
  // fileFan is what the file says a for_each runs at once, or null.
  const fileFan = (s: StepDef) => {
    if (!s.for_each || s.runs || s.kind === 'looprail') return null;
    const caps = [limitOf(s), s.for_each.max_items ?? null].filter((n): n is number => n !== null);
    return caps.length ? Math.min(...caps) : null;
  };
  const fanOf = (s: StepDef) => {
    if (!s.for_each || s.runs || s.kind === 'looprail') return 0;
    const f = fileFan(s);
    return f === null ? 3 : Math.max(2, Math.min(8, f));
  };
  const glance = () => {
    const S = Math.max(0, ...steps.map((s) => stageOf(s.name)));
    const sizes: number[] = [];
    for (const s of steps) sizes[stageOf(s.name)] = (sizes[stageOf(s.name)] || 0) + 1;
    const most = Math.max(1, ...sizes.filter(Boolean), ...steps.map((s) => fileFan(s) || 0));
    const w = (n: number, one: string, many: string) => (n ? n + ' ' + (n === 1 ? one : many) : '');
    const kind = (k: string) => steps.filter((s) => s.kind === k).length;
    return [
      steps.length ? w(steps.length, 'step', 'steps') + ' in ' + w(S, 'stage', 'stages') : 'no steps',
      most > 1 ? 'up to ' + most + ' at once' : '',
      w(steps.filter((s) => s.gate).length, 'gate', 'gates'),
      w(steps.filter((s) => s.on_fail && !s.on_fail.ahead).length, 'way back', 'ways back'),
      w(steps.filter((s) => s.on_fail?.ahead).length, 'way on', 'ways on'),
      w(kind('human'), 'ask of a person', 'asks of a person'),
      w(kind('looprail'), 'nested looprail', 'nested looprails'),
    ]
      .filter(Boolean)
      .join(' · ');
  };

  const map = () => $('#lmap-page-map .lmap-map');
  const wide = () => $('#lmap-mhost').dataset.map === 'wide';
  const stops = () => $$('#lmap-page-map .lmap-map .st.stop');
  const stopOf = (id: string) => must(stops().find((b) => b.dataset.step === id), 'the stop ' + id);
  const css = (el: Element, name: string) => getComputedStyle(el).getPropertyValue(name);
  // inMap are the elements of the map sel finds, sel a list of selectors.
  const inMap = (sel: string): El[] => Array.from(map().querySelectorAll<El>(sel.split(',').map((x) => ':scope ' + x.trim()).join(', ')));
  const paths = (sel: string) => Array.from(map().querySelectorAll<SVGPathElement>(':scope ' + sel));
  const pairs = (sel: string) => paths(sel).map((p) => p.dataset.a + '>' + p.dataset.b);
  const same = (what: string, got: unknown[], want: unknown[]) => {
    if (browser) return '';
    const a = [...new Set(got)].sort().join(', ');
    const b = [...new Set(want)].sort().join(', ');
    return a === b ? '' : what + ' are ' + JSON.stringify(a) + ', want ' + JSON.stringify(b);
  };
  const once = (what: string, list: unknown[]) => (browser || new Set(list).size === list.length ? '' : what + ' are drawn more than once: ' + list.join(', '));
  // pointsOf are n + 1 points along a path, as the window places them.
  const pointsOf = (path: SVGGeometryElement, n: number) => {
    const m = must(path.getScreenCTM(), 'the matrix of a path');
    const len = path.getTotalLength();
    const out: DOMPoint[] = [];
    for (let i = 0; i <= n; i++) {
      const q = path.getPointAtLength((len * i) / n);
      out.push(new DOMPoint(q.x, q.y).matrixTransform(m));
    }
    return out;
  };
  const inside = (q: Point, r: DOMRect, pad: number) => q.x > r.left - pad && q.x < r.right + pad && q.y > r.top - pad && q.y < r.bottom + pad;
  const discOf = (id: string) => $('.si', stopOf(id)).getBoundingClientRect();
  // probe is the colour a CSS colour resolves to on the page.
  const probe = (value: string, prop = 'color') => {
    const el = document.createElement('span');
    el.style.setProperty(prop, value);
    document.body.append(el);
    const c = getComputedStyle(el).getPropertyValue(prop);
    el.remove();
    return c;
  };
  const accent = () => probe('var(--accent)');
  // What the spotlight should show, from the document.
  const order = () => stops().map((b) => b.dataset.step || '');
  const narrowMap = () => !wide();
  const sel = () => {
    const m = /[#&]sel=([^&]*)/.exec(location.hash);
    return m ? decodeURIComponent(m[1]) : null;
  };
  const clear = () => $('#lmap-strip [data-role="clear"]').click();
  const escape = () => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  // perStop are the checks of the rows that look at every stop picked.
  // Each answers '' for the stop id, its stop b and its spotlight card, or
  // what is wrong. cardChecks are those of the rows that look at the full
  // card of every stop, in both its views; each answers '' for the stop
  // id, the view and the stop's step, or what is wrong. walk runs them all
  // in one pass: it picks each stop in turn, from the stop picked before,
  // runs perStop, opens its full card, runs cardChecks, switches the card
  // to the TOML view, runs them again, and closes the card with Escape,
  // which leaves the stop picked; it ends the spotlight at the end. Each
  // pick, open and switch draws the whole page again, and the browser
  // stops writing the address after a few hundred writes in a short time,
  // so the pass is as short as it can be. each and eachCard answer the
  // first complaint of row.
  type StopCheck = (id: string, b: HTMLElement, card: HTMLElement) => string;
  type CardCheck = (id: string, view: string, s: StepDef | undefined) => string;
  const found: Record<string, string> = {};
  const cardFound: Record<string, string> = {};
  let walked = false;
  const walk = () => {
    if (walked) return;
    walked = true;
    const note = (got: Record<string, string>, r: string, fn: () => string, where: string) => {
      if (got[r]) return;
      let bad: string;
      try {
        bad = fn();
      } catch (e) {
        bad = 'threw ' + looprailTest.formatError(e);
      }
      if (bad) got[r] = where + bad;
    };
    try {
      for (const id of order()) {
        stopOf(id).click();
        const cards = $$('#lmap-page-map .spot');
        const picked =
          sel() !== id ? 'pressing ' + id + ' puts ' + sel() + ' in the spotlight: ' + location.hash + ' ' + errs.join('; ') : cards.length !== 1 ? 'with ' + id + ' picked there are ' + cards.length + ' spotlight cards' : '';
        for (const [r, fn] of Object.entries(perStop)) note(found, r, () => picked || fn(id, stopOf(id), cards[0]), id + ': ');
        if (picked) {
          for (const r of Object.keys(cardChecks)) note(cardFound, r, () => picked, id + ': ');
          continue;
        }
        $('#lmap-page-map .spot [data-card]:not([data-view])').click();
        for (const [r, fn] of Object.entries(cardChecks)) note(cardFound, r, () => fn(id, 'card', byName.get(id)), id + ' in the card view: ');
        $('[data-role="view"][data-view="toml"]', insp()).click();
        for (const [r, fn] of Object.entries(cardChecks)) note(cardFound, r, () => fn(id, 'toml', byName.get(id)), id + ' in the toml view: ');
        escape();
      }
    } finally {
      if (sel()) clear();
    }
  };
  const each = (row: string) => {
    walk();
    return found[row] || '';
  };
  const eachCard = (row: string) => {
    walk();
    return cardFound[row] || '';
  };
  const where = (id: string) => {
    const s = byName.get(id);
    return s ? 'step ' + s.number + ' of ' + steps.length : id === 'inputs' ? 'where the line starts' : 'where the line ends';
  };
  const describe = (id: string) => {
    const s = byName.get(id);
    return s ? s.description || '' : id === 'inputs' ? 'What ' + theRoot().name + ' takes in.' : 'What a run gives back.';
  };
  const dependents = (id: string) => steps.filter((s) => s.needs.includes(id)).map((s) => s.name);
  const peers = (id: string) => steps.filter((s) => s.name !== id && stageOf(s.name) === stageOf(id)).map((s) => s.name);
  const remarkKeys = (s: StepDef) => {
    const has = (k: string) => s.keys.some((x) => x.key === k);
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
  };
  const remarkText = (s: StepDef, k: string) => {
    const key = s.keys.find((x) => x.key === k);
    const written: Record<string, string | undefined> = { when: s.when, until: s.until?.text, timeout: s.timeout, for_each: s.for_each?.text, brief: s.brief?.path, looprail: s.runs?.path };
    return written[k] ?? (key ? key.text : '');
  };
  const cardRows = (card: Element): [string, HTMLElement][] => $$('.sp-f > div', card).map((r) => [words($('dt', r)), $('dd', r)]);
  const linksOf = (dd: Element) => (dd.textContent === 'nothing' ? [] : $$('a.sl', dd).map((a) => a.dataset.key));
  const chipsOf = (s: StepDef) => {
    const out = s.state_update.map((u) => (u.how === 'set' ? '=' : '+') + u.name);
    for (const k of new Set(s.reads.filter((r) => r.scope === 'state').map((r) => r.name))) out.push('eye' + k);
    return out;
  };
  const op = (el: Element) => parseFloat(css(el, 'opacity'));
  // mapDims fails unless, with id picked, every other stop is dimmed, a
  // neighbour less than the rest, and the tracks that touch it are full.
  // Which stops are pressed holds in jsdom too; how dim each is is the
  // stylesheet's.
  const mapDims = (id: string) => {
    const near = new Set<string>();
    for (const t of tracks) {
      const [a, b] = t.split('>');
      if (a === id) near.add(b);
      if (b === id) near.add(a);
    }
    for (const s of steps) {
      if (s.on_fail && s.on_fail.step === id) near.add(s.name);
      if (s.name === id && s.on_fail) near.add(s.on_fail.step);
    }
    near.delete(id);
    if (stopOf(id).getAttribute('aria-pressed') !== 'true') return id + ' is not pressed';
    if (browser && op(stopOf(id)) !== 1) return 'the picked stop is at ' + op(stopOf(id));
    for (const b of stops()) {
      const other = b.dataset.step || '';
      if (other === id) continue;
      if (b.getAttribute('aria-pressed') !== 'false') return other + ' is pressed too';
      if (!browser) continue;
      if (!(op(b) < 1)) return other + ' is not dimmed';
      for (const c of stops()) if (near.has(other) && !near.has(c.dataset.step || '') && c.dataset.step !== id && !(op(b) > op(c))) return 'the neighbour ' + other + ' is no brighter than ' + c.dataset.step;
    }
    if (browser) {
      for (const p of inMap('.e[data-a]')) {
        const touches = p.dataset.a === id || p.dataset.b === id;
        if (touches !== (op(p) === 1)) return 'a track from ' + p.dataset.a + ' to ' + p.dataset.b + ' is at ' + op(p);
      }
    }
    return '';
  };
  // The nested looprails: the chip of a looprail step, the words it
  // draws, and a dive.
  const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() || p;
  const many = (n: number, one: string, more: string) => n + ' ' + (n === 1 ? one : more);
  const chipOf = (id: string) => stopOf(id).parentElement?.querySelector<HTMLElement>(':scope > .nest, :scope > .vnest > .nest') ?? null;
  const meets = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const at = () => {
    const m = /[#&]at=([^&]*)/.exec(location.hash);
    return m ? m[1].split('/').map(decodeURIComponent).join('/') : '';
  };
  const lineOf = (f: FileDef) => same('the stops', order(), ['inputs', ...f.steps.map((s) => s.name), 'outputs']);
  const fits = (when: string) => (browser && document.documentElement.scrollWidth > innerWidth ? when + ', the page is ' + document.documentElement.scrollWidth + ' px wide' : '');
  const home = async () => {
    if (location.hash === '#map') return;
    location.hash = '#map';
    await tick();
  };
  const childHeader = () => {
    if (!dive) return '';
    const head = $('#lmap-mhead');
    const child = d.files[dive.runs.file];
    const fe = dive.for_each;
    const often = fe ? 'once for each item of ' + fe.text + (fe.max_items !== undefined ? ' (at most ' + fe.max_items + ')' : '') + ', all at once' : 'once';
    const inputs = (child.inputs || []).filter((i) => i.group === 'static').length;
    const bad =
      is('the head', head.querySelector('.lmap-child-t')?.textContent, dive.name + ' runs ' + child.name + ' ' + often) ||
      is("the head's path", head.querySelector('.lmap-child-p')?.textContent, child.path + ' · ' + many(child.steps.length, 'step', 'steps') + ' · ' + many(inputs, 'input', 'inputs'));
    if (bad) return bad;
    if (!head.querySelector('.lmap-child-t > svg')) return 'the head has no looprail shape';
    if (!head.querySelector('.lmap-child-p code .hl')) return "the head's path does not go through syntax.ts";
    return '';
  };
  const legendGroup = (name: string) => $('#lmap-legend .lg[data-group="' + name + '"]');
  const items = (name: string) => $$('.lgi', legendGroup(name)).map((el) => words(el).trim());
  const opened = (fn: () => string) => {
    const det = must(document.querySelector<HTMLDetailsElement>('#lmap-legend details'), 'the key to the map');
    det.open = true;
    try {
      return fn();
    } finally {
      det.open = false;
    }
  };

  // What the full card should show, from the document.
  // tokenVar is the variable each token class of syntax.ts is coloured by.
  const tokenVar: Record<string, string> = {
    key: '--syn-key', tbl: '--syn-key', str: '--syn-string', num: '--syn-number', lit: '--syn-number', type: '--syn-type', com: '--syn-comment',
    cmd: '--syn-command', flag: '--syn-flag', var: '--syn-variable', brace: '--syn-placeholder', scope: '--syn-ref', ref: '--syn-ref', prop: '--syn-ref',
    pun: '--syn-punct', op: '--syn-punct', dir: '--muted', file: '--fg', mdh: '--fg', mdb: '--fg', mdc: '--fg', hid: '--muted',
  };
  // tokenLook is the weight or style a token class has besides its colour.
  const tokenLook: Record<string, [string, string]> = { tbl: ['font-weight', '600'], cmd: ['font-weight', '600'], brace: ['font-weight', '700'], mdh: ['font-weight', '700'], scope: ['font-weight', '600'], com: ['font-style', 'italic'] };
  // tokensRight fails unless every token inside an element of class hl
  // under el has a class a variable colours, and in a browser the colour
  // of that variable, and its weight or style.
  const tokensRight = (el: Element) => {
    for (const hl of el.querySelectorAll('.hl')) {
      if (browser && css(hl, 'color') !== probe('var(--fg)')) return 'the plain text of a coloured value is ' + css(hl, 'color');
      for (const t of hl.querySelectorAll('[class^="t-"]')) {
        const cls = (t.getAttribute('class') || '').slice(2);
        if (cls === 'ph') {
          if (browser && !css(t, 'box-shadow').includes(probe('color-mix(in srgb, var(--syn-placeholder) 22%, transparent)'))) return 'a placeholder has no ring of --syn-placeholder: ' + css(t, 'box-shadow');
          continue;
        }
        if (cls === 'path') continue;
        const v = tokenVar[cls];
        if (!v) return 'syntax.ts writes the class t-' + cls + ', which no variable colours';
        if (!browser) continue;
        if (css(t, 'color') !== probe('var(' + v + ')')) return 't-' + cls + ' ' + JSON.stringify(t.textContent) + ' is ' + css(t, 'color') + ', not ' + v;
        const look = tokenLook[cls];
        if (look && css(t, look[0]) !== look[1]) return 't-' + cls + ' has ' + look[0] + ' ' + css(t, look[0]);
        if (!look && css(t, 'font-style') === 'italic') return 't-' + cls + ' is italic, which only a comment is';
      }
    }
    return '';
  };
  const hidSpan = (el: Element | null | undefined) => !!el && el.matches('span.t-hid') && el.textContent === d.hidden && el.getAttribute('title') === 'looprail render does not write this value into the page';
  const insp = () => $('#lmap-insp');
  const scrim = () => $('#lmap-scrim');
  const secOf = (title: string) => $$('.sec', insp()).find((x) => x.querySelector('h3')?.textContent === title);
  const dts = (el: Element | null | undefined) => (el ? $$(':scope > dl > div > dt', el).map((x) => words(x)) : []);
  const ddOf = (el: Element, name: string) => $$(':scope > dl > div', el).find((x) => x.querySelector('dt')?.textContent === name)?.querySelector<HTMLElement>('dd') ?? null;
  const ddIn = (el: Element | null | undefined, name: string) => must(ddOf(must(el, 'the section of ' + name), name), 'the row ' + name);
  const stages = () => Math.max(0, ...steps.map((s) => stageOf(s.name)));
  const limitKeys = (s: StepDef) => (theRoot().limits || []).filter((l) => s.limit_keys.includes(l.key) && l.max_parallel > 0);
  const refName = (r: StepDef['reads'][number]) => (r.scope === 'steps' ? ['steps', r.step, r.field || 'outputs', r.name].filter(Boolean).join('.') : r.name ? r.scope + '.' + r.name : r.scope);
  const confKeys = (s: StepDef) => {
    const out: string[] = [];
    const api = s.kind === 'api';
    for (const k of remarkKeys(s)) {
      if (api && k === 'timeout') continue;
      out.push(k);
      const a = k === 'agent' && (theRoot().agents || []).find((x) => x.name === s.agent);
      if (a) out.push('lifetime', ...(a.llm.length ? ['llm'] : []));
    }
    // 7.1: an api step shows method and url, then headers and body, then
    // the attempt keys.
    const first = api ? ['method', 'url', 'headers', 'body', 'timeout', 'retries', 'retry_delay'] : ['method', 'url', 'run', 'input', 'ask'];
    const rest: string[] = [];
    for (const k of s.keys) if (!rest.includes(k.key) && k.key !== 'accept_exit' && k.key !== 'cwd') rest.push(k.key);
    if (api && s.timeout && !rest.includes('timeout')) rest.push('timeout');
    const place = (k: string) => (first.includes(k) ? first.indexOf(k) : first.length);
    return out.concat(rest.sort((a, b) => place(a) - place(b)));
  };
  const envRows = (s: StepDef, key: string) => (theRoot().env || []).filter((e) => (e.group === 'set' || e.group === 'request') && e.at.some((a) => a.step === s.name && a.key === key && !a.file));
  const sourceLines = (span: Span) => theRoot().source.split('\n').slice(span.start - 1, span.end);
  const label = () => (theRoot().format === 'json' ? 'JSON' : 'TOML');
  // figures checks the figures of the TOML view against spans, in file
  // order: the caption, the gutter, and the lines as the masked source
  // has them.
  const figures = (spans: (Span | undefined)[], what: string) => {
    const want = spans.filter((s): s is Span => !!s).sort((a, b) => a.start - b.start);
    const got = $$('figure.srcf', insp());
    if (!want.length) return got.length ? 'a stop with no lines shows ' + got.length + ' figures' : is('the empty view', insp().querySelector('.card > .empty')?.textContent, what + ' has no table of its own in the file.');
    if (got.length !== want.length) return got.length + ' figures, want ' + want.length;
    for (const [i, sp] of want.entries()) {
      const fig = got[i];
      const cap = is('the caption', words($('figcaption', fig)), theRoot().path + ' · lines ' + sp.start + ' to ' + sp.end);
      if (cap) return cap;
      const lines = sourceLines(sp);
      const gut = $('pre.gut', fig);
      if (gut.textContent !== lines.map((_, j) => sp.start + j).join('\n')) return 'the gutter reads ' + JSON.stringify(gut.textContent);
      const code = $('pre.code', fig);
      const text = words(code);
      if (text !== lines.join('\n')) return 'the lines read ' + JSON.stringify(text) + ', want ' + JSON.stringify(lines.join('\n'));
      if (text.split('\n').length !== sp.end - sp.start + 1) return 'the view has ' + text.split('\n').length + ' lines';
      const masks = lines.join('\n').split(d.hidden).length - 1;
      const hid = $$('.t-hid', code);
      if (hid.length !== masks || !hid.every(hidSpan)) return hid.length + ' masked values, want ' + masks;
      if (hid.some((h) => !h.closest('.t-str'))) return 'a masked value in the lines is not in a string';
    }
    return '';
  };
  // checkCards draws the full card of each step of the root in view
  // straight from the place, as no click does, runs check on it, and
  // draws the card of the place it found again.
  const checkCards = (view: 'card' | 'toml', check: CardCheck) => {
    if (!root) return '';
    const place = looprail.linemap.app.current();
    const saved = { ...place };
    try {
      for (const s of steps) {
        Object.assign(place, { sel: s.name, card: true, view });
        looprail.linemap.card.draw(insp(), scrim(), looprail.linemap.app.here(), theRoot());
        const bad = check(s.name, view, s);
        if (bad) return s.name + ': ' + bad;
      }
      return '';
    } finally {
      Object.assign(place, saved);
      looprail.linemap.card.draw(insp(), scrim(), looprail.linemap.app.here(), theRoot());
    }
  };

  // The State and Setup pages, from the document.
  const touch = () => {
    const m = /[#&]touch=([^&]*)/.exec(location.hash);
    return m ? decodeURIComponent(m[1]) : null;
  };
  const block = () => {
    const m = /[#&]block=([^&]*)/.exec(location.hash);
    return m ? decodeURIComponent(m[1]) : null;
  };
  // onPage runs fn on page, which it shows unless it shows already.
  const onPage = async (page: string, fn: () => string) => {
    if (location.hash !== '#' + page) {
      location.hash = '#' + page;
      await tick();
    }
    return fn();
  };
  // follows shows the page of hash, clicks the step link pick() finds
  // there, and fails unless it opens the Line map with that step in the
  // spotlight.
  const follows = async (hash: string, pick: () => HTMLElement | null | undefined) => {
    if (location.hash !== hash) {
      location.hash = hash;
      await tick();
    }
    try {
      const a = pick();
      if (!a) return 'no step link to follow';
      const key = a.dataset.key;
      a.click();
      await tick();
      if (!location.hash.startsWith('#map') || sel() !== key) return 'a step link writes ' + location.hash + ', want the Line map with ' + key + ' picked';
      return shown($('#lmap-page-map')) && $$('#lmap-page-map .spot').length === 1 ? '' : 'a step link shows no spotlight card';
    } finally {
      if (sel()) clear();
      await home();
    }
  };
  const skeys = () => $$('#lmap-page-state li.skey');
  const groups = () => $$('#lmap-page-setup .groups > .group');
  const group = (name: string) => groups().find((g) => g.dataset.block === name);
  const groupTitles = () => groups().map((g) => words(g.querySelector('h3')));
  const otherTables = (f: FileDef) => (f.tables || []).filter((t) => t.name !== 'metadata' && t.name !== 'config');
  // lives are the outputs of the root that steps of two or more later
  // stages read.
  const lives = (f: FileDef) => {
    const out: { step: string; output: string; readers: string[] }[] = [];
    for (const s of f.steps) {
      for (const o of s.outputs) {
        const later = new Set(o.read_by.filter((n) => byName.has(n)).map((n) => stageOf(n)).filter((g) => g > stageOf(s.name)));
        if (later.size >= 2) out.push({ step: s.name, output: o.name, readers: o.read_by });
      }
    }
    return out;
  };
  const setupTitles = (f: FileDef) => {
    const t: string[] = [];
    if (f.tmpdirs && f.tmpdirs.length) t.push('Temp folders · [config.tmpdirs]');
    if (f.config && f.config.length) t.push('Config · [config]');
    t.push('Environment and secrets');
    if (f.inputs && f.inputs.length) t.push('Inputs · [inputs.*]');
    if (lives(f).length) t.push('Values that travel');
    if (f.limits && f.limits.length) t.push('Limits · [limits.*]');
    if (f.agents && f.agents.length) t.push('Named agents · [agents.*]');
    if (f.operator) t.push('Operator · [operator]');
    if (f.outputs && f.outputs.length) t.push('Outputs · [outputs.*]');
    for (const x of otherTables(f)) t.push('[' + x.name + ']');
    return t;
  };
  // filledOf is how many slots of the limit l the root's steps can take
  // at once.
  const filledOf = (l: { max_parallel: number; steps: string[] }) => {
    const most = Math.max(
      0,
      ...l.steps.map((n) => {
        const s = byName.get(n);
        if (!s) return 0;
        if (!s.for_each || s.runs || s.kind === 'looprail') return 1;
        const f = fileFan(s);
        return f === null ? l.max_parallel : f;
      }),
    );
    return Math.min(l.max_parallel, most);
  };
  const envOrder: [string, string][] = [
    ['set', 'Set for a step'],
    ['request', 'Sent with a request'],
    ['environment', "Taken from looprail's environment"],
    ['provided', 'Provided by looprail'],
    ['command', 'Read in a command (a reading of the text, not a declaration)'],
  ];
  // envGroup fails unless the rows of group g on the Setup page are the
  // root's env rows of g, in order, each with its name, and fn finds each
  // right.
  const envGroup = (g: string, fn: (li: HTMLElement, e: EnvDef) => string) => {
    const want = root ? (root.env || []).filter((e) => e.group === g) : [];
    const lis = $$('#lmap-page-setup .eg[data-group="' + g + '"] li.env');
    const bad = is('the rows of ' + g, lis.map((li) => words($('.inname', li))).join(), want.map((e) => e.name).join());
    if (bad) return bad;
    for (const [i, e] of want.entries()) {
      const b = fn(lis[i], e);
      if (b) return b;
    }
    return '';
  };
  // marked fails unless the Line map marks the steps that touch the state
  // key k and dims the rest.
  const marked = (k: StateDef) => {
    const touched = new Set([...k.set_by, ...k.appended_by, ...k.read_by, ...k.file_read_by]);
    if (!map().classList.contains('has-state')) return 'the map is not marked for state.' + k.name;
    for (const b of stops()) {
      const on = touched.has(b.dataset.step || '');
      if (b.classList.contains('hl') !== on || b.classList.contains('dim') === on) return b.dataset.step + (on ? ' is not marked' : ' is not dimmed');
      if (browser && !on && b !== document.activeElement && !(op(b) < 1)) return b.dataset.step + ' is marked dimmed, but full';
    }
    return '';
  };

  // The layers, from the document.
  const allLayers = ['cond', 'state', 'life', 'facts'];
  const whenWords = (w: string) =>
    w
      .replace(/^\s*\{\{\s*|\s*\}\}\s*$/g, '')
      .replace(/\bsteps\.[\w-]+\.outputs\./g, '')
      .replace(/\b(inputs|state)\./g, '')
      .replace(/!=/g, '≠')
      .replace(/==/g, '=')
      .replace(/&&/g, 'and')
      .replace(/\|\|/g, 'or');
  // zonesOf are the zones the Conditions layer should draw round the
  // stages of the root: each stage of two or more steps, and each stage
  // of one step that fans out.
  type Zone = { g: number; names: string[]; fan: boolean; top: string; bottom: string; skip: [string, string] | null };
  const zonesOf = () => {
    const out: Zone[] = [];
    for (let g = 1; g <= stages(); g++) {
      const real = steps.filter((s) => stageOf(s.name) === g);
      const names = real.map((s) => s.name);
      if (real.length === 1 && fanOf(real[0])) {
        const lim = limitOf(real[0]);
        out.push({ g, names, fan: true, top: 'for each item' + (lim === null ? '' : ' · up to ' + lim + ' at once'), bottom: 'all join', skip: null });
        continue;
      }
      if (real.length < 2) continue;
      const n = real.length;
      const oneOf = real.every((s) => names.every((o) => o === s.name || (s.one_of || []).includes(o)));
      const when = real[0].when;
      const same = when !== undefined && real.every((s) => s.when === when);
      const joiner = steps.find((s) => names.every((x) => s.needs.includes(x)));
      const fork = real.every((s) => s.needs.length === 1 && s.needs[0] === real[0].needs[0]) ? real[0].needs[0] : null;
      out.push({
        g,
        names,
        fan: false,
        top: oneOf ? 'one of ' + n : (same ? 'when ' + whenWords(when) + ' · ' : '') + n + ' at once',
        bottom: !oneOf && joiner ? 'all ' + n + ' join' + (same ? ' · or all skipped' : '') : '',
        skip: same && fork && byName.has(fork) && joiner && stageOf(joiner.name) === g + 1 ? [fork, joiner.name] : null,
      });
    }
    return out;
  };
  const zoned = (id: string) => zonesOf().some((z) => !z.fan && z.names.includes(id));
  // livesOf is what the Lifetimes layer should show living across the
  // root's stops.
  type Life = { name: string; whole: boolean; spots: boolean; steps: string[]; colour: string; text: string };
  const sessions: Record<string, string> = { run: 'one session for the whole run', step: 'a new session for each step that runs it', item: 'a new session for each for_each item' };
  const livesOf = () => {
    const out: Life[] = [];
    if (!steps.length) return out;
    const f = theRoot();
    const tmp = f.tmpdirs || [];
    if (tmp.length) out.push({ name: tmp.join(' · '), whole: true, spots: false, steps: [], colour: '--edge', text: tmp.length === 1 ? 'a temp folder' : tmp.length + ' temp folders' });
    for (const a of f.agents || []) {
      const users = steps.filter((s) => s.agent === a.name).map((s) => s.name);
      const text = sessions[a.lifetime] || 'lifetime ' + a.lifetime;
      if (a.lifetime === 'run' && (users.length || a.operator)) out.push({ name: a.name, whole: true, spots: false, steps: users, colour: '--f-agent', text });
      else if (users.length) out.push({ name: a.name, whole: false, spots: true, steps: users, colour: '--f-agent', text });
    }
    for (const l of lives(f)) out.push({ name: l.step + '.' + l.output, whole: false, spots: false, steps: [l.step, ...l.readers.filter((n) => byName.has(n))], colour: '--f-' + stepOf(l.step).kind, text: '' });
    return out;
  };
  const few = (names: string[]) => names.slice(0, 3).join(', ') + (names.length > 3 ? ', …' : '');
  const tomlField = (text: string, name: string) => (new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"').exec(text) || [])[1] || '';
  // factsOf are the short facts of the stop id of the root.
  const factsOf = (id: string) => {
    const f = theRoot();
    if (id === 'inputs') return (f.inputs || []).length ? [few((f.inputs || []).map((x) => x.name))] : ['takes no input'];
    if (id === 'outputs') return (f.outputs || []).length ? [few((f.outputs || []).map((x) => x.name))] : ['gives nothing back'];
    const s = stepOf(id);
    const key = (k: string) => s.keys.find((x) => x.key === k)?.text || '';
    const out: string[] = [];
    if (s.until) out.push('until ' + s.until.condition);
    if (s.timeout) out.push('timeout ' + s.timeout);
    const exit = key('accept_exit').replace(/^accept_exit\s*=\s*/, '').replace(/^\[\s*|\s*\]$/g, '');
    if (exit) out.push('accept_exit ' + exit);
    if (tomlField(key('input'), 'kind')) out.push(tomlField(key('input'), 'kind'));
    if (s.agent) out.push(s.agent);
    if (tomlField(key('decision-model'), 'name')) out.push(tomlField(key('decision-model'), 'name'));
    for (const k of ['method', 'tool', 'runtime']) if (key(k)) out.push(key(k));
    if (key('cwd')) out.push('cwd ' + key('cwd'));
    if (s.brief) out.push('brief ' + base(s.brief.path));
    if (s.for_each) out.push('for_each' + (s.for_each.max_items === undefined ? '' : ' · at most ' + s.for_each.max_items + (s.for_each.max_items === 1 ? ' item' : ' items')));
    if (!out.length && s.outputs.length) out.push('gives ' + few(s.outputs.map((o) => o.name)));
    return out;
  };
  // markers are the marks each layer draws on the line, and has says
  // whether the root gives the layer anything to draw, on the map shown.
  const markers: Record<string, string> = { cond: '.zone, .vzone, .wn, .lpl, .lpn, .e.skip', state: '.srow, .sm, .vt .chips .sc', life: '.lf, .rail, .lkey', facts: '.st .no, .st .tg, .st .vd' };
  const touchesState = (s: StepDef) => s.state_update.length > 0 || s.reads.some((r) => r.scope === 'state') || s.reads_state_file;
  const has: Record<string, () => boolean> = {
    cond: () => zonesOf().length > 0 || steps.some((s) => (s.when !== undefined && !zoned(s.name)) || (s.on_fail && (byName.has(s.on_fail.step) || s.on_fail.step === s.name))),
    state: () => (wide() ? (theRoot().state || []).length > 0 : steps.some(touchesState)),
    life: () => livesOf().length > 0,
    facts: () => true,
  };
  // keysOf are the state keys of the root the stop id touches.
  const keysOf = (id: string) =>
    new Set((theRoot().state || []).filter((k) => [...k.set_by, ...k.appended_by, ...k.read_by, ...k.file_read_by].includes(id) || (id === 'outputs' && k.outputs.length)).map((k) => k.name));
  // rowMarks are the marks of the ledger row of the state key k, by how.
  const rowMarks = (k: StateDef) => {
    const row = inMap('button.srow').find((b) => b.dataset.state === k.name);
    return row ? Array.from(row.querySelectorAll<El>('.sm')) : null;
  };
  const near = (a: number, b: number, pad: number) => Math.abs(a - b) <= pad;
  const xOf = (id: string) => {
    const r = discOf(id);
    return (r.left + r.right) / 2;
  };
  const yOf = (id: string) => {
    const r = discOf(id);
    return (r.top + r.bottom) / 2;
  };
  // markIs fails unless the marks of how in the row of each state key are
  // one for each step of list(k), with glyph, and in a browser each under
  // its stop.
  const markIs = (how: string, list: (k: StateDef) => string[], glyph: string) => {
    for (const k of theRoot().state || []) {
      const ms = rowMarks(k);
      if (!ms) return 'state.' + k.name + ' has no row';
      const got = ms.filter((m) => m.dataset.how === how);
      const want = list(k);
      if (got.length !== want.length) return 'state.' + k.name + ' has ' + got.length + ' ' + how + ' marks, want ' + want.length;
      for (const m of got) {
        if (glyph && m.textContent !== glyph) return 'a ' + how + ' mark of state.' + k.name + ' reads ' + JSON.stringify(m.textContent);
        if (!glyph && !m.querySelector('svg')) return 'a ' + how + ' mark of state.' + k.name + ' has no eye';
        if (!browser) continue;
        const r = m.getBoundingClientRect();
        const x = (r.left + r.right) / 2;
        if (!want.some((n) => near(x, xOf(n), 45))) return 'a ' + how + ' mark of state.' + k.name + ' sits under no stop of ' + want.join(', ');
      }
    }
    return '';
  };
  // pointer is a pointer event of type, or a mouse event of that type
  // where there is no PointerEvent, as in jsdom.
  const pointer = (type: string) => (typeof PointerEvent === 'function' ? new PointerEvent(type, { bubbles: true }) : new MouseEvent(type, { bubbles: true }));

  const rows: Record<string, Row> = {
    H1: () => {
      const files = new Set(d.folder?.entries.filter((e) => e.key && d.files[e.key]).map((e) => e.key));
      if (files.size > 1) {
        const pick = maybe('.lmap-head h1 button[aria-haspopup="dialog"]');
        return pick ? is('the picker name', pick.textContent, root?.name) : 'the folder has no switcher';
      }
      if (maybe('#lmap-picker') || maybe('.lmap-head h1 button')) return 'a switcher shows without a choice of files';
      const a = maybe('.lmap-head h1 a');
      if (!a) return 'the h1 holds no link';
      return is('the name', a.textContent, root ? root.name : none) || is('its link', a.getAttribute('href'), '#map');
    },
    H2: () => {
      const path = $('#lmap-path');
      const lead = $('#lmap-lead');
      if (!root) return path.hidden ? '' : 'a page with no file shows a path';
      const bad = is('the path', path.textContent, root.path) || (shown(path) ? '' : 'the path does not show');
      if (bad) return bad;
      if (!root.description) return lead.hidden ? '' : 'a file with no description shows one';
      if (lead.textContent !== root.description || lead.title !== root.description) return 'the description is ' + JSON.stringify(lead.textContent);
      if (!browser) return '';
      const narrow = innerWidth < 900;
      const lines = lead.getBoundingClientRect().height / parseFloat(getComputedStyle(lead).lineHeight);
      if (narrow && lines > 2.1) return 'the description takes ' + lines.toFixed(1) + ' lines on a phone';
      return '';
    },
    H3: () => {
      const links = $$('nav.lmap-menu a');
      const menu = links.map((a) => a.textContent + ' ' + a.getAttribute('href')).join(', ');
      const bad = is('the menu', menu, 'Line map #map, State #state, Setup #setup');
      if (bad) return bad;
      const current = links.filter((a) => a.getAttribute('aria-current') === 'page');
      if (current.length !== 1 || current[0].dataset.page !== 'map') return 'the menu marks ' + current.map((a) => a.textContent).join(', ');
      return links.map(big).find((s) => s) || '';
    },
    H4: () => {
      const b = maybe('#theme-open');
      if (!b || b.getAttribute('aria-haspopup') !== 'dialog') return 'no Theme button';
      const sized = big(b);
      if (sized) return sized;
      // jsdom has no modal dialog: showModal is a browser's.
      if (!browser) return '';
      b.click();
      const dlg = document.querySelector<HTMLDialogElement>('dialog#theme-dialog.thm');
      const open = !!dlg && dlg.open && !!dlg.querySelector('select[data-thm="style"]');
      if (!dlg || !open) return 'the Theme button opens no Theme dialog';
      // Done closes it as a reader does, and gives the focus back at once.
      // dlg.close() alone leaves that to the close event, which a tab not
      // shown gets late, and its focus would land in a later check.
      $('.thm-foot [data-thm-close]', dlg).click();
      if (dlg.open) return 'Done leaves the Theme dialog open';
      return document.activeElement === b ? '' : 'Done gives the focus to ' + focusName();
    },
    B1: () => {
      const bar = maybe('#lmap-bar');
      if (!root) return bar ? 'a page with no file draws the bar' : '';
      if (!bar || !bar.closest('#lmap-page-map') || !bar.contains(maybe('#lmap-strip'))) return 'the map page has no bar holding the strip';
      if (!browser) return '';
      if (css(bar, 'position') !== 'sticky') return 'the bar is ' + css(bar, 'position') + ', not sticky';
      const host = $('#lmap-mhost').getBoundingClientRect();
      const y = scrollY + host.top + 60;
      if (host.height > bar.offsetHeight + 120 && document.documentElement.scrollHeight - innerHeight > y) {
        scrollTo(0, y);
        const top = bar.getBoundingClientRect().top;
        scrollTo(0, 0);
        if (Math.abs(top - parseFloat(css(bar, '--stick') || '0')) > 1) return 'scrolled past the top of the map, the bar is at ' + top;
      }
      return '';
    },
    B3: () => {
      const el = $('#lmap-strip');
      if (!root) return '';
      if (el.getAttribute('aria-live') !== 'polite') return 'the strip is not aria-live="polite"';
      return is('the glance', el.textContent, glance());
    },
    L1: () => {
      if (!root) return stops().length ? 'a page with no file draws stops' : '';
      const bad = same('the stops', order(), ['inputs', ...steps.map((s) => s.name), 'outputs']) || once('the stops', order());
      if (bad) return bad;
      if ($('svg.trk', map()).getAttribute('aria-hidden') !== 'true') return 'the tracks are not aria-hidden';
      for (const b of stops()) {
        const id = b.dataset.step || '';
        const s = byName.get(id);
        if (b.tagName !== 'BUTTON' || b.querySelector('button')) return id + ' is no one button';
        if (!['true', 'false'].includes(b.getAttribute('aria-pressed') || '')) return id + ' has no aria-pressed';
        const pic = b.querySelector('.si svg');
        if (!pic || !pic.children.length || (browser && !pic.getBoundingClientRect().width)) return id + ' has no picture';
        if (b.querySelector('.nm')?.textContent !== id) return id + ' does not show its name';
        const word = id === 'outputs' ? '[outputs.*]' : s ? s.kind : 'inputs';
        const kind = b.querySelector(wide() ? '.kd' : '.pill');
        if (!kind || kind.textContent !== word) return id + ' shows the kind ' + JSON.stringify(kind && kind.textContent) + ', want ' + word;
        if (!browser) continue;
        const size = ['width', 'height'].map((n) => parseFloat(css($('.si', b), n)));
        if (!b.classList.contains('fan') && size.some((n) => Math.abs(n - 42) > 0.1)) return id + "'s disc is " + size.join(' by ');
        if (innerWidth < 900 && big(b)) return big(b);
      }
      return '';
    },
    L2: () => {
      if (!root) return '';
      const b = stopOf('inputs');
      if (!b.matches('.term.k-inputs') || !b.querySelector('.si svg.mini.k-inputs')) return 'inputs is not drawn as the inputs terminus';
      return browser ? measure("inputs' corners", css($('.si', b), 'border-top-left-radius'), '12px') : '';
    },
    L3: () => {
      if (!root) return '';
      const b = stopOf('outputs');
      if (!b.matches('.term') || !b.querySelector('.si svg.end')) return 'outputs has no bullseye';
      return browser ? measure("outputs' corners", css($('.si', b), 'border-top-left-radius'), '12px') : '';
    },
    L4: () => {
      if (!root) return '';
      const bad = same('the tracks', pairs('path.e.main'), [...tracks]);
      if (bad || !browser) return bad;
      const p = paths('path.e.main')[0];
      return measure('a track', css(p, 'stroke-width'), '5px') || measure("a track's caps", css(p, 'stroke-linecap'), 'round');
    },
    L5: () => {
      if (!root) return '';
      for (const t of tracks) {
        const [a, b] = t.split('>');
        const hops = stageOf(b) - stageOf(a);
        const ps = paths('path.e.main').filter((p) => p.dataset.a === a && p.dataset.b === b);
        if (ps.length !== hops) return t + ' is drawn in ' + ps.length + ' pieces over ' + hops + ' stages';
        if (hops < 2 || !browser) continue;
        const others = stops()
          .filter((s) => s.dataset.step !== a && s.dataset.step !== b)
          .map((s): [string, DOMRect] => [s.dataset.step || '', $('.si', s).getBoundingClientRect()]);
        for (const p of ps) for (const q of pointsOf(p, 40)) for (const [id, r] of others) if (inside(q, r, -3)) return t + ' runs through ' + id;
      }
      return '';
    },
    L6: () => {
      if (!root) return '';
      const outs = [...tracks].map((t) => t.split('>')[0]);
      const want = [...new Set(outs)].filter((a) => outs.filter((x) => x === a).length > 1);
      const got = inMap('circle.jn.fork').map((c) => c.dataset.step);
      return same('the fork dots', got, want) || once('the fork dots', got) || inMap('circle.jn').map((c) => (c.getAttribute('r') === '4.5' ? '' : 'a dot has r ' + c.getAttribute('r'))).find(Boolean) || '';
    },
    L7: () => {
      if (!root) return '';
      const ins = [...tracks].map((t) => t.split('>')[1]);
      const want = [...new Set(ins)].filter((b) => ins.filter((x) => x === b).length > 1);
      const got = inMap('circle.jn.join[data-step]').map((c) => c.dataset.step);
      return same('the join dots', got, want) || once('the join dots', got);
    },
    L8: () => {
      if (!root) return '';
      const got = paths('path.gate').map((p) => p.dataset.step);
      const bad = same('the gate bars', got, steps.filter((s) => s.gate).map((s) => s.name)) || once('the gate bars', got);
      if (bad || !got.length || !browser) return bad;
      return measure('a gate bar', css(paths('path.gate')[0], 'stroke-width'), '4px');
    },
    // L9 and L11 are drawn by the stylesheet alone: a dashed ring, a
    // stacked shadow.
    L9: () => {
      if (!browser) return '';
      for (const s of steps) {
        const ring = css($('.si', stopOf(s.name)), 'border-top-style');
        if ((s.when !== undefined) !== (ring === 'dashed')) return s.name + "'s ring is " + ring;
      }
      return '';
    },
    L10: () => {
      for (const s of steps) {
        const n = fanOf(s);
        const thin = paths('path.e.thin').filter((p) => p.dataset.a === s.name).length;
        if (thin !== n) return s.name + ' fans into ' + thin + ' tracks, want ' + n;
        const b = stopOf(s.name);
        if (b.classList.contains('fan') !== !!n) return s.name + (n ? ' is no capsule' : ' is a capsule');
        if (n && fileFan(s) === null && /\d/.test(words(b).replace(s.name, ''))) return s.name + ' states a number the file does not give: ' + b.textContent;
      }
      return '';
    },
    L11: () => {
      if (!browser) return '';
      for (const s of steps) {
        const stacked = !!s.for_each && !fanOf(s);
        const shadow = css($('.si', stopOf(s.name)), 'box-shadow');
        if (stacked !== (shadow !== 'none')) return s.name + (stacked ? ' has no stacked ring' : ' has a stacked ring');
      }
      return '';
    },
    L12: () => {
      if (!root) return '';
      const fails = steps.filter((s) => s.on_fail);
      const got = pairs('path.e.fail');
      const bad = same('the ways back', got, fails.map((s) => s.name + '>' + s.on_fail?.step)) || once('the ways back', got);
      if (bad) return bad;
      if (fails.length && !document.getElementById('lmap-arrow-fail')) return 'no arrowhead';
      for (const p of paths('path.e.fail')) {
        if (p.getAttribute('marker-end') !== 'url(#lmap-arrow-fail)') return p.dataset.a + "'s way back has no arrowhead";
        if (!browser) continue;
        const pts = pointsOf(p, 1);
        if (!inside(pts[1], discOf(p.dataset.b || ''), 14)) return p.dataset.a + "'s way back ends at " + Math.round(pts[1].x) + ',' + Math.round(pts[1].y) + ', not at ' + p.dataset.b;
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches && css(p, 'animation-name') !== 'drift') return p.dataset.a + "'s way back does not drift";
      }
      return '';
    },
    L13: () => {
      if (!root) return '';
      const nested = steps.filter((s) => s.runs || s.kind === 'looprail');
      const chips = $$('#lmap-page-map .lmap-map .nest');
      if (chips.length !== nested.length) return 'the map has ' + chips.length + ' nested chips, want ' + nested.length;
      for (const s of nested) {
        const b = stopOf(s.name);
        const chip = chipOf(s.name);
        if (!chip) return s.name + ' has no nested chip under it';
        if (!nests(s)) return s.name + ' runs no file of the document';
        const c = d.files[s.runs.file];
        const size = many(c.steps.length, 'step', 'steps');
        if (chip.tagName !== 'BUTTON' || chip.dataset.nest !== s.name) return s.name + "'s chip is a " + chip.tagName + ' that dives into ' + chip.dataset.nest;
        const named =
          is(s.name + "'s chip's name", chip.getAttribute('aria-label'), 'Dive in: ' + c.name + ', ' + base(s.runs.path) + ', ' + size) ||
          is(s.name + "'s chip", chip.textContent, base(s.runs.path) + size + (s.for_each ? ' · for each item' : '') + 'Dive in');
        if (named) return named;
        if (!chip.querySelector(':scope > svg.ic use[href="#icon-looprail"]')) return s.name + "'s chip has no looprail icon";
        if (!browser) continue;
        if (css(chip, 'border-top-style') !== 'dashed') return s.name + "'s chip is not dashed";
        const r = chip.getBoundingClientRect();
        const min = wide() ? 40 : 44;
        if (r.height < min - 0.5 || r.width < 40) return s.name + "'s chip is " + Math.round(r.width) + ' by ' + Math.round(r.height) + ', want ' + min + ' high';
        const disc = discOf(s.name);
        if (wide()) {
          if (b.closest('.sw.up') ? r.bottom > disc.top + 0.5 : r.top < disc.bottom - 0.5) return s.name + "'s chip is not on the outer side of its stop";
        } else {
          const row = b.getBoundingClientRect();
          if (r.top < Math.max(disc.bottom, $('.vt', b).getBoundingClientRect().bottom) - 0.5) return s.name + "'s chip is not under its row";
          if (Math.abs(r.right - row.right) > 1 || r.left > row.left + parseFloat(css(map(), '--gw')) + 1) return s.name + "'s chip is not the row's full width";
        }
        for (const o of stops()) {
          if (o === b) continue;
          for (const el of o.querySelectorAll('.si, .nm, .kd')) if (meets(el.getBoundingClientRect(), r)) return s.name + "'s chip covers " + o.dataset.step;
        }
      }
      return fits('with the nested chips');
    },
    L14: () => {
      if (!root) return '';
      const b = stopOf('inputs');
      $('.si', b).dispatchEvent(pointer('pointerover'));
      const touching = inMap('.e[data-a]').filter((p) => p.dataset.a === 'inputs' || p.dataset.b === 'inputs');
      const lit = inMap('.e.near');
      if (!touching.length || lit.length !== touching.length || touching.some((p) => !p.classList.contains('near'))) return 'hovering inputs marks ' + lit.length + ' tracks, want ' + touching.length;
      if (browser) {
        touching[0].style.transition = 'none';
        if (css(touching[0], 'stroke') !== accent()) return 'a track near the hovered stop is ' + css(touching[0], 'stroke');
      }
      $('.lmap-foot').dispatchEvent(pointer('pointerover'));
      if (inMap('.e.near').length) return 'the tracks stay marked when the pointer leaves';
      b.click();
      const on = stopOf('inputs');
      if (on.getAttribute('aria-pressed') !== 'true' || !location.hash.includes('sel=inputs')) return 'pressing inputs does not pick it: ' + location.hash;
      const dim = mapDims('inputs');
      if (dim) return dim;
      on.click();
      const off = stopOf('inputs');
      if (off.getAttribute('aria-pressed') !== 'false' || location.hash.includes('sel=')) return 'pressing the picked stop does not end the pick: ' + location.hash;
      return '';
    },
    G1: () => {
      const det = maybe('#lmap-legend details');
      if (!root) return det ? 'a page with no file draws a key' : '';
      if (!det || det.hasAttribute('open')) return 'the key to the map is not folded';
      if (!det.closest('#lmap-page-map') || $('#lmap-mhost').compareDocumentPosition(det) !== Node.DOCUMENT_POSITION_FOLLOWING) return 'the key is not under the map';
      const summary = $('summary', det);
      return is('its summary', summary.textContent, 'Key to the map') || (innerWidth < 900 ? big(summary) : '');
    },
    G2: () => {
      if (!root) return '';
      return opened(() => {
        const want = [...new Set(['inputs', ...steps.map((s) => s.kind)])];
        const bad = is('the kinds of the key', items('Kinds').join(', '), want.join(', '));
        if (bad) return bad;
        return $$('.lgi', legendGroup('Kinds')).every((el) => el.querySelector('svg.mini')) ? '' : 'a kind of the key has no shape';
      });
    },
    G3: () => {
      if (!root) return '';
      return opened(() => {
        const bad = is('the tracks of the key', items('Tracks').join(' | '), 'needs | one slot of a for_each | the way past, when when is false | on_fail, the way back');
        if (bad) return bad;
        if (/signal/.test(words($('#lmap-legend'))) || maybe('.sig, .sigc, #lmap-sig, [id$="-sig"]')) return 'the page draws a signal';
        return legendGroup('Tracks').querySelectorAll('svg.ln path.e').length === 4 ? '' : 'a track of the key has no line';
      });
    },
    G4: () => {
      if (!root) return '';
      return opened(() =>
        is(
          'the marks of the key',
          items('Marks')
            .map((t) => t.split(':')[0].replace(/^1/, '#'))
            .join(' | '),
          "fork | join | gate | dashed ring | #the step's place in the file",
        ),
      );
    },
    G5: () => {
      if (!root) return '';
      return opened(() => is('the state marks of the key', items('State').join(' | '), '=sets | +appends | a template reads | reads the whole state file | →becomes an output'));
    },
    B4: () => {
      if (!root) return '';
      const strip = $('#lmap-strip');
      const bad = each('B4');
      if (bad) return bad;
      return strip.classList.contains('lmap-glance') && strip.querySelector('.gl') ? '' : 'the glance does not come back when the spotlight ends';
    },
    P1: () => {
      if (!root) return $$('#lmap-page-map .spot').length ? 'a page with no file draws a spotlight card' : '';
      if ($$('#lmap-page-map .spot').length) return 'a spotlight card shows with nothing picked';
      return each('P1');
    },
    P2: () => {
      if (!root) return '';
      return each('P2');
    },
    P3: () => {
      if (!root) return '';
      const bad = each('P3');
      if (bad) return bad;
      const id = order()[0];
      stopOf(id).click();
      $('#lmap-page-map .spot button.sp-x[data-clear]').click();
      return sel() ? 'the card ✕ leaves ' + sel() + ' in the spotlight' : is('the focus after the card ✕', (document.activeElement as HTMLElement | null)?.dataset?.step, id);
    },
    P4: () => {
      if (!root) return '';
      const bad = each('P4');
      if (bad) return bad;
      // The card as spotlight.ts writes it, for each stop, drawn on its own.
      looprail.linemap.app.setPage('map');
      for (const id of order()) {
        const card = document.createElement('div');
        looprail.markup.put(card, looprail.linemap.spotlight.card(looprail.linemap.app.here(), root, [], id, !wide()));
        const wrong = perStop.P4(id, stopOf(id), $('.spot', card));
        if (wrong) return id + ', drawn on its own: ' + wrong;
      }
      return '';
    },
    P5: () => {
      if (!root) return '';
      const bad = each('P5');
      if (bad) return bad;
      // A link moves the spotlight.
      const linked = steps.find((s) => s.needs.some((n) => byName.has(n)) || dependents(s.name).length);
      if (!linked) return '';
      stopOf(linked.name).click();
      const a = $('#lmap-page-map .spot a.sl[data-key]');
      const to = a.dataset.key;
      a.click();
      const moved = sel();
      clear();
      return is('the spotlight after a link', moved, to);
    },
    P6: () => {
      if (!root) return '';
      return each('P6');
    },
    P7: () => {
      if (!root) return '';
      const bad = each('P7');
      const chipped = steps.find((s) => chipsOf(s).length);
      if (bad || !chipped) return bad;
      stopOf(chipped.name).click();
      const chip = $('#lmap-page-map .spot button.sc[data-state]');
      const key = chip.dataset.state || '';
      chip.click();
      const page = $$('[data-page-of]').find((el) => !el.hidden);
      const on = page ? page.dataset.pageOf : '';
      const hash = location.hash;
      $('nav.lmap-menu a[data-page="map"]').click();
      maybe('#lmap-strip [data-role="clear"]')?.click();
      return is('the page a state chip opens', on, 'state') || (hash.startsWith('#state=' + encodeURIComponent(key)) ? '' : 'a state chip goes to ' + hash);
    },
    P8: () => {
      if (!root) return '';
      const bad = each('P8');
      if (bad) return bad;
      const id = order()[0];
      const full = '#lmap-page-map .spot [data-card]:not([data-view])';
      const toml = '#lmap-page-map .spot [data-card][data-view="toml"]';
      stopOf(id).click();
      $(full).click();
      const fullAt = location.hash;
      $(toml).click();
      const tomlAt = location.hash;
      escape();
      const closed = location.hash;
      const focus = document.activeElement;
      $(toml).click();
      clear();
      const ended = location.hash;
      stopOf(id).click();
      $(full).click();
      const again = location.hash;
      escape();
      clear();
      if (!/&card=1(&|$)/.test(fullAt) || /view=toml/.test(fullAt)) return 'Full card writes ' + fullAt;
      if (!/&card=1&view=toml$/.test(tomlAt)) return 'TOML writes ' + tomlAt;
      if (/card=1|view=/.test(closed) || !/[#&]sel=/.test(closed)) return 'Escape on the full card writes ' + closed;
      if (/sel=|card=1|view=/.test(ended)) return "the strip's ✕ after TOML writes " + ended;
      if (/view=toml/.test(again)) return 'Full card after TOML and ✕ writes ' + again;
      return focus?.matches('.spot [data-card]:not([data-view])') ? '' : 'Escape on the full card leaves the focus on ' + (focus && focus.outerHTML.slice(0, 60));
    },
    K1: () => {
      if (!root) return maybe('#lmap-insp')?.hidden === false ? 'a page with no file shows a card' : '';
      const bad = eachCard('K1');
      if (bad) return bad;
      // Close and the scrim close the sheet and leave the spotlight on.
      if (!wide()) {
        const id = order()[0];
        const out: string[] = [];
        for (const how of ['close', 'scrim']) {
          stopOf(id).click();
          $('#lmap-page-map .spot [data-card]:not([data-view])').click();
          if (document.activeElement !== insp().querySelector('[data-close]')) out.push('opening the sheet leaves the focus on ' + focusName());
          (how === 'close' ? $('[data-close]', insp()) : scrim()).click();
          if (!insp().hidden || /card=1/.test(location.hash) || sel() !== id) out.push(how + ' leaves ' + location.hash + (insp().hidden ? '' : ' with the sheet open'));
          if (!document.activeElement?.matches('.spot [data-card]:not([data-view])')) out.push(how + ' leaves the focus on ' + focusName());
          clear();
        }
        if (out.length) return out[0];
      }
      return '';
    },
    K2: () => (root ? eachCard('K2') : ''),
    K3: () => {
      if (!root) return '';
      const bad = eachCard('K3');
      if (bad) return bad;
      // The switch changes the view and the address keeps it.
      const id = order()[0];
      stopOf(id).click();
      $('#lmap-page-map .spot [data-card]:not([data-view])').click();
      $('[data-role="view"][data-view="toml"]', insp()).click();
      const toml = location.hash;
      const figs = insp().querySelectorAll('figure.srcf, .card > .empty').length;
      const pressed = $('[data-role="view"][data-view="toml"]', insp()).getAttribute('aria-pressed');
      $('[data-role="view"][data-view="card"]', insp()).click();
      const back = location.hash;
      clear();
      if (!/&card=1&view=toml$/.test(toml)) return 'the switch to ' + label() + ' writes ' + toml;
      if (/view=/.test(back) || !/card=1/.test(back)) return 'the switch back to Card writes ' + back;
      return figs && pressed === 'true' ? '' : 'the switch to ' + label() + ' shows no lines, or is not pressed';
    },
    K4: () => (root ? eachCard('K4') || checkCards('card', cardChecks.K4) : ''),
    K5: () => (root ? eachCard('K5') : ''),
    K6: () => (root ? eachCard('K6') : ''),
    K7: () => (root ? eachCard('K7') : ''),
    K8: () => {
      if (!root) return '';
      const bad = eachCard('K8');
      const keyed = steps.find((s) => s.state_update.length || s.reads.some((r) => r.scope === 'state'));
      if (bad || !keyed) return bad;
      stopOf(keyed.name).click();
      $('#lmap-page-map .spot [data-card]:not([data-view])').click();
      const b = $('button.sk[data-state]', insp());
      const key = b.dataset.state || '';
      b.click();
      const on = $$('[data-page-of]').find((el) => !el.hidden)?.dataset.pageOf;
      const hash = location.hash;
      $('nav.lmap-menu a[data-page="map"]').click();
      maybe('#lmap-strip [data-role="clear"]')?.click();
      return is('the page a state key opens', on, 'state') || (hash.startsWith('#state=' + encodeURIComponent(key)) ? '' : 'a state key goes to ' + hash);
    },
    K9: () => (root ? eachCard('K9') : ''),
    K10: () => (root ? eachCard('K10') : ''),
    K11: () => (root ? eachCard('K11') : ''),
    K12: () => {
      if (!root) return '';
      const el = insp();
      if (matchMedia('(max-width: 899px)').matches) return el.hidden ? '' : 'the overview shows under 900 px';
      const card = el.querySelector('article.card.k-overview');
      if (el.hidden || !card) return 'no overview shows with nothing picked';
      if (browser && el.getBoundingClientRect().top < $('#lmap-mhost').getBoundingClientRect().bottom) return 'the overview is not under the map';
      const kinds = new Map<string, number>();
      for (const s of steps) kinds.set(s.kind, (kinds.get(s.kind) || 0) + 1);
      const pills = $$('.counts .pill', card).map((p) => words(p).replace(/\s+/g, ' ').trim());
      return (
        is('the name', words($('h2.name', card)), root.name) ||
        is('the description', card.querySelector('.desc')?.textContent, root.description) ||
        is('the path', words($('p.path', card)), root.path + ' · spec_version ' + root.spec_version) ||
        is('the counts', words($('.counts .total', card)) + ' | ' + pills.join(' | '), steps.length + (steps.length === 1 ? ' step' : ' steps') + ' | ' + [...kinds].map(([k, n]) => k + ' ' + n).join(' | ')) ||
        is(
          'In order',
          $$('.substeps li', card)
            .map((li) => $('a.sl', li).dataset.key + ' ' + words($('.note', li)))
            .join(),
          steps.map((s) => s.name + ' stage ' + stageOf(s.name)).join(),
        ) ||
        (secOf('Reading this page') ? '' : 'the overview has no "Reading this page"')
      );
    },
    V1: () => (root ? eachCard('V1') || checkCards('toml', cardChecks.V1) : ''),
    V2: () => (root ? eachCard('V2') : ''),
    V3: () => (root ? eachCard('V3') : ''),
    V4: () => (root ? eachCard('V4') : ''),
    V5: () => {
      if (!root) return '';
      const bad = eachCard('V5');
      if (bad || matchMedia('(max-width: 899px)').matches) return bad;
      // The overview's TOML view is [metadata] and [config].
      $('[data-role="view"][data-view="toml"]', insp()).click();
      const got = figures(
        (root.tables || []).filter((t) => t.name === 'metadata' || t.name === 'config').map((t) => t.source_span),
        'The looprail',
      );
      // The address keeps the overview's view, so a reload comes back to it.
      const kept = location.hash.split('&').includes('view=toml');
      $('[data-role="view"][data-view="card"]', insp()).click();
      if (got) return 'the overview: ' + got;
      if (!kept) return "the address lacks the overview's TOML view: " + location.hash;
      return location.hash.split('&').includes('view=toml') ? "the address keeps the overview's TOML view after Card" : '';
    },
    // Z1 runs before H5, which dives.
    Z1: () => foot(root ? root.path : none) || is('the title', document.title, (root ? root.name : none) + ': Line map - looprail'),
    H5: async () => {
      if (!dive || !root) return is('the header', $('#lmap-name').textContent, root ? root.name : none);
      location.hash = '#map&at=' + encodeURIComponent(dive.name);
      await tick();
      const child = d.files[dive.runs.file];
      document.body.dataset.dived = dive.name;
      return (
        is('the header dived in', $('#lmap-name').textContent, root.name) ||
        is('the path dived in', $('#lmap-path').textContent, root.path) ||
        is('the title dived in', document.title, child.name + ': Line map - looprail') ||
        foot(child.path)
      );
    },
    // T1-T3 run after H5, which dives, and each starts from the root's
    // Line map.
    T1: async () => {
      await home();
      const bar = $('#lmap-trail');
      if (shown(bar)) return 'the trail bar shows at the root';
      if (!dive || !root) return '';
      const child = d.files[dive.runs.file];
      const chip = () => must(chipOf(dive.name), 'the chip of ' + dive.name);
      const back = () => $('#lmap-trail button.lmap-back');
      const pad = document.body.style.minHeight;
      document.body.style.minHeight = '4000px';
      try {
        const start = history.length;
        scrollTo(0, 1500);
        chip().focus();
        chip().click();
        await tick();
        if (at() !== dive.name) return 'Dive in writes ' + location.hash;
        if (history.length !== start + 1) return 'a dive made ' + (history.length - start) + ' history entries';
        if (browser && scrollY !== 0) return 'a dive left the page at ' + scrollY;
        const line = lineOf(child);
        if (line) return 'dived in, ' + line;
        if (!shown(bar) || !maybe('#lmap-trail button.lmap-back')) return 'dived in, the bar shows no Back';
        const bad = is('Back', back().textContent, 'Back') || is("Back's name", back().getAttribute('aria-label'), 'Back to ' + root.name) || big(back()) || fits('dived in');
        if (bad) return bad;
        if (document.activeElement !== back()) return 'a dive leaves the focus on ' + focusName();
        for (const page of ['state', 'setup']) {
          $('nav.lmap-menu a[data-page="' + page + '"]').click();
          await tick();
          if (!shown(bar) || at() !== dive.name) return 'on ' + page + ', dived in, the bar is gone: ' + location.hash;
          const head = maybe('#lmap-page-' + page + ' .lmap-phead');
          if (!head || !words(head).includes(child.name)) return 'the ' + page + " page's head does not name " + child.name;
          const tooWide = fits('on ' + page + ' dived in');
          if (tooWide) return tooWide;
        }
        $('nav.lmap-menu a[data-page="map"]').click();
        await tick();
        const deeper = child.steps.find(nests);
        if (deeper) {
          must(chipOf(deeper.name), 'the chip of ' + deeper.name).click();
          await tick();
          if (at() !== dive.name + '/' + deeper.name) return 'Dive in, one level down, writes ' + location.hash;
          const up = is("Back's name two levels down", back().getAttribute('aria-label'), 'Back to ' + base(dive.runs.path));
          if (up) return up;
          back().click();
          await tick();
          if (at() !== dive.name) return 'Back from two levels down writes ' + location.hash;
          if (document.activeElement !== back()) return 'Back, one level down, leaves the focus off Back';
        }
        back().click();
        await tick();
        if (at() || shown(bar)) return 'Back writes ' + location.hash + (shown(bar) ? ', and the bar still shows' : '');
        const again = lineOf(root);
        if (again) return 'after Back, ' + again;
        if (document.activeElement !== chip()) return 'Back leaves the focus off the chip dived from';
        chip().click();
        await tick();
        history.back();
        await tick();
        if (at() || lineOf(root)) return "the browser's Back writes " + location.hash;
        history.forward();
        await tick();
        if (at() !== dive.name || lineOf(child)) return "the browser's Forward writes " + location.hash;
        return '';
      } finally {
        document.body.style.minHeight = pad;
        await home();
      }
    },
    T2: async () => {
      await home();
      if (!root) return '';
      const path: Nested[] = [];
      const files = [root];
      for (let f = root; path.length < 3; ) {
        const s = f.steps.find(nests);
        if (!s) break;
        must(chipOf(s.name), 'the chip of ' + s.name).click();
        await tick();
        path.push(s);
        f = d.files[s.runs.file];
        files.push(f);
      }
      if (!path.length) return '';
      try {
        const nav = maybe('#lmap-trail nav.trail');
        if (!nav || nav.getAttribute('aria-label') !== 'The looprails you dived through') return 'dived in, there is no trail';
        const crumbs = $$(':scope > *', nav);
        if (crumbs.length !== path.length + 1) return 'the trail has ' + crumbs.length + ' crumbs, ' + path.length + ' levels down';
        const first = crumbs[0];
        const top = is('the first crumb', first.tagName + ' ' + first.textContent + ' ' + first.dataset.at, 'A ' + root.name + ' ');
        if (top) return top;
        if (browser && first.scrollWidth > first.clientWidth + 1) return "the root's name is clipped";
        for (const [i, s] of path.entries()) {
          const last = i === path.length - 1;
          const link = crumbs[i + 1].querySelector<HTMLElement>(last ? ':scope > b[aria-current="location"]' : ':scope > a[data-at]');
          if (!link) return 'crumb ' + (i + 1) + ' is no ' + (last ? 'bold current crumb' : 'link');
          const bad =
            is('the separator', crumbs[i + 1].querySelector(':scope > .sep[aria-hidden="true"]')?.textContent, '›') ||
            is('the step of crumb ' + (i + 1), link.querySelector('.tr-s')?.textContent, s.name) ||
            is('the file of crumb ' + (i + 1), link.querySelector('.tr-f')?.textContent, base(s.runs.path)) ||
            (last
              ? ''
              : is(
                  'where crumb ' + (i + 1) + ' goes',
                  link.dataset.at,
                  path
                    .slice(0, i + 1)
                    .map((x) => x.name)
                    .join('/'),
                )) ||
            big(link);
          if (bad) return bad;
        }
        if (nav.querySelectorAll('[aria-current="location"]').length !== 1) return 'the trail marks more than one crumb current';
        if (browser && (css(nav, 'flex-wrap') !== 'wrap' || nav.scrollWidth > nav.clientWidth + 1)) return 'the trail scrolls sideways';
        const tooWide = big(first) || fits(path.length + ' levels down');
        if (tooWide) return tooWide;
        if (path.length > 1) {
          $('a', crumbs[1]).click();
          await tick();
          if (at() !== path[0].name || lineOf(files[1])) return 'the second crumb writes ' + location.hash;
        }
        $('#lmap-trail nav.trail a.crumb').click();
        await tick();
        if (at() || lineOf(root)) return 'the first crumb writes ' + location.hash;
        return '';
      } finally {
        await home();
      }
    },
    T3: async () => {
      await home();
      const head = $('#lmap-mhead');
      if (shown(head)) return 'the root shows the head of a child';
      if (!dive) return '';
      location.hash = '#map&at=' + encodeURIComponent(dive.name);
      await tick();
      document.body.dataset.dived = dive.name;
      try {
        if (!shown(head)) return 'dived in, the Line map has no head';
        return childHeader() || fits('with the head of a child');
      } finally {
        await home();
      }
    },

    // B5, SP1-SP9 and U1-U17 run after T3. The checks that only read a
    // page run one after another on it, and those that click come after
    // them, each back to the root's Line map: the browser stops writing
    // the address after a few hundred writes in a short time.
    B5: async () => {
      await home();
      const k = root && (root.state || [])[0];
      if (!k) return '';
      try {
        location.hash = '#map&touch=' + encodeURIComponent(k.name);
        await tick();
        const strip = $('#lmap-strip');
        const t = words(strip).replace(/\s+/g, ' ');
        if (!strip.classList.contains('lmap-marked') || !t.includes('Marked') || !t.includes('the steps that set, append or read state.' + k.name)) return 'the strip reads ' + JSON.stringify(t);
        if (strip.getAttribute('aria-live') !== 'polite') return 'the strip is not aria-live';
        const x = maybe('[data-role="clear"]', strip);
        const bad = is("the strip's ✕", x?.getAttribute('aria-label'), 'Clear the marks') || (x ? big(x) : '') || marked(k);
        if (bad) return bad;
        if (browser && css(strip, 'border-top-color') !== accent()) return 'the strip is not ringed in --accent';
        stops()[0].focus();
        stops()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await tick();
        if (touch() || map().classList.contains('has-state')) return 'Escape leaves the marks: ' + location.hash;
        location.hash = '#map&touch=' + encodeURIComponent(k.name);
        await tick();
        clear();
        await tick();
        if (touch() || $$('#lmap-page-map .st.stop.dim').length) return '✕ leaves the marks: ' + location.hash;
        location.hash = '#map&touch=' + encodeURIComponent(k.name);
        await tick();
        stopOf('inputs').click();
        await tick();
        if (touch() || sel() !== 'inputs') return 'a pick leaves the marks: ' + location.hash;
        return '';
      } finally {
        await home();
      }
    },
    SP1: () =>
      onPage('state', () => {
        const head = maybe('#lmap-page-state .lmap-phead');
        if (!root) return head ? 'a folder with no looprail has a State head' : '';
        if (!head) return 'no State head';
        const want = (root.state || []).length ? 'The [state.*] keys ' + root.name + ' keeps across its steps, and the steps that touch each.' : root.name + ' keeps no state.';
        return (
          is('the heading', head.querySelector('h2')?.textContent, 'State') ||
          is('the sentence', head.querySelector('p')?.textContent, want) ||
          is(
            'the keys',
            skeys()
              .map((li) => li.dataset.state)
              .join(),
            (root.state || []).map((k) => k.name).join(),
          ) ||
          is('the title', document.title, root.name + ': State - looprail') ||
          fits('on State')
        );
      }),
    SP2: () =>
      onPage('state', () => {
        for (const [i, k] of (root ? root.state || [] : []).entries()) {
          const li = skeys()[i];
          const bad = is('the name', li.querySelector('.inhead .inname')?.textContent, 'state.' + k.name);
          if (bad) return bad;
          if (k.schema && typeof k.schema === 'object' && 'type' in k.schema && k.schema.type) {
            const w = li.querySelector('.inhead .type .hl .t-type');
            if (!w) return k.name + ' shows no type word';
            if (browser && css(w, 'color') !== probe('var(--syn-type)')) return 'the type word of ' + k.name + ' is ' + css(w, 'color');
          }
          const tok = tokensRight($('.inhead', li));
          if (tok) return tok;
        }
        return '';
      }),
    SP4: () =>
      onPage('state', () => {
        for (const [i, k] of (root ? root.state || [] : []).entries()) {
          const p = skeys()[i].querySelector(':scope > .idesc');
          const bad = k.description ? is('the description of ' + k.name, p?.textContent, k.description) : p ? k.name + ' shows a description' : '';
          if (bad) return bad;
        }
        return '';
      }),
    SP6: () =>
      onPage('state', () => {
        for (const [i, k] of (root ? root.state || [] : []).entries()) {
          const dd = $('[data-row="read"] dd', skeys()[i]);
          const want = [...k.read_by, ...k.file_read_by];
          if (!want.length) {
            if (words(dd).trim() !== 'no step') return k.name + ' read by ' + dd.textContent;
            continue;
          }
          const bad = is(
            'the readers of ' + k.name,
            $$('a.sl', dd)
              .map((a) => a.dataset.key)
              .join(),
            want.join(),
          );
          if (bad) return bad;
          if (k.read_by.length && !words(dd).includes('in a template')) return k.name + ' does not say "in a template"';
          if (k.file_read_by.length && !words(dd).includes('read the whole state file')) return k.name + ' does not say "read the whole state file"';
        }
        return '';
      }),
    SP8: () =>
      onPage('state', () => {
        for (const [i, k] of (root ? root.state || [] : []).entries()) {
          const det = skeys()[i].querySelector<HTMLDetailsElement>(':scope > details.sch');
          if (!det || det.open) return k.name + ' has no folded ' + label();
          const summary = $('summary', det);
          const bad = is('the fold', summary.textContent, label()) || big(summary);
          if (bad) return bad;
          det.open = true;
          try {
            const figs = $$('figure.srcf', det);
            if (!k.source_span) {
              if (figs.length) return k.name + ' with no lines shows lines';
              continue;
            }
            const code = figs[0]?.querySelector('pre.code');
            const b = is('the lines of ' + k.name, code?.textContent, sourceLines(k.source_span).join('\n')) || tokensRight(det) || fits('with ' + k.name + "'s lines open");
            if (b) return b;
          } finally {
            det.open = false;
          }
        }
        return '';
      }),
    SP7: () => {
      const ks = root ? root.state || [] : [];
      return onPage('state', () => {
        for (const [i, k] of ks.entries()) {
          const dd = skeys()[i].querySelector('[data-row="output"] dd');
          if (!k.outputs.length) {
            if (dd) return k.name + ' shows an output';
            continue;
          }
          if (!dd) return k.name + ' shows no output';
          const links = $$('a.sl', dd);
          const b = is('the outputs of ' + k.name, links.map((a) => a.textContent).join(), k.outputs.map((o) => 'outputs.' + o).join());
          if (b) return b;
          if (links.some((a) => a.dataset.key !== 'outputs')) return 'an output of ' + k.name + ' does not go to the outputs terminus';
        }
        return '';
      });
    },
    SP5: async () => {
      const ks = root ? root.state || [] : [];
      const bad = await onPage('state', () => {
        for (const [i, k] of ks.entries()) {
          const dd = $('[data-row="written"] dd', skeys()[i]);
          const want = [...k.set_by, ...k.appended_by];
          if (!want.length) {
            if (words(dd).trim() !== 'no step') return k.name + ' written by ' + dd.textContent;
            continue;
          }
          const got = $$('a.sl', dd).map((a) => a.dataset.key);
          const b =
            tallLinks(skeys()[i]) ||
            is('the writers of ' + k.name, got.join(), want.join()) ||
            is(
              'how they write',
              $$('.note', dd)
                .map((n) => n.textContent)
                .join(),
              [...k.set_by.map(() => 'set'), ...k.appended_by.map(() => 'append')].join(),
            );
          if (b) return b;
        }
        return '';
      });
      if (bad) return bad;
      const k = ks.find((x) => x.set_by.length || x.appended_by.length);
      return k ? follows('#state', () => skeys().find((li) => li.dataset.state === k.name)?.querySelector<HTMLElement>('[data-row="written"] a.sl')) : '';
    },
    SP3: async () => {
      const ks = root ? root.state || [] : [];
      if (!ks.length) return '';
      const k = ks[ks.length - 1];
      try {
        location.hash = '#state';
        await tick();
        for (const li of skeys()) {
          const b = li.querySelector('button[data-touch]');
          const bad = !b ? li.dataset.state + ' has no "Steps on the map"' : is('the chip', b.textContent, 'Steps on the map') || big(b);
          if (bad) return bad;
        }
        scrollTo(0, 0);
        $('button[data-touch]', must(skeys().find((li) => li.dataset.state === k.name), 'the key ' + k.name)).click();
        await tick();
        if (!location.hash.startsWith('#map') || touch() !== k.name) return '"Steps on the map" writes ' + location.hash;
        if (!shown($('#lmap-page-map')) || shown($('#lmap-page-state'))) return '"Steps on the map" does not show the Line map';
        return marked(k);
      } finally {
        await home();
      }
    },
    SP9: async () => {
      const ks = root ? root.state || [] : [];
      if (!ks.length) return '';
      const k = ks[ks.length - 1];
      try {
        location.hash = '#state=' + encodeURIComponent(k.name);
        await tick();
        const on = $$('#lmap-page-state li.skey.on');
        if (on.length !== 1 || on[0].dataset.state !== k.name) return 'the key ringed is ' + on.map((li) => li.dataset.state).join();
        if (!browser) return '';
        if (css(on[0], 'border-top-color') !== accent()) return 'the key is not ringed in --accent';
        const r = on[0].getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) return 'the key is out of view, at ' + Math.round(r.top);
        if (css(document.documentElement, 'scroll-behavior') === 'smooth') return 'the page scrolls smoothly';
        return '';
      } finally {
        await home();
      }
    },
    U1: () =>
      onPage('setup', () => {
        const pg = $('#lmap-page-setup .lmap-pg');
        const choose = $$('#lmap-page-setup .chooser a.fl');
        if (d.folder) {
          const keys = d.folder.entries.filter((e) => e.key && d.files[e.key]).map((e) => e.key);
          const bad = is('the chooser', choose.map((a) => a.dataset.file).join(), keys.join());
          if (bad) return bad;
          if (browser) for (const a of choose) if (a.getBoundingClientRect().height < 40) return 'a chooser link is ' + Math.round(a.getBoundingClientRect().height) + ' px high';
          if (
            choose
              .filter((a) => a.getAttribute('aria-current') === 'page')
              .map((a) => a.dataset.file)
              .join() !== firstKey
          )
            return 'the chooser does not mark the looprail shown';
        } else if (choose.length) return 'a page of one file has a chooser';
        if (!root) return '';
        const head = $('.lmap-phead', pg);
        return (
          is('the heading', head.querySelector('h2')?.textContent, 'Setup') ||
          is('the sentence', head.querySelector('p')?.textContent, 'What ' + root.name + ', ' + base(root.path) + ', sets up around its steps.') ||
          is('the blocks', groupTitles().join(' | '), setupTitles(root).join(' | ')) ||
          tallLinks(pg) ||
          fits('on Setup')
        );
      }),
    U2: () =>
      onPage('setup', () => {
        const g = group('config.tmpdirs');
        const want = root ? root.tmpdirs || [] : [];
        if (!want.length) return g ? 'a Temp folders block shows' : '';
        if (!g) return 'no Temp folders block';
        const lis = $$('.list > li', g);
        return (
          is('the temp folders', lis.map((li) => li.querySelector('.inname')?.textContent).join(), want.join()) ||
          (lis.every((li) => li.querySelector('.type')?.textContent === 'environment variable of every step') ? '' : 'a temp folder does not say it is a variable of every step')
        );
      }),
    U3: () =>
      onPage('setup', () => {
        const g = group('config');
        const want = root ? root.config || [] : [];
        if (!want.length) return g ? 'a Config block shows' : '';
        if (!g) return 'no Config block';
        const bad = is(
          'the config keys',
          $$('dl > div > dt', g)
            .map((x) => x.textContent)
            .join(),
          want.map((c) => c.key).join(),
        );
        if (bad) return bad;
        return $$('dl > div > dd', g).every((x) => x.querySelector('.hl')) ? tokensRight(g) : 'a config value is not coloured';
      }),
    U4: () =>
      onPage('setup', () => {
        const g = group('inputs');
        const want = root ? root.inputs || [] : [];
        if (!want.length) return g ? 'an Inputs block shows' : '';
        if (!g) return 'no Inputs block';
        const lis = $$('.list > li', g);
        const bad = is('the inputs', lis.map((li) => li.querySelector('.inname')?.textContent).join(), want.map((i) => i.name).join());
        if (bad) return bad;
        for (const [i, x] of want.entries()) {
          const li = lis[i];
          if (x.group === 'derived' && x.value !== undefined && !words(li.querySelector('.inhead')).includes('derived from ' + x.value)) return x.name + ' does not say what it is derived from';
          const typed = !!x.schema && typeof x.schema === 'object' && 'type' in x.schema && !!x.schema.type;
          if (x.group !== 'derived' && typed && !li.querySelector('.inhead .type .hl .t-type')) return x.name + ' shows no type word';
          const used = $('.used', li);
          const b = x.read_by.length
            ? is(
                'the readers of ' + x.name,
                $$('a.sl', used)
                  .map((a) => a.dataset.key)
                  .join(),
                x.read_by.join(),
              )
            : is('the readers of ' + x.name, used.textContent, "Read by no step's template.");
          if (b) return b;
        }
        return tokensRight(g);
      }),
    U6: () =>
      onPage('setup', () => {
        const g = group('limits');
        const want = root ? root.limits || [] : [];
        if (!want.length) return g ? 'a Limits block shows' : '';
        if (!g) return 'no Limits block';
        const trs = $$('tbody tr', g);
        const bad = is('the limits', trs.map((tr) => tr.querySelector('td code')?.textContent).join(), want.map((l) => l.key).join());
        if (bad) return bad;
        for (const [i, l] of want.entries()) {
          const tr = trs[i];
          const slots = $$('.slots i', tr);
          if (l.max_parallel > 0) {
            const b = is('the slots of ' + l.key, slots.length, Math.min(16, l.max_parallel)) || is('the number of ' + l.key, tr.querySelector('.lnum')?.textContent, String(l.max_parallel));
            if (b) return b;
            const on = slots.filter((s) => s.classList.contains('on'));
            const c = is('the filled slots of ' + l.key, on.length, filledOf(l));
            if (c) return c;
            if (browser) {
              const kind = byName.get(l.steps[0])?.kind;
              const paint = kind ? probe('var(--f-' + kind + ', var(--edge))', 'background-color') : probe('var(--edge)', 'background-color');
              if (on.length && css(on[0], 'background-color') !== paint) return 'a slot of ' + l.key + ' is ' + css(on[0], 'background-color') + ', not the fill of ' + (kind || '--edge');
            }
          } else if (slots.length) return l.key + ', which nothing caps, draws slots';
          const d3 = is(
            'the steps of ' + l.key,
            $$('td:last-child a.sl', tr)
              .map((a) => a.dataset.key)
              .join(),
            l.steps.join(),
          );
          if (d3) return d3;
        }
        if (browser && css(g, 'grid-column-end') !== '-1') return 'the Limits block is not wide';
        return fits('on Setup');
      }),
    U7: () =>
      onPage('setup', () => {
        const g = group('agents');
        const want = root ? root.agents || [] : [];
        if (!want.length) return g ? 'a Named agents block shows' : '';
        if (!g) return 'no Named agents block';
        const lis = $$(':scope > .list > li', g);
        const bad = is('the agents', lis.map((li) => li.querySelector('.inname')?.textContent).join(), want.map((a) => a.name).join());
        if (bad) return bad;
        for (const [i, a] of want.entries()) {
          const li = lis[i];
          if (!words(li.querySelector('.inhead')).includes('lifetime ' + a.lifetime)) return a.name + ' does not say its lifetime';
          const llm = $$('ol.llm > li', li);
          if (llm.length !== a.llm.length) return a.name + ' shows ' + llm.length + ' llm rows, want ' + a.llm.length;
          for (const [j, l] of a.llm.entries()) {
            const b = is(
              'the keys of llm ' + j + ' of ' + a.name,
              $$('dt', llm[j])
                .map((x) => x.textContent)
                .join(),
              Object.keys(l).join(),
            );
            if (b) return b;
          }
          const used = $('.used', li);
          if (a.operator !== words(used).includes("The run's operator")) return a.name + (a.operator ? ' is not marked as the operator' : ' is marked as the operator');
          const c = a.steps.length
            ? is(
                'the users of ' + a.name,
                $$('a.sl', used)
                  .map((x) => x.dataset.key)
                  .join(),
                a.steps.join(),
              )
            : words(used).includes('Used by no step.')
              ? ''
              : a.name + ': ' + used.textContent;
          if (c) return c;
        }
        return tokensRight(g);
      }),
    U8: () =>
      onPage('setup', () => {
        const g = group('operator');
        const oper = root?.operator;
        if (!oper) return g ? 'an Operator block shows' : '';
        if (!g) return 'no Operator block';
        if (oper.agent && g.querySelector('.inhead .inname')?.textContent !== 'agent = ' + JSON.stringify(oper.agent)) return 'the operator reads ' + words(g.querySelector('.inhead'));
        if (oper.source_span) {
          const code = g.querySelector('figure.srcf pre.code');
          const bad = is("the operator's lines", code?.textContent, sourceLines(oper.source_span).join('\n'));
          if (bad) return bad;
        }
        if (oper.brief?.text && g.querySelector('pre.brieftext')?.textContent !== oper.brief.text) return "the operator's brief is not as written";
        return tokensRight(g);
      }),
    U9: () =>
      onPage('setup', () => {
        const g = group('outputs');
        const want = root ? root.outputs || [] : [];
        if (!want.length) return g ? 'an Outputs block shows' : '';
        if (!g) return 'no Outputs block';
        const lis = $$('.list > li', g);
        const bad = is('the outputs', lis.map((li) => li.querySelector('.inname')?.textContent).join(), want.map((o) => o.name).join());
        if (bad) return bad;
        for (const [i, o] of want.entries()) if (lis[i].querySelector('.type code.hl')?.textContent !== o.from) return o.name + ' is not from ' + o.from;
        return tokensRight(g);
      }),
    U10: () =>
      onPage('setup', () => {
        for (const t of root ? otherTables(root) : []) {
          const g = group(t.name);
          if (!g) return 'no block for [' + t.name + ']';
          const code = g.querySelector('figure.srcf pre.code');
          const lines = sourceLines(t.source_span).join('\n');
          const bad = is('the title of [' + t.name + ']', g.querySelector('h3')?.textContent, '[' + t.name + ']') || is('the lines of [' + t.name + ']', code?.textContent, lines);
          if (bad || !code) return bad;
          const hid = $$('.t-hid', code);
          if (hid.length !== lines.split(d.hidden).length - 1 || !hid.every(hidSpan)) return '[' + t.name + '] has ' + hid.length + ' masked values';
          const tok = tokensRight(g);
          if (tok) return tok;
        }
        return '';
      }),
    U13: () =>
      onPage('setup', () =>
        envGroup('request', (li, e) => {
          const v = li.querySelector('[data-row="value"] dd');
          if (!v) return e.name + ' shows no value';
          const value = e.value || '';
          if (value.includes(d.hidden)) {
            const want = d.hidden + (e.takes && e.takes.length ? ' · takes ' + e.takes.join(', ') : '');
            if (!hidSpan(v.firstElementChild)) return e.name + "'s value is no placeholder";
            return is(e.name + "'s value", v.textContent, want);
          }
          if (!v.querySelector('code .hl')) return e.name + "'s template is not coloured";
          return is(e.name + "'s value", v.textContent, value) || tokensRight(v);
        }),
      ),
    U14: () =>
      onPage('setup', () => envGroup('environment', (li, e) => (li.querySelector('[data-row="value"]') ? e.name + ' shows a value' : is(e.name + "'s note", li.querySelector('.inhead .type')?.textContent, 'set outside the file')))),
    U15: () =>
      onPage('setup', () =>
        envGroup('provided', (li, e) => {
          if (li.querySelector('[data-row="value"]')) return e.name + ' shows a value';
          const scanned = e.at.some((a) => a.step);
          const t = words(li.querySelector('.inhead .type'));
          if (!t.startsWith('looprail sets it when the run starts')) return e.name + "'s note reads " + t;
          if (scanned !== li.classList.contains('found') || scanned !== t.includes("found in the command's text")) return e.name + (scanned ? ' is not marked as found in a command' : ' is marked as found in a command');
          if (e.at.some((a) => a.table === 'config.tmpdirs') && !li.querySelector('a.bl[data-block="config.tmpdirs"]')) return e.name + ' does not link to the Temp folders';
          return '';
        }),
      ),
    U16: () =>
      onPage('setup', () => {
        const g = maybe('#lmap-page-setup .eg[data-group="command"]');
        if (g && g.querySelector('h4')?.textContent !== 'Read in a command (a reading of the text, not a declaration)') return 'the heading reads ' + words(g.querySelector('h4'));
        return envGroup('command', (li, e) => {
          if (li.querySelector('[data-row="value"]')) return e.name + ' shows a value';
          if (!li.classList.contains('found') || (browser && css(li, 'border-top-style') !== 'dashed')) return e.name + ' has no dashed outline';
          return is(e.name + "'s note", li.querySelector('.inhead .type')?.textContent, "found in the command's text");
        });
      }),
    U5: () => {
      const want = root ? lives(root) : [];
      return onPage('setup', () => {
        const g = groups().find((x) => x.querySelector('h3')?.textContent === 'Values that travel');
        if (!want.length) return g ? 'a "Values that travel" block shows' : '';
        if (!g) return 'no "Values that travel" block';
        const lis = $$('ol.life > li', g);
        const b = is('the values that travel', lis.map((li) => li.querySelector('b code')?.textContent).join(), want.map((l) => 'steps.' + l.step + '.outputs.' + l.output).join());
        if (b) return b;
        for (const [i, l] of want.entries()) {
          const got = $$('a.sl', lis[i]).map((a) => a.dataset.key);
          const c = is('the steps of ' + l.output, got.join(), [l.step, ...l.readers].join());
          if (c) return c;
          if (!words(lis[i]).includes(l.step + ' makes it')) return l.output + ' does not say who makes it';
        }
        return '';
      });
    },
    U12: async () => {
      const bad = await onPage('setup', () =>
        envGroup('set', (li, e) => {
          const v = li.querySelector('[data-row="value"] dd');
          return v && v.children.length === 1 && hidSpan(v.firstElementChild) && v.textContent === d.hidden ? '' : e.name + "'s value reads " + (v && v.textContent);
        }),
      );
      if (bad) return bad;
      const e = root && (root.env || []).find((x) => x.at.some((a) => a.step && byName.has(a.step)));
      return e ? follows('#setup', () => $$('#lmap-page-setup li.env').find((li) => li.dataset.name === e.name && li.dataset.group === e.group)?.querySelector<HTMLElement>('[data-row="where"] a.sl')) : '';
    },
    U11: async () => {
      if (!root) return '';
      const bad = await onPage('setup', () => {
        const g = group('env');
        if (!g) return 'no "Environment and secrets" block';
        const envs = root.env || [];
        const want = envs.length
          ? 'The variables and request secrets ' + base(root.path) + ' sets, sends and reads. Values are hidden; a value that is only {{ … }} is shown, because it names where the value comes from. Anything written elsewhere in the file is shown as written.'
          : root.name + ' sets no environment variable, sends no request header and reads none from the environment.';
        const b =
          is('the heading', g.querySelector('h3')?.textContent, 'Environment and secrets') ||
          is('the sentence', g.querySelector(':scope > p.from')?.textContent, want) ||
          is(
            'the groups',
            $$('.eg', g)
              .map((x) => x.dataset.group + ':' + x.querySelector('h4')?.textContent)
              .join(),
            envOrder
              .filter(([k]) => envs.some((e) => e.group === k))
              .map(([k, h]) => k + ':' + h)
              .join(),
          ) ||
          (envs.length || !('env' in root) ? '' : 'env is in the document with no row') ||
          (!browser || css(g, 'grid-column-end') === '-1' ? '' : 'the block is not wide') ||
          fits('on Setup');
        if (b) return b;
        const titles = groupTitles();
        const envAt = titles.indexOf('Environment and secrets');
        if (titles.slice(0, envAt).some((x) => !x.startsWith('Temp folders') && !x.startsWith('Config'))) return 'the block comes after ' + titles.slice(0, envAt).join(', ');
        for (const li of $$('li.env', g)) {
          const e = envs.filter((x) => x.group === li.dataset.group)[$$('li.env[data-group="' + li.dataset.group + '"]', g).indexOf(li)];
          if (!e || e.name !== li.dataset.name) return 'the row ' + li.dataset.name + ' is not in env';
          const placed = $('[data-row="where"] dd', li);
          if (placed.querySelectorAll('a, code').length < e.at.length) return li.dataset.name + ' names ' + placed.textContent + ' for ' + e.at.length + ' places';
          const used = li.querySelector('[data-row="used by"] dd');
          const c =
            is(
              'the users of ' + e.name,
              used
                ? $$('a.sl', used)
                    .map((a) => a.dataset.key)
                    .join()
                : '',
              e.used_by.filter((n) => byName.has(n)).join(),
            ) || tallLinks(li);
          if (c) return c;
        }
        return '';
      });
      if (bad) return bad;
      // A table link stays on Setup, at its block, with the focus on the
      // block's heading, and the address keeps it.
      const tlink = await onPage('setup', () => {
        const a = maybe('#lmap-page-setup .env a.bl[data-block]');
        return a ? a.dataset.block + '|' + (a.dataset.to || '') : '';
      });
      if (!tlink) return '';
      const [name, to] = tlink.split('|');
      try {
        must(
          $$('#lmap-page-setup .env a.bl[data-block]').find((a) => a.dataset.block === name),
          'the table link to ' + name,
        ).click();
        await tick();
        if (!location.hash.startsWith('#setup') || block() !== name) return 'a table link writes ' + location.hash;
        if (to && at() !== to) return 'a table link of another looprail writes ' + location.hash;
        const g = group(name);
        if (!g || document.activeElement !== g.querySelector('h3')) return 'a table link leaves the focus on ' + focusName();
        if (browser) {
          const r = g.getBoundingClientRect();
          if (r.top < -1 || r.top > innerHeight) return 'a table link leaves its block at ' + Math.round(r.top);
        }
        const there = location.hash;
        location.hash = '#map';
        await tick();
        location.hash = there;
        await tick();
        const g2 = group(name);
        if (!g2 || block() !== name || (browser && g2.getBoundingClientRect().top > innerHeight)) return 'the address ' + there + ' does not come back to its block';
        return '';
      } finally {
        await home();
      }
    },
    U17: async () => {
      if (!root) return '';
      const below = (root.env_below || []).filter((b) => b.names > 0 && byName.get(b.step)?.runs);
      const runsOf = (step: string) => must(stepOf(step).runs, 'the looprail of ' + step);
      const bad = await onPage('setup', () => {
        const got = $$('#lmap-page-setup [data-block="env"] a.dive[data-below]');
        const b = is('the nested lines', got.map((a) => a.textContent).join(' | '), below.map((x) => x.step + ' runs ' + base(runsOf(x.step).path) + ': ' + many(x.names, 'name', 'names')).join(' | '));
        if (b || !browser) return b;
        for (const a of got) if (a.getBoundingClientRect().height < 40) return 'a nested line is ' + Math.round(a.getBoundingClientRect().height) + ' px high';
        return '';
      });
      if (bad || !below.length) return bad;
      const b = below[0];
      const child = d.files[runsOf(b.step).file];
      try {
        await onPage('setup', () => '');
        must(
          $$('#lmap-page-setup [data-block="env"] a.dive[data-below]').find((a) => a.dataset.below === b.step),
          'the nested line of ' + b.step,
        ).click();
        await tick();
        if (!location.hash.startsWith('#setup') || at() !== b.step || block() !== 'env') return 'a nested line writes ' + location.hash;
        const envs = $$('#lmap-page-setup [data-block="env"] li.env').map((li) => li.dataset.group + ':' + li.dataset.name);
        const c =
          is(
            "the child's rows",
            envs.join(),
            envOrder.flatMap(([k]) => (child.env || []).filter((e) => e.group === k).map((e) => k + ':' + e.name)).join(),
          ) || is('the rows the line counts', envs.length, b.names);
        if (c) return c;
        if (!words($('#lmap-page-setup .lmap-phead')).includes(child.name)) return "dived in, Setup does not show the child's";
        return fits('on Setup dived in');
      } finally {
        await home();
      }
    },

    B2: async () => (await chipWalk()) || layerRow('B2'),
    C1: () => layerRow('C1'),
    C2: () => layerRow('C2'),
    C3: () => layerRow('C3'),
    C4: () => layerRow('C4'),
    C5: () => layerRow('C5'),
    S1: () => layerRow('S1'),
    S2: () => layerRow('S2'),
    S3: () => layerRow('S3'),
    S4: () => layerRow('S4'),
    S5: () => layerRow('S5'),
    S6: () => layerRow('S6'),
    S7: () => layerRow('S7'),
    S8: () => layerRow('S8'),
    F1: () => layerRow('F1'),
    F2: () => layerRow('F2'),
    F3: () => layerRow('F3'),
    F4: () => layerRow('F4'),
    F5: () => layerRow('F5'),
    X1: () => layerRow('X1'),
    X2: () => layerRow('X2'),
    X3: () => layerRow('X3'),
  };

  // chipWalk checks the Show chips (B2).
  const chipWalk = async () => {
    await home();
    const bar = maybe('#lmap-layers');
    if (!root) return bar ? 'a page with no file draws the Show chips' : '';
    if (!bar || !$('#lmap-bar').contains(bar) || !(bar.compareDocumentPosition($('#lmap-strip')) & Node.DOCUMENT_POSITION_FOLLOWING)) return 'the Show chips are not in the bar over the strip';
    const chips = () => $$('#lmap-layers button.chip[data-layer]');
    const chip = (l: string) => must(chips().find((b) => b.dataset.layer === l), 'the chip ' + l);
    const bad =
      is('the caption', bar.querySelector('.cap')?.textContent, 'Show') ||
      is(
        'the chips',
        chips()
          .map((b) => b.textContent)
          .join(', '),
        'Conditions, State, Lifetimes, Facts',
      ) ||
      is(
        'their layers',
        chips()
          .map((b) => b.dataset.layer)
          .join(),
        allLayers.join(),
      ) ||
      (chips().every((b) => b.getAttribute('aria-pressed') === 'false') ? '' : 'a chip is pressed with no layer on') ||
      (innerWidth < 900 ? chips().map(big).find(Boolean) || '' : '');
    if (bad) return bad;
    try {
      // Every set of layers, one chip at a time: each layer's marks show
      // only while it is on, and then when the file gives it something
      // to draw. A chip keeps the focus.
      for (let i = 1; i < 16; i++) {
        const flip = allLayers[Math.log2(i ^ (i >> 1) ^ ((i - 1) ^ ((i - 1) >> 1)))];
        chip(flip).focus();
        chip(flip).click();
        const ids = allLayers.filter((_, j) => (i ^ (i >> 1)) & (1 << j));
        const when = 'with ' + (ids.join('+') || 'no layer') + ': ';
        if ((document.activeElement as HTMLElement | null)?.dataset?.layer !== flip) return when + 'the focus left the chip ' + flip;
        const on = chips()
          .filter((b) => b.getAttribute('aria-pressed') === 'true')
          .map((b) => b.dataset.layer);
        if (on.join() !== ids.join()) return when + 'the chips pressed are ' + on.join();
        if ((/[#&]layers=([^&]*)/.exec(location.hash)?.[1] ?? '') !== ids.join('+')) return when + 'the address is ' + location.hash;
        for (const l of allLayers) {
          const n = inMap(markers[l]).length;
          if (!ids.includes(l) && n) return when + n + ' marks of ' + l + ' show with it off';
          if (ids.includes(l) && !n && has[l]()) return when + 'no mark of ' + l + ' shows with it on';
        }
      }
      // With no layer on, a chip keeps the spotlight and its card, on and
      // off, and pressed takes --accent.
      for (const l of allLayers) if (chip(l).getAttribute('aria-pressed') === 'true') chip(l).click();
      const id = order()[1] || order()[0];
      stopOf(id).click();
      const kept = (when: string) => (sel() === id && $$('#lmap-page-map .spot').length === 1 ? '' : 'toggling a layer ' + when + ' ends the spotlight: ' + location.hash);
      chip('cond').click();
      const on = kept('on') || (location.hash.includes('layers=cond') ? '' : 'Conditions writes ' + location.hash);
      if (on) return on;
      if (browser && css(chip('cond'), 'background-color') !== probe('var(--accent)', 'background-color')) return 'a chip pressed is not --accent';
      chip('cond').click();
      return kept('off') || (location.hash.includes('layers=') ? 'Conditions pressed again writes ' + location.hash : '');
    } finally {
      if (sel()) clear();
      await home();
    }
  };

  // The checks of the rows of the layers, which layerRow runs in one pass
  // with every layer on, since each layer's marks stand on their own:
  // layerChecks once, then layerSpot with each stop picked in turn, as
  // each does, so the address is written a few times only.
  const gOf = (el: Element) => +((el as El).dataset.g || '');
  const zoneCaps = (g: number) => (wide() ? [...inMap('.zc.top'), ...inMap('.zc.bot')].filter((el) => gOf(el) === g) : inMap('.vzone > p.cap').filter((el) => !!el.parentElement && gOf(el.parentElement) === g));
  const lifeOf = (el: El) => +(el.dataset.life || '');
  const lifeIs = (which: (l: Life) => boolean) => {
    const ls = livesOf();
    for (const [i, l] of ls.entries()) {
      if (!which(l)) continue;
      const of = (sel: string) => inMap(sel).filter((x) => lifeOf(x) === i);
      const want = l.spots ? l.steps.length : 1;
      if (wide()) {
        const name = of('.ll');
        const bars = of('.lf');
        if (name.length !== 1 || name[0].textContent !== l.name) return 'the row of ' + l.name + ' is named ' + (name[0] && name[0].textContent);
        if (bars.length !== want) return l.name + ' has ' + bars.length + ' bars, want ' + want;
        for (const b of bars) if (!(b.getAttribute('style') || '').includes('--c:var(' + l.colour)) return l.name + "'s bar is not in " + l.colour;
        if (l.text && !words(l.whole ? bars[0] : of('.lfn')[0] || bars[0]).includes(l.text)) return l.name + ' does not say ' + JSON.stringify(l.text);
        if (!browser) continue;
        const firstX = Math.min(...steps.map((s) => xOf(s.name)));
        const lastX = Math.max(...steps.map((s) => xOf(s.name)));
        const r = bars.map((b) => b.getBoundingClientRect());
        if (l.whole && !(r[0].left < firstX && r[0].right > lastX)) return l.name + "'s bar does not run along the line";
        if (l.spots) for (const n of l.steps) if (!r.some((q) => q.left < xOf(n) && q.right > xOf(n))) return l.name + ' has no bar under ' + n;
        if (!l.whole && !l.spots && !(r[0].left < xOf(l.steps[0]) && r[0].right > Math.max(...l.steps.map(xOf)))) return l.name + "'s bar does not run from " + l.steps[0] + ' to its last reader';
      } else if (i < 5) {
        const rails = of('path.rail');
        if (rails.length !== want) return l.name + ' has ' + rails.length + ' rails, want ' + want;
        if (!(rails[0].getAttribute('style') || '').includes('var(' + l.colour)) return l.name + "'s rail is not in " + l.colour;
        if (!browser) continue;
        const ys = rails.map((p) => p.getBoundingClientRect());
        for (const n of l.whole ? steps.map((s) => s.name) : l.steps) if (!ys.some((q) => q.top <= yOf(n) + 1 && q.bottom >= yOf(n) - 1)) return l.name + "'s rail does not reach " + n;
      }
    }
    return '';
  };
  // lifeLit fails unless, with id picked, the bars and rails of what
  // which picks and lives at id stay full, and the others dim.
  const lifeLit = (which: (l: Life) => boolean) => (id: string) => {
    const ls = livesOf();
    for (const el of inMap('.lf, .ll, .rail')) {
      const l = ls[lifeOf(el)];
      if (!which(l)) continue;
      if ((l.whole || l.steps.includes(id)) !== (op(el) === 1)) return 'a mark of ' + l.name + ' is at ' + op(el);
    }
    return '';
  };
  const lifeKinds = {
    F1: (l: Life) => l.colour === '--edge',
    F2: (l: Life) => l.colour === '--f-agent' && l.whole,
    F3: (l: Life) => l.spots,
    F4: (l: Life) => !l.whole && !l.spots && l.colour !== '--f-agent',
  };
  const layerChecks: Record<string, () => string> = {
    B2: () => fits('with every layer on'),
    C1: () => {
      const got = (wide() ? inMap('rect.zone') : inMap('.vzone')).map(gOf);
      const bad = same('the zones', got, zonesOf().map((z) => z.g));
      if (bad) return bad;
      for (const z of zonesOf().filter((x) => !x.fan)) {
        const caps = zoneCaps(z.g);
        const w = is('the captions of stage ' + z.g, caps.map((el) => el.textContent).join(' | '), [z.top, z.bottom].filter(Boolean).join(' | '));
        if (w) return w;
        if (wide()) {
          if (!browser) continue;
          const r = must(
            inMap('rect.zone').find((el) => gOf(el) === z.g),
            'the zone of stage ' + z.g,
          ).getBoundingClientRect();
          for (const n of z.names) if (!inside({ x: xOf(n), y: yOf(n) }, r, 0)) return n + ' sits outside the zone of its stage';
          for (const c of caps) {
            const q = c.getBoundingClientRect();
            if (!inside({ x: (q.left + q.right) / 2, y: q.top + 2 }, r, 1)) return 'a caption of stage ' + z.g + ' sits outside its zone';
          }
        } else {
          const zone = must(
            inMap('.vzone').find((el) => gOf(el) === z.g),
            'the zone of stage ' + z.g,
          );
          const b = same(
            'the steps in the zone of stage ' + z.g,
            $$(':scope > .vw > .st', zone).map((x) => x.dataset.step),
            z.names,
          );
          if (b) return b;
        }
      }
      return '';
    },
    C2: () => {
      for (const z of zonesOf().filter((x) => x.fan)) {
        const w = is(
          'the captions of the fan of ' + z.names[0],
          zoneCaps(z.g)
            .map((el) => el.textContent)
            .join(' | '),
          z.top + ' | ' + z.bottom,
        );
        if (w) return w;
      }
      return '';
    },
    C3: () => {
      for (const b of stops()) {
        const s = byName.get(b.dataset.step || '');
        const wn = b.querySelectorAll('.wn');
        if (!(s && s.when !== undefined && !zoned(s.name))) {
          if (wn.length) return b.dataset.step + ' shows its when in words, in a zone or with none';
          continue;
        }
        if (wn.length !== 1) return s.name + ' shows ' + wn.length + ' whens in words';
        const bad = is(s.name + "'s when", wn[0].textContent, 'when ' + whenWords(s.when)) || is('its title', wn[0].getAttribute('title'), 'when = ' + s.when);
        if (bad) return bad;
        if (browser && css(wn[0], 'color') !== probe('var(--edge)')) return s.name + "'s when is not --edge";
      }
      return '';
    },
    C4: () => {
      const zs = zonesOf().filter((z) => z.skip);
      const skips = paths('path.e.skip');
      const got = skips.map(gOf);
      const bad = same('the skip tracks', got, zs.map((z) => z.g)) || once('the skip tracks', got);
      if (bad) return bad;
      const labels = inMap('text.sk');
      if (wide() ? labels.length !== zs.length || labels.some((t) => t.textContent !== 'or skip') : labels.length) return 'the skip tracks have ' + labels.length + ' labels on the ' + (wide() ? 'wide' : 'narrow') + ' map';
      if (!browser) return '';
      for (const z of zs) {
        const pts = pointsOf(
          must(
            skips.find((x) => gOf(x) === z.g),
            'the skip track of stage ' + z.g,
          ),
          40,
        );
        const [a, b] = [pts[0], pts[pts.length - 1]];
        const [fork, join] = must(z.skip, 'the skip of stage ' + z.g);
        if (wide() ? !(a.x > xOf(fork) && b.x < xOf(join)) : !(a.y > yOf(fork) && b.y < yOf(join))) return 'the skip track of stage ' + z.g + ' does not run from ' + fork + ' to ' + join;
        for (const n of z.names) if (pts.some((q) => inside(q, discOf(n), -3))) return 'the skip track of stage ' + z.g + ' runs through ' + n;
      }
      return '';
    },
    C5: () => {
      const backs = steps.filter((s) => s.on_fail && byName.has(s.on_fail.step));
      const loops = (s: StepDef) => (s.on_fail?.max_loops === undefined ? '' : ' · max_loops ' + s.on_fail.max_loops);
      const labels = inMap(wide() ? '.lpl' : '.lpn');
      if (labels.length !== backs.length) return labels.length + ' labels of ways back, want ' + backs.length;
      for (const s of backs) {
        const fail = must(s.on_fail, 'the on_fail of ' + s.name);
        const el = labels.find((x) => x.dataset.a === s.name && x.dataset.b === fail.step);
        if (!el) return s.name + "'s way back has no label";
        const want = wide() ? 'on_fail' + loops(s) : 'on_fail: ' + (fail.ahead ? 'on to ' : 'back to ') + fail.step + loops(s);
        const bad = is(s.name + "'s label", el.textContent, want) || (!browser || css(el, 'color') === probe('var(--fail)') ? '' : s.name + "'s label is not --fail");
        if (bad) return bad;
        if (wide()) {
          if (!browser) continue;
          const r = el.getBoundingClientRect();
          const arrow = must(
            paths('path.e.fail').find((x) => x.dataset.a === s.name),
            'the way back of ' + s.name,
          );
          if (!pointsOf(arrow, 80).some((q) => inside(q, r, 2))) return s.name + "'s label is not on its arrow";
        } else if (!stopOf(s.name).contains(el)) return s.name + "'s label is not under its name";
      }
      return '';
    },
    S1: () => {
      const ks = theRoot().state || [];
      const srows = inMap('button.srow[data-state]');
      if (!wide()) return srows.length ? 'the narrow map draws a ledger' : '';
      const bad =
        is('the rows', srows.map((b) => b.dataset.state).join(), ks.map((k) => k.name).join()) ||
        is('the names of the rows', srows.map((b) => b.querySelector('.skn')?.textContent).join(), ks.map((k) => 'state.' + k.name).join());
      if (bad || !ks.length) return bad;
      const cap = inMap('.lc')[0];
      if (!cap || cap.textContent !== 'State · [state.*]') return 'the ledger is headed ' + JSON.stringify(cap && cap.textContent);
      if (srows.some((b) => b.getAttribute('aria-pressed') !== 'false')) return 'a row is pressed with no key marked';
      if (browser) {
        const first = inMap('.rn').find((x) => gOf(x) === 1);
        for (const b of srows) if (first && $('.skn', b).getBoundingClientRect().right > first.getBoundingClientRect().left) return b.dataset.state + "'s name runs into the first stage";
        if (srows[0].getBoundingClientRect().top < Math.max(...stops().map((b) => b.getBoundingClientRect().bottom))) return 'the ledger is not under the line';
      }
      // A row marks its key's steps, and pressed again clears them.
      const k = ks[0];
      const row = () => must(inMap('button.srow').find((x) => x.dataset.state === k.name), 'the row of ' + k.name) as HTMLElement;
      row().click();
      const marks = touch() === k.name ? marked(k) : 'a row writes ' + location.hash;
      if (marks) return marks;
      if (row().getAttribute('aria-pressed') !== 'true') return 'the row of the key marked is not pressed';
      row().click();
      return touch() || map().classList.contains('has-state') ? 'a row pressed again leaves ' + location.hash : '';
    },
    S2: () => (wide() && (theRoot().state || []).length ? markIs('set', (k) => k.set_by, '=') : ''),
    S3: () => (wide() && (theRoot().state || []).length ? markIs('append', (k) => k.appended_by, '+') : ''),
    S4: () => (wide() && (theRoot().state || []).length ? markIs('read', (k) => k.read_by, '') : ''),
    S5: () => {
      if (wide()) {
        const bad = (theRoot().state || []).length ? markIs('file', (k) => k.file_read_by.filter((n) => !k.read_by.includes(n)), '') : '';
        if (bad) return bad;
        if (browser) for (const m of inMap('.sm.im')) if (css(m, 'border-top-style') !== 'dashed') return 'a whole-state-file mark is not dashed';
        return '';
      }
      for (const s of steps) {
        const imp = stopOf(s.name).querySelectorAll('.chips span.sc.imp');
        if (imp.length !== (s.reads_state_file ? 1 : 0)) return s.name + ' has ' + imp.length + ' whole-state-file chips';
        if (imp.length && imp[0].textContent !== '$LOOPRAIL_STATE') return s.name + "'s whole-state-file chip reads " + imp[0].textContent;
      }
      return '';
    },
    S6: () => {
      const os = inMap('.sm.o');
      if (!wide()) return os.length ? 'the narrow map draws an output mark' : '';
      const want = (theRoot().state || []).filter((k) => k.outputs.length);
      if (os.length !== want.length) return os.length + ' output marks, want ' + want.length;
      for (const k of want) {
        const m = rowMarks(k)?.find((x) => x.dataset.how === 'output');
        if (!m || m.textContent !== '→') return 'state.' + k.name + ' has no → mark';
        if (!browser) continue;
        const r = m.getBoundingClientRect();
        if (!near((r.left + r.right) / 2, xOf('outputs'), 15)) return 'the → of state.' + k.name + ' is not under outputs';
      }
      return '';
    },
    S7: () => {
      const ks = theRoot().state || [];
      if (!wide()) return inMap('.sln, .gd').length ? 'the narrow map draws the ledger lines' : '';
      if (!ks.length && !livesOf().length) return inMap('.sln, .gd, .rn').length ? 'a ledger with no row draws lines' : '';
      for (const k of ks) {
        const ms = must(rowMarks(k), 'the row of state.' + k.name);
        const line = paths('path.sln').filter((p) => p.dataset.state === k.name);
        if (line.length !== (ms.length > 1 ? 1 : 0)) return 'state.' + k.name + ' has ' + line.length + ' lines for ' + ms.length + ' marks';
        if (line.length && browser) {
          const xs = ms.map((m) => (m.getBoundingClientRect().left + m.getBoundingClientRect().right) / 2);
          const r = line[0].getBoundingClientRect();
          if (!near(r.left, Math.min(...xs), 2) || !near(r.right, Math.max(...xs), 2)) return 'the line of state.' + k.name + ' does not join its marks';
        }
      }
      const withSteps = [...new Set(steps.map((s) => stageOf(s.name)))];
      const ticks = inMap('.rn');
      const numbered = withSteps.map((g) =>
        steps
          .filter((s) => stageOf(s.name) === g)
          .map((s) => s.number)
          .join('·'),
      );
      return (
        same('the guides', paths('path.gd').map(gOf), withSteps) ||
        same('the ticks', ticks.map(gOf), withSteps) ||
        is('the ticks, with Facts on', withSteps.map((g) => words(ticks.find((t) => gOf(t) === g))).join(' '), numbered.join(' '))
      );
    },
    S8: () => {
      for (const b of stops()) {
        const s = byName.get(b.dataset.step || '');
        const got = $$('.chips .sc[data-state]', b).map((c) => (c.querySelector('i') ? words(c.querySelector('i')) : c.querySelector('svg') ? 'eye' : '?') + c.dataset.state);
        const bad = is(b.dataset.step + "'s chips", got.join(' '), (wide() || !s ? [] : chipsOf(s)).join(' '));
        if (bad) return bad;
      }
      return '';
    },
    F1: () => lifeIs(lifeKinds.F1),
    F2: () => lifeIs(lifeKinds.F2),
    F3: () => lifeIs(lifeKinds.F3),
    F4: () => lifeIs(lifeKinds.F4),
    F5: () => {
      const ls = livesOf();
      const key = inMap('.lkey li');
      const cap = inMap('.rcap');
      const rails = paths('path.rail');
      if (wide()) return key.length || cap.length || inMap('.rail').length ? 'the wide map draws rails' : '';
      if (!ls.length) return key.length || cap.length ? 'a looprail with nothing that lives across stops draws a key to the rails' : '';
      const bad =
        is('the rails heading', cap[0]?.textContent, 'Lives for') ||
        is('the key', key.map((li) => li.querySelector('b')?.textContent).join(' | '), ls.map((l) => l.name).join(' | ')) ||
        is('the rails', new Set(rails.map((p) => p.dataset.life)).size, Math.min(5, ls.length));
      if (bad || !browser) return bad;
      const r = map().getBoundingClientRect();
      const left = Math.min(...rails.map((p) => p.getBoundingClientRect().left));
      for (const p of rails) if (p.getBoundingClientRect().right > r.right + 3) return 'a rail runs past the map';
      for (const b of stops()) if ($('.vt', b).getBoundingClientRect().right > left + 1) return b.dataset.step + "'s words run under the rails";
      return '';
    },
    X1: () => {
      for (const b of stops()) {
        const s = byName.get(b.dataset.step || '');
        const no = b.querySelectorAll('.si > .no');
        if (!s) {
          if (no.length) return b.dataset.step + ' has a number badge';
          continue;
        }
        if (no.length !== 1 || no[0].textContent !== String(s.number)) return s.name + "'s badge reads " + (no[0] && no[0].textContent) + ', want ' + s.number;
        if (!browser) continue;
        const disc = discOf(s.name);
        const r = no[0].getBoundingClientRect();
        if (!(r.left < disc.left + 6 && r.top < disc.top + 6)) return s.name + "'s badge is not at the disc's top left";
      }
      return '';
    },
    X2: () => {
      for (const b of stops()) {
        const tg = b.querySelectorAll('.tg');
        const bad = is(b.dataset.step + "'s facts", tg.length ? tg[0].textContent : '', factsOf(b.dataset.step || '').join(' · ')) || (tg.length > 1 ? b.dataset.step + ' has ' + tg.length + ' lines of facts' : '');
        if (bad) return bad;
        if (browser && tg.length && css(tg[0], 'color') !== probe('var(--muted)')) return b.dataset.step + "'s facts are not --muted";
      }
      return '';
    },
    X3: () => {
      for (const b of stops()) {
        const vd = b.querySelectorAll('.vd');
        const bad = is(b.dataset.step + "'s description", vd.length ? vd[0].textContent : '', wide() ? '' : describe(b.dataset.step || ''));
        if (bad) return bad;
        if (browser && vd.length && css(vd[0], '-webkit-line-clamp') !== '2') return b.dataset.step + "'s description is not clamped to two lines";
      }
      return '';
    },
  };
  // layerSpot are the checks of how each layer's marks follow the
  // spotlight: those of the picked stop id stay full, the others dim.
  // Each reads what the stylesheet draws, so they run in a browser only.
  const layerSpot: Record<string, (id: string) => string> = {
    B2: (id) => fits('with every layer on and ' + id + ' picked'),
    C1: (id) => {
      const g = stageOf(id);
      for (const el of inMap(wide() ? 'rect.zone, .zc' : '.vzone > .cap')) {
        const zone = gOf(el) || (el.parentElement ? gOf(el.parentElement) : 0);
        if ((zone === g) !== (op(el) === 1)) return 'a mark of the zone of stage ' + zone + ' is at ' + op(el);
      }
      return '';
    },
    C5: (id) => {
      for (const el of inMap('.lpl, .lpn')) if ((el.dataset.a === id || el.dataset.b === id) !== (op(el) === 1)) return 'the label from ' + el.dataset.a + ' is at ' + op(el);
      return '';
    },
    S1: (id) => {
      const mine = keysOf(id);
      const b = inMap('button.srow').find((x) => mine.has(x.dataset.state || '') !== (op(x) === 1));
      return b ? 'the row of state.' + b.dataset.state + ' is at ' + op(b) : '';
    },
    S8: (id) => {
      const mine = keysOf(id);
      const c = inMap('.vt .chips .sc[data-state]').find((x) => mine.has(x.dataset.state || '') !== (op(x) === 1));
      return c ? 'a chip of state.' + c.dataset.state + ' is at ' + op(c) : '';
    },
    F1: lifeLit(lifeKinds.F1),
    F2: lifeLit(lifeKinds.F2),
    F3: lifeLit(lifeKinds.F3),
    F4: lifeLit(lifeKinds.F4),
    X1: (id) => {
      const no = stopOf(id).querySelector('.no');
      return !no || css(no, 'background-color') === probe('var(--accent)', 'background-color') ? '' : "the picked stop's badge is " + css(no, 'background-color');
    },
  };
  let layerFound: Record<string, string> | null = null;
  const layerRow = async (row: string) => {
    if (!root) return '';
    if (!layerFound) {
      const got: Record<string, string> = {};
      layerFound = got;
      const note = (r: string, bad: string) => {
        if (bad && !got[r]) got[r] = bad;
      };
      await home();
      location.hash = '#map&layers=' + allLayers.join('+');
      await tick();
      try {
        for (const [r, fn] of Object.entries(layerChecks)) {
          try {
            note(r, fn());
          } catch (e) {
            note(r, 'threw ' + looprailTest.formatError(e));
          }
        }
        if (browser) {
          for (const id of order()) {
            stopOf(id).click();
            for (const [r, fn] of Object.entries(layerSpot)) {
              try {
                const bad = fn(id);
                if (bad) note(r, 'with ' + id + ' picked, ' + bad);
              } catch (e) {
                note(r, 'with ' + id + ' picked, threw ' + looprailTest.formatError(e));
              }
            }
            clear();
          }
        }
      } finally {
        await home();
      }
    }
    return layerFound[row] || '';
  };

  const perStop: Record<string, StopCheck> = {
    B4: (id) => {
      const strip = $('#lmap-strip');
      const ids = order();
      const i = ids.indexOf(id);
      if (!strip.classList.contains('lmap-now') || strip.querySelector('.gl')) return 'the strip still shows the glance';
      if (strip.getAttribute('aria-live') !== 'polite') return 'the strip is not aria-live="polite"';
      const named = is('the cap', strip.querySelector('.pk-n .cap')?.textContent, 'Spotlight') || is('the name', strip.querySelector('.pk-n .nm')?.textContent, id) || is('where it sits', strip.querySelector('.pk-w')?.textContent, where(id));
      if (named) return named;
      if (!strip.querySelector('.pk-i svg')) return 'the strip has no shape of the stop';
      const [prev, next, end] = ['prev', 'next', 'clear'].map((r) => strip.querySelector<HTMLButtonElement>('.pk-b button[data-role="' + r + '"]'));
      if (!prev || !next || !end) return 'the strip lacks one of ← → ✕';
      if (prev.textContent !== '←' || next.textContent !== '→' || end.textContent !== '✕') return 'the strip buttons read ' + [prev, next, end].map((b) => b.textContent).join(' ');
      if (prev.disabled !== (i === 0) || next.disabled !== (i === ids.length - 1)) return '← is ' + (prev.disabled ? '' : 'not ') + 'disabled and → ' + (next.disabled ? '' : 'not ') + 'disabled';
      if (!prev.disabled && prev.dataset.key !== ids[i - 1]) return '← goes to ' + prev.dataset.key;
      if (!next.disabled && next.dataset.key !== ids[i + 1]) return '→ goes to ' + next.dataset.key;
      return [prev, next, end].map(big).find(Boolean) || '';
    },
    P1: (id, b, card) => {
      if (card.getAttribute('role') !== 'group' || card.getAttribute('aria-label') !== id + ', in the spotlight') return 'the card is ' + card.getAttribute('role') + ' labelled ' + card.getAttribute('aria-label');
      if (browser && css(card, 'border-top-color') !== accent()) return 'the card has no --accent border';
      const tooWide = fits('with ' + id + ' picked');
      if (tooWide) return tooWide;
      if (narrowMap()) return card.previousElementSibling === b ? '' : 'the card is not the next sibling of its row';
      if (!browser) return '';
      const top = card.getBoundingClientRect().top;
      for (const st of stops()) for (const el of st.querySelectorAll('.si, .nm, .kd')) if (el.getBoundingClientRect().bottom > top + 0.5) return 'the card covers ' + st.dataset.step;
      return '';
    },
    P2: (id, _b, card) => {
      const head = card.querySelector('.sp-h');
      const lead = paths('path.spl');
      if (narrowMap()) return head || lead.length ? 'the narrow card has a head row or a lead' : '';
      if (!head || !head.querySelector('svg') || head.querySelector('.nm')?.textContent !== id || !head.querySelector('.pill')) return 'the card has no head row of shape, name and kind';
      if (lead.length !== 1) return 'there are ' + lead.length + ' leads';
      if (!browser) return '';
      const [from, to] = pointsOf(lead[0], 1);
      const disc = discOf(id);
      if (from.x < disc.left || from.x > disc.right) return 'the lead starts at x ' + Math.round(from.x) + ', off the stop';
      return Math.abs(to.y - card.getBoundingClientRect().top) > 14 ? 'the lead ends ' + Math.round(card.getBoundingClientRect().top - to.y) + ' px from the card' : '';
    },
    P3: (_id, _b, card) => {
      const x = card.querySelector('button.sp-x[data-clear]');
      if (!x) return 'the card has no ✕';
      if (x.textContent !== '✕' || x.getAttribute('aria-label') !== 'End the spotlight') return 'the card ✕ reads ' + x.textContent + ' ' + x.getAttribute('aria-label');
      return big(x);
    },
    P4: (id, _b, card) => is('the description', card.querySelector('.sp-d')?.textContent, describe(id)),
    P5: (id, _b, card) => {
      const crows = cardRows(card);
      const s = byName.get(id);
      const named = crows.filter((r) => ['needs', 'unlocks', 'at once with'].includes(r[0]));
      if (!s) return named.length ? 'a terminus lists ' + named.map((r) => r[0]).join(', ') : '';
      const want = (
        [
          ['needs', s.needs],
          ['unlocks', dependents(id)],
          ['at once with', peers(id)],
        ] as [string, string[]][]
      ).filter((r) => r[0] !== 'at once with' || r[1].length);
      const got = is('the rows', named.map((r) => r[0]).join(), want.map((r) => r[0]).join());
      if (got) return got;
      for (const [i, [name, list]] of want.entries()) {
        const bad = is('the ' + name, linksOf(named[i][1]).join(), list.join());
        if (bad) return bad;
      }
      return crows
        .slice(0, named.length)
        .map((r) => r[0])
        .join() === named.map((r) => r[0]).join()
        ? ''
        : 'the rows of needs come after the remarks';
    },
    P6: (id, _b, card) => {
      const s = byName.get(id);
      const crows = cardRows(card).slice(s ? 2 + (peers(id).length ? 1 : 0) : 0);
      const bad = is('the remarks', crows.map((r) => r[0]).join(), s ? remarkKeys(s).join() : '');
      if (bad || !s) return bad;
      for (const [k, dd] of crows) {
        const t = String(remarkText(s, k));
        const masked = t.includes(d.hidden);
        if (masked && !dd.querySelector('.t-hid')) return k + ' shows no placeholder for its masked value';
        if (!masked && dd.querySelector('.t-hid')) return k + ' shows a placeholder for a value that is not masked';
        if (k === 'on_fail') {
          const m = s.on_fail?.max_loops ? ' · max_loops ' + s.on_fail.max_loops : '';
          if (dd.textContent !== s.on_fail?.step + m) return 'on_fail reads ' + dd.textContent;
        } else if (k === 'agent') {
          if (dd.textContent !== s.agent) return 'agent reads ' + dd.textContent;
        } else if (!masked && !t.includes(words(dd).replace(/^"|"$/g, ''))) return k + ' reads ' + JSON.stringify(dd.textContent) + ', not as written: ' + JSON.stringify(t);
        if (!masked && k !== 'on_fail' && k !== 'agent' && !dd.querySelector('code .hl')) return k + ' does not go through syntax.ts';
      }
      return '';
    },
    P7: (id, _b, card) => {
      const s = byName.get(id);
      const got = $$('.chips button.sc[data-state]', card).map((c) => (c.querySelector('i') ? words(c.querySelector('i')) : c.querySelector('svg') ? 'eye' : '?') + c.dataset.state);
      const want = s ? chipsOf(s) : [];
      const wrong = is('the state chips', got.join(' '), want.join(' '));
      if (wrong) return wrong;
      const whole = card.querySelectorAll('.chips span.sc.imp').length;
      if (whole !== (s?.reads_state_file ? 1 : 0)) return 'the card has ' + whole + ' whole-state-file chips';
      return '';
    },
    P8: (id, _b, card) => {
      const btns = $$('.sp-b button[data-card]', card);
      if (btns.map((x) => x.textContent).join() !== 'Full card,TOML') return 'the card buttons read ' + btns.map((x) => x.textContent).join();
      if (btns.some((x) => x.dataset.card !== id) || btns[0].dataset.view !== undefined || btns[1].dataset.view !== 'toml') return 'the card buttons open ' + btns.map((x) => x.dataset.card + ' ' + x.dataset.view).join();
      return btns.map(big).find(Boolean) || '';
    },
  };

  const cardChecks: Record<string, CardCheck> = {
    K1: () => {
      const el = maybe('#lmap-insp');
      if (!el || el.hidden) return 'the full card does not show';
      if (el.querySelectorAll('article.card').length !== 1) return 'the full card holds ' + el.querySelectorAll('article.card').length + ' cards';
      const tooWide = fits('with the full card open');
      if (tooWide) return tooWide;
      const close = el.querySelector('button.sheet-x[data-close]');
      if (!close || close.getAttribute('aria-label') !== 'Close') return 'the card has no Close named Close';
      const sc = scrim();
      if (matchMedia('(max-width: 899px)').matches) {
        if (!el.classList.contains('sheet') || (browser && css(el, 'position') !== 'fixed')) return 'under 900 px the card is no sheet';
        if (browser && el.getBoundingClientRect().height > innerHeight * 0.78 + 1) return 'the sheet is ' + Math.round(el.getBoundingClientRect().height) + ' px high';
        if (sc.hidden || !shown(sc) || (browser && css(sc, 'position') !== 'fixed')) return 'the sheet has no scrim';
        if (!shown(close) || (browser && css(close, 'position') !== 'sticky') || !words(close).includes('Close')) return 'the sheet has no sticky Close';
        if (browser && css(el, 'transition-duration').split(',').some((t) => parseFloat(t) > 0)) return 'the sheet has a transition';
        return big(close);
      }
      // The stylesheet alone hides Close on a panel.
      if (el.classList.contains('sheet') || !sc.hidden || (browser && (css(el, 'position') === 'fixed' || shown(close)))) return 'at 900 px and wider the card is no panel';
      return !browser || el.getBoundingClientRect().top >= $('#lmap-mhost').getBoundingClientRect().bottom ? '' : 'the panel is not under the map';
    },
    K2: (id) => {
      const cr = $$('nav.crumbs .cr', insp());
      const want = [theRoot().name, id];
      if (cr.map((c) => c.textContent).join(' › ') !== want.join(' › ')) return 'the crumbs read ' + cr.map((c) => c.textContent).join(' › ');
      return cr[cr.length - 1].querySelector('[aria-current="location"]') ? '' : 'the last crumb is not the current place';
    },
    K3: (id, view, s) => {
      const head = insp().querySelector('.chead');
      if (!head) return 'the card has no head';
      const kind = s ? s.kind : id;
      if (head.querySelector('h2.name')?.textContent !== id) return 'the name reads ' + head.querySelector('h2.name')?.textContent;
      if (!head.querySelector('.pill.k-' + CSS.escape(kind))) return 'no ' + kind + ' pill';
      const fe = head.querySelector('.pill.foreach');
      if (!!fe !== !!s?.for_each) return 'the for_each pill is ' + (fe ? '' : 'not ') + 'there';
      if (fe && !fe.querySelector('use[href="#icon-foreach"]')) return 'the for_each pill has no #icon-foreach';
      const btns = $$('.vseg button[data-view]', head);
      if (btns.map((b) => b.textContent).join() !== 'Card,' + label()) return 'the switch reads ' + btns.map((b) => b.textContent).join();
      if (btns.map((b) => b.getAttribute('aria-pressed')).join() !== (view === 'card' ? 'true,false' : 'false,true')) return 'the switch is pressed ' + btns.map((b) => b.getAttribute('aria-pressed')).join();
      return btns.map(big).find(Boolean) || '';
    },
    K4: (id, view, s) => {
      const sec = secOf('Order');
      if (view === 'toml' || !s) return sec ? 'the Order section shows here' : '';
      if (!sec) return 'no Order section';
      const want = ['step', 'needs', 'unlocks', ...(peers(id).length ? ['at once with'] : []), ...(s.for_each ? ['fan-out'] : []), 'limit'];
      const bad = is('the rows', dts(sec).join(), want.join());
      if (bad) return bad;
      const step = is('the step row', ddIn(sec, 'step').textContent, s.number + ' of ' + steps.length + ', stage ' + stageOf(id) + ' of ' + stages());
      if (step) return step;
      const needs = $$('a.sl', ddIn(sec, 'needs'))
        .map((a) => a.dataset.key)
        .join();
      if (needs !== s.needs.filter((n) => byName.has(n)).join()) return 'needs links ' + needs;
      if (s.for_each && !s.runs && s.kind !== 'looprail') {
        const lim = limitOf(s);
        const fan = words(ddIn(sec, 'fan-out'));
        if (!fan.includes(' for each item') || (lim !== null && !fan.includes('up to ' + lim + ' at once'))) return 'the fan-out reads ' + fan;
      }
      const lim = words(ddIn(sec, 'limit'));
      return limitKeys(s).every((l) => lim.includes('limits.' + l.key)) && (limitKeys(s).length || lim.includes('takes no limit slot')) ? '' : 'the limit reads ' + lim;
    },
    K5: (_id, view, s) => {
      const sec = secOf('Configuration');
      if (view === 'toml' || !s) return sec ? 'the Configuration section shows here' : '';
      const want = confKeys(s);
      const bad = is('the configuration', dts(sec).join(), want.join());
      if (bad || !sec) return bad;
      for (const key of ['env', 'headers']) {
        const envs = envRows(s, key);
        if (!envs.length || !want.includes(key)) continue;
        const kv = $$('dl.pairs > div', ddIn(sec, key));
        if (kv.map((p) => p.querySelector('dt')?.textContent).join() !== envs.map((e) => e.name).join()) return key + ' names ' + kv.map((p) => p.querySelector('dt')?.textContent).join();
        for (const [i, e] of envs.entries()) {
          const dd = $('dd', kv[i]);
          const hid = dd.querySelector('.t-hid');
          if (e.value === d.hidden) {
            if (!hid || !hidSpan(hid)) return key + ' ' + e.name + ' shows no ‹hidden› span';
            if (e.takes && e.takes.length && !words(dd).includes('takes ' + e.takes.join(', '))) return key + ' ' + e.name + ' reads ' + dd.textContent;
          } else if (hid || dd.textContent !== (e.value || '')) return key + ' ' + e.name + ' reads ' + dd.textContent + ', want ' + e.value;
        }
      }
      // The agent's lifetime and llm rows are written as the file is.
      const a = s.agent && (theRoot().agents || []).find((x) => x.name === s.agent);
      if (a) {
        const got = ['lifetime', 'llm'].flatMap((k) => {
          const dd = ddOf(sec, k);
          return dd ? $$('code.hl', dd).map((c) => c.textContent) : [];
        });
        const json = theRoot().format === 'json';
        const expected = [a.lifetime, ...a.llm].map((v, i) => (json || !i ? JSON.stringify(v) : null));
        for (const [i, w] of expected.entries()) {
          if (w !== null ? got[i] !== w : !(got[i] || '').includes(' = ')) return 'the agent row ' + i + ' reads ' + got[i] + ' in a ' + (json ? 'JSON' : 'TOML') + ' looprail';
        }
      }
      for (const k of s.keys.filter((x) => x.role === 'shell' && !x.text.includes(d.hidden))) {
        if (!$$('pre', ddIn(sec, k.key)).some((p) => p.textContent === k.text)) return k.key + ' does not read ' + JSON.stringify(k.text);
      }
      const run = ddOf(sec, 'run');
      if (browser && run) {
        for (const pre of $$('pre', run)) {
          const cols = ['cmd', 'flag', 'var', 'str', 'num']
            .map((c) => pre.querySelector('.t-' + c))
            .filter((t): t is Element => !!t)
            .map((t) => css(t, 'color'));
          const ph = pre.querySelector('.t-brace');
          if (ph) cols.push(css(ph, 'color'));
          if (cols.length === 6 && new Set([...cols, probe('var(--fg)')]).size !== 7) return 'the tokens of a command share colours: ' + cols.join(' ');
        }
      }
      return tokensRight(sec);
    },
    K6: (_id, view, s) => {
      const sec = secOf('Reads');
      if (view === 'toml' || !s) return sec ? 'the Reads section shows here' : '';
      if (!sec) return 'no Reads section';
      const lis = $$('ul.refs > li', sec);
      const want = s.reads.map(refName).concat(s.reads_state_file ? ['$LOOPRAIL_STATE'] : []);
      if (!want.length) return is('no reads', sec.querySelector('.empty')?.textContent, "Reads no input and no other step's output.");
      const bad = is('the reads', lis.map((li) => li.querySelector('code')?.textContent).join(), want.join());
      if (bad) return bad;
      const f = theRoot();
      for (const [i, r] of s.reads.entries()) {
        if (r.in.length && !words(lis[i]).includes('in ' + r.in.join(', '))) return refName(r) + ' does not say where it is read';
        const schema = r.scope === 'inputs' ? (f.inputs || []).find((x) => x.name === r.name)?.schema : r.scope === 'state' ? (f.state || []).find((x) => x.name === r.name)?.schema : undefined;
        const typed = !!schema && typeof schema === 'object' && 'type' in schema && !!schema.type;
        if (typed && !lis[i].querySelector('.type .hl .t-type')) return refName(r) + ' shows no schema type word';
        if (r.scope === 'state' && !lis[i].querySelector('button.sk[data-state="' + CSS.escape(r.name) + '"]')) return refName(r) + ' is no button to the State page';
      }
      return tokensRight(sec);
    },
    K7: (_id, view, s) => {
      const sec = secOf('Writes');
      if (view === 'toml' || !s) return sec ? 'the Writes section shows here' : '';
      if (!s.outputs.length) return is('no writes', sec?.querySelector('.empty')?.textContent, 'Has no outputs.');
      if (!sec) return 'no Writes section';
      const lis = $$('ul.refs > li', sec);
      const bad = is('the writes', lis.map((li) => li.querySelector('code.ref')?.textContent).join(), s.outputs.map((o) => o.name).join());
      if (bad) return bad;
      for (const [i, o] of s.outputs.entries()) {
        if (!!lis[i].querySelector('.type.own') === o.own) return o.name + (o.own ? ' is marked as given' : ' is not marked as given by its kind');
        const used = words($('.used', lis[i]));
        if (!used.startsWith(o.read_by.length ? 'Used by ' + o.read_by[0] : 'Used by')) return o.name + ': ' + used;
      }
      return tokensRight(sec);
    },
    K8: (_id, view, s) => {
      const sec = secOf('State');
      const read = s ? [...new Set(s.reads.filter((r) => r.scope === 'state').map((r) => r.name))] : [];
      const want = s ? [...s.state_update.map((u) => (u.how === 'set' ? 'set' : 'append')), ...read.map(() => 'reads'), ...(s.reads_state_file ? ['reads'] : [])] : [];
      if (view === 'toml' || !s || !want.length) return sec ? 'a State section shows here' : '';
      const bad = is('the state rows', dts(sec).join(), want.join());
      if (bad || !sec) return bad;
      return is(
        'the state keys',
        $$('button.sk', sec)
          .map((b) => b.dataset.state)
          .join(),
        [...s.state_update.map((u) => u.name), ...read].join(),
      );
    },
    K9: (_id, view, s) => {
      const sec = secOf('Runs a looprail');
      if (view === 'toml' || !s || !s.runs) return sec ? 'a "Runs a looprail" section shows here' : '';
      if (!sec) return 'no "Runs a looprail" section';
      const c = d.files[s.runs.file];
      if (!c) return sec.querySelector('.empty') ? '' : 'a looprail not drawn here says nothing of it';
      const head = $('.runhead', sec);
      if (head.querySelector('.inname')?.textContent !== c.name || head.querySelector('.path')?.textContent !== c.path || !words(head).includes(c.steps.length + (c.steps.length === 1 ? ' step' : ' steps'))) return 'the head reads ' + head.textContent;
      const links = $$('.substeps a.sl', sec);
      if (links.map((a) => a.textContent).join() !== c.steps.map((x) => x.name).join()) return 'its steps are ' + links.map((a) => a.textContent).join();
      const atName = encodeURIComponent(s.name);
      return links.every((a, i) => {
        const href = a.getAttribute('href') || '';
        return href.includes('at=' + atName) && href.includes('sel=' + atName + '/' + encodeURIComponent(c.steps[i].name));
      })
        ? ''
        : 'a step link does not dive: ' + links[0]?.getAttribute('href');
    },
    K10: (_id, _view, s) => {
      const sec = secOf('Brief');
      if (!s || !s.brief) return sec ? 'a Brief section shows here' : '';
      if (!sec) return 'no Brief section';
      if (s.brief.path && sec.querySelector('p.path')?.textContent !== s.brief.path) return 'the brief path reads ' + sec.querySelector('p.path')?.textContent;
      if (s.brief.text && sec.querySelector('pre.brieftext')?.textContent !== s.brief.text) return 'the brief text is not as written';
      return tokensRight(sec);
    },
    K11: (id, view, s) => {
      const which = id === 'inputs' ? 'Inputs' : 'Outputs';
      const sec = secOf(which);
      if (view === 'toml' || s) return sec ? 'an ' + which + ' section shows here' : '';
      if (!sec) return 'no ' + which + ' section';
      const f = theRoot();
      const list: { name: string; from?: string; read_by?: string[] }[] = (id === 'inputs' ? f.inputs : f.outputs) || [];
      const lis = $$('ul.refs > li', sec);
      if (!list.length) return sec.querySelector('.empty') ? '' : 'an empty ' + which + ' says nothing';
      const bad = is('the ' + which, lis.map((li) => li.querySelector('code.ref')?.textContent).join(), list.map((x) => id + '.' + x.name).join());
      if (bad) return bad;
      for (const [i, x] of list.entries()) {
        if (id === 'outputs') {
          if (!lis[i].querySelector('.type code .hl') || lis[i].querySelector('.type code')?.textContent !== x.from) return x.name + ' is not from ' + x.from;
        } else {
          const readers = x.read_by || [];
          const used = words(lis[i].querySelector('.used'));
          if (!used.startsWith(readers.length ? 'Read by ' + readers[0] : "Read by no step's template.")) return x.name + ': ' + used;
        }
      }
      if (id === 'inputs') {
        const conf = secOf('[config]');
        const n = (f.config || []).length + (f.tmpdirs && f.tmpdirs.length ? 1 : 0);
        if (dts(conf).length !== n) return '[config] has ' + dts(conf).length + ' rows, want ' + n;
      }
      return tokensRight(sec);
    },
    V1: (id, view, s) => {
      if (view !== 'toml') return insp().querySelector('figure.srcf') ? 'the Card view shows lines of the file' : '';
      if (!s) return '';
      const place = looprail.linemap.app.current();
      if (!place.card || place.view !== 'toml' || place.sel !== id) return 'Source did not open for ' + id;
      const content = insp().querySelector(s.source_span ? 'figure.srcf pre.code' : '.card > .empty');
      if (!content || !shown(content)) return 'Source did not open the expected view';
      return figures([s.source_span], 'The step');
    },
    V2: (_id, view) => {
      if (view !== 'toml') return '';
      for (const g of $$('pre.gut', insp())) {
        if (g.getAttribute('aria-hidden') !== 'true' || (browser && css(g, 'position') !== 'sticky')) return 'the gutter does not stay in place';
        if (!browser) continue;
        const box = must(g.closest('.src'), 'the box of a gutter');
        if (box.scrollWidth > box.clientWidth) {
          const x = g.getBoundingClientRect().left;
          box.scrollLeft = 40;
          const moved = g.getBoundingClientRect().left !== x;
          box.scrollLeft = 0;
          if (moved) return 'the gutter scrolls with a long line';
        }
      }
      return '';
    },
    V3: (_id, view) => {
      if (view !== 'toml') return '';
      for (const code of $$('pre.code', insp())) {
        if (code.getAttribute('tabindex') !== '0') return 'the lines take no focus';
        if (!code.querySelector('.hl')) return 'the lines are not coloured';
        for (const t of code.querySelectorAll('.t-tbl')) if (!/^\[/.test(words(t))) return 'a table header reads ' + t.textContent;
        if (theRoot().format !== 'json' && /^\s*#/m.test(words(code)) && !code.querySelector('.t-com')) return 'a comment of the lines is not coloured as one';
      }
      return tokensRight(insp());
    },
    V4: (_id, view, s) => (view === 'toml' && s?.brief && !secOf('Brief') ? 'the ' + label() + ' view has no brief' : ''),
    V5: (id, view, s) => {
      if (view !== 'toml' || s) return '';
      const f = theRoot();
      const list: { source_span?: Span }[] = (id === 'inputs' ? f.inputs : f.outputs) || [];
      return figures(
        list.map((x) => x.source_span),
        id === 'inputs' ? 'The inputs' : 'The outputs',
      );
    },
  };

  // measured are the rows whose checks measure what only a browser can:
  // layout boxes, computed style, SVG geometry, scrolling, real focus or
  // the Theme dialog. Chromium runs these alone; TestEachRowIsDrawn reads
  // them.
  const measured = new Set([
    'H2', 'H3', 'H4', 'B1', 'L1', 'L2', 'L3', 'L4', 'L5', 'L8', 'L9', 'L11', 'L12', 'L13', 'L14',
    'G1', 'B4', 'P1', 'P2', 'P3', 'P8', 'K1', 'K3', 'K5', 'K6', 'K7', 'K10', 'K11', 'K12', 'V1',
    'V2', 'V3', 'T1', 'T2', 'T3', 'B5', 'SP1', 'SP2', 'SP8', 'SP5', 'SP3', 'SP9', 'U1', 'U3', 'U4',
    'U6', 'U7', 'U8', 'U9', 'U10', 'U13', 'U16', 'U11', 'U17', 'B2', 'C1', 'C3', 'C4', 'C5',
    'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'F1', 'F2', 'F3', 'F4', 'F5', 'X1', 'X2', 'X3',
  ]);

  const answers = async () => {
    const out: Record<string, string> = {};
    for (const [id, check] of Object.entries(rows)) {
      if (browser && !measured.has(id)) continue;
      try {
        const result: unknown = await check();
        out[id] = typeof result === 'string' ? result : 'missing check result';
      } catch (e) {
        out[id] = 'threw ' + looprailTest.formatError(e);
      }
    }
    return out;
  };
  // sizes are the looks Chromium runs the rows at, in one load: a phone's
  // and a desktop's. Before each, the page goes back to the address it
  // loaded at, then takes the look. The body gets each look's answers, by
  // its size as width,height, and in data-dived the sizes at which the page
  // dived.
  const sizes: looprailTest.Look[] = [
    { width: 390, height: 844 },
    { width: 1440, height: 1000 },
  ];
  const start = location.hash;
  const run = async () => {
    if (!browser) {
      document.body.dataset.rows = JSON.stringify(await answers());
      document.body.dataset.test = 'passed';
      return;
    }
    const all: Record<string, Record<string, string>> = {};
    const dived: string[] = [];
    for (const l of sizes) {
      if (location.hash !== start) {
        location.hash = start;
        await tick();
      }
      await looprailTest.look(l);
      scrollTo(0, 0);
      delete document.body.dataset.dived;
      const size = l.width + ',' + l.height;
      all[size] = await answers();
      if (document.body.dataset.dived) dived.push(size);
    }
    document.body.dataset.rows = JSON.stringify(all);
    document.body.dataset.dived = JSON.stringify(dived);
    document.body.dataset.test = 'passed';
  };
  setTimeout(() => {
    void run();
  }, 30);
});
