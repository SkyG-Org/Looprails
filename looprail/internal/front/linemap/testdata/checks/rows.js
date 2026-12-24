// The checks of the rows of VISUALS.md, one per row id, which
// TestEachRowIsDrawn runs on the page of each fixture. Each takes what it
// expects from the page's definition document, and answers '' when its
// row is drawn so, else what is wrong. The body gets the answers as JSON,
// in data-rows, and data-dived when the page dived into a looprail step.
// TestEveryRowHasASubTest reads the ids of rows below.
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
      if (dlg) dlg.close();
      return open ? '' : 'the Theme button opens no Theme dialog';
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
