// The spotlight: the stop the reader picked stays full and the rest of the
// map dims, the strip over the map names the stop with its ← → ✕, and the
// spotlight card opens at it. A pick is sel in the address: the steps it
// sits in, then its name, joined by /.
namespace looprail.linemap.spotlight {
  type FileDef = looprail.linemap.data.FileDef;
  type Here = looprail.linemap.address.Here;
  const esc = looprail.escape.esc;
  const data = looprail.linemap.data;
  const layout = looprail.linemap.layout;
  const marks = looprail.linemap.marks;
  const words = looprail.linemap.words;

  // idOf is the stop of f at the end of at that key names, or null.
  export function idOf(f: FileDef, at: string[], key: string | null): string | null {
    if (!key) return null;
    return layout.of(f).order.find((id) => marks.key(at, id) === key) || null;
  }

  // neighbours are the stops one track or one on_fail away from id.
  export function neighbours(f: FileDef, id: string): Set<string> {
    const out = new Set<string>();
    for (const e of layout.edges(f)) {
      if (e.of[0] === id) out.add(e.of[1]);
      if (e.of[1] === id) out.add(e.of[0]);
    }
    for (const s of f.steps) {
      if (s.on_fail?.step === id) out.add(s.name);
      if (s.name === id && s.on_fail) out.add(s.on_fail.step);
    }
    out.delete(id);
    return out;
  }

  // touched are the steps of f that set, append to or read the state key
  // k, in a template or as the whole state file.
  export function touched(f: FileDef, k: string): Set<string> {
    const st = f.state?.find((x) => x.name === k);
    return new Set(st ? [...st.set_by, ...st.appended_by, ...st.read_by, ...st.file_read_by] : []);
  }

  // mine are the state keys of f the stop id touches: those it sets,
  // appends to or reads, in a template or as the whole state file, and
  // for outputs those an output is taken from.
  export function mine(f: FileDef, id: string): Set<string> {
    return new Set((f.state || []).filter((k) => touched(f, k.name).has(id) || (id === 'outputs' && k.outputs.length > 0)).map((k) => k.name));
  }

  // L14, SP3, S1, B2: mark sets the spotlight on the drawn map: the picked
  // stop .sel, its neighbours .nb, the tracks and dots that touch it .lit,
  // the state chips and ledger rows of the keys it touches .mine, its
  // stage's zone, skip track and guide .on, the label of a way back that
  // touches it and what lives at it .lit. The style dims every other stop
  // to 40 %, a neighbour to 80 %, every other track to 30 %, and every
  // other mark of a layer. With no stop picked, the marks of the state key
  // touch do the same for the steps that touch it: each .hl, every other
  // stop .dim, the key's ledger row pressed and .on, and the map
  // .has-state.
  export function mark(map: HTMLElement, f: FileDef, id: string | null, touch: string | null = null): void {
    const near = id ? neighbours(f, id) : new Set<string>();
    const keys = id ? mine(f, id) : new Set<string>();
    const marked = !id && touch ? touched(f, touch) : null;
    const stage = id ? String(layout.of(f).nodes.get(id)?.stage ?? '') : '';
    const lives = layout.lives(f);
    map.classList.toggle('has-sel', !!id);
    map.classList.toggle('has-state', !!marked);
    for (const el of map.querySelectorAll<HTMLElement>('.st.stop[data-step]')) {
      el.classList.toggle('sel', !!id && el.dataset.step === id);
      el.classList.toggle('nb', near.has(el.dataset.step!));
      el.classList.toggle('hl', !!marked && marked.has(el.dataset.step!));
      el.classList.toggle('dim', !!marked && !marked.has(el.dataset.step!));
    }
    for (const el of map.querySelectorAll<SVGElement>('.e[data-a]')) el.classList.toggle('lit', !!id && (el.dataset.a === id || el.dataset.b === id));
    for (const el of map.querySelectorAll<SVGElement>('.jn, .gate')) el.classList.toggle('lit', !!id && (el.dataset.step === id || el.dataset.fan === id));
    for (const el of map.querySelectorAll<HTMLElement>('.lpl[data-a], .lpn[data-a]')) el.classList.toggle('lit', !!id && (el.dataset.a === id || el.dataset.b === id));
    for (const el of map.querySelectorAll<Element>('[data-g]')) el.classList.toggle('on', !!stage && el.getAttribute('data-g') === stage);
    for (const el of map.querySelectorAll<Element>('[data-life]')) {
      const l = lives[Number(el.getAttribute('data-life'))];
      el.classList.toggle('lit', !!id && !!l && (l.whole || l.steps.includes(id)));
    }
    for (const el of map.querySelectorAll<Element>('.sc[data-state], .srow[data-state], .sln[data-state]')) {
      const k = el.getAttribute('data-state')!;
      el.classList.toggle('mine', keys.has(k));
      el.classList.toggle('on', !!marked && k === touch);
      if (el.matches('.srow')) el.setAttribute('aria-pressed', String(!!marked && k === touch));
    }
  }

  // where says where the stop id sits: its place among the steps, or the
  // end of the line it is.
  function where(f: FileDef, id: string): string {
    const s = data.step(f, id);
    if (s) return 'step ' + s.number + ' of ' + f.steps.length;
    return id === 'inputs' ? 'where the line starts' : 'where the line ends';
  }

  // Strip is what the strip over the map is: its classes and its markup.
  export interface Strip {
    className: string;
    html: string;
  }

  // B3-B5: strip is the strip over the map: the glance at the line, or
  // with a stop in the spotlight "Spotlight", its shape, its name and
  // where it sits, then the stop before, the stop after and the end of the
  // spotlight; or, with the steps of the state key touch marked, "Marked",
  // what is marked, and ✕, which clears the marks.
  export function strip(f: FileDef, at: string[], id: string | null, touch: string | null = null): Strip {
    if (!id && touch) {
      return {
        className: 'lmap-strip lmap-now lmap-marked',
        html:
          '<p class="pk-n"><span class="cap">Marked</span><span>the steps that set, append or read <code>state.' +
          esc(touch) +
          '</code></span></p><div class="pk-b"><button class="lmap-btn" type="button" data-role="clear" data-clear aria-label="Clear the marks" title="Clear the marks (Esc)">✕</button></div>',
      };
    }
    if (!id) return { className: 'lmap-strip lmap-glance', html: '<p class="gl">' + words.glance(f).map(esc).join('<span class="sep"> · </span>') + '</p>' };
    const order = layout.of(f).order;
    const i = order.indexOf(id);
    const nav = (to: string | undefined, role: string, mark: string, word: string): string =>
      '<button class="lmap-btn" type="button" data-role="' +
      role +
      '"' +
      (to ? ' data-key="' + esc(marks.key(at, to)) + '" title="' + word + ': ' + esc(to) + '"' : ' disabled') +
      ' aria-label="' +
      word +
      (to ? ': ' + esc(to) : '') +
      '">' +
      mark +
      '</button>';
    return {
      className: 'lmap-strip lmap-now k-' + esc(marks.kindOf(f, id)),
      html:
        '<p class="pk-n"' +
        marks.tint(f, id) +
        '><span class="cap">Spotlight</span><span class="pk-i">' +
        marks.picture(f, id, 20) +
        '</span><b class="nm">' +
        esc(id) +
        '</b><span class="pk-w">' +
        where(f, id) +
        '</span></p><div class="pk-b">' +
        nav(order[i - 1], 'prev', '←', 'The stop before') +
        nav(order[i + 1], 'next', '→', 'The stop after') +
        '<button class="lmap-btn" type="button" data-role="clear" data-clear aria-label="End the spotlight" title="End the spotlight (Esc)">✕</button></div>',
    };
  }

  // drawStrip writes the strip into el. A press on one of its buttons
  // keeps the focus on it, or on ✕ once it is disabled; with the steps of
  // a state key marked, on ✕.
  export function drawStrip(el: HTMLElement, f: FileDef, at: string[], id: string | null, touch: string | null = null): void {
    const had = el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.role : undefined;
    const s = strip(f, at, id, touch);
    el.className = s.className;
    looprail.markup.put(el, s.html);
    if (!had || (!id && !touch)) return;
    if (!id) {
      el.querySelector<HTMLElement>('[data-role="clear"]')?.focus({ preventScroll: true });
      return;
    }
    el.querySelector<HTMLElement>('[data-role="' + had + '"]:not(:disabled)')?.focus({ preventScroll: true });
    if (!el.contains(document.activeElement)) el.querySelector<HTMLElement>('[data-role="clear"]')?.focus({ preventScroll: true });
  }

  // links are the steps of names as links that put each in the spotlight
  // on the Line map of h, or "nothing".
  function links(h: Here, f: FileDef, at: string[], names: string[]): string {
    if (!names.length) return 'nothing';
    return names
      .map((n) => (data.step(f, n) ? marks.stepLink(h, at, n) : '<code>' + esc(n) + '</code>'))
      .join(', ');
  }

  // P1, P3-P8: card is the spotlight card of the stop id: ✕, the head row
  // when named, the description, what it needs, unlocks and starts with,
  // the remarks of card.ts, its state keys as buttons, and Full card and
  // TOML. Its links are those of h, whose document says what a masked
  // value reads as.
  export function card(h: Here, f: FileDef, at: string[], id: string, named: boolean): string {
    const s = data.step(f, id);
    const key = marks.key(at, id);
    const rows: [string, string][] = [];
    if (s) {
      rows.push(['needs', links(h, f, at, s.needs)], ['unlocks', links(h, f, at, layout.dependents(f, id))]);
      const peers = layout.atOnce(f, id);
      if (peers.length) rows.push(['at once with', links(h, f, at, peers)]);
      rows.push(...looprail.linemap.card.remarks(s, h.d.hidden));
    }
    const kind = marks.kindOf(f, id);
    const chips = s ? marks.stateChips(s, 'button') : '';
    return (
      '<div class="spot" data-spot="' +
      esc(key) +
      '" role="group" aria-label="' +
      esc(id) +
      ', in the spotlight"' +
      marks.tint(f, id) +
      '><button class="lmap-btn sp-x" type="button" data-clear aria-label="End the spotlight" title="End the spotlight (Esc)">✕</button>' +
      (named ? '<p class="sp-h k-' + esc(kind) + '"><span class="pk-i">' + marks.picture(f, id, 22) + '</span><b class="nm">' + esc(id) + '</b>' + marks.pill(kind) + '</p>' : '') +
      '<p class="sp-d">' +
      esc(words.describe(f, id)) +
      '</p>' +
      (rows.length ? '<dl class="sp-f">' + rows.map((r) => '<div><dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd></div>').join('') + '</dl>' : '') +
      (chips ? '<p class="chips">' + chips + '</p>' : '') +
      '<p class="sp-b"><button class="lmap-btn" type="button" data-card="' +
      esc(key) +
      '">Full card</button><button class="lmap-btn" type="button" data-card="' +
      esc(key) +
      '" data-view="toml">TOML</button></p></div>'
    );
  }

  // Placed is where place put the card: the lead to draw from the stop to
  // it, and the bottom of the card.
  export interface Placed {
    lead: string;
    bottom: number;
  }

  // P1, P2: place puts the wide map's spotlight card of id into lay, under
  // the whole line, below, so it covers no stop and no name: centred on
  // the stop's x, clamped 4 px inside the map's width W, with its tab at
  // the stop, and a dotted lead from the stop's bottom down to it.
  export function place(lay: HTMLElement, h: Here, f: FileDef, at: string[], id: string, x: number, stopBottom: number, below: number, W: number): Placed {
    looprail.markup.add(lay, 'beforeend', card(h, f, at, id, true));
    const sp = lay.querySelector<HTMLElement>(':scope > .spot')!;
    const w = sp.offsetWidth;
    const left = Math.max(4, Math.min(W - w - 4, x - w / 2));
    const top = below + 18;
    sp.style.left = marks.f1(left) + 'px';
    sp.style.top = marks.f1(top) + 'px';
    sp.style.setProperty('--tab', marks.f1(Math.max(14, Math.min(w - 14, x - left))) + 'px');
    return {
      lead: '<path class="spl" d="M' + marks.f1(x) + ' ' + marks.f1(stopBottom + 3) + 'V' + marks.f1(top - 8) + '"/>',
      bottom: top + sp.offsetHeight + 2,
    };
  }
}
