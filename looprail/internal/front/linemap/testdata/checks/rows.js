// The checks of the rows of VISUALS.md, one per row id, which
// TestEachRowIsDrawn runs on the page of each fixture. Each takes what it
// expects from the page's definition document, and answers '' when its
// row is drawn so, else what is wrong. The body gets the answers as JSON,
// in data-rows, and data-dived when the page dived into a looprail step.
// TestEveryRowHasASubTest reads the ids of rows below.
const errs = [];
addEventListener('error', (e) => errs.push(e.message));
addEventListener('load', () => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const d = JSON.parse($('#looprail-definition').textContent);
  const firstKey = d.folder ? (d.folder.entries.find((e) => e.key && d.files[e.key]) || {}).key || '' : d.root;
  const root = d.files[firstKey];
  const none = d.folder ? d.folder.path : '';
  const is = (what, got, want) => (got === want ? '' : what + ' is ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
  const big = (el) => {
    const r = el.getBoundingClientRect();
    return r.width >= 40 && r.height >= 40 ? '' : (el.textContent.trim() || el.getAttribute('aria-label')) + ' is ' + Math.round(r.width) + ' by ' + Math.round(r.height);
  };
  const shown = (el) => !!el && el.getClientRects().length > 0;
  // tallLinks says which step or table link shown inside el is less than
  // 40 px high on a phone, where each may stand alone on its line.
  const tallLinks = (el) => {
    if (innerWidth >= 900) return '';
    for (const a of el.querySelectorAll('a.sl, a.bl')) {
      const h = a.getBoundingClientRect().height;
      if (shown(a) && h < 40) return 'the link ' + a.textContent.trim() + ' is ' + Math.round(h) + ' px high';
    }
    return '';
  };
  const tick = () => new Promise((r) => setTimeout(r, 30));
  const foot = (path) => {
    const t = $('.lm-foot').textContent.replace(/\s+/g, ' ');
    if (!t.includes('Rendered by looprail render from ' + path + '.')) return 'the footer reads ' + JSON.stringify(t) + ', and names no ' + path;
    if (!t.includes('A static reading of the file: what the looprail is set to do, not a run of it.')) return 'the footer lacks the static-reading sentence';
    return t.includes(d.version) ? '' : 'the footer lacks the version ' + d.version;
  };
  // dive is the first looprail step of the root whose looprail the
  // document holds.
  const dive = root && root.steps.find((s) => s.runs && d.files[s.runs.file]);

  // What the line of the root should be, worked out here from the
  // document on its own: the stages, the needs drawn, the tracks, the fans.
  const steps = root ? root.steps : [];
  const byName = new Map(steps.map((s) => [s.name, s]));
  const needsOf = (s) => s.needs.filter((n) => byName.has(n));
  const stage = new Map();
  const stageOf = (name, seen = new Set()) => {
    if (name === 'inputs') return 0;
    if (name === 'outputs') return Math.max(0, ...steps.map((s) => stageOf(s.name))) + 1;
    if (stage.has(name)) return stage.get(name);
    if (seen.has(name)) return 1;
    seen.add(name);
    const g = 1 + Math.max(0, ...needsOf(byName.get(name)).map((n) => stageOf(n, seen)));
    stage.set(name, g);
    return g;
  };
  const above = (name, seen = new Set()) => {
    const out = new Set();
    if (seen.has(name)) return out;
    seen.add(name);
    for (const n of needsOf(byName.get(name))) {
      out.add(n);
      for (const m of above(n, seen)) out.add(m);
    }
    return out;
  };
  const drawnNeeds = (s) => needsOf(s).filter((x) => !needsOf(s).some((y) => y !== x && above(y).has(x)));
  const tracks = new Set();
  for (const s of steps) {
    const ds = drawnNeeds(s);
    if (!ds.length) tracks.add('inputs>' + s.name);
    for (const x of ds) tracks.add(x + '>' + s.name);
  }
  for (const s of steps) if (!steps.some((o) => o.needs.includes(s.name))) tracks.add(s.name + '>outputs');
  if (!steps.length) tracks.add('inputs>outputs');
  const limitOf = (s) => {
    const caps = (root.limits || []).filter((l) => s.limit_keys.includes(l.key) && l.max_parallel > 0).map((l) => l.max_parallel);
    return caps.length ? Math.min(...caps) : null;
  };
  // fileFan is what the file says a for_each runs at once, or null.
  const fileFan = (s) => {
    if (!s.for_each || s.runs || s.kind === 'looprail') return null;
    const caps = [limitOf(s), s.for_each.max_items ?? null].filter((n) => n !== null);
    return caps.length ? Math.min(...caps) : null;
  };
  const fanOf = (s) => (!s.for_each || s.runs || s.kind === 'looprail' ? 0 : fileFan(s) === null ? 3 : Math.max(2, Math.min(8, fileFan(s))));
  const glance = () => {
    const S = Math.max(0, ...steps.map((s) => stageOf(s.name)));
    const sizes = [];
    for (const s of steps) sizes[stageOf(s.name)] = (sizes[stageOf(s.name)] || 0) + 1;
    const most = Math.max(1, ...sizes.filter(Boolean), ...steps.map((s) => fileFan(s) || 0));
    const w = (n, one, many) => (n ? n + ' ' + (n === 1 ? one : many) : '');
    const kind = (k) => steps.filter((s) => s.kind === k).length;
    return [
      steps.length ? w(steps.length, 'step', 'steps') + ' in ' + w(S, 'stage', 'stages') : 'no steps',
      most > 1 ? 'up to ' + most + ' at once' : '',
      w(steps.filter((s) => s.gate).length, 'gate', 'gates'),
      w(steps.filter((s) => s.on_fail && !s.on_fail.ahead).length, 'way back', 'ways back'),
      w(steps.filter((s) => s.on_fail && s.on_fail.ahead).length, 'way on', 'ways on'),
      w(kind('human'), 'ask of a person', 'asks of a person'),
      w(kind('looprail'), 'nested looprail', 'nested looprails'),
    ]
      .filter(Boolean)
      .join(' · ');
  };

  const map = () => $('#lm-page-map .lm-map');
  const wide = () => $('#lm-mhost').dataset.map === 'wide';
  const stops = () => $$('#lm-page-map .lm-map .st.stop');
  const stopOf = (id) => stops().find((b) => b.dataset.step === id);
  const css = (el, name) => getComputedStyle(el).getPropertyValue(name);
  const pairs = (sel) => $$('#lm-page-map .lm-map ' + sel).map((p) => p.dataset.a + '>' + p.dataset.b);
  const same = (what, got, want) => {
    const a = [...new Set(got)].sort().join(', ');
    const b = [...new Set(want)].sort().join(', ');
    return a === b ? '' : what + ' are ' + JSON.stringify(a) + ', want ' + JSON.stringify(b);
  };
  const once = (what, list) => (new Set(list).size === list.length ? '' : what + ' are drawn more than once: ' + list.join(', '));
  // ends is the points of a path, as the window places them.
  const pointsOf = (path, n) => {
    const m = path.getScreenCTM();
    const len = path.getTotalLength();
    const out = [];
    for (let i = 0; i <= n; i++) {
      const q = path.getPointAtLength((len * i) / n);
      out.push(new DOMPoint(q.x, q.y).matrixTransform(m));
    }
    return out;
  };
  const inside = (q, r, pad) => q.x > r.left - pad && q.x < r.right + pad && q.y > r.top - pad && q.y < r.bottom + pad;
  const discOf = (id) => stopOf(id).querySelector('.si').getBoundingClientRect();
  const accent = () => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--accent)';
    document.body.append(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  };
  // What the spotlight should show, from the document.
  const order = () => stops().map((b) => b.dataset.step);
  const narrowMap = () => !wide();
  const sel = () => {
    const m = /[#&]sel=([^&]*)/.exec(location.hash);
    return m ? decodeURIComponent(m[1]) : null;
  };
  // spot picks the stop id, runs fn on it, and ends the spotlight again.
  const spot = (id, fn) => {
    stopOf(id).click();
    try {
      if (sel() !== id) return 'pressing ' + id + ' puts ' + sel() + ' in the spotlight: ' + location.hash + ' ' + errs.join('; ');
      return fn(stopOf(id), $$('#lm-page-map .spot'));
    } finally {
      if (sel()) $('#lm-strip [data-role="clear"]').click();
    }
  };
  // perStop are the checks of the rows that look at every stop picked.
  // Each answers '' for the stop id, its stop b and its spotlight card, or
  // what is wrong. each runs them all in one pass, picking each stop once,
  // since the browser stops writing the address after a few hundred
  // writes in a short time, and answers the first complaint of row.
  let perStop = {};
  let found = null;
  const each = (row) => {
    if (!found) {
      found = {};
      for (const id of order()) {
        spot(id, (b, cards) => {
          for (const [r, fn] of Object.entries(perStop)) {
            if (found[r]) continue;
            const bad = cards.length === 1 ? fn(id, stopOf(id), cards[0]) : 'with ' + id + ' picked there are ' + cards.length + ' spotlight cards';
            if (bad) found[r] = id + ': ' + bad;
          }
          return '';
        });
      }
    }
    return found[row] || '';
  };
  const where = (id) => (byName.has(id) ? 'step ' + byName.get(id).number + ' of ' + steps.length : id === 'inputs' ? 'where the line starts' : 'where the line ends');
  const describe = (id) => (byName.has(id) ? byName.get(id).description || '' : id === 'inputs' ? 'What ' + root.name + ' takes in.' : 'What a run gives back.');
  const dependents = (id) => steps.filter((s) => s.needs.includes(id)).map((s) => s.name);
  const peers = (id) => steps.filter((s) => s.name !== id && stageOf(s.name) === stageOf(id)).map((s) => s.name);
  const remarkKeys = (s) => {
    const has = (k) => s.keys.some((x) => x.key === k);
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
    ].filter(Boolean);
  };
  const remarkText = (s, k) => {
    const key = s.keys.find((x) => x.key === k);
    return { when: s.when, until: s.until && s.until.text, timeout: s.timeout, for_each: s.for_each && s.for_each.text, brief: s.brief && s.brief.path, looprail: s.runs && s.runs.path }[k] ?? (key ? key.text : '');
  };
  const cardRows = (card) => [...card.querySelectorAll('.sp-f > div')].map((r) => [r.querySelector('dt').textContent, r.querySelector('dd')]);
  const linksOf = (dd) => (dd.textContent === 'nothing' ? [] : [...dd.querySelectorAll('a.sl')].map((a) => a.dataset.key));
  const chipsOf = (s) => {
    const out = s.state_update.map((u) => (u.how === 'set' ? '=' : '+') + u.name);
    for (const k of new Set(s.reads.filter((r) => r.scope === 'state').map((r) => r.name))) out.push('eye' + k);
    return out;
  };
  // mapDims fails unless, with id picked, every other stop is dimmed, a
  // neighbour less than the rest, and the tracks that touch it are full.
  const mapDims = (id) => {
    const near = new Set();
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
    const op = (el) => parseFloat(css(el, 'opacity'));
    if (stopOf(id).getAttribute('aria-pressed') !== 'true') return id + ' is not pressed';
    if (op(stopOf(id)) !== 1) return 'the picked stop is at ' + op(stopOf(id));
    for (const b of stops()) {
      const other = b.dataset.step;
      if (other === id) continue;
      if (b.getAttribute('aria-pressed') !== 'false') return other + ' is pressed too';
      if (!(op(b) < 1)) return other + ' is not dimmed';
      for (const c of stops()) if (near.has(other) && !near.has(c.dataset.step) && c.dataset.step !== id && !(op(b) > op(c))) return 'the neighbour ' + other + ' is no brighter than ' + c.dataset.step;
    }
    for (const p of $$('#lm-page-map .lm-map .e[data-a]')) {
      const touches = p.dataset.a === id || p.dataset.b === id;
      if (touches !== (op(p) === 1)) return 'a track from ' + p.dataset.a + ' to ' + p.dataset.b + ' is at ' + op(p);
    }
    return '';
  };
  // The nested looprails: the chip of a looprail step, the words it
  // draws, and a dive.
  const base = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p;
  const many = (n, one, more) => n + ' ' + (n === 1 ? one : more);
  const chipOf = (id) => {
    const b = stopOf(id);
    return b ? b.parentElement.querySelector(':scope > .nest, :scope > .vnest > .nest') : null;
  };
  const meets = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const at = () => {
    const m = /[#&]at=([^&]*)/.exec(location.hash);
    return m ? m[1].split('/').map(decodeURIComponent).join('/') : '';
  };
  const lineOf = (f) => same('the stops', order(), ['inputs', ...f.steps.map((s) => s.name), 'outputs']);
  const fits = (when) => (document.documentElement.scrollWidth > innerWidth ? when + ', the page is ' + document.documentElement.scrollWidth + ' px wide' : '');
  const home = async () => {
    if (location.hash === '#map') return;
    location.hash = '#map';
    await tick();
  };
  const legendGroup = (name) => $('#lm-legend .lg[data-group="' + name + '"]');
  const items = (name) => [...legendGroup(name).querySelectorAll('.lgi')].map((el) => el.textContent.trim());
  const opened = (fn) => {
    const det = $('#lm-legend details');
    det.open = true;
    try {
      return fn();
    } finally {
      det.open = false;
    }
  };

  // What the full card should show, from the document. probe is the
  // colour a CSS colour resolves to on the page.
  const probe = (value, prop = 'color') => {
    const el = document.createElement('span');
    el.style.setProperty(prop, value);
    document.body.append(el);
    const c = getComputedStyle(el).getPropertyValue(prop);
    el.remove();
    return c;
  };
  // tokenVar is the variable each token class of syntax.ts is coloured by.
  const tokenVar = {
    key: '--syn-key', tbl: '--syn-key', str: '--syn-string', num: '--syn-number', lit: '--syn-number', type: '--syn-type', com: '--syn-comment',
    cmd: '--syn-command', flag: '--syn-flag', var: '--syn-variable', brace: '--syn-placeholder', scope: '--syn-ref', ref: '--syn-ref', prop: '--syn-ref',
    pun: '--syn-punct', op: '--syn-punct', dir: '--muted', file: '--fg', mdh: '--fg', mdb: '--fg', mdc: '--fg', hid: '--muted',
  };
  // tokenLook is the weight or style a token class has besides its colour.
  const tokenLook = { tbl: ['font-weight', '600'], cmd: ['font-weight', '600'], brace: ['font-weight', '700'], mdh: ['font-weight', '700'], scope: ['font-weight', '600'], com: ['font-style', 'italic'] };
  // tokensRight fails unless every token inside an element of class hl
  // under el has the colour of its own variable, and its weight or style.
  const tokensRight = (el) => {
    for (const hl of el.querySelectorAll('.hl')) {
      if (css(hl, 'color') !== probe('var(--fg)')) return 'the plain text of a coloured value is ' + css(hl, 'color');
      for (const t of hl.querySelectorAll('[class^="t-"]')) {
        const cls = t.className.slice(2);
        if (cls === 'ph') {
          if (!css(t, 'box-shadow').includes(probe('color-mix(in srgb, var(--syn-placeholder) 22%, transparent)'))) return 'a placeholder has no ring of --syn-placeholder: ' + css(t, 'box-shadow');
          continue;
        }
        if (cls === 'path') continue;
        const v = tokenVar[cls];
        if (!v) return 'syntax.ts writes the class t-' + cls + ', which no variable colours';
        if (css(t, 'color') !== probe('var(' + v + ')')) return 't-' + cls + ' ' + JSON.stringify(t.textContent) + ' is ' + css(t, 'color') + ', not ' + v;
        const look = tokenLook[cls];
        if (look && css(t, look[0]) !== look[1]) return 't-' + cls + ' has ' + look[0] + ' ' + css(t, look[0]);
        if (!look && css(t, 'font-style') === 'italic') return 't-' + cls + ' is italic, which only a comment is';
      }
    }
    return '';
  };
  const hidSpan = (el) => el.matches('span.t-hid') && el.textContent === d.hidden && el.getAttribute('title') === 'looprail render does not write this value into the page';
  const insp = () => $('#lm-insp');
  const secOf = (title) => [...insp().querySelectorAll('.sec')].find((x) => x.querySelector('h3').textContent === title);
  const dts = (el) => (el ? [...el.querySelectorAll(':scope > dl > div > dt')].map((x) => x.textContent) : []);
  const ddOf = (el, name) => [...el.querySelectorAll(':scope > dl > div')].find((x) => x.querySelector('dt').textContent === name)?.querySelector('dd');
  const stages = () => Math.max(0, ...steps.map((s) => stageOf(s.name)));
  const limitKeys = (s) => (root.limits || []).filter((l) => s.limit_keys.includes(l.key) && l.max_parallel > 0);
  const refName = (r) => (r.scope === 'steps' ? ['steps', r.step, r.field || 'outputs', r.name].filter(Boolean).join('.') : r.name ? r.scope + '.' + r.name : r.scope);
  const confKeys = (s) => {
    const out = [];
    for (const k of remarkKeys(s)) {
      out.push(k);
      const a = k === 'agent' && (root.agents || []).find((x) => x.name === s.agent);
      if (a) out.push('lifetime', ...(a.llm.length ? ['llm'] : []));
    }
    const first = ['method', 'url', 'run', 'input', 'ask'];
    const rest = [];
    for (const k of s.keys) if (!rest.includes(k.key) && k.key !== 'accept_exit' && k.key !== 'cwd') rest.push(k.key);
    const at = (k) => (first.includes(k) ? first.indexOf(k) : first.length);
    return out.concat(rest.sort((a, b) => at(a) - at(b)));
  };
  const envRows = (s, key) => (root.env || []).filter((e) => (e.group === 'set' || e.group === 'request') && e.at.some((a) => a.step === s.name && a.key === key && !a.file));
  const sourceLines = (span) => root.source.split('\n').slice(span.start - 1, span.end);
  const label = () => (root.format === 'json' ? 'JSON' : 'TOML');
  // figures checks the figures of the TOML view against spans, in file
  // order: the caption, the gutter, and the lines as the masked source
  // has them.
  const figures = (spans, what) => {
    const want = spans.filter(Boolean).sort((a, b) => a.start - b.start);
    const got = [...insp().querySelectorAll('figure.srcf')];
    if (!want.length) return got.length ? 'a stop with no lines shows ' + got.length + ' figures' : is('the empty view', insp().querySelector('.card > .empty')?.textContent, what + ' has no table of its own in the file.');
    if (got.length !== want.length) return got.length + ' figures, want ' + want.length;
    for (const [i, sp] of want.entries()) {
      const fig = got[i];
      const cap = is('the caption', fig.querySelector('figcaption').textContent, root.path + ' · lines ' + sp.start + ' to ' + sp.end);
      if (cap) return cap;
      const lines = sourceLines(sp);
      const gut = fig.querySelector('pre.gut');
      if (gut.textContent !== lines.map((_, j) => sp.start + j).join('\n')) return 'the gutter reads ' + JSON.stringify(gut.textContent);
      const code = fig.querySelector('pre.code');
      if (code.textContent !== lines.join('\n')) return 'the lines read ' + JSON.stringify(code.textContent) + ', want ' + JSON.stringify(lines.join('\n'));
      if (code.textContent.split('\n').length !== sp.end - sp.start + 1) return 'the view has ' + code.textContent.split('\n').length + ' lines';
      const masks = lines.join('\n').split(d.hidden).length - 1;
      const hid = [...code.querySelectorAll('.t-hid')];
      if (hid.length !== masks || !hid.every(hidSpan)) return hid.length + ' masked values, want ' + masks;
      if (hid.some((h) => !h.closest('.t-str'))) return 'a masked value in the lines is not in a string';
    }
    return '';
  };
  // eachCard opens the full card of every stop in both views, runs the
  // checks of cardChecks on it, and closes it with Escape, in one pass, as
  // each does for the spotlight card; it answers the first complaint of
  // row.
  let cardChecks = {};
  let cardFound = null;
  const eachCard = (row) => {
    if (!cardFound) {
      cardFound = {};
      for (const id of order()) {
        stopOf(id).click();
        for (const view of ['card', 'toml']) {
          $('#lm-page-map .spot ' + (view === 'toml' ? '[data-card][data-view="toml"]' : '[data-card]:not([data-view])')).click();
          for (const [r, fn] of Object.entries(cardChecks)) {
            if (cardFound[r]) continue;
            let bad;
            try {
              bad = fn(id, view, byName.get(id));
            } catch (e) {
              bad = 'threw ' + e;
            }
            if (bad) cardFound[r] = id + ' in the ' + view + ' view: ' + bad;
          }
          document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
        $('#lm-strip [data-role="clear"]')?.click();
      }
    }
    return cardFound[row] || '';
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
  const onPage = async (page, fn) => {
    if (location.hash !== '#' + page) {
      location.hash = '#' + page;
      await tick();
    }
    return fn();
  };
  // follows shows the page of hash, clicks the step link pick() finds
  // there, and fails unless it opens the Line map with that step in the
  // spotlight.
  const follows = async (hash, pick) => {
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
      return shown($('#lm-page-map')) && $$('#lm-page-map .spot').length === 1 ? '' : 'a step link shows no spotlight card';
    } finally {
      if (sel()) $('#lm-strip [data-role="clear"]').click();
      await home();
    }
  };
  const skeys = () => $$('#lm-page-state li.skey');
  const groups = () => $$('#lm-page-setup .groups > .group');
  const group = (name) => groups().find((g) => g.dataset.block === name);
  const groupTitles = () => groups().map((g) => g.querySelector('h3').textContent);
  const otherTables = (f) => (f.tables || []).filter((t) => t.name !== 'metadata' && t.name !== 'config');
  // lives are the outputs of the root that steps of two or more later
  // stages read.
  const lives = (f) => {
    const out = [];
    for (const s of f.steps) {
      for (const o of s.outputs) {
        const later = new Set(o.read_by.filter((n) => byName.has(n)).map((n) => stageOf(n)).filter((g) => g > stageOf(s.name)));
        if (later.size >= 2) out.push({ step: s.name, output: o.name, readers: o.read_by });
      }
    }
    return out;
  };
  const setupTitles = (f) => {
    const t = [];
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
  const filledOf = (l) => {
    const most = Math.max(0, ...l.steps.map((n) => {
      const s = byName.get(n);
      if (!s) return 0;
      if (!s.for_each || s.runs || s.kind === 'looprail') return 1;
      const f = fileFan(s);
      return f === null ? l.max_parallel : f;
    }));
    return Math.min(l.max_parallel, most);
  };
  const envOrder = [
    ['set', 'Set for a step'],
    ['request', 'Sent with a request'],
    ['environment', "Taken from looprail's environment"],
    ['provided', 'Provided by looprail'],
    ['command', 'Read in a command (a reading of the text, not a declaration)'],
  ];
  // envGroup fails unless the rows of group g on the Setup page are the
  // root's env rows of g, in order, each with its name, and fn finds each
  // right.
  const envGroup = (g, fn) => {
    const want = root ? (root.env || []).filter((e) => e.group === g) : [];
    const lis = $$('#lm-page-setup .eg[data-group="' + g + '"] li.env');
    const bad = is('the rows of ' + g, lis.map((li) => li.querySelector('.inname').textContent).join(), want.map((e) => e.name).join());
    if (bad) return bad;
    for (const [i, e] of want.entries()) {
      const b = fn(lis[i], e);
      if (b) return b;
    }
    return '';
  };
  // marked fails unless the Line map marks the steps that touch the state
  // key k and dims the rest.
  const marked = (k) => {
    const touched = new Set([...k.set_by, ...k.appended_by, ...k.read_by, ...k.file_read_by]);
    if (!map().classList.contains('has-state')) return 'the map is not marked for state.' + k.name;
    for (const b of stops()) {
      const on = touched.has(b.dataset.step);
      if (b.classList.contains('hl') !== on || b.classList.contains('dim') === on) return b.dataset.step + (on ? ' is not marked' : ' is not dimmed');
      if (!on && b !== document.activeElement && !(parseFloat(css(b, 'opacity')) < 1)) return b.dataset.step + ' is marked dimmed, but full';
    }
    return '';
  };

  const rows = {
    H1: () => {
      const a = $('.lm-head h1 a');
      if (!a) return 'the h1 holds no link';
      return is('the name', a.textContent, root ? root.name : none) || is('its link', a.getAttribute('href'), '#map');
    },
    H2: () => {
      const path = $('#lm-path');
      const lead = $('#lm-lead');
      if (!root) return path.hidden ? '' : 'a page with no file shows a path';
      const bad = is('the path', path.textContent, root.path) || (shown(path) ? '' : 'the path does not show');
      if (bad) return bad;
      if (!root.description) return lead.hidden ? '' : 'a file with no description shows one';
      if (lead.textContent !== root.description || lead.title !== root.description) return 'the description is ' + JSON.stringify(lead.textContent);
      const narrow = innerWidth < 900;
      const lines = lead.getBoundingClientRect().height / parseFloat(getComputedStyle(lead).lineHeight);
      if (narrow && lines > 2.1) return 'the description takes ' + lines.toFixed(1) + ' lines on a phone';
      return '';
    },
    H3: () => {
      const links = $$('nav.lm-menu a');
      const words = links.map((a) => a.textContent + ' ' + a.getAttribute('href')).join(', ');
      const bad = is('the menu', words, 'Line map #map, State #state, Setup #setup');
      if (bad) return bad;
      const current = links.filter((a) => a.getAttribute('aria-current') === 'page');
      if (current.length !== 1 || current[0].dataset.page !== 'map') return 'the menu marks ' + current.map((a) => a.textContent).join(', ');
      return links.map(big).find((s) => s) || '';
    },
    H4: () => {
      const b = $('#theme-open');
      if (!b || b.getAttribute('aria-haspopup') !== 'dialog') return 'no Theme button';
      const sized = big(b);
      if (sized) return sized;
      b.click();
      const dlg = $('dialog#theme-dialog.thm');
      const open = !!dlg && dlg.open && !!dlg.querySelector('select[data-thm="style"]');
      if (!open) return 'the Theme button opens no Theme dialog';
      // Done closes it as a reader does, and gives the focus back at once.
      // dlg.close() alone leaves that to the close event, which a tab not
      // shown gets late, and its focus would land in a later check.
      dlg.querySelector('.thm-foot [data-thm-close]').click();
      if (dlg.open) return 'Done leaves the Theme dialog open';
      return document.activeElement === b ? '' : 'Done gives the focus to ' + (document.activeElement && document.activeElement.outerHTML.slice(0, 60));
    },
    B1: () => {
      const bar = $('#lm-bar');
      if (!root) return bar ? 'a page with no file draws the bar' : '';
      if (!bar || !bar.closest('#lm-page-map') || !bar.contains($('#lm-strip'))) return 'the map page has no bar holding the strip';
      if (css(bar, 'position') !== 'sticky') return 'the bar is ' + css(bar, 'position') + ', not sticky';
      const host = $('#lm-mhost').getBoundingClientRect();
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
      const el = $('#lm-strip');
      if (!root) return '';
      if (el.getAttribute('aria-live') !== 'polite') return 'the strip is not aria-live="polite"';
      return is('the glance', el.textContent, glance());
    },
    L1: () => {
      if (!root) return stops().length ? 'a page with no file draws stops' : '';
      const bad = same('the stops', stops().map((b) => b.dataset.step), ['inputs', ...steps.map((s) => s.name), 'outputs']) || once('the stops', stops().map((b) => b.dataset.step));
      if (bad) return bad;
      if (map().querySelector('svg.trk').getAttribute('aria-hidden') !== 'true') return 'the tracks are not aria-hidden';
      for (const b of stops()) {
        const id = b.dataset.step;
        const s = byName.get(id);
        if (b.tagName !== 'BUTTON' || b.querySelector('button')) return id + ' is no one button';
        if (!['true', 'false'].includes(b.getAttribute('aria-pressed'))) return id + ' has no aria-pressed';
        const pic = b.querySelector('.si svg');
        if (!pic || !pic.children.length || !pic.getBoundingClientRect().width) return id + ' has no picture';
        if (!b.querySelector('.nm') || b.querySelector('.nm').textContent !== id) return id + ' does not show its name';
        const word = id === 'outputs' ? '[outputs.*]' : s ? s.kind : 'inputs';
        const kind = b.querySelector(wide() ? '.kd' : '.pill');
        if (!kind || kind.textContent !== word) return id + ' shows the kind ' + JSON.stringify(kind && kind.textContent) + ', want ' + word;
        const size = ['width', 'height'].map((n) => parseFloat(css(b.querySelector('.si'), n)));
        if (!b.classList.contains('fan') && size.some((n) => Math.abs(n - 42) > 0.1)) return id + "'s disc is " + size.join(' by ');
        if (innerWidth < 900 && big(b)) return big(b);
      }
      return '';
    },
    L2: () => {
      if (!root) return '';
      const b = stopOf('inputs');
      if (!b.matches('.term.k-inputs') || !b.querySelector('.si svg.mini.k-inputs')) return 'inputs is not drawn as the inputs terminus';
      return is("inputs' corners", css(b.querySelector('.si'), 'border-top-left-radius'), '12px');
    },
    L3: () => {
      if (!root) return '';
      const b = stopOf('outputs');
      if (!b.matches('.term') || !b.querySelector('.si svg.end')) return 'outputs has no bullseye';
      return is("outputs' corners", css(b.querySelector('.si'), 'border-top-left-radius'), '12px');
    },
    L4: () => {
      if (!root) return '';
      const bad = same('the tracks', pairs('path.e.main'), [...tracks]);
      if (bad) return bad;
      const p = $('#lm-page-map .lm-map path.e.main');
      return is('a track', css(p, 'stroke-width'), '5px') || is("a track's caps", css(p, 'stroke-linecap'), 'round');
    },
    L5: () => {
      if (!root) return '';
      for (const t of tracks) {
        const [a, b] = t.split('>');
        const hops = stageOf(b) - stageOf(a);
        const ps = $$('#lm-page-map .lm-map path.e.main').filter((p) => p.dataset.a === a && p.dataset.b === b);
        if (ps.length !== hops) return t + ' is drawn in ' + ps.length + ' pieces over ' + hops + ' stages';
        if (hops < 2) continue;
        const others = stops().filter((s) => s.dataset.step !== a && s.dataset.step !== b).map((s) => [s.dataset.step, s.querySelector('.si').getBoundingClientRect()]);
        for (const p of ps) for (const q of pointsOf(p, 40)) for (const [id, r] of others) if (inside(q, r, -3)) return t + ' runs through ' + id;
      }
      return '';
    },
    L6: () => {
      if (!root) return '';
      const outs = [...tracks].map((t) => t.split('>')[0]);
      const want = [...new Set(outs)].filter((a) => outs.filter((x) => x === a).length > 1);
      const got = $$('#lm-page-map .lm-map circle.jn.fork').map((c) => c.dataset.step);
      return same('the fork dots', got, want) || once('the fork dots', got) || $$('#lm-page-map .lm-map circle.jn').map((c) => (c.getAttribute('r') === '4.5' ? '' : 'a dot has r ' + c.getAttribute('r'))).find(Boolean) || '';
    },
    L7: () => {
      if (!root) return '';
      const ins = [...tracks].map((t) => t.split('>')[1]);
      const want = [...new Set(ins)].filter((b) => ins.filter((x) => x === b).length > 1);
      const got = $$('#lm-page-map .lm-map circle.jn.join[data-step]').map((c) => c.dataset.step);
      return same('the join dots', got, want) || once('the join dots', got);
    },
    L8: () => {
      if (!root) return '';
      const got = $$('#lm-page-map .lm-map path.gate').map((p) => p.dataset.step);
      const bad = same('the gate bars', got, steps.filter((s) => s.gate).map((s) => s.name)) || once('the gate bars', got);
      if (bad || !got.length) return bad;
      return is('a gate bar', css($('#lm-page-map .lm-map path.gate'), 'stroke-width'), '4px');
    },
    L9: () => {
      for (const s of steps) {
        const ring = css(stopOf(s.name).querySelector('.si'), 'border-top-style');
        if ((s.when !== undefined) !== (ring === 'dashed')) return s.name + "'s ring is " + ring;
      }
      return '';
    },
    L10: () => {
      for (const s of steps) {
        const n = fanOf(s);
        const thin = $$('#lm-page-map .lm-map path.e.thin').filter((p) => p.dataset.a === s.name).length;
        if (thin !== n) return s.name + ' fans into ' + thin + ' tracks, want ' + n;
        const b = stopOf(s.name);
        if (b.classList.contains('fan') !== !!n) return s.name + (n ? ' is no capsule' : ' is a capsule');
        if (n && fileFan(s) === null && /\d/.test(b.textContent.replace(s.name, ''))) return s.name + ' states a number the file does not give: ' + b.textContent;
      }
      return '';
    },
    L11: () => {
      for (const s of steps) {
        const stacked = !!s.for_each && !fanOf(s);
        const shadow = css(stopOf(s.name).querySelector('.si'), 'box-shadow');
        if (stacked !== (shadow !== 'none')) return s.name + (stacked ? ' has no stacked ring' : ' has a stacked ring');
      }
      return '';
    },
    L12: () => {
      if (!root) return '';
      const fails = steps.filter((s) => s.on_fail);
      const got = pairs('path.e.fail');
      const bad = same('the ways back', got, fails.map((s) => s.name + '>' + s.on_fail.step)) || once('the ways back', got);
      if (bad) return bad;
      if (fails.length && !document.getElementById('lm-arrow-fail')) return 'no arrowhead';
      for (const p of $$('#lm-page-map .lm-map path.e.fail')) {
        if (p.getAttribute('marker-end') !== 'url(#lm-arrow-fail)') return p.dataset.a + "'s way back has no arrowhead";
        const pts = pointsOf(p, 1);
        if (!inside(pts[1], discOf(p.dataset.b), 14)) return p.dataset.a + "'s way back ends at " + Math.round(pts[1].x) + ',' + Math.round(pts[1].y) + ', not at ' + p.dataset.b;
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches && css(p, 'animation-name') !== 'drift') return p.dataset.a + "'s way back does not drift";
      }
      return '';
    },
    L13: () => {
      if (!root) return '';
      const nested = steps.filter((s) => s.runs || s.kind === 'looprail');
      const chips = $$('#lm-page-map .lm-map .nest');
      if (chips.length !== nested.length) return 'the map has ' + chips.length + ' nested chips, want ' + nested.length;
      for (const s of nested) {
        const b = stopOf(s.name);
        const chip = chipOf(s.name);
        if (!chip) return s.name + ' has no nested chip under it';
        const c = s.runs && d.files[s.runs.file];
        if (!c) return s.name + ' runs no file of the document';
        const size = many(c.steps.length, 'step', 'steps');
        if (chip.tagName !== 'BUTTON' || chip.dataset.nest !== s.name) return s.name + "'s chip is a " + chip.tagName + ' that dives into ' + chip.dataset.nest;
        const words =
          is(s.name + "'s chip's name", chip.getAttribute('aria-label'), 'Dive in: ' + c.name + ', ' + base(s.runs.path) + ', ' + size) ||
          is(s.name + "'s chip", chip.textContent, base(s.runs.path) + size + (s.for_each ? ' · for each item' : '') + 'Dive in');
        if (words) return words;
        if (!chip.querySelector(':scope > svg.ic use[href="#icon-looprail"]')) return s.name + "'s chip has no looprail icon";
        if (css(chip, 'border-top-style') !== 'dashed') return s.name + "'s chip is not dashed";
        const r = chip.getBoundingClientRect();
        const min = wide() ? 40 : 44;
        if (r.height < min - 0.5 || r.width < 40) return s.name + "'s chip is " + Math.round(r.width) + ' by ' + Math.round(r.height) + ', want ' + min + ' high';
        const disc = discOf(s.name);
        if (wide()) {
          if (b.closest('.sw.up') ? r.bottom > disc.top + 0.5 : r.top < disc.bottom - 0.5) return s.name + "'s chip is not on the outer side of its stop";
        } else {
          const row = b.getBoundingClientRect();
          if (r.top < Math.max(disc.bottom, b.querySelector('.vt').getBoundingClientRect().bottom) - 0.5) return s.name + "'s chip is not under its row";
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
      b.querySelector('.si').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      const touch = $$('#lm-page-map .lm-map .e[data-a]').filter((p) => p.dataset.a === 'inputs' || p.dataset.b === 'inputs');
      const near = $$('#lm-page-map .lm-map .e.near');
      if (!touch.length || near.length !== touch.length || touch.some((p) => !p.classList.contains('near'))) return 'hovering inputs marks ' + near.length + ' tracks, want ' + touch.length;
      touch[0].style.transition = 'none';
      if (css(touch[0], 'stroke') !== accent()) return 'a track near the hovered stop is ' + css(touch[0], 'stroke');
      $('.lm-foot').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      if ($$('#lm-page-map .lm-map .e.near').length) return 'the tracks stay marked when the pointer leaves';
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
      const det = $('#lm-legend details');
      if (!root) return det ? 'a page with no file draws a key' : '';
      if (!det || det.open) return 'the key to the map is not folded';
      if (!det.closest('#lm-page-map') || $('#lm-mhost').compareDocumentPosition(det) !== Node.DOCUMENT_POSITION_FOLLOWING) return 'the key is not under the map';
      return is('its summary', det.querySelector('summary').textContent, 'Key to the map') || (innerWidth < 900 ? big(det.querySelector('summary')) : '');
    },
    G2: () => {
      if (!root) return '';
      return opened(() => {
        const want = [...new Set(['inputs', ...steps.map((s) => s.kind)])];
        const bad = is('the kinds of the key', items('Kinds').join(', '), want.join(', '));
        if (bad) return bad;
        return [...legendGroup('Kinds').querySelectorAll('.lgi')].every((el) => el.querySelector('svg.mini')) ? '' : 'a kind of the key has no shape';
      });
    },
    G3: () => {
      if (!root) return '';
      return opened(() => {
        const bad = is('the tracks of the key', items('Tracks').join(' | '), 'needs | one slot of a for_each | the way past, when when is false | on_fail, the way back');
        if (bad) return bad;
        if (/signal/.test($('#lm-legend').textContent) || $('.sig, .sigc, #lm-sig, [id$="-sig"]')) return 'the page draws a signal';
        return legendGroup('Tracks').querySelectorAll('svg.ln path.e').length === 4 ? '' : 'a track of the key has no line';
      });
    },
    G4: () => {
      if (!root) return '';
      return opened(() => is('the marks of the key', items('Marks').map((t) => t.split(':')[0].replace(/^1/, '#')).join(' | '), 'fork | join | gate | dashed ring | #the step\'s place in the file'));
    },
    G5: () => {
      if (!root) return '';
      return opened(() => is('the state marks of the key', items('State').join(' | '), '=sets | +appends | a template reads | reads the whole state file | →becomes an output'));
    },
    B4: () => {
      if (!root) return '';
      const strip = $('#lm-strip');
      const bad = each('B4');
      if (bad) return bad;
      return strip.classList.contains('lm-glance') && strip.querySelector('.gl') ? '' : 'the glance does not come back when the spotlight ends';
    },
    P1: () => {
      if (!root) return $$('#lm-page-map .spot').length ? 'a page with no file draws a spotlight card' : '';
      if ($$('#lm-page-map .spot').length) return 'a spotlight card shows with nothing picked';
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
      $('#lm-page-map .spot button.sp-x[data-clear]').click();
      return sel() ? 'the card ✕ leaves ' + sel() + ' in the spotlight' : is('the focus after the card ✕', document.activeElement?.dataset?.step, id);
    },
    P4: () => {
      if (!root) return '';
      return each('P4');
    },
    P5: () => {
      if (!root) return '';
      const bad = each('P5');
      if (bad) return bad;
      // A link moves the spotlight.
      const linked = steps.find((s) => s.needs.some((n) => byName.has(n)) || dependents(s.name).length);
      if (!linked) return '';
      stopOf(linked.name).click();
      const a = $('#lm-page-map .spot a.sl[data-key]');
      const to = a.dataset.key;
      a.click();
      const moved = sel();
      $('#lm-strip [data-role="clear"]').click();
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
      const chip = $('#lm-page-map .spot button.sc[data-state]');
      const key = chip.dataset.state;
      chip.click();
      const page = $$('[data-page-of]').find((el) => !el.hidden);
      const on = page ? page.dataset.pageOf : '';
      const hash = location.hash;
      $('nav.lm-menu a[data-page="map"]').click();
      $('#lm-strip [data-role="clear"]')?.click();
      return is('the page a state chip opens', on, 'state') || (hash.startsWith('#state=' + encodeURIComponent(key)) ? '' : 'a state chip goes to ' + hash);
    },
    P8: () => {
      if (!root) return '';
      const bad = each('P8');
      if (bad) return bad;
      const id = order()[0];
      stopOf(id).click();
      $('#lm-page-map .spot [data-card]:not([data-view])').click();
      const full = location.hash;
      $('#lm-page-map .spot [data-card][data-view="toml"]').click();
      const toml = location.hash;
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const closed = location.hash;
      const focus = document.activeElement;
      $('#lm-page-map .spot [data-card][data-view="toml"]').click();
      $('#lm-strip [data-role="clear"]').click();
      const ended = location.hash;
      stopOf(id).click();
      $('#lm-page-map .spot [data-card]:not([data-view])').click();
      const again = location.hash;
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      $('#lm-strip [data-role="clear"]').click();
      if (!/&card=1(&|$)/.test(full) || /view=toml/.test(full)) return 'Full card writes ' + full;
      if (!/&card=1&view=toml$/.test(toml)) return 'TOML writes ' + toml;
      if (/card=1|view=/.test(closed) || !/[#&]sel=/.test(closed)) return 'Escape on the full card writes ' + closed;
      if (/sel=|card=1|view=/.test(ended)) return 'the strip\'s ✕ after TOML writes ' + ended;
      if (/view=toml/.test(again)) return 'Full card after TOML and ✕ writes ' + again;
      return focus && focus.matches('.spot [data-card]:not([data-view])') ? '' : 'Escape on the full card leaves the focus on ' + (focus && focus.outerHTML.slice(0, 60));
    },
    K1: () => {
      if (!root) return insp() && !insp().hidden ? 'a page with no file shows a card' : '';
      const bad = eachCard('K1');
      if (bad) return bad;
      // Close and the scrim close the sheet and leave the spotlight on.
      if (!wide()) {
        const id = order()[0];
        const out = [];
        for (const how of ['close', 'scrim']) {
          stopOf(id).click();
          $('#lm-page-map .spot [data-card]:not([data-view])').click();
          if (document.activeElement !== insp().querySelector('[data-close]')) out.push('opening the sheet leaves the focus on ' + document.activeElement?.outerHTML.slice(0, 60));
          (how === 'close' ? insp().querySelector('[data-close]') : $('#lm-scrim')).click();
          if (!insp().hidden || /card=1/.test(location.hash) || sel() !== id) out.push(how + ' leaves ' + location.hash + (insp().hidden ? '' : ' with the sheet open'));
          if (!document.activeElement?.matches('.spot [data-card]:not([data-view])')) out.push(how + ' leaves the focus on ' + document.activeElement?.outerHTML.slice(0, 60));
          $('#lm-strip [data-role="clear"]').click();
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
      $('#lm-page-map .spot [data-card]:not([data-view])').click();
      insp().querySelector('[data-role="view"][data-view="toml"]').click();
      const toml = location.hash;
      const figs = insp().querySelectorAll('figure.srcf, .card > .empty').length;
      const pressed = insp().querySelector('[data-role="view"][data-view="toml"]').getAttribute('aria-pressed');
      insp().querySelector('[data-role="view"][data-view="card"]').click();
      const back = location.hash;
      $('#lm-strip [data-role="clear"]').click();
      if (!/&card=1&view=toml$/.test(toml)) return 'the switch to ' + label() + ' writes ' + toml;
      if (/view=/.test(back) || !/card=1/.test(back)) return 'the switch back to Card writes ' + back;
      return figs && pressed === 'true' ? '' : 'the switch to ' + label() + ' shows no lines, or is not pressed';
    },
    K4: () => (root ? eachCard('K4') : ''),
    K5: () => (root ? eachCard('K5') : ''),
    K6: () => (root ? eachCard('K6') : ''),
    K7: () => (root ? eachCard('K7') : ''),
    K8: () => {
      if (!root) return '';
      const bad = eachCard('K8');
      const keyed = steps.find((s) => s.state_update.length || s.reads.some((r) => r.scope === 'state'));
      if (bad || !keyed) return bad;
      stopOf(keyed.name).click();
      $('#lm-page-map .spot [data-card]:not([data-view])').click();
      const b = insp().querySelector('button.sk[data-state]');
      const key = b.dataset.state;
      b.click();
      const on = ($$('[data-page-of]').find((el) => !el.hidden) || {}).dataset?.pageOf;
      const hash = location.hash;
      $('nav.lm-menu a[data-page="map"]').click();
      $('#lm-strip [data-role="clear"]')?.click();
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
      if (el.getBoundingClientRect().top < $('#lm-mhost').getBoundingClientRect().bottom) return 'the overview is not under the map';
      const kinds = new Map();
      for (const s of steps) kinds.set(s.kind, (kinds.get(s.kind) || 0) + 1);
      const pills = [...card.querySelectorAll('.counts .pill')].map((p) => p.textContent.replace(/\s+/g, ' ').trim());
      return (
        is('the name', card.querySelector('h2.name').textContent, root.name) ||
        is('the description', card.querySelector('.desc')?.textContent, root.description) ||
        is('the path', card.querySelector('p.path').textContent, root.path + ' · spec_version ' + root.spec_version) ||
        is('the counts', card.querySelector('.counts .total').textContent + ' | ' + pills.join(' | '), steps.length + (steps.length === 1 ? ' step' : ' steps') + ' | ' + [...kinds].map(([k, n]) => k + ' ' + n).join(' | ')) ||
        is('In order', [...card.querySelectorAll('.substeps li')].map((li) => li.querySelector('a.sl').dataset.key + ' ' + li.querySelector('.note').textContent).join(), steps.map((s) => s.name + ' stage ' + stageOf(s.name)).join()) ||
        (secOf('Reading this page') ? '' : 'the overview has no "Reading this page"')
      );
    },
    V1: () => (root ? eachCard('V1') : ''),
    V2: () => (root ? eachCard('V2') : ''),
    V3: () => (root ? eachCard('V3') : ''),
    V4: () => (root ? eachCard('V4') : ''),
    V5: () => {
      if (!root) return '';
      const bad = eachCard('V5');
      if (bad || matchMedia('(max-width: 899px)').matches) return bad;
      // The overview's TOML view is [metadata] and [config].
      insp().querySelector('[data-role="view"][data-view="toml"]').click();
      const got = figures((root.tables || []).filter((t) => t.name === 'metadata' || t.name === 'config').map((t) => t.source_span), 'The looprail');
      // The address keeps the overview's view, so a reload comes back to it.
      const kept = location.hash.split('&').includes('view=toml');
      insp().querySelector('[data-role="view"][data-view="card"]').click();
      if (got) return 'the overview: ' + got;
      if (!kept) return "the address lacks the overview's TOML view: " + location.hash;
      return location.hash.split('&').includes('view=toml') ? "the address keeps the overview's TOML view after Card" : '';
    },
    // Z1 runs before H5, which dives.
    Z1: () => foot(root ? root.path : none) || is('the title', document.title, (root ? root.name : none) + ': Line map - looprail'),
    H5: async () => {
      if (!dive) return is('the header', $('#lm-name').textContent, root ? root.name : none);
      location.hash = '#map&at=' + encodeURIComponent(dive.name);
      await tick();
      const child = d.files[dive.runs.file];
      document.body.dataset.dived = dive.name;
      return (
        is('the header dived in', $('#lm-name').textContent, root.name) ||
        is('the path dived in', $('#lm-path').textContent, root.path) ||
        is('the title dived in', document.title, child.name + ': Line map - looprail') ||
        foot(child.path)
      );
    },
    // T1-T3 run after H5, which dives, and each starts from the root's
    // Line map.
    T1: async () => {
      await home();
      const bar = $('#lm-trail');
      if (shown(bar)) return 'the trail bar shows at the root';
      if (!dive) return '';
      const child = d.files[dive.runs.file];
      const pad = document.body.style.minHeight;
      document.body.style.minHeight = '4000px';
      try {
        const start = history.length;
        scrollTo(0, 1500);
        chipOf(dive.name).focus();
        chipOf(dive.name).click();
        await tick();
        if (at() !== dive.name) return 'Dive in writes ' + location.hash;
        if (history.length !== start + 1) return 'a dive made ' + (history.length - start) + ' history entries';
        if (scrollY !== 0) return 'a dive left the page at ' + scrollY;
        const line = lineOf(child);
        if (line) return 'dived in, ' + line;
        const back = $('#lm-trail button.lm-back');
        if (!shown(bar) || !back) return 'dived in, the bar shows no Back';
        const bad = is('Back', back.textContent, 'Back') || is("Back's name", back.getAttribute('aria-label'), 'Back to ' + root.name) || big(back) || fits('dived in');
        if (bad) return bad;
        if (document.activeElement !== back) return 'a dive leaves the focus on ' + (document.activeElement && document.activeElement.outerHTML.slice(0, 60));
        for (const page of ['state', 'setup']) {
          $('nav.lm-menu a[data-page="' + page + '"]').click();
          await tick();
          if (!shown(bar) || at() !== dive.name) return 'on ' + page + ', dived in, the bar is gone: ' + location.hash;
          const head = $('#lm-page-' + page + ' .lm-phead');
          if (!head || !head.textContent.includes(child.name)) return 'the ' + page + " page's head does not name " + child.name;
          const wide = fits('on ' + page + ' dived in');
          if (wide) return wide;
        }
        $('nav.lm-menu a[data-page="map"]').click();
        await tick();
        const deeper = child.steps.find((s) => s.runs && d.files[s.runs.file]);
        if (deeper) {
          chipOf(deeper.name).click();
          await tick();
          if (at() !== dive.name + '/' + deeper.name) return 'Dive in, one level down, writes ' + location.hash;
          const up = is("Back's name two levels down", $('#lm-trail button.lm-back').getAttribute('aria-label'), 'Back to ' + base(dive.runs.path));
          if (up) return up;
          $('#lm-trail button.lm-back').click();
          await tick();
          if (at() !== dive.name) return 'Back from two levels down writes ' + location.hash;
          if (document.activeElement !== $('#lm-trail button.lm-back')) return 'Back, one level down, leaves the focus off Back';
        }
        $('#lm-trail button.lm-back').click();
        await tick();
        if (at() || shown(bar)) return 'Back writes ' + location.hash + (shown(bar) ? ', and the bar still shows' : '');
        const again = lineOf(root);
        if (again) return 'after Back, ' + again;
        if (document.activeElement !== chipOf(dive.name)) return 'Back leaves the focus off the chip dived from';
        chipOf(dive.name).click();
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
      const path = [];
      const files = [root];
      for (let f = root; f && path.length < 3; ) {
        const s = f.steps.find((x) => x.runs && d.files[x.runs.file]);
        if (!s) break;
        chipOf(s.name).click();
        await tick();
        path.push(s);
        f = d.files[s.runs.file];
        files.push(f);
      }
      if (!path.length) return '';
      try {
        const nav = $('#lm-trail nav.trail');
        if (!nav || nav.getAttribute('aria-label') !== 'The looprails you dived through') return 'dived in, there is no trail';
        const crumbs = [...nav.children];
        if (crumbs.length !== path.length + 1) return 'the trail has ' + crumbs.length + ' crumbs, ' + path.length + ' levels down';
        const first = crumbs[0];
        const top = is('the first crumb', first.tagName + ' ' + first.textContent + ' ' + first.dataset.at, 'A ' + root.name + ' ');
        if (top) return top;
        if (first.scrollWidth > first.clientWidth + 1) return "the root's name is clipped";
        for (const [i, s] of path.entries()) {
          const last = i === path.length - 1;
          const link = crumbs[i + 1].querySelector(last ? ':scope > b[aria-current="location"]' : ':scope > a[data-at]');
          if (!link) return 'crumb ' + (i + 1) + ' is no ' + (last ? 'bold current crumb' : 'link');
          const bad =
            is('the separator', crumbs[i + 1].querySelector(':scope > .sep[aria-hidden="true"]')?.textContent, '›') ||
            is('the step of crumb ' + (i + 1), link.querySelector('.tr-s')?.textContent, s.name) ||
            is('the file of crumb ' + (i + 1), link.querySelector('.tr-f')?.textContent, base(s.runs.path)) ||
            (last ? '' : is('where crumb ' + (i + 1) + ' goes', link.dataset.at, path.slice(0, i + 1).map((x) => x.name).join('/'))) ||
            big(link);
          if (bad) return bad;
        }
        if (nav.querySelectorAll('[aria-current="location"]').length !== 1) return 'the trail marks more than one crumb current';
        if (css(nav, 'flex-wrap') !== 'wrap' || nav.scrollWidth > nav.clientWidth + 1) return 'the trail scrolls sideways';
        const wide = big(first) || fits(path.length + ' levels down');
        if (wide) return wide;
        if (path.length > 1) {
          crumbs[1].querySelector('a').click();
          await tick();
          if (at() !== path[0].name || lineOf(files[1])) return 'the second crumb writes ' + location.hash;
        }
        $('#lm-trail nav.trail a.crumb').click();
        await tick();
        if (at() || lineOf(root)) return 'the first crumb writes ' + location.hash;
        return '';
      } finally {
        await home();
      }
    },
    T3: async () => {
      await home();
      const head = $('#lm-mhead');
      if (shown(head)) return 'the root shows the head of a child';
      if (!dive) return '';
      location.hash = '#map&at=' + encodeURIComponent(dive.name);
      await tick();
      try {
        const child = d.files[dive.runs.file];
        if (!shown(head)) return 'dived in, the Line map has no head';
        const fe = dive.for_each;
        const often = fe ? 'once for each item of ' + fe.text + (fe.max_items !== undefined ? ' (at most ' + fe.max_items + ')' : '') + ', all at once' : 'once';
        const inputs = (child.inputs || []).filter((i) => i.group === 'static').length;
        const bad =
          is('the head', head.querySelector('.lm-child-t')?.textContent, dive.name + ' runs ' + child.name + ' ' + often) ||
          is("the head's path", head.querySelector('.lm-child-p')?.textContent, child.path + ' · ' + many(child.steps.length, 'step', 'steps') + ' · ' + many(inputs, 'input', 'inputs'));
        if (bad) return bad;
        if (!head.querySelector('.lm-child-t > svg')) return 'the head has no looprail shape';
        if (!head.querySelector('.lm-child-p code .hl')) return "the head's path does not go through syntax.ts";
        return fits('with the head of a child');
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
        const strip = $('#lm-strip');
        const t = strip.textContent.replace(/\s+/g, ' ');
        if (!strip.classList.contains('lm-marked') || !t.includes('Marked') || !t.includes('the steps that set, append or read state.' + k.name)) return 'the strip reads ' + JSON.stringify(t);
        if (strip.getAttribute('aria-live') !== 'polite') return 'the strip is not aria-live';
        const x = strip.querySelector('[data-role="clear"]');
        const bad = is('the strip\'s ✕', x && x.getAttribute('aria-label'), 'Clear the marks') || big(x) || marked(k);
        if (bad) return bad;
        if (css(strip, 'border-top-color') !== accent()) return 'the strip is not ringed in --accent';
        stops()[0].focus();
        stops()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await tick();
        if (touch() || map().classList.contains('has-state')) return 'Escape leaves the marks: ' + location.hash;
        location.hash = '#map&touch=' + encodeURIComponent(k.name);
        await tick();
        $('#lm-strip [data-role="clear"]').click();
        await tick();
        if (touch() || $$('#lm-page-map .st.stop.dim').length) return '✕ leaves the marks: ' + location.hash;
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
        const head = $('#lm-page-state .lm-phead');
        if (!root) return head ? 'a folder with no looprail has a State head' : '';
        const want = (root.state || []).length ? 'The [state.*] keys ' + root.name + ' keeps across its steps, and the steps that touch each.' : root.name + ' keeps no state.';
        return (
          is('the heading', head && head.querySelector('h2').textContent, 'State') ||
          is('the sentence', head.querySelector('p').textContent, want) ||
          is('the keys', skeys().map((li) => li.dataset.state).join(), (root.state || []).map((k) => k.name).join()) ||
          is('the title', document.title, root.name + ': State - looprail') ||
          fits('on State')
        );
      }),
    SP2: () =>
      onPage('state', () => {
        for (const [i, k] of (root ? root.state || [] : []).entries()) {
          const li = skeys()[i];
          const bad = is('the name', li.querySelector('.inhead .inname').textContent, 'state.' + k.name);
          if (bad) return bad;
          if (k.schema && typeof k.schema === 'object' && k.schema.type) {
            const w = li.querySelector('.inhead .type .hl .t-type');
            if (!w) return k.name + ' shows no type word';
            if (css(w, 'color') !== probe('var(--syn-type)')) return 'the type word of ' + k.name + ' is ' + css(w, 'color');
          }
          const tok = tokensRight(li.querySelector('.inhead'));
          if (tok) return tok;
        }
        return '';
      }),
    SP4: () =>
      onPage('state', () => {
        for (const [i, k] of (root ? root.state || [] : []).entries()) {
          const p = skeys()[i].querySelector(':scope > .idesc');
          const bad = k.description ? is('the description of ' + k.name, p && p.textContent, k.description) : p ? k.name + ' shows a description' : '';
          if (bad) return bad;
        }
        return '';
      }),
    SP6: () =>
      onPage('state', () => {
        for (const [i, k] of (root ? root.state || [] : []).entries()) {
          const dd = skeys()[i].querySelector('[data-row="read"] dd');
          const want = [...k.read_by, ...k.file_read_by];
          if (!want.length) {
            if (dd.textContent.trim() !== 'no step') return k.name + ' read by ' + dd.textContent;
            continue;
          }
          const bad = is('the readers of ' + k.name, [...dd.querySelectorAll('a.sl')].map((a) => a.dataset.key).join(), want.join());
          if (bad) return bad;
          if (k.read_by.length && !dd.textContent.includes('in a template')) return k.name + ' does not say "in a template"';
          if (k.file_read_by.length && !dd.textContent.includes('read the whole state file')) return k.name + ' does not say "read the whole state file"';
        }
        return '';
      }),
    SP8: () =>
      onPage('state', () => {
        for (const [i, k] of (root ? root.state || [] : []).entries()) {
          const det = skeys()[i].querySelector(':scope > details.sch');
          if (!det || det.open) return k.name + ' has no folded ' + label();
          const bad = is('the fold', det.querySelector('summary').textContent, label()) || big(det.querySelector('summary'));
          if (bad) return bad;
          det.open = true;
          try {
            const figs = [...det.querySelectorAll('figure.srcf')];
            if (!k.source_span) {
              if (figs.length) return k.name + ' with no lines shows lines';
              continue;
            }
            const code = figs[0] && figs[0].querySelector('pre.code');
            const b = is('the lines of ' + k.name, code && code.textContent, sourceLines(k.source_span).join('\n')) || tokensRight(det) || fits('with ' + k.name + "'s lines open");
            if (b) return b;
          } finally {
            det.open = false;
          }
        }
        return '';
      }),
    SP7: async () => {
      const ks = root ? root.state || [] : [];
      const bad = await onPage('state', () => {
        for (const [i, k] of ks.entries()) {
          const dd = skeys()[i].querySelector('[data-row="output"] dd');
          if (!k.outputs.length) {
            if (dd) return k.name + ' shows an output';
            continue;
          }
          const links = [...dd.querySelectorAll('a.sl')];
          const b = is('the outputs of ' + k.name, links.map((a) => a.textContent).join(), k.outputs.map((o) => 'outputs.' + o).join());
          if (b) return b;
          if (links.some((a) => a.dataset.key !== 'outputs')) return 'an output of ' + k.name + ' does not go to the outputs terminus';
        }
        return '';
      });
      return bad;
    },
    SP5: async () => {
      const ks = root ? root.state || [] : [];
      const bad = await onPage('state', () => {
        for (const [i, k] of ks.entries()) {
          const dd = skeys()[i].querySelector('[data-row="written"] dd');
          const want = [...k.set_by, ...k.appended_by];
          if (!want.length) {
            if (dd.textContent.trim() !== 'no step') return k.name + ' written by ' + dd.textContent;
            continue;
          }
          const got = [...dd.querySelectorAll('a.sl')].map((a) => a.dataset.key);
          const b = tallLinks(skeys()[i]) || is('the writers of ' + k.name, got.join(), want.join()) || is('how they write', [...dd.querySelectorAll('.note')].map((n) => n.textContent).join(), [...k.set_by.map(() => 'set'), ...k.appended_by.map(() => 'append')].join());
          if (b) return b;
        }
        return '';
      });
      if (bad) return bad;
      const k = ks.find((x) => x.set_by.length || x.appended_by.length);
      return k ? follows('#state', () => skeys().find((li) => li.dataset.state === k.name).querySelector('[data-row="written"] a.sl')) : '';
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
        skeys().find((li) => li.dataset.state === k.name).querySelector('button[data-touch]').click();
        await tick();
        if (!location.hash.startsWith('#map') || touch() !== k.name) return '"Steps on the map" writes ' + location.hash;
        if (!shown($('#lm-page-map')) || shown($('#lm-page-state'))) return '"Steps on the map" does not show the Line map';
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
        const on = $$('#lm-page-state li.skey.on');
        if (on.length !== 1 || on[0].dataset.state !== k.name) return 'the key ringed is ' + on.map((li) => li.dataset.state).join();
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
        const pg = $('#lm-page-setup .lm-pg');
        const choose = $$('#lm-page-setup .chooser a.fl');
        if (d.folder) {
          const keys = d.folder.entries.filter((e) => e.key && d.files[e.key]).map((e) => e.key);
          const bad = is('the chooser', choose.map((a) => a.dataset.file).join(), keys.join());
          if (bad) return bad;
          for (const a of choose) if (a.getBoundingClientRect().height < 40) return 'a chooser link is ' + Math.round(a.getBoundingClientRect().height) + ' px high';
          if (choose.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.dataset.file).join() !== firstKey) return 'the chooser does not mark the looprail shown';
        } else if (choose.length) return 'a page of one file has a chooser';
        if (!root) return '';
        const head = pg.querySelector('.lm-phead');
        return (
          is('the heading', head.querySelector('h2').textContent, 'Setup') ||
          is('the sentence', head.querySelector('p').textContent, 'What ' + root.name + ', ' + base(root.path) + ', sets up around its steps.') ||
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
        const lis = [...g.querySelectorAll('.list > li')];
        return is('the temp folders', lis.map((li) => li.querySelector('.inname').textContent).join(), want.join()) || (lis.every((li) => li.querySelector('.type').textContent === 'environment variable of every step') ? '' : 'a temp folder does not say it is a variable of every step');
      }),
    U3: () =>
      onPage('setup', () => {
        const g = group('config');
        const want = root ? root.config || [] : [];
        if (!want.length) return g ? 'a Config block shows' : '';
        const bad = is('the config keys', [...g.querySelectorAll('dl > div > dt')].map((x) => x.textContent).join(), want.map((c) => c.key).join());
        if (bad) return bad;
        return [...g.querySelectorAll('dl > div > dd')].every((x) => x.querySelector('.hl')) ? tokensRight(g) : 'a config value is not coloured';
      }),
    U4: () =>
      onPage('setup', () => {
        const g = group('inputs');
        const want = root ? root.inputs || [] : [];
        if (!want.length) return g ? 'an Inputs block shows' : '';
        const lis = [...g.querySelectorAll('.list > li')];
        const bad = is('the inputs', lis.map((li) => li.querySelector('.inname').textContent).join(), want.map((i) => i.name).join());
        if (bad) return bad;
        for (const [i, x] of want.entries()) {
          const li = lis[i];
          if (x.group === 'derived' && x.value !== undefined && !li.querySelector('.inhead').textContent.includes('derived from ' + x.value)) return x.name + ' does not say what it is derived from';
          if (x.group !== 'derived' && x.schema && x.schema.type && !li.querySelector('.inhead .type .hl .t-type')) return x.name + ' shows no type word';
          const used = li.querySelector('.used');
          const b = x.read_by.length ? is('the readers of ' + x.name, [...used.querySelectorAll('a.sl')].map((a) => a.dataset.key).join(), x.read_by.join()) : is('the readers of ' + x.name, used.textContent, "Read by no step's template.");
          if (b) return b;
        }
        return tokensRight(g);
      }),
    U6: () =>
      onPage('setup', () => {
        const g = group('limits');
        const want = root ? root.limits || [] : [];
        if (!want.length) return g ? 'a Limits block shows' : '';
        const rows = [...g.querySelectorAll('tbody tr')];
        const bad = is('the limits', rows.map((tr) => tr.querySelector('td code').textContent).join(), want.map((l) => l.key).join());
        if (bad) return bad;
        for (const [i, l] of want.entries()) {
          const tr = rows[i];
          const slots = [...tr.querySelectorAll('.slots i')];
          if (l.max_parallel > 0) {
            const b = is('the slots of ' + l.key, slots.length, Math.min(16, l.max_parallel)) || is('the number of ' + l.key, tr.querySelector('.lnum') && tr.querySelector('.lnum').textContent, String(l.max_parallel));
            if (b) return b;
            const on = slots.filter((s) => s.classList.contains('on'));
            const c = is('the filled slots of ' + l.key, on.length, filledOf(l));
            if (c) return c;
            const kind = (byName.get(l.steps[0]) || {}).kind;
            const paint = kind ? probe('var(--f-' + kind + ', var(--edge))', 'background-color') : probe('var(--edge)', 'background-color');
            if (on.length && css(on[0], 'background-color') !== paint) return 'a slot of ' + l.key + ' is ' + css(on[0], 'background-color') + ', not the fill of ' + (kind || '--edge');
          } else if (slots.length) return l.key + ', which nothing caps, draws slots';
          const d3 = is('the steps of ' + l.key, [...tr.querySelectorAll('td:last-child a.sl')].map((a) => a.dataset.key).join(), l.steps.join());
          if (d3) return d3;
        }
        return css(g, 'grid-column-end') === '-1' ? fits('on Setup') : 'the Limits block is not wide';
      }),
    U7: () =>
      onPage('setup', () => {
        const g = group('agents');
        const want = root ? root.agents || [] : [];
        if (!want.length) return g ? 'a Named agents block shows' : '';
        const lis = [...g.querySelectorAll(':scope > .list > li')];
        const bad = is('the agents', lis.map((li) => li.querySelector('.inname').textContent).join(), want.map((a) => a.name).join());
        if (bad) return bad;
        for (const [i, a] of want.entries()) {
          const li = lis[i];
          if (!li.querySelector('.inhead').textContent.includes('lifetime ' + a.lifetime)) return a.name + ' does not say its lifetime';
          const llm = [...li.querySelectorAll('ol.llm > li')];
          if (llm.length !== a.llm.length) return a.name + ' shows ' + llm.length + ' llm rows, want ' + a.llm.length;
          for (const [j, l] of a.llm.entries()) {
            const b = is('the keys of llm ' + j + ' of ' + a.name, [...llm[j].querySelectorAll('dt')].map((x) => x.textContent).join(), Object.keys(l).join());
            if (b) return b;
          }
          const used = li.querySelector('.used');
          if (a.operator !== used.textContent.includes("The run's operator")) return a.name + (a.operator ? ' is not marked as the operator' : ' is marked as the operator');
          const c = a.steps.length ? is('the users of ' + a.name, [...used.querySelectorAll('a.sl')].map((x) => x.dataset.key).join(), a.steps.join()) : used.textContent.includes('Used by no step.') ? '' : a.name + ': ' + used.textContent;
          if (c) return c;
        }
        return tokensRight(g);
      }),
    U8: () =>
      onPage('setup', () => {
        const g = group('operator');
        const op = root && root.operator;
        if (!op) return g ? 'an Operator block shows' : '';
        if (!g) return 'no Operator block';
        if (op.agent && g.querySelector('.inhead .inname').textContent !== 'agent = ' + JSON.stringify(op.agent)) return 'the operator reads ' + g.querySelector('.inhead').textContent;
        if (op.source_span) {
          const code = g.querySelector('figure.srcf pre.code');
          const bad = is("the operator's lines", code && code.textContent, sourceLines(op.source_span).join('\n'));
          if (bad) return bad;
        }
        if (op.brief && op.brief.text && g.querySelector('pre.brieftext').textContent !== op.brief.text) return "the operator's brief is not as written";
        return tokensRight(g);
      }),
    U9: () =>
      onPage('setup', () => {
        const g = group('outputs');
        const want = root ? root.outputs || [] : [];
        if (!want.length) return g ? 'an Outputs block shows' : '';
        const lis = [...g.querySelectorAll('.list > li')];
        const bad = is('the outputs', lis.map((li) => li.querySelector('.inname').textContent).join(), want.map((o) => o.name).join());
        if (bad) return bad;
        for (const [i, o] of want.entries()) if (lis[i].querySelector('.type code.hl').textContent !== o.from) return o.name + ' is not from ' + o.from;
        return tokensRight(g);
      }),
    U10: () =>
      onPage('setup', () => {
        for (const t of root ? otherTables(root) : []) {
          const g = group(t.name);
          if (!g) return 'no block for [' + t.name + ']';
          const code = g.querySelector('figure.srcf pre.code');
          const lines = sourceLines(t.source_span).join('\n');
          const bad = is('the title of [' + t.name + ']', g.querySelector('h3').textContent, '[' + t.name + ']') || is('the lines of [' + t.name + ']', code && code.textContent, lines);
          if (bad) return bad;
          const hid = [...code.querySelectorAll('.t-hid')];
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
          if (e.value.includes(d.hidden)) {
            const want = d.hidden + (e.takes && e.takes.length ? ' · takes ' + e.takes.join(', ') : '');
            if (!hidSpan(v.firstElementChild)) return e.name + "'s value is no placeholder";
            return is(e.name + "'s value", v.textContent, want);
          }
          if (!v.querySelector('code .hl')) return e.name + "'s template is not coloured";
          return is(e.name + "'s value", v.textContent, e.value) || tokensRight(v);
        }),
      ),
    U14: () => onPage('setup', () => envGroup('environment', (li, e) => (li.querySelector('[data-row="value"]') ? e.name + ' shows a value' : is(e.name + "'s note", li.querySelector('.inhead .type').textContent, 'set outside the file')))),
    U15: () =>
      onPage('setup', () =>
        envGroup('provided', (li, e) => {
          if (li.querySelector('[data-row="value"]')) return e.name + ' shows a value';
          const scanned = e.at.some((a) => a.step);
          const t = li.querySelector('.inhead .type').textContent;
          if (!t.startsWith('looprail sets it when the run starts')) return e.name + "'s note reads " + t;
          if (scanned !== li.classList.contains('found') || scanned !== t.includes("found in the command's text")) return e.name + (scanned ? ' is not marked as found in a command' : ' is marked as found in a command');
          if (e.at.some((a) => a.table === 'config.tmpdirs') && !li.querySelector('a.bl[data-block="config.tmpdirs"]')) return e.name + ' does not link to the Temp folders';
          return '';
        }),
      ),
    U16: () =>
      onPage('setup', () => {
        const g = $('#lm-page-setup .eg[data-group="command"]');
        if (g && g.querySelector('h4').textContent !== 'Read in a command (a reading of the text, not a declaration)') return 'the heading reads ' + g.querySelector('h4').textContent;
        return envGroup('command', (li, e) => {
          if (li.querySelector('[data-row="value"]')) return e.name + ' shows a value';
          if (!li.classList.contains('found') || css(li, 'border-top-style') !== 'dashed') return e.name + ' has no dashed outline';
          return is(e.name + "'s note", li.querySelector('.inhead .type').textContent, "found in the command's text");
        });
      }),
    U5: async () => {
      const want = root ? lives(root) : [];
      const bad = await onPage('setup', () => {
        const g = groups().find((x) => x.querySelector('h3').textContent === 'Values that travel');
        if (!want.length) return g ? 'a "Values that travel" block shows' : '';
        if (!g) return 'no "Values that travel" block';
        const lis = [...g.querySelectorAll('ol.life > li')];
        const b = is('the values that travel', lis.map((li) => li.querySelector('b code').textContent).join(), want.map((l) => 'steps.' + l.step + '.outputs.' + l.output).join());
        if (b) return b;
        for (const [i, l] of want.entries()) {
          const got = [...lis[i].querySelectorAll('a.sl')].map((a) => a.dataset.key);
          const c = is('the steps of ' + l.output, got.join(), [l.step, ...l.readers].join());
          if (c) return c;
          if (!lis[i].textContent.includes(l.step + ' makes it')) return l.output + ' does not say who makes it';
        }
        return '';
      });
      return bad;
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
      return e ? follows('#setup', () => $$('#lm-page-setup li.env').find((li) => li.dataset.name === e.name && li.dataset.group === e.group).querySelector('[data-row="where"] a.sl')) : '';
    },
    U11: async () => {
      if (!root) return '';
      const bad = await onPage('setup', () => {
        const g = group('env');
        if (!g) return 'no "Environment and secrets" block';
        const rows = root.env || [];
        const want = rows.length
          ? 'The variables and request secrets ' + base(root.path) + ' sets, sends and reads. Values are hidden; a value that is only {{ … }} is shown, because it names where the value comes from. Anything written elsewhere in the file is shown as written.'
          : root.name + ' sets no environment variable, sends no request header and reads none from the environment.';
        const b =
          is('the heading', g.querySelector('h3').textContent, 'Environment and secrets') ||
          is('the sentence', g.querySelector(':scope > p.from').textContent, want) ||
          is('the groups', [...g.querySelectorAll('.eg')].map((x) => x.dataset.group + ':' + x.querySelector('h4').textContent).join(), envOrder.filter(([k]) => rows.some((e) => e.group === k)).map(([k, h]) => k + ':' + h).join()) ||
          (rows.length || !('env' in root) ? '' : 'env is in the document with no row') ||
          (css(g, 'grid-column-end') === '-1' ? '' : 'the block is not wide') ||
          fits('on Setup');
        if (b) return b;
        const titles = groupTitles();
        const at = titles.indexOf('Environment and secrets');
        if (titles.slice(0, at).some((x) => !x.startsWith('Temp folders') && !x.startsWith('Config'))) return 'the block comes after ' + titles.slice(0, at).join(', ');
        for (const li of g.querySelectorAll('li.env')) {
          const e = rows.filter((x) => x.group === li.dataset.group)[[...g.querySelectorAll('li.env[data-group="' + li.dataset.group + '"]')].indexOf(li)];
          if (!e || e.name !== li.dataset.name) return 'the row ' + li.dataset.name + ' is not in env';
          const where = li.querySelector('[data-row="where"] dd');
          if (where.querySelectorAll('a, code').length < e.at.length) return li.dataset.name + ' names ' + where.textContent + ' for ' + e.at.length + ' places';
          const used = li.querySelector('[data-row="used by"] dd');
          const c = is('the users of ' + e.name, used ? [...used.querySelectorAll('a.sl')].map((a) => a.dataset.key).join() : '', e.used_by.filter((n) => byName.has(n)).join()) || tallLinks(li);
          if (c) return c;
        }
        return '';
      });
      if (bad) return bad;
      // A table link stays on Setup, at its block, with the focus on the
      // block's heading, and the address keeps it.
      const tlink = await onPage('setup', () => {
        const a = $('#lm-page-setup .env a.bl[data-block]');
        return a ? a.dataset.block + '|' + (a.dataset.to || '') : '';
      });
      if (!tlink) return '';
      const [name, to] = tlink.split('|');
      try {
        $$('#lm-page-setup .env a.bl[data-block]').find((a) => a.dataset.block === name).click();
        await tick();
        if (!location.hash.startsWith('#setup') || block() !== name) return 'a table link writes ' + location.hash;
        if (to && at() !== to) return 'a table link of another looprail writes ' + location.hash;
        const g = group(name);
        if (!g || document.activeElement !== g.querySelector('h3')) return 'a table link leaves the focus on ' + (document.activeElement && document.activeElement.outerHTML.slice(0, 60));
        const r = g.getBoundingClientRect();
        if (r.top < -1 || r.top > innerHeight) return 'a table link leaves its block at ' + Math.round(r.top);
        const there = location.hash;
        location.hash = '#map';
        await tick();
        location.hash = there;
        await tick();
        const g2 = group(name);
        if (!g2 || block() !== name || g2.getBoundingClientRect().top > innerHeight) return 'the address ' + there + ' does not come back to its block';
        return '';
      } finally {
        await home();
      }
    },
    U17: async () => {
      if (!root) return '';
      const want = (root.env_below || []).filter((b) => b.names > 0 && byName.has(b.step) && byName.get(b.step).runs);
      const bad = await onPage('setup', () => {
        const got = $$('#lm-page-setup [data-block="env"] a.dive[data-below]');
        const b = is('the nested lines', got.map((a) => a.textContent).join(' | '), want.map((b) => b.step + ' runs ' + base(byName.get(b.step).runs.path) + ': ' + many(b.names, 'name', 'names')).join(' | '));
        if (b) return b;
        for (const a of got) if (a.getBoundingClientRect().height < 40) return 'a nested line is ' + Math.round(a.getBoundingClientRect().height) + ' px high';
        return '';
      });
      if (bad || !want.length) return bad;
      const b = want[0];
      const child = d.files[byName.get(b.step).runs.file];
      try {
        await onPage('setup', () => '');
        $$('#lm-page-setup [data-block="env"] a.dive[data-below]').find((a) => a.dataset.below === b.step).click();
        await tick();
        if (!location.hash.startsWith('#setup') || at() !== b.step || block() !== 'env') return 'a nested line writes ' + location.hash;
        const rows = $$('#lm-page-setup [data-block="env"] li.env').map((li) => li.dataset.group + ':' + li.dataset.name);
        const c = is("the child's rows", rows.join(), envOrder.flatMap(([k]) => (child.env || []).filter((e) => e.group === k).map((e) => k + ':' + e.name)).join()) || is('the rows the line counts', rows.length, b.names);
        if (c) return c;
        if (!$('#lm-page-setup .lm-phead').textContent.includes(child.name)) return "dived in, Setup does not show the child's";
        return fits('on Setup dived in');
      } finally {
        await home();
      }
    },
  };

  perStop = {
    B4: (id) => {
        const strip = $('#lm-strip');
        const ids = order();
        const i = ids.indexOf(id);
        if (!strip.classList.contains('lm-now') || strip.querySelector('.gl')) return 'the strip still shows the glance';
        if (strip.getAttribute('aria-live') !== 'polite') return 'the strip is not aria-live="polite"';
        const words = is('the cap', strip.querySelector('.pk-n .cap')?.textContent, 'Spotlight') || is('the name', strip.querySelector('.pk-n .nm')?.textContent, id) || is('where it sits', strip.querySelector('.pk-w')?.textContent, where(id));
        if (words) return words;
        if (!strip.querySelector('.pk-i svg')) return 'the strip has no shape of the stop';
        const [prev, next, clear] = ['prev', 'next', 'clear'].map((r) => strip.querySelector('.pk-b button[data-role="' + r + '"]'));
        if (!prev || !next || !clear) return 'the strip lacks one of ← → ✕';
        if (prev.textContent !== '←' || next.textContent !== '→' || clear.textContent !== '✕') return 'the strip buttons read ' + [prev, next, clear].map((b) => b.textContent).join(' ');
        if (prev.disabled !== (i === 0) || next.disabled !== (i === ids.length - 1)) return '← is ' + (prev.disabled ? '' : 'not ') + 'disabled and → ' + (next.disabled ? '' : 'not ') + 'disabled';
        if (!prev.disabled && prev.dataset.key !== ids[i - 1]) return '← goes to ' + prev.dataset.key;
        if (!next.disabled && next.dataset.key !== ids[i + 1]) return '→ goes to ' + next.dataset.key;
        return [prev, next, clear].map(big).find(Boolean) || '';
      },
    P1: (id, b, card) => {
        if (card.getAttribute('role') !== 'group' || card.getAttribute('aria-label') !== id + ', in the spotlight') return 'the card is ' + card.getAttribute('role') + ' labelled ' + card.getAttribute('aria-label');
        if (css(card, 'border-top-color') !== accent()) return 'the card has no --accent border';
        if (document.documentElement.scrollWidth > innerWidth) return 'the page is ' + document.documentElement.scrollWidth + ' px wide';
        if (narrowMap()) return card.previousElementSibling === b ? '' : 'the card is not the next sibling of its row';
        const top = card.getBoundingClientRect().top;
        for (const st of stops()) for (const el of st.querySelectorAll('.si, .nm, .kd')) if (el.getBoundingClientRect().bottom > top + 0.5) return 'the card covers ' + st.dataset.step;
        return '';
      },
    P2: (id, b, card) => {
        const head = card.querySelector('.sp-h');
        const lead = $$('#lm-page-map .lm-map path.spl');
        if (narrowMap()) return head || lead.length ? 'the narrow card has a head row or a lead' : '';
        if (!head || !head.querySelector('svg') || head.querySelector('.nm')?.textContent !== id || !head.querySelector('.pill')) return 'the card has no head row of shape, name and kind';
        if (lead.length !== 1) return 'there are ' + lead.length + ' leads';
        const [from, to] = pointsOf(lead[0], 1);
        const disc = discOf(id);
        if (from.x < disc.left || from.x > disc.right) return 'the lead starts at x ' + Math.round(from.x) + ', off the stop';
        return Math.abs(to.y - card.getBoundingClientRect().top) > 14 ? 'the lead ends ' + Math.round(card.getBoundingClientRect().top - to.y) + ' px from the card' : '';
      },
    P3: (id, b, card) => {
        const x = card.querySelector('button.sp-x[data-clear]');
        if (!x) return 'the card has no ✕';
        if (x.textContent !== '✕' || x.getAttribute('aria-label') !== 'End the spotlight') return 'the card ✕ reads ' + x.textContent + ' ' + x.getAttribute('aria-label');
        return big(x);
      },
    P4: (id, b, card) => is('the description', card.querySelector('.sp-d')?.textContent, describe(id)),
    P5: (id, b, card) => {
        const rows = cardRows(card);
        const s = byName.get(id);
        const named = rows.filter((r) => ['needs', 'unlocks', 'at once with'].includes(r[0]));
        if (!s) return named.length ? 'a terminus lists ' + named.map((r) => r[0]).join(', ') : '';
        const want = [['needs', s.needs], ['unlocks', dependents(id)], ['at once with', peers(id)]].filter((r) => r[0] !== 'at once with' || r[1].length);
        const got = is('the rows', named.map((r) => r[0]).join(), want.map((r) => r[0]).join());
        if (got) return got;
        for (const [i, [name, list]] of want.entries()) {
          const bad = is('the ' + name, linksOf(named[i][1]).join(), list.join());
          if (bad) return bad;
        }
        return rows.slice(0, named.length).map((r) => r[0]).join() === named.map((r) => r[0]).join() ? '' : 'the rows of needs come after the remarks';
      },
    P6: (id, b, card) => {
        const s = byName.get(id);
        const rows = cardRows(card).slice(s ? 2 + (peers(id).length ? 1 : 0) : 0);
        const bad = is('the remarks', rows.map((r) => r[0]).join(), s ? remarkKeys(s).join() : '');
        if (bad) return bad;
        for (const [k, dd] of rows) {
          const t = String(remarkText(s, k));
          if (t.includes(d.hidden) && !dd.querySelector('.t-hid')) return k + ' shows no placeholder for its masked value';
          if (!t.includes(d.hidden) && dd.querySelector('.t-hid')) return k + ' shows a placeholder for a value that is not masked';
          if (k === 'on_fail') {
            const m = s.on_fail.max_loops ? ' · max_loops ' + s.on_fail.max_loops : '';
            if (dd.textContent !== s.on_fail.step + m) return 'on_fail reads ' + dd.textContent;
          } else if (k === 'agent') {
            if (dd.textContent !== s.agent) return 'agent reads ' + dd.textContent;
          } else if (!t.includes(d.hidden) && !t.includes(dd.textContent.replace(/^"|"$/g, ''))) return k + ' reads ' + JSON.stringify(dd.textContent) + ', not as written: ' + JSON.stringify(t);
          if (!t.includes(d.hidden) && k !== 'on_fail' && k !== 'agent' && !dd.querySelector('code .hl')) return k + ' does not go through syntax.ts';
        }
        return '';
      },
    P7: (id, b, card) => {
        const s = byName.get(id);
        const got = [...card.querySelectorAll('.chips button.sc[data-state]')].map((c) => (c.querySelector('i') ? c.querySelector('i').textContent : c.querySelector('svg') ? 'eye' : '?') + c.dataset.state);
        const want = s ? chipsOf(s) : [];
        const wrong = is('the state chips', got.join(' '), want.join(' '));
        if (wrong) return wrong;
        const whole = card.querySelectorAll('.chips span.sc.imp').length;
        if (whole !== (s && s.reads_state_file ? 1 : 0)) return 'the card has ' + whole + ' whole-state-file chips';
        return '';
      },
    P8: (id, b, card) => {
        const btns = [...card.querySelectorAll('.sp-b button[data-card]')];
        if (btns.map((x) => x.textContent).join() !== 'Full card,TOML') return 'the card buttons read ' + btns.map((x) => x.textContent).join();
        if (btns.some((x) => x.dataset.card !== id) || btns[0].dataset.view !== undefined || btns[1].dataset.view !== 'toml') return 'the card buttons open ' + btns.map((x) => x.dataset.card + ' ' + x.dataset.view).join();
        return btns.map(big).find(Boolean) || '';
      },
  };

  cardChecks = {
    K1: () => {
      const el = insp();
      if (!el || el.hidden) return 'the full card does not show';
      if (el.querySelectorAll('article.card').length !== 1) return 'the full card holds ' + el.querySelectorAll('article.card').length + ' cards';
      if (document.documentElement.scrollWidth > innerWidth) return 'the page is ' + document.documentElement.scrollWidth + ' px wide';
      const close = el.querySelector('button.sheet-x[data-close]');
      if (!close || close.getAttribute('aria-label') !== 'Close') return 'the card has no Close named Close';
      const scrim = $('#lm-scrim');
      if (matchMedia('(max-width: 899px)').matches) {
        if (css(el, 'position') !== 'fixed' || !el.classList.contains('sheet')) return 'under 900 px the card is no sheet';
        if (el.getBoundingClientRect().height > innerHeight * 0.78 + 1) return 'the sheet is ' + Math.round(el.getBoundingClientRect().height) + ' px high';
        if (scrim.hidden || !shown(scrim) || css(scrim, 'position') !== 'fixed') return 'the sheet has no scrim';
        if (!shown(close) || css(close, 'position') !== 'sticky' || !close.textContent.includes('Close')) return 'the sheet has no sticky Close';
        if (css(el, 'transition-duration').split(',').some((t) => parseFloat(t) > 0)) return 'the sheet has a transition';
        return big(close);
      }
      if (css(el, 'position') === 'fixed' || !scrim.hidden || shown(close)) return 'at 900 px and wider the card is no panel';
      return el.getBoundingClientRect().top >= $('#lm-mhost').getBoundingClientRect().bottom ? '' : 'the panel is not under the map';
    },
    K2: (id) => {
      const cr = [...insp().querySelectorAll('nav.crumbs .cr')];
      const want = [root.name, id];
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
      if (!!fe !== !!(s && s.for_each)) return 'the for_each pill is ' + (fe ? '' : 'not ') + 'there';
      if (fe && !fe.querySelector('use[href="#icon-foreach"]')) return 'the for_each pill has no #icon-foreach';
      const btns = [...head.querySelectorAll('.vseg button[data-view]')];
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
      const step = is('the step row', ddOf(sec, 'step').textContent, s.number + ' of ' + steps.length + ', stage ' + stageOf(id) + ' of ' + stages());
      if (step) return step;
      const needs = [...ddOf(sec, 'needs').querySelectorAll('a.sl')].map((a) => a.dataset.key).join();
      if (needs !== s.needs.filter((n) => byName.has(n)).join()) return 'needs links ' + needs;
      if (s.for_each && !s.runs && s.kind !== 'looprail') {
        const lim = limitOf(s);
        const fan = ddOf(sec, 'fan-out').textContent;
        if (!fan.includes(' for each item') || (lim !== null && !fan.includes('up to ' + lim + ' at once'))) return 'the fan-out reads ' + fan;
      }
      const lim = ddOf(sec, 'limit').textContent;
      return limitKeys(s).every((l) => lim.includes('limits.' + l.key)) && (limitKeys(s).length || lim.includes('takes no limit slot')) ? '' : 'the limit reads ' + lim;
    },
    K5: (id, view, s) => {
      const sec = secOf('Configuration');
      if (view === 'toml' || !s) return sec ? 'the Configuration section shows here' : '';
      const want = confKeys(s);
      const bad = is('the configuration', dts(sec).join(), want.join());
      if (bad || !sec) return bad;
      for (const key of ['env', 'headers']) {
        const rows = envRows(s, key);
        if (!rows.length || !want.includes(key)) continue;
        const pairs = [...ddOf(sec, key).querySelectorAll('dl.pairs > div')];
        if (pairs.map((p) => p.querySelector('dt').textContent).join() !== rows.map((e) => e.name).join()) return key + ' names ' + pairs.map((p) => p.querySelector('dt').textContent).join();
        for (const [i, e] of rows.entries()) {
          const dd = pairs[i].querySelector('dd');
          const hid = dd.querySelector('.t-hid');
          if (e.value === d.hidden) {
            if (!hid || !hidSpan(hid)) return key + ' ' + e.name + ' shows no ‹hidden› span';
            if (e.takes && e.takes.length && !dd.textContent.includes('takes ' + e.takes.join(', '))) return key + ' ' + e.name + ' reads ' + dd.textContent;
          } else if (hid || dd.textContent !== (e.value || '')) return key + ' ' + e.name + ' reads ' + dd.textContent + ', want ' + e.value;
        }
      }
      for (const k of s.keys.filter((x) => x.role === 'shell' && !x.text.includes(d.hidden))) {
        if (![...ddOf(sec, k.key).querySelectorAll('pre')].some((p) => p.textContent === k.text)) return k.key + ' does not read ' + JSON.stringify(k.text);
      }
      for (const pre of ddOf(sec, 'run')?.querySelectorAll('pre') || []) {
        const cols = ['cmd', 'flag', 'var', 'str', 'num'].map((c) => pre.querySelector('.t-' + c)).filter(Boolean).map((t) => css(t, 'color'));
        const ph = pre.querySelector('.t-brace');
        if (ph) cols.push(css(ph, 'color'));
        if (cols.length === 6 && new Set([...cols, probe('var(--fg)')]).size !== 7) return 'the tokens of a command share colours: ' + cols.join(' ');
      }
      return tokensRight(sec);
    },
    K6: (id, view, s) => {
      const sec = secOf('Reads');
      if (view === 'toml' || !s) return sec ? 'the Reads section shows here' : '';
      if (!sec) return 'no Reads section';
      const lis = [...sec.querySelectorAll('ul.refs > li')];
      const want = s.reads.map(refName).concat(s.reads_state_file ? ['$LOOPRAIL_STATE'] : []);
      if (!want.length) return is('no reads', sec.querySelector('.empty')?.textContent, "Reads no input and no other step's output.");
      const bad = is('the reads', lis.map((li) => li.querySelector('code').textContent).join(), want.join());
      if (bad) return bad;
      for (const [i, r] of s.reads.entries()) {
        if (r.in.length && !lis[i].textContent.includes('in ' + r.in.join(', '))) return refName(r) + ' does not say where it is read';
        const schema = r.scope === 'inputs' ? (root.inputs || []).find((x) => x.name === r.name)?.schema : r.scope === 'state' ? (root.state || []).find((x) => x.name === r.name)?.schema : undefined;
        if (schema && typeof schema === 'object' && schema.type && !lis[i].querySelector('.type .hl .t-type')) return refName(r) + ' shows no schema type word';
        if (r.scope === 'state' && !lis[i].querySelector('button.sk[data-state="' + CSS.escape(r.name) + '"]')) return refName(r) + ' is no button to the State page';
      }
      return tokensRight(sec);
    },
    K7: (id, view, s) => {
      const sec = secOf('Writes');
      if (view === 'toml' || !s) return sec ? 'the Writes section shows here' : '';
      if (!s.outputs.length) return is('no writes', sec?.querySelector('.empty')?.textContent, 'Has no outputs.');
      const lis = [...sec.querySelectorAll('ul.refs > li')];
      const bad = is('the writes', lis.map((li) => li.querySelector('code.ref').textContent).join(), s.outputs.map((o) => o.name).join());
      if (bad) return bad;
      for (const [i, o] of s.outputs.entries()) {
        if (!!lis[i].querySelector('.type.own') === o.own) return o.name + (o.own ? ' is marked as given' : ' is not marked as given by its kind');
        const used = lis[i].querySelector('.used').textContent;
        if (!used.startsWith(o.read_by.length ? 'Used by ' + o.read_by[0] : 'Used by')) return o.name + ': ' + used;
      }
      return tokensRight(sec);
    },
    K8: (id, view, s) => {
      const sec = secOf('State');
      const read = s ? [...new Set(s.reads.filter((r) => r.scope === 'state').map((r) => r.name))] : [];
      const want = s ? [...s.state_update.map((u) => (u.how === 'set' ? 'set' : 'append')), ...read.map(() => 'reads'), ...(s.reads_state_file ? ['reads'] : [])] : [];
      if (view === 'toml' || !want.length) return sec ? 'a State section shows here' : '';
      const bad = is('the state rows', dts(sec).join(), want.join());
      if (bad) return bad;
      return is('the state keys', [...sec.querySelectorAll('button.sk')].map((b) => b.dataset.state).join(), [...s.state_update.map((u) => u.name), ...read].join());
    },
    K9: (id, view, s) => {
      const sec = secOf('Runs a looprail');
      if (view === 'toml' || !s || !s.runs) return sec ? 'a "Runs a looprail" section shows here' : '';
      if (!sec) return 'no "Runs a looprail" section';
      const c = d.files[s.runs.file];
      if (!c) return sec.querySelector('.empty') ? '' : 'a looprail not drawn here says nothing of it';
      const head = sec.querySelector('.runhead');
      if (head.querySelector('.inname').textContent !== c.name || head.querySelector('.path').textContent !== c.path || !head.textContent.includes(c.steps.length + (c.steps.length === 1 ? ' step' : ' steps'))) return 'the head reads ' + head.textContent;
      const links = [...sec.querySelectorAll('.substeps a.sl')];
      if (links.map((a) => a.textContent).join() !== c.steps.map((x) => x.name).join()) return 'its steps are ' + links.map((a) => a.textContent).join();
      const at = encodeURIComponent(s.name);
      return links.every((a, i) => a.getAttribute('href').includes('at=' + at) && a.getAttribute('href').includes('sel=' + at + '/' + encodeURIComponent(c.steps[i].name))) ? '' : 'a step link does not dive: ' + links[0]?.getAttribute('href');
    },
    K10: (id, view, s) => {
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
      const list = (id === 'inputs' ? root.inputs : root.outputs) || [];
      const lis = [...sec.querySelectorAll('ul.refs > li')];
      if (!list.length) return sec.querySelector('.empty') ? '' : 'an empty ' + which + ' says nothing';
      const bad = is('the ' + which, lis.map((li) => li.querySelector('code.ref').textContent).join(), list.map((x) => id + '.' + x.name).join());
      if (bad) return bad;
      for (const [i, x] of list.entries()) {
        if (id === 'outputs') {
          if (!lis[i].querySelector('.type code .hl') || lis[i].querySelector('.type code').textContent !== x.from) return x.name + ' is not from ' + x.from;
        } else if (!lis[i].querySelector('.used').textContent.startsWith(x.read_by.length ? 'Read by ' + x.read_by[0] : "Read by no step's template.")) return x.name + ': ' + lis[i].querySelector('.used').textContent;
      }
      if (id === 'inputs') {
        const conf = secOf('[config]');
        const n = (root.config || []).length + (root.tmpdirs && root.tmpdirs.length ? 1 : 0);
        if ((conf ? dts(conf).length : 0) !== n) return '[config] has ' + (conf ? dts(conf).length : 0) + ' rows, want ' + n;
      }
      return tokensRight(sec);
    },
    V1: (id, view, s) => {
      if (view !== 'toml') return insp().querySelector('figure.srcf') ? 'the Card view shows lines of the file' : '';
      if (!s) return '';
      return figures([s.source_span], 'The step');
    },
    V2: (id, view) => {
      if (view !== 'toml') return '';
      for (const g of insp().querySelectorAll('pre.gut')) {
        if (css(g, 'position') !== 'sticky' || g.getAttribute('aria-hidden') !== 'true') return 'the gutter does not stay in place';
        const box = g.closest('.src');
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
    V3: (id, view) => {
      if (view !== 'toml') return '';
      for (const code of insp().querySelectorAll('pre.code')) {
        if (code.getAttribute('tabindex') !== '0') return 'the lines take no focus';
        if (!code.querySelector('.hl')) return 'the lines are not coloured';
        for (const t of code.querySelectorAll('.t-tbl')) if (!/^\[/.test(t.textContent)) return 'a table header reads ' + t.textContent;
      }
      return tokensRight(insp());
    },
    V4: (id, view, s) => (view === 'toml' && s && s.brief && !secOf('Brief') ? 'the ' + label() + ' view has no brief' : ''),
    V5: (id, view, s) => {
      if (view !== 'toml' || s) return '';
      const list = (id === 'inputs' ? root.inputs : root.outputs) || [];
      return figures(list.map((x) => x.source_span), id === 'inputs' ? 'The inputs' : 'The outputs');
    },
  };

  setTimeout(async () => {
    const out = {};
    for (const [id, check] of Object.entries(rows)) {
      try {
        out[id] = await check();
      } catch (e) {
        out[id] = 'threw ' + e;
      }
    }
    document.body.dataset.rows = JSON.stringify(out);
    document.body.dataset.test = 'passed';
  }, 30);
});
