// The looprail chooser: in a folder's page, the looprail's name in the
// header opens a sheet that lists every looprail, with a search box. While
// searching, names that match come first, then descriptions that match,
// then looprails whose steps or briefs match.
namespace looprail.chooser {
  // An item is one looprail the chooser lists. text is what its steps say,
  // read the first time a search needs it.
  interface Item {
    id: string;
    name: string;
    sum: string;
    steps: string;
    by: string[];
    text: string | null;
  }

  looprail.kit.ready(() => {
    const found = document.getElementById('lrpick');
    if (!found || !looprail.kit) return;
    const sheet: HTMLElement = found;
    const foundList = looprail.dom.one(sheet, '.lrpick-list');
    const foundQ = looprail.dom.one(sheet, '.lrpick-q', HTMLInputElement);
    if (!foundList || !foundQ) return;
    const list: HTMLElement = foundList;
    const q: HTMLInputElement = foundQ;
    let opener: HTMLElement | null = null;
    function txt(el: Element | null): string {
      return el ? (el.textContent ?? '').replace(/\s+/g, ' ').trim() : '';
    }

    // stepsText is what a looprail's steps say: their names, descriptions
    // and briefs, as the outline filter searches them.
    function stepsText(id: string): string {
      const view = Array.from(document.querySelectorAll<HTMLElement>('.view[data-view]')).filter((v) => v.dataset.view === id)[0];
      if (!view) return '';
      const parts = Array.from(view.querySelectorAll<HTMLElement>('.tree li[data-text]')).map((li) => li.dataset.text ?? '');
      view.querySelectorAll('.cards .brieftext').forEach((b) => {
        parts.push((b.textContent ?? '').toLowerCase());
      });
      return parts.join('\n');
    }

    const items: Item[] = Array.from(document.querySelectorAll('#index a.wf')).map((a) => {
      const by: string[] = [];
      const id = (a.getAttribute('href') ?? '').slice(1).split('~')[0];
      a.querySelectorAll('.wfrunby code').forEach((c) => {
        const t = txt(c);
        if (by.indexOf(t) < 0) by.push(t);
      });
      return { id, name: txt(a.querySelector('.wfname')), sum: txt(a.querySelector('.wfdesc')), steps: txt(a.querySelector('.counts .total')), by, text: null };
    });

    function rank(it: Item, f: string): number {
      const n = it.name.toLowerCase();
      if (n.indexOf(f) === 0) return 0;
      if (n.indexOf(f) > 0) return 1;
      if (it.sum.toLowerCase().indexOf(f) >= 0) return 2;
      if (it.text === null) it.text = stepsText(it.id);
      return it.text.indexOf(f) >= 0 ? 3 : -1;
    }

    const { el, frag } = looprail.dom;

    function row(it: Item, here: boolean): HTMLAnchorElement {
      return el(
        'a',
        { class: ['lrpick-row', here && 'is-here'], href: '#' + encodeURIComponent(it.id) + '~line', attrs: { 'aria-current': here && 'page' } },
        el('span', { class: 'lrpick-l1' }, el('span', { class: 'lrpick-name' }, it.name), here && el('span', { class: 'lrpick-here' }, 'showing'), el('span', { class: 'lrpick-n' }, it.steps)),
        it.sum ? el('span', { class: 'lrpick-sum' }, it.sum) : null,
        it.by.length > 0 &&
          el(
            'span',
            { class: 'lrpick-by' },
            'Used by ',
            it.by.map((b, i) => [i ? ', ' : '', el('b', null, b)]),
          ),
      );
    }

    function show(): void {
      const f = q.value.trim().toLowerCase();
      const here = document.body.dataset.lr;
      const rows = (a: Item[]): HTMLAnchorElement[] => a.map((it) => row(it, it.id === here));
      if (f) {
        const hits = items
          .map((it) => ({ it, r: rank(it, f) }))
          .filter((x) => x.r >= 0)
          .sort((x, y) => x.r - y.r || x.it.name.localeCompare(y.it.name))
          .map((x) => x.it);
        list.replaceChildren(frag(hits.length ? rows(hits) : el('p', { class: 'lrpick-none' }, 'No looprail matches.')));
      } else {
        const top = items.filter((it) => !it.by.length);
        const used = items.filter((it) => it.by.length);
        list.replaceChildren(
          frag(
            el('a', { class: 'lrpick-row lrpick-home', href: '#index' }, '‹ All looprails, as cards'),
            top.length > 0 && [el('h3', null, 'Top level'), rows(top)],
            used.length > 0 && [el('h3', null, 'Used inside other looprails'), rows(used)],
          ),
        );
      }
    }

    function open(from: HTMLElement | null): void {
      opener = from || null;
      q.value = '';
      show();
      sheet.hidden = false;
      list.scrollTop = 0;
      const here = list.querySelector('.is-here');
      if (here) here.scrollIntoView({ block: 'nearest' });
      if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) q.focus();
      else sheet.querySelector<HTMLElement>('.lrpick-x')?.focus({ preventScroll: true });
    }
    function close(back: boolean): void {
      if (sheet.hidden) return;
      sheet.hidden = true;
      if (back && opener) opener.focus({ preventScroll: true });
      opener = null;
    }

    document.addEventListener('click', (e) => {
      const t = looprail.dom.asElement(e.target, Element);
      if (!t) return;
      const o = t.closest<HTMLElement>('.lrpick-open');
      if (o) {
        e.preventDefault();
        open(o);
        return;
      }
      if (sheet.hidden) return;
      if (t.closest('.lrpick-x') || t.classList.contains('lrpick-scrim')) close(true);
      else if (t.closest('.lrpick-row')) close(false);
    });
    q.addEventListener('input', show);
    q.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const r = list.querySelector<HTMLElement>('.lrpick-row:not(.lrpick-home)');
      if (r) r.click();
    });
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && !sheet.hidden) {
          e.preventDefault();
          e.stopPropagation();
          close(true);
        }
      },
      true,
    );
    window.addEventListener('hashchange', () => {
      close(false);
    });
  });
}
