// The Line map page: the sticky bar over the map with the glance strip, the
// map, wide or narrow, and the key to it folded under it. Which map draws is
// a fit test, not a breakpoint: wide when its box is at least 0.85 of the
// wide map's natural width, or 1000 px or wider, where a long line scrolls
// inside its own box; narrow otherwise. The page decides again when the
// window's width changes.
//
// A stop is a button: pressing it picks it, as sel in the address, and
// pressing the picked one ends the pick. On a stop the arrow keys walk the
// line in its order, Home and End go to the termini, and a pick moves with
// the focus. The tracks that touch the stop under the pointer or the
// keyboard's focus turn --accent.
namespace looprail.linemap.map {
  type FileDef = looprail.linemap.data.FileDef;
  const esc = looprail.escape.esc;
  const layout = looprail.linemap.layout;
  const marks = looprail.linemap.marks;
  const words = looprail.linemap.words;

  // fit is the least share of the wide map's natural width its box must
  // have to draw it wide, which is also the least it is scaled to, and
  // most the most; roomy is the width of a box that always draws it wide.
  export const fit = 0.85;
  const most = 1.12;
  const roomy = 1000;

  const app = () => looprail.linemap.app;

  // shell is the page's parts, written once.
  const shell =
    '<div class="lm-bar" id="lm-bar"><div class="lm-strip lm-glance" id="lm-strip" aria-live="polite"></div></div>' +
    '<div class="lm-mhost" id="lm-mhost"><div class="lm-mscroll"><div class="lm-map"></div></div></div>' +
    '<div class="lm-legend" id="lm-legend"></div>';

  // B3: strip writes the glance at the line, its parts joined by " · ".
  function strip(el: HTMLElement, f: FileDef): void {
    looprail.markup.put(el, '<p class="gl">' + words.glance(f).map(esc).join('<span class="sep"> · </span>') + '</p>');
  }

  // wideFits says f draws wide in a box of width box.
  export function wideFits(f: FileDef, box: number): boolean {
    return box >= fit * looprail.linemap.wide.width(f) || box >= roomy;
  }

  // draw draws the Line map page of the looprail shown into host.
  export function draw(host: HTMLElement): void {
    const f = app().shown();
    if (!f) {
      looprail.markup.put(host, '');
      return;
    }
    if (!host.querySelector('#lm-mhost')) looprail.markup.put(host, shell);
    listen();
    const place = app().current();
    strip(host.querySelector<HTMLElement>('#lm-strip')!, f);
    const box = host.querySelector<HTMLElement>('#lm-mhost')!;
    const map = box.querySelector<HTMLElement>('.lm-map')!;
    const avail = box.clientWidth;
    const W = looprail.linemap.wide.width(f);
    if (wideFits(f, avail)) looprail.linemap.wide.draw(map, f, place.at, Math.max(fit, Math.min(most, avail / W)), place.sel);
    else looprail.linemap.narrow.draw(map, f, place.at, place.sel);
    box.dataset.map = map.classList.contains('hmap') ? 'wide' : 'narrow';
    looprail.linemap.legend.draw(host.querySelector<HTMLElement>('#lm-legend')!, f);
  }

  // stopOf is the stop of the map that holds t.
  const stopOf = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>('.lm-map .st.stop[data-key]') : null);

  // near marks the tracks of the map that touch the stop id, and no track
  // of the page for none.
  function near(id: string | null): void {
    for (const el of document.querySelectorAll<SVGElement>('.lm-map .e[data-a]')) el.classList.toggle('near', !!id && (el.dataset.a === id || el.dataset.b === id));
  }

  // focusStop puts the keyboard's focus on the stop of key.
  function focusStop(key: string): void {
    const el = [...document.querySelectorAll<HTMLElement>('.lm-map .st.stop[data-key]')].find((x) => x.dataset.key === key);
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

  let listening = false;

  function listen(): void {
    if (listening) return;
    listening = true;
    document.addEventListener('click', (e: MouseEvent) => {
      const st = stopOf(e.target);
      if (!st || e.defaultPrevented) return;
      e.preventDefault();
      const key = st.dataset.key!;
      app().pick(app().current().sel === key ? null : key);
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
        if (app().current().sel) app().pick(to);
        focusStop(to);
        return;
      }
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        const sel = app().current().sel;
        if (sel) {
          app().pick(null);
          focusStop(sel);
        }
      }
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
