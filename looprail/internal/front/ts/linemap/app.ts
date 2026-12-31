// The page: the place it shows (address.ts), the redraw of the shell from
// the definition document, and the reader's moves between its three pages
// and into and out of the looprails its looprail steps run. Dived in, all
// three pages draw the looprail at the end of the dive, with the same code
// as the root's, under the trail bar (trail.ts).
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
  const zones = ['.lmap-head', '#lmap-trail', '#lmap-page-map', '#lmap-page-state', '#lmap-page-setup', '.lmap-foot'];
  const marks = ['data-page', 'data-key', 'data-step', 'data-role', 'data-nest', 'data-layer', 'data-at', 'data-view', 'data-card', 'data-state', 'data-touch', 'data-block', 'data-below', 'data-file'];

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
    say('lmap-name', root ? root.name : none);
    const path = say('lmap-path', root ? root.path : '');
    if (path) path.hidden = !root;
    const lead = say('lmap-lead', root?.description || '');
    if (lead) {
      lead.hidden = !root?.description;
      lead.title = root?.description || '';
    }
    say('lmap-foot-file', f ? f.path : none);
    say('lmap-version', d.version);
  }

  // H3: the menu marks the page shown, and the page regions show it alone.
  function pages(): void {
    for (const el of document.querySelectorAll<HTMLElement>('[data-page-of]')) el.hidden = el.dataset.pageOf !== place.page;
    for (const el of document.querySelectorAll('.lmap-menu a[data-page]')) {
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
    looprail.linemap.trail.drawBar(document.getElementById('lmap-trail')!, data.doc(), place);
    if (place.page === 'map') looprail.linemap.map.draw(document.getElementById('lmap-page-map')!);
    else if (place.page === 'state') looprail.linemap.statePage.draw(document.getElementById('lmap-page-state')!);
    else looprail.linemap.setupPage.draw(document.getElementById('lmap-page-setup')!);
    stick();
    if (again && zone && !zone.contains(document.activeElement)) zone.querySelector<HTMLElement>(again)?.focus({ preventScroll: true });
    if (!keep) write(false);
  }

  // B1: stick keeps the bar over the map under the header where the header
  // sticks, and at the top of the window where it does not.
  function stick(): void {
    const top = document.querySelector<HTMLElement>('.lmap-head');
    const bar = document.getElementById('lmap-bar');
    if (!top || !bar) return;
    const height = top.offsetHeight;
    const next = (height > 0 && getComputedStyle(top).position === 'sticky' ? height : 0) + 'px';
    if (bar.style.getPropertyValue('--stick') !== next) bar.style.setProperty('--stick', next);
  }

  export interface Select {
    // card opens the full card of the stop, in view.
    card?: boolean;
    view?: 'card' | 'toml';
    // still leaves the scroll where it is.
    still?: boolean;
  }

  // order is the line of the looprail shown, in the order the arrow keys
  // walk it, and none when no file is shown.
  export function order(): readonly string[] {
    const f = shown();
    return f ? looprail.linemap.layout.of(f).order : [];
  }

  // move is the Move action makes from the place shown (nav.ts), null for
  // none.
  export function move(action: looprail.linemap.nav.Action): looprail.linemap.nav.Move | null {
    return looprail.linemap.nav.step(data.doc(), place, order(), action);
  }

  // apply carries a Move out: it shows its place, writes it in the
  // address as its history says, brings what its scroll says into view and
  // puts the focus where it says. It does nothing for null, and says
  // whether it moved.
  export function apply(m: looprail.linemap.nav.Move | null): boolean {
    if (!m) return false;
    if (m.draw) {
      place = m.place;
      render(true);
      if (m.history !== 'none') write(m.history === 'push');
      if (m.scroll === 'top') settle(true);
      else if (m.scroll === 'spot') inView();
    }
    focus(m.focus);
    return true;
  }

  // focusStop puts the keyboard's focus on the stop of key, and brings it
  // into view.
  function focusStop(key: string): void {
    const el = [...document.querySelectorAll<HTMLElement>('.lmap-map .st.stop[data-key]')].find((x) => x.dataset.key === key);
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // focus puts the keyboard's focus where f says: a nested chip that is
  // not there, or Back that is not, gives it to the chip, then to the
  // first stop.
  function focus(f: looprail.linemap.nav.Focus): void {
    if (!f) return;
    if (f.to === 'stop') return focusStop(f.key);
    if (f.to === 'card') {
      document.querySelector<HTMLElement>('#lmap-page-map .spot [data-card]:not([data-view])')?.focus({ preventScroll: true });
      return;
    }
    if (f.to === 'block') return toBlock(true);
    const to =
      (f.to === 'back' ? document.querySelector<HTMLElement>('#lmap-trail .lmap-back') : null) ||
      (f.to === 'nest' ? [...document.querySelectorAll<HTMLElement>('#lmap-page-map .nest[data-nest]')].find((el) => el.dataset.nest === f.key) : null) ||
      document.querySelector<HTMLElement>('#lmap-page-map .st.stop');
    to?.focus({ preventScroll: true });
  }

  // select puts the stop of key, the steps it sits in and its name joined
  // by /, in the spotlight, or ends the spotlight for null, which closes
  // its full card too. A full card that is not open has no view, so the
  // next one opens in the Card view. The spotlight and the marks of a
  // state key exclude each other. A stop that sits in another looprail
  // than the one shown dives there first, and a key that names no stop
  // ends the spotlight. It shows the Line map, as a new entry of the
  // history when another page or looprail showed, from its top; else it
  // brings the stop and its card into view, unless o.still is set. What a
  // pick shows is drawn from place.sel. nav.ts decides it.
  export function select(key: string | null, o: Select = {}): void {
    apply(move({ type: 'select', key, ...o }));
  }

  // dive shows the looprail at the end of at, the steps dived through from
  // the file the page starts from, or the root for at that names none:
  // diving in from a nested chip, out with Back, or to a crumb of the
  // trail. It keeps the page shown, ends the spotlight, the marks of a
  // state key and the State page's key, and is one new entry of the
  // history, from the top, at once. The focus goes to Back, or at the
  // root to the chip of the step it came out of. With block, it shows the
  // Setup page of the looprail dived into at that block, with the focus
  // on the block's heading. nav.ts decides it.
  export function dive(at: string[], block?: string): void {
    apply(move({ type: 'dive', at, block }));
  }

  const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((s, i) => s === b[i]);

  // setView shows the full card in view, Card or TOML: with a stop in the
  // spotlight, its full card opens in it; with none, the overview shows
  // in it. The address keeps the view either way.
  export function setView(view: 'card' | 'toml'): void {
    place.view = view;
    if (place.sel) place.card = true;
    render();
  }

  // B2: drawLayers writes the Show chips into el, one toggle per layer of
  // address.shows, in its order, each pressed while its layer is shown.
  export function drawLayers(el: HTMLElement): void {
    const buttons = el.querySelectorAll<HTMLButtonElement>('button[data-layer]');
    if (buttons.length === address.shows.length) {
      for (const b of buttons) {
        const pressed = String(place.layers.includes(b.dataset.layer || ''));
        if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed);
      }
      return;
    }
    const esc = looprail.escape.esc;
    looprail.markup.put(
      el,
      '<span class="cap" id="lmap-layers-cap">Show</span>' +
        address.shows
          .map((l) => '<button class="lmap-btn chip" type="button" data-layer="' + esc(l.id) + '" aria-pressed="' + place.layers.includes(l.id) + '" title="' + esc(l.says) + '">' + esc(l.name) + '</button>')
          .join(''),
    );
  }

  // setLayer shows the layer id on the line, or stops showing it, in
  // place: the spotlight, the marks of a state key and the full card stay,
  // and the stop in the spotlight stays in view.
  export function setLayer(id: string): void {
    apply(move({ type: 'layer', id }));
  }

  // setState shows the State page at the state key k.
  export function setState(k: string): void {
    place.state = k;
    setPage('state');
  }

  // setTouch marks the steps of the state key k on the Line map and dims
  // the rest, which ends the spotlight; from another page it shows the
  // Line map, as a new entry of the history. For null it clears the
  // marks, in place.
  export function setTouch(k: string | null): void {
    apply(move({ type: 'touch', key: k }));
  }

  // setBlock shows the block of the Setup page a table link names: of the
  // looprail shown, or with at of the looprail at the end of that dive,
  // which holds the table. It is one new entry of the history; the block
  // comes into view and its heading takes the focus.
  export function setBlock(block: string, at: string[] = place.at): void {
    const f = data.at(data.doc(), place.file, at);
    if (!f || !data.blocks(f).includes(block)) return;
    const moved = !same(at, place.at);
    if (moved) {
      place.at = at;
      place.sel = null;
      place.touch = null;
      place.state = null;
    }
    place.page = 'setup';
    place.card = false;
    place.view = 'card';
    place.block = block;
    render(true);
    write(true);
    if (moved) settle(true);
    toBlock(true);
  }

  // toBlock brings the Setup page's block the address names into view, at
  // once, and with focus set puts the focus on its heading.
  function toBlock(focus: boolean): void {
    if (place.page !== 'setup' || !place.block) return;
    const el = [...document.querySelectorAll<HTMLElement>('#lmap-page-setup [data-block]')].find((x) => x.dataset.block === place.block && x.matches('.group'));
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    if (focus) el.querySelector<HTMLElement>(':scope > h3')?.focus({ preventScroll: true });
  }

  // addressOf is the address of the Line map with the stop of key in the
  // spotlight.
  export function addressOf(key: string): string {
    return address.write({ ...place, page: 'map', sel: key, touch: null, card: false }, data.doc());
  }

  // inView brings the stop in the spotlight and its card into view.
  function inView(): void {
    if (place.page !== 'map' || !place.sel) return;
    document.querySelector('#lmap-page-map .spot')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    document.querySelector('#lmap-page-map .st.stop.sel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // write puts place in the address: as a new entry of the history when
  // push is set, else in place of the current one.
  function write(push: boolean): void {
    const hash = address.write(place, data.doc());
    if (hash === location.hash) return;
    if (push) history.pushState(null, '', hash);
    else history.replaceState(null, '', hash);
  }

  // SP9: settle brings what the address points at into view, at once:
  // the top of the page when top is set, then the stop in the spotlight,
  // the State page's key, in the middle of the window, or the Setup
  // page's block.
  export function settle(top: boolean): void {
    if (top) window.scrollTo(0, 0);
    inView();
    if (place.page === 'state' && place.state) {
      const k = place.state;
      [...document.querySelectorAll<HTMLElement>('#lmap-page-state li.skey[data-state]')].find((x) => x.dataset.state === k)?.scrollIntoView({ block: 'center' });
    }
    toBlock(false);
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

  function switchFile(file: string): void {
    if (file === place.file) return;
    place = { ...address.start(data.doc()), file, page: place.page, layers: place.layers };
    render(true);
    write(true);
    settle(true);
  }

  function picker(): void {
    const d = data.doc();
    const files = data.keys(d);
    const dialog = document.querySelector<HTMLDialogElement>('#lmap-picker')!;
    if (files.length < 2) {
      dialog.remove();
      return;
    }
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.id = 'lmap-name';
    document.getElementById('lmap-name')!.replaceWith(trigger);

    const search = dialog.querySelector('input')!;
    const results = document.getElementById('lmap-results')!;
    const status = results.querySelector('[role=status]')!;
    const { open, close } = looprail.kit.headerDialog(trigger, dialog);
    const names = new Set<string>();
    const repeated = new Set<string>();
    for (const file of files) {
      const name = d.files[file].name;
      if (names.has(name)) repeated.add(name);
      names.add(name);
    }
    const rows = files.map((file) => {
      const f = d.files[file];
      const row = document.createElement('button');
      row.type = 'button';
      const label = document.createElement('span');
      label.textContent = f.name;
      if (f.description) {
        const description = document.createElement('small');
        description.textContent = f.description;
        label.append(description);
      }
      if (repeated.has(f.name)) {
        const path = document.createElement('code');
        path.textContent = f.path;
        label.append(path);
      }
      row.append(label);
      row.addEventListener('click', () => {
        close();
        switchFile(file);
      });
      results.append(row);
      return { row, file, text: (f.name + ' ' + (f.description || '')).toLowerCase() };
    });
    const filter = (): void => {
      const query = search.value.trim().toLowerCase();
      for (const { row, text } of rows) row.hidden = !text.includes(query);
      const message = rows.some(({ row }) => !row.hidden) ? '' : 'No matching looprails';
      if (status.textContent !== message) status.textContent = message;
      results.scrollTop = 0;
    };
    // The keyboard can shrink and pan the visual viewport without
    // resizing the layout viewport that positions the fixed dialog.
    const viewport = window.visualViewport;
    const position = (): void => {
      const rect = trigger.getBoundingClientRect();
      const offset = viewport?.offsetTop ?? 0;
      const height = viewport?.height ?? window.innerHeight;
      const top = Math.max(rect.bottom, offset) + 8;
      dialog.style.setProperty('--left', rect.left + 'px');
      dialog.style.setProperty('--top', top + 'px');
      dialog.style.setProperty('--space-below', offset + height - top - 8 + 'px');
      dialog.style.setProperty('--visible-height', height + 'px');
      dialog.style.setProperty('--bottom', Math.max(0, window.innerHeight - height - offset) + 'px');
    };
    trigger.addEventListener('click', () => {
      search.value = '';
      filter();
      for (const { row, file } of rows) row.setAttribute('aria-current', String(file === place.file));
      position();
      open();
      results.scrollTop = 0;
      if (matchMedia('(width > 900px)').matches) search.focus();
    });
    const reposition = (): void => {
      if (dialog.open) position();
    };
    window.addEventListener('resize', reposition);
    viewport?.addEventListener('resize', reposition);
    viewport?.addEventListener('scroll', reposition);
    window.addEventListener('popstate', () => {
      if (dialog.open) close();
    });
    search.addEventListener('input', filter);
    dialog.querySelector('button')!.addEventListener('click', close);
    dialog.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const down = e.key === 'ArrowDown';
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === 'Enter' && e.target === search) {
        rows.find(({ row }) => !row.hidden)?.row.click();
      } else if (down || e.key === 'ArrowUp') {
        e.preventDefault();
        const visible = rows.filter(({ row }) => !row.hidden);
        const i = visible.findIndex(({ row }) => row === e.target);
        const next = down ? i + 1 : i < 0 ? visible.length - 1 : i - 1;
        (visible[next]?.row || search).focus();
      }
    });
  }

  function start(): void {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    looprail.linemap.syntax.hide(data.doc().hidden);
    picker();
    place = address.read(location.hash, data.doc());
    render();
    settle(true);
    document.addEventListener('click', (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !(e.target instanceof Element)) return;
      const t = e.target;
      const nest = t.closest<HTMLElement>('#lmap-page-map .lmap-map button.nest[data-nest]');
      const up = t.closest<HTMLElement>('#lmap-trail [data-at]');
      if (nest || up) {
        e.preventDefault();
        const at = (nest ? nest.dataset.nest : up!.dataset.at) || '';
        dive(at ? at.split('/') : []);
        return;
      }
      const to = t.closest<HTMLElement>('.lmap-head a[data-page]');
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
