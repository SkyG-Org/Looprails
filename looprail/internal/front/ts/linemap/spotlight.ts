// The spotlight: the stop the reader picked stays full and the rest of the
// map dims, the strip over the map names the stop with its ← → ✕, and the
// spotlight card opens at it. A pick is sel in the address: the steps it
// sits in, then its name, joined by /.
namespace looprail.linemap.spotlight {
  type FileDef = looprail.linemap.data.FileDef;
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

  // L14, SP3: mark sets the spotlight on the drawn map: the picked stop
  // .sel, its neighbours .nb, the tracks and dots that touch it .lit, and
  // the state chips of the keys it touches .mine. The style dims every
  // other stop to 40 %, a neighbour to 80 %, and every other track to
  // 30 %. With no stop picked, the marks of the state key touch do the
  // same for the steps that touch it: each .hl, every other stop .dim,
  // and the map .has-state.
  export function mark(map: HTMLElement, f: FileDef, id: string | null, touch: string | null = null): void {
    const near = id ? neighbours(f, id) : new Set<string>();
    const s = id ? data.step(f, id) : undefined;
    const keys = new Set([...(s?.state_update.map((u) => u.name) || []), ...(s?.reads.filter((r) => r.scope === 'state').map((r) => r.name) || [])]);
    const marked = !id && touch ? touched(f, touch) : null;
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
    for (const el of map.querySelectorAll<HTMLElement>('.sc[data-state]')) {
      el.classList.toggle('mine', keys.has(el.dataset.state!));
      el.classList.toggle('on', !!marked && el.dataset.state === touch);
    }
  }

  // where says where the stop id sits: its place among the steps, or the
  // end of the line it is.
  function where(f: FileDef, id: string): string {
    const s = data.step(f, id);
    if (s) return 'step ' + s.number + ' of ' + f.steps.length;
    return id === 'inputs' ? 'where the line starts' : 'where the line ends';
  }

  // B3-B5: drawStrip writes the strip over the map: the glance at the
  // line, or with a stop in the spotlight "Spotlight", its shape, its name
  // and where it sits, then the stop before, the stop after and the end of
  // the spotlight; or, with the steps of the state key touch marked,
  // "Marked", what is marked, and ✕, which clears the marks. A press on
  // one of those buttons keeps the focus on it, or on ✕ once it is
  // disabled.
  export function drawStrip(el: HTMLElement, f: FileDef, at: string[], id: string | null, touch: string | null = null): void {
    const had = el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.role : undefined;
    if (!id && touch) {
      el.className = 'lm-strip lm-now lm-marked';
      looprail.markup.put(
        el,
        '<p class="pk-n"><span class="cap">Marked</span><span>the steps that set, append or read <code>state.' +
          esc(touch) +
          '</code></span></p><div class="pk-b"><button class="lm-btn" type="button" data-role="clear" data-clear aria-label="Clear the marks" title="Clear the marks (Esc)">✕</button></div>',
      );
      if (had) el.querySelector<HTMLElement>('[data-role="clear"]')?.focus({ preventScroll: true });
      return;
    }
    if (!id) {
      el.className = 'lm-strip lm-glance';
      looprail.markup.put(el, '<p class="gl">' + words.glance(f).map(esc).join('<span class="sep"> · </span>') + '</p>');
      return;
    }
    const order = layout.of(f).order;
    const i = order.indexOf(id);
    const nav = (to: string | undefined, role: string, mark: string, word: string): string =>
      '<button class="lm-btn" type="button" data-role="' +
      role +
      '"' +
      (to ? ' data-key="' + esc(marks.key(at, to)) + '" title="' + word + ': ' + esc(to) + '"' : ' disabled') +
      ' aria-label="' +
      word +
      (to ? ': ' + esc(to) : '') +
      '">' +
      mark +
      '</button>';
    el.className = 'lm-strip lm-now k-' + esc(marks.kindOf(f, id));
    looprail.markup.put(
      el,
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
        '<button class="lm-btn" type="button" data-role="clear" data-clear aria-label="End the spotlight" title="End the spotlight (Esc)">✕</button></div>',
    );
    if (had) el.querySelector<HTMLElement>('[data-role="' + had + '"]:not(:disabled)')?.focus({ preventScroll: true });
    if (had && !el.contains(document.activeElement)) el.querySelector<HTMLElement>('[data-role="clear"]')?.focus({ preventScroll: true });
  }

  // description is what a stop says of itself: a step's description, or
  // what a terminus is.
  function description(f: FileDef, id: string): string {
    const s = data.step(f, id);
    if (s) return s.description || '';
    return id === 'inputs' ? 'What ' + f.name + ' takes in.' : 'What a run gives back.';
  }

  // links are the steps of names as links that put each in the spotlight,
  // or "nothing".
  function links(f: FileDef, at: string[], names: string[]): string {
    if (!names.length) return 'nothing';
    return names
      .map((n) => {
        if (!data.step(f, n)) return '<code>' + esc(n) + '</code>';
        const key = marks.key(at, n);
        return '<a class="sl" href="' + esc(looprail.linemap.app.addressOf(key)) + '" data-key="' + esc(key) + '"><code>' + esc(n) + '</code></a>';
      })
      .join(', ');
  }

  // P1, P3-P8: card is the spotlight card of the stop id: ✕, the head row
  // when named, the description, what it needs, unlocks and starts with,
  // the remarks of card.ts, its state keys as buttons, and Full card and
  // TOML.
  export function card(f: FileDef, at: string[], id: string, named: boolean): string {
    const s = data.step(f, id);
    const key = marks.key(at, id);
    const rows: [string, string][] = [];
    if (s) {
      rows.push(['needs', links(f, at, s.needs)], ['unlocks', links(f, at, layout.dependents(f, id))]);
      const peers = layout.atOnce(f, id);
      if (peers.length) rows.push(['at once with', links(f, at, peers)]);
      rows.push(...looprail.linemap.card.remarks(s, data.doc().hidden));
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
      '><button class="lm-btn sp-x" type="button" data-clear aria-label="End the spotlight" title="End the spotlight (Esc)">✕</button>' +
      (named ? '<p class="sp-h k-' + esc(kind) + '"><span class="pk-i">' + marks.picture(f, id, 22) + '</span><b class="nm">' + esc(id) + '</b>' + marks.pill(kind) + '</p>' : '') +
      '<p class="sp-d">' +
      esc(description(f, id)) +
      '</p>' +
      (rows.length ? '<dl class="sp-f">' + rows.map((r) => '<div><dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd></div>').join('') + '</dl>' : '') +
      (chips ? '<p class="chips">' + chips + '</p>' : '') +
      '<p class="sp-b"><button class="lm-btn" type="button" data-card="' +
      esc(key) +
      '">Full card</button><button class="lm-btn" type="button" data-card="' +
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
  export function place(lay: HTMLElement, f: FileDef, at: string[], id: string, x: number, stopBottom: number, below: number, W: number): Placed {
    looprail.markup.add(lay, 'beforeend', card(f, at, id, true));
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
