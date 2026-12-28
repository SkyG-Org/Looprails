// The Line map page: the sticky bar over the map with the glance strip, the
// map, wide or narrow, the key to it folded under it, and the full card
// (card.ts) under that, or as a sheet over the page. Which map draws is
// a fit test, not a breakpoint: wide when its box is at least 0.85 of the
// wide map's natural width, or 1000 px or wider, where a long line scrolls
// inside its own box; narrow otherwise. The page decides again when the
// window's width changes.
//
// A stop is a button: pressing it puts it in the spotlight (spotlight.ts),
// as sel in the address. On a stop the arrow keys walk the line in its
// order, Home and End go to the termini, and the spotlight moves with the
// focus; the strip's ← and → and the card's links move it too. Pressing
// the picked stop ends it, as do Escape, a tap on the empty map and either
// ✕, and the focus goes back to its stop. Escape first closes the full
// card, when it is open. The tracks that touch the stop under the pointer
// or the keyboard's focus turn --accent. The marks of a state key, which
// its "Steps on the map" on the State page sets, end with Escape or the
// strip's ✕.
namespace looprail.linemap.map {
  type FileDef = looprail.linemap.data.FileDef;
  const layout = looprail.linemap.layout;
  const marks = looprail.linemap.marks;
  const spotlight = looprail.linemap.spotlight;

  // fit is the least share of the wide map's natural width its box must
  // have to draw it wide, which is also the least it is scaled to, and
  // most the most; roomy is the width of a box that always draws it wide.
  export const fit = 0.85;
  const most = 1.12;
  const roomy = 1000;

  const app = () => looprail.linemap.app;

  // shell is the page's parts, written once: the head, which is T3 when
  // dived in and hidden at the root, the bar, the map and its key.
  const shell =
    '<div class="lmap-mhead" id="lmap-mhead" hidden></div>' +
    '<div class="lmap-bar" id="lmap-bar"><div class="lmap-layers" id="lmap-layers" role="group" aria-labelledby="lmap-layers-cap"></div><div class="lmap-strip lmap-glance" id="lmap-strip" aria-live="polite"></div></div>' +
    '<div class="lmap-mhost" id="lmap-mhost"><div class="lmap-mscroll"><div class="lmap-map"></div></div></div>' +
    '<div class="lmap-legend" id="lmap-legend"></div>' +
    '<section class="lmap-insp" id="lmap-insp" hidden></section><div class="lmap-scrim" id="lmap-scrim" hidden></div>';

  // wideFits says f draws wide in a box of width box, with the layers
  // shown.
  export function wideFits(f: FileDef, box: number, shown: looprail.linemap.marks.Shown): boolean {
    return box >= fit * looprail.linemap.wide.width(f, shown) || box >= roomy;
  }

  const byId = (host: HTMLElement, id: string): HTMLElement | null => {
    const el = document.getElementById(id);
    return el && host.contains(el) ? el : host.querySelector<HTMLElement>('#' + id);
  };

  // draw draws the Line map page of the looprail shown into host.
  export function draw(host: HTMLElement): void {
    const f = app().shown();
    if (!f) {
      looprail.markup.put(host, '');
      return;
    }
    if (!byId(host, 'lmap-mhost')) looprail.markup.put(host, shell);
    listen();
    const place = app().current();
    const head = byId(host, 'lmap-mhead')!;
    head.hidden = !place.at.length;
    if (place.at.length || head.firstChild) looprail.markup.put(head, looprail.linemap.trail.childHead(looprail.linemap.data.doc(), place.file, place.at));
    const box = byId(host, 'lmap-mhost')!;
    const map = box.querySelector<HTMLElement>('.lmap-map')!;
    app().drawLayers(byId(host, 'lmap-layers')!);
    const shown = marks.shownOf(place.layers);
    const avail = box.clientWidth;
    const W = looprail.linemap.wide.width(f, shown);
    if (avail >= fit * W || avail >= roomy) looprail.linemap.wide.draw(map, f, place.at, Math.max(fit, Math.min(most, avail / W)), place.sel, shown);
    else looprail.linemap.narrow.draw(map, f, place.at, place.sel, shown);
    box.dataset.map = map.classList.contains('hmap') ? 'wide' : 'narrow';
    const picked = spotlight.idOf(f, place.at, place.sel);
    spotlight.drawStrip(byId(host, 'lmap-strip')!, f, place.at, picked, place.touch);
    spotlight.mark(map, f, picked, place.touch);
    looprail.linemap.legend.draw(byId(host, 'lmap-legend')!, f);
    looprail.linemap.card.draw(byId(host, 'lmap-insp')!, byId(host, 'lmap-scrim')!);
  }

  // opened brings the full card the spotlight card just opened to the
  // reader: the focus on the sheet's Close under the breakpoint, else the
  // panel scrolled to its top.
  function opened(): void {
    const insp = document.getElementById('lmap-insp');
    if (!insp || insp.hidden) return;
    if (matchMedia(app().narrow).matches) insp.querySelector<HTMLElement>('[data-close]')?.focus({ preventScroll: true });
    else insp.scrollIntoView({ block: 'start' });
  }

  // stopOf is the stop of the map that holds t.
  const stopOf = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>('.lmap-map .st.stop[data-key]') : null);

  // near marks the tracks of the map that touch the stop id, and no track
  // of the page for none.
  function near(id: string | null): void {
    for (const el of document.querySelectorAll<SVGElement>('.lmap-map .e[data-a]')) el.classList.toggle('near', !!id && (el.dataset.a === id || el.dataset.b === id));
  }

  // focusStop puts the keyboard's focus on the stop of key.
  function focusStop(key: string): void {
    const el = [...document.querySelectorAll<HTMLElement>('.lmap-map .st.stop[data-key]')].find((x) => x.dataset.key === key);
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // steps are the moves of the keys along the line's order.
  const steps = new Map<string, number>([
    ['ArrowRight', 1],
    ['ArrowDown', 1],
    ['ArrowLeft', -1],
    ['ArrowUp', -1],
    ['Home', -Infinity],
    ['End', Infinity],
  ]);

  // end ends the spotlight, and puts the focus back on its stop; with no
  // stop picked it clears the marks of a state key.
  function end(): void {
    const sel = app().current().sel;
    if (!sel && app().current().touch) {
      app().setTouch(null);
      return;
    }
    app().select(null, { still: true });
    if (sel) focusStop(sel);
  }

  let listening = false;

  function listen(): void {
    if (listening) return;
    listening = true;
    document.addEventListener('click', (e: MouseEvent) => {
      if (e.defaultPrevented || !(e.target instanceof Element)) return;
      const t = e.target;
      const st = stopOf(t);
      if (st) {
        e.preventDefault();
        const key = st.dataset.key!;
        if (app().current().sel === key) end();
        else app().select(key);
        return;
      }
      if (!t.closest('#lmap-page-map')) return;
      const hit = (sel: string): HTMLElement | null => t.closest<HTMLElement>(sel);
      let el: HTMLElement | null;
      if ((el = hit('#lmap-layers button[data-layer]'))) app().setLayer(el.dataset.layer!);
      else if ((el = hit('.lmap-map button.srow[data-state]'))) app().setTouch(app().current().touch === el.dataset.state ? null : el.dataset.state!);
      else if (hit('[data-clear]')) end();
      else if ((el = hit('#lmap-strip [data-role][data-key]'))) app().select(el.dataset.key!);
      else if ((el = hit('.spot [data-card]'))) {
        app().select(el.dataset.card!, { card: true, view: el.dataset.view === 'toml' ? 'toml' : 'card', still: true });
        opened();
      }
      else if ((el = hit('.spot button.sc[data-state]'))) app().setState(el.dataset.state!);
      else if ((el = hit('.spot a.sl[data-key]'))) {
        // followStep leaves a modified click to the browser. The new card
        // never links to its own stop, so a link that had the focus hands
        // it to the stop it named.
        const had = document.activeElement === el;
        if (marks.followStep(e, el) && had) focusStop(el.dataset.key!);
      } else if (app().current().sel && hit('#lmap-mhost') && !hit('.st, .spot, button, a')) end();
    });
    document.addEventListener('keydown', (e: KeyboardEvent) => {
      const from = stopOf(e.target);
      const d = steps.get(e.key);
      if (from && d && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const f = app().shown();
        if (!f) return;
        const order = layout.of(f).order;
        const i = order.indexOf(from.dataset.step!);
        const to = marks.key(app().current().at, order[Math.max(0, Math.min(order.length - 1, i + d))]);
        e.preventDefault();
        if (app().current().sel) app().select(to, { still: true });
        focusStop(to);
        return;
      }
      if (e.key !== 'Escape' || document.querySelector('dialog[open]') || app().current().page !== 'map') return;
      const place = app().current();
      if (place.sel && place.card) {
        app().select(place.sel, { still: true });
        document.querySelector<HTMLElement>('#lmap-page-map .spot [data-card]:not([data-view])')?.focus({ preventScroll: true });
      } else if (place.sel || place.touch) end();
    });
    document.addEventListener('pointerover', (e: PointerEvent) => near(stopOf(e.target)?.dataset.step || null));
    document.addEventListener('focusin', (e: FocusEvent) => {
      const st = stopOf(e.target);
      if (st?.matches(':focus-visible')) near(st.dataset.step!);
    });
    document.addEventListener('focusout', (e: FocusEvent) => {
      if (stopOf(e.target)) near(null);
    });
    let width = window.innerWidth;
    window.addEventListener('resize', () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      if (app().current().page === 'map') app().render(true);
    });
  }
}
