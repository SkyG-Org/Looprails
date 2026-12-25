// The page: the place it shows (address.ts), the redraw of the shell from
// the definition document, and the reader's moves between its three pages.
// Only one page is in the document's flow; the two others are hidden. A
// move to another page is one entry of the browser's history, and comes
// up at its top with no animation; Back, Forward and a reload come back to
// what the address names. Nothing is stored but the theme, which the
// Theme dialog keeps itself.
namespace looprail.linemap.app {
  type Place = looprail.linemap.address.Place;
  type Page = looprail.linemap.address.Page;
  type FileDef = looprail.linemap.data.FileDef;
  const address = looprail.linemap.address;
  const data = looprail.linemap.data;

  // narrow is the one breakpoint of the page's chrome: under it the menu
  // wraps under the title and the description is clipped to two lines.
  export const narrow = '(max-width: 899px)';

  // zones are the regions a redraw keeps the focus in, and marks the
  // attributes it finds the control that had it by, with its tag, inside
  // the same one. data-step and data-role tell a stop from the strip's
  // ← → and from a card's link, which carry the same data-key.
  const zones = ['.lm-head', '#lm-trail', '#lm-page-map', '#lm-page-state', '#lm-page-setup', '.lm-foot'];
  const marks = ['data-page', 'data-key', 'data-step', 'data-role', 'data-nest', 'data-layer', 'data-at', 'data-view', 'data-card', 'data-state', 'data-block'];

  let place: Place;

  // current is the place the page shows.
  export function current(): Place {
    return place;
  }

  // shown is the file the three pages draw: the one at the end of the
  // dive, and null on a folder's page with no file that loaded.
  export function shown(): FileDef | null {
    return data.at(data.doc(), place.file, place.at);
  }

  const say = (id: string, text: string): HTMLElement | null => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
    return el;
  };

  // H1, H2, H5, Z1: the header names the looprail the page starts from,
  // however deep the reader dived; the tab's title and the footer name the
  // one shown.
  function head(): void {
    const d = data.doc();
    const root = d.files[place.file];
    const f = shown();
    const none = d.folder ? d.folder.path : '';
    document.title = (f ? f.name : none) + ': ' + address.pages[place.page] + ' - looprail';
    say('lm-name', root ? root.name : none);
    const path = say('lm-path', root ? root.path : '');
    if (path) path.hidden = !root;
    const lead = say('lm-lead', root?.description || '');
    if (lead) {
      lead.hidden = !root?.description;
      lead.title = root?.description || '';
    }
    say('lm-foot-file', f ? f.path : none);
    say('lm-version', d.version);
  }

  // H3: the menu marks the page shown, and the page regions show it alone.
  function pages(): void {
    for (const el of document.querySelectorAll<HTMLElement>('[data-page-of]')) el.hidden = el.dataset.pageOf !== place.page;
    for (const el of document.querySelectorAll('.lm-menu a[data-page]')) {
      if (el.getAttribute('data-page') === place.page) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    }
  }

  // render draws the page from place, and keeps the keyboard focus on the
  // same control: it finds it again by its data- attributes, inside the
  // same region. Unless keep is set, it writes the address in place of the
  // current one.
  export function render(keep?: boolean): void {
    const had = document.activeElement;
    let again = '';
    let zone: Element | null = null;
    if (had instanceof Element && had !== document.body) {
      again = marks
        .filter((n) => had.hasAttribute(n))
        .map((n) => '[' + n + '="' + CSS.escape(had.getAttribute(n) || '') + '"]')
        .join('');
      if (again) again = had.tagName.toLowerCase() + again;
      zone = zones.map((z) => had.closest(z)).find((z) => z) || null;
    }
    head();
    pages();
    if (place.page === 'map') looprail.linemap.map.draw(document.getElementById('lm-page-map')!);
    stick();
    if (again && zone && !zone.contains(document.activeElement)) zone.querySelector<HTMLElement>(again)?.focus({ preventScroll: true });
    if (!keep) write(false);
  }

  // B1: stick keeps the bar over the map under the header where the header
  // sticks, and at the top of the window where it does not.
  function stick(): void {
    const top = document.querySelector<HTMLElement>('.lm-head');
    const bar = document.getElementById('lm-bar');
    if (top && bar) bar.style.setProperty('--stick', (getComputedStyle(top).position === 'sticky' ? top.offsetHeight : 0) + 'px');
  }

  export interface Select {
    // card opens the full card of the stop, in view.
    card?: boolean;
    view?: 'card' | 'toml';
    // still leaves the scroll where it is.
    still?: boolean;
  }

  // select puts the stop of key, the steps it sits in and its name joined
  // by /, in the spotlight, or ends the spotlight for null, which closes
  // its full card too. A full card that is not open has no view, so the
  // next one opens in the Card view. The spotlight and the marks of a
  // state key exclude each other. It shows the Line map, as a new entry of the history when
  // another page showed, from its top; else it brings the stop and its
  // card into view, unless o.still is set. What a pick shows is drawn from
  // place.sel.
  export function select(key: string | null, o: Select = {}): void {
    const was = place.page;
    place.sel = key;
    place.card = !!key && !!o.card;
    place.view = place.card ? o.view || place.view : 'card';
    if (key) place.touch = null;
    place.page = 'map';
    render(true);
    write(was !== 'map');
    if (was !== 'map') settle(true);
    else if (!o.still) inView();
  }

  // setView shows the full card in view, Card or TOML: with a stop in the
  // spotlight, its full card opens in it; with none, the overview shows
  // in it. The address keeps the view either way.
  export function setView(view: 'card' | 'toml'): void {
    place.view = view;
    if (place.sel) place.card = true;
    render();
  }

  // setState shows the State page at the state key k.
  export function setState(k: string): void {
    place.state = k;
    setPage('state');
  }

  // addressOf is the address of the Line map with the stop of key in the
  // spotlight.
  export function addressOf(key: string): string {
    return address.write({ ...place, page: 'map', sel: key, touch: null, card: false }, data.doc());
  }

  // inView brings the stop in the spotlight and its card into view.
  function inView(): void {
    if (place.page !== 'map' || !place.sel) return;
    document.querySelector('#lm-page-map .spot')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    document.querySelector('#lm-page-map .st.stop.sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // write puts place in the address: as a new entry of the history when
  // push is set, else in place of the current one.
  function write(push: boolean): void {
    const hash = address.write(place, data.doc());
    if (hash === location.hash) return;
    if (push) history.pushState(null, '', hash);
    else history.replaceState(null, '', hash);
  }

  // settle brings what the address points at into view: the top of the
  // page when top is set, at once, then the stop in the spotlight.
  export function settle(top: boolean): void {
    if (top) window.scrollTo(0, 0);
    inView();
  }

  // setPage shows page, from its top, as a new entry of the history.
  export function setPage(page: Page): void {
    place.page = page;
    place.card = false;
    place.view = 'card';
    if (page !== 'state') place.state = null;
    if (page !== 'setup') place.block = null;
    render(true);
    write(true);
    settle(true);
  }

  // arrive shows the place the address names, after Back, Forward or an
  // address typed in, from the top when it is another page or looprail.
  function arrive(): void {
    const was = place.page + '|' + place.file + '|' + place.at.join('/');
    place = address.read(location.hash, data.doc());
    render();
    settle(was !== place.page + '|' + place.file + '|' + place.at.join('/'));
  }

  function start(): void {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    looprail.linemap.syntax.hide(data.doc().hidden);
    place = address.read(location.hash, data.doc());
    render();
    settle(true);
    document.addEventListener('click', (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const to = e.target instanceof Element ? e.target.closest<HTMLElement>('.lm-head a[data-page]') : null;
      const page = to?.dataset.page;
      if (page === 'map' || page === 'state' || page === 'setup') {
        e.preventDefault();
        setPage(page);
      }
    });
    window.addEventListener('popstate', arrive);
    window.addEventListener('hashchange', arrive);
  }

  if (typeof document !== 'undefined' && document.getElementById('looprail-definition')) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  }
}
