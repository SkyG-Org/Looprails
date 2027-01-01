// The spec page's contents, search and code tools. The contents fold by
// group, stay as the reader left them and mark the reader's place; the search
// finds every section, card and named table row; each code block gets a copy
// button and each heading a link to itself. render's theme.js keeps the
// theme, and the build colours the code.
namespace looprail.site.guide {
  // An entry is one thing the search finds: a card, a section or heading,
  // or a table row, with its text in lower case beside it.
  export interface Entry {
    kind: string;
    title: string;
    where: string;
    text: string;
    node: HTMLElement;
    rank: number;
    lt: string;
    lx: string;
  }

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string | null, text?: string | null): HTMLElementTagNameMap[K] {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function all<E extends Element = HTMLElement>(sel: string, root?: ParentNode): E[] {
    return Array.from((root || document).querySelectorAll<E>(sel));
  }

  // squash is s with each run of white space one space, and none at its
  // ends.
  export function squash(s: string): string {
    return s.replace(/\s+/g, ' ').trim();
  }

  // textOf is a node's text with a space between its elements, so table
  // cells and headings do not run together.
  export function textOf(node: Node): string {
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    while (walk.nextNode()) parts.push(walk.currentNode.nodeValue || '');
    return squash(parts.join(' '));
  }

  function store(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // The choice lasts until the page reloads.
    }
  }

  // words is what the search box asks for: its words, in lower case.
  export function words(query: string): string[] {
    return query.toLowerCase().split(/\s+/).filter(Boolean);
  }

  // entry is the entry of what node holds, its title and text in lower
  // case beside them.
  function entry(kind: string, title: string, where: string, text: string, node: HTMLElement, rank: number): Entry {
    return { kind, title, where, text, node, rank, lt: title.toLowerCase(), lx: text.toLowerCase() };
  }

  function sectionOf(node: Element): string {
    const s = node.closest('section');
    return (s && s.getAttribute('data-title')) || '';
  }

  // entries is what the search finds in main: every tool, state, event and
  // reply has an entry of its own, then every section and heading, then
  // every table row that names something.
  export function entries(main: ParentNode): Entry[] {
    const out: Entry[] = [];
    all('[data-kind]', main).forEach((n) => {
      out.push(entry(n.getAttribute('data-kind') || '', n.getAttribute('data-name') || '', sectionOf(n), textOf(n.querySelector('.body') || n), n, 0));
    });
    all('section', main).forEach((s) => {
      const heads: HTMLElement[] = [s, ...all('h3[id], h4[id]', s).filter((h) => !h.closest('[data-kind]'))];
      heads.forEach((h) => {
        let text = '';
        let n = h === s ? s.firstElementChild && s.firstElementChild.nextElementSibling : h.nextElementSibling;
        for (; n && !heads.some((x) => x === n) && text.length < 6000; n = n.nextElementSibling) {
          if (!n.hasAttribute('data-kind') && !n.querySelector('[data-kind]') && !n.classList.contains('pager')) text += ' ' + textOf(n);
        }
        const title = s.getAttribute('data-title') || '';
        out.push(entry('Section', h === s ? title : squash((h.textContent || '').replace(/#$/, '')), h === s ? '' : title, squash(text), h, 1));
      });
    });
    all<HTMLTableRowElement>('tbody tr', main).forEach((tr) => {
      if (tr.closest('[data-kind]')) return;
      const first = tr.cells[0] && tr.cells[0].querySelector('code');
      if (!first) return;
      out.push(entry('Row', squash(tr.cells[0].textContent || ''), sectionOf(tr), textOf(tr), tr, 2));
    });
    return out;
  }

  // score is how well e matches words, 0 when one word is in neither its
  // title nor its text: a word that is the whole title counts most, then
  // one that starts a word of it, then one anywhere in it, then one in the
  // text; cards rank above sections, sections above rows.
  export function score(e: Pick<Entry, 'lt' | 'lx' | 'rank'>, words: string[]): number {
    let total = 0;
    for (const w of words) {
      const at = e.lt.indexOf(w);
      if (at === 0 && e.lt.length === w.length) total += 100;
      else if (at >= 0 && (at === 0 || /[^a-z0-9]/.test(e.lt[at - 1]))) total += 60;
      else if (at >= 0) total += 40;
      else if (e.lx.indexOf(w) >= 0) total += 10;
      else return 0;
    }
    return total - e.rank * 8;
  }

  // rank is the entries that match words, best first, at most 40.
  export function rank<E extends Pick<Entry, 'lt' | 'lx' | 'rank'>>(list: E[], words: string[]): E[] {
    return list
      .map((e) => ({ e, s: score(e, words) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 40)
      .map((r) => r.e);
  }

  // marked is text with each word it holds in a mark.
  export function marked(text: string, words: string[]): DocumentFragment {
    const frag = document.createDocumentFragment();
    const low = text.toLowerCase();
    let i = 0;
    while (i < text.length) {
      let best = -1;
      let len = 0;
      words.forEach((w) => {
        const at = low.indexOf(w, i);
        if (at >= 0 && (best < 0 || at < best)) {
          best = at;
          len = w.length;
        }
      });
      if (best < 0) break;
      frag.appendChild(document.createTextNode(text.slice(i, best)));
      frag.appendChild(el('mark', null, text.slice(best, best + len)));
      i = best + len;
    }
    frag.appendChild(document.createTextNode(text.slice(i)));
    return frag;
  }

  // snippet is the line under a result: its text from a little before the
  // first word it holds, or where it is when its text holds none.
  export function snippet(e: Pick<Entry, 'lx' | 'text' | 'where'>, words: string[]): string {
    let at = -1;
    words.forEach((w) => {
      const i = e.lx.indexOf(w);
      if (i >= 0 && (at < 0 || i < at)) at = i;
    });
    if (at < 0) return e.where;
    const from = Math.max(0, at - 40);
    return (from > 0 ? '…' : '') + e.text.slice(from, from + 140);
  }

  function start(): void {
    const q = document.getElementById('q');
    const results = document.getElementById('results');
    const toc = document.getElementById('toc');
    const main = document.getElementById('content');
    const side = document.getElementById('side');
    if (!(q instanceof HTMLInputElement) || !results || !toc || !main || !side) return;
    const box = q;
    const list = results;
    const pane = side;

    // On a narrow screen the contents are a drawer the menu button opens.
    const menu = document.getElementById('menu');
    const setMenu = (open: boolean): void => {
      document.body.classList.toggle('menu-open', open);
      if (menu) menu.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    if (menu) {
      menu.addEventListener('click', () => {
        setMenu(!document.body.classList.contains('menu-open'));
      });
    }
    toc.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('a')) setMenu(false);
    });

    // Groups of the contents fold, and stay as the reader left them.
    let folds: Record<string, unknown> = {};
    try {
      const kept: unknown = JSON.parse(localStorage.getItem('looprail-guide-toc') || '{}');
      folds = kept && typeof kept === 'object' ? (kept as Record<string, unknown>) : {};
    } catch {
      folds = {};
    }
    all<HTMLDetailsElement>('details.group', toc).forEach((g) => {
      const name = g.getAttribute('data-group') || '';
      if (Object.prototype.hasOwnProperty.call(folds, name)) g.open = !!folds[name];
      g.querySelector('summary')?.addEventListener('click', () => {
        setTimeout(() => {
          folds[name] = g.open;
          store('looprail-guide-toc', JSON.stringify(folds));
        }, 0);
      });
    });

    // A table or code block that scrolls sideways takes the keyboard's
    // focus, so it can be scrolled without a mouse, and is a region named
    // for what it holds. A code block takes the name of the figure around
    // it, and the figure gives it back when the block stops scrolling, so a
    // screen reader says the name once.
    const scrollables = (): void => {
      all('.tablewrap, pre', main).forEach((n) => {
        const fig = n.classList.contains('tablewrap') ? null : n.closest('figure.code');
        if (fig && !fig.hasAttribute('data-label')) fig.setAttribute('data-label', fig.getAttribute('aria-label') || '');
        if (n.scrollWidth > n.clientWidth + 1) {
          n.setAttribute('tabindex', '0');
          n.setAttribute('role', 'region');
          if (n.classList.contains('tablewrap')) {
            const head = n.querySelector('thead tr');
            n.setAttribute('aria-label', 'Table' + (head ? ': ' + squash(head.textContent || '') : ''));
          } else {
            n.setAttribute('aria-label', (fig && fig.getAttribute('data-label')) || 'Code');
            if (fig) fig.removeAttribute('aria-label');
          }
        } else if (n.getAttribute('tabindex') === '0') {
          n.removeAttribute('tabindex');
          n.removeAttribute('role');
          n.removeAttribute('aria-label');
          const label = fig && fig.getAttribute('data-label');
          if (fig && label) fig.setAttribute('aria-label', label);
        }
      });
    };
    scrollables();
    window.addEventListener('resize', scrollables);

    // Each code block's button copies its code and says Copied for a moment.
    all('pre', main).forEach((pre) => {
      const b = el('button', 'copy', 'Copy');
      b.type = 'button';
      b.addEventListener('click', () => {
        const code = pre.querySelector('code');
        if (!navigator.clipboard || !code) return;
        void navigator.clipboard.writeText(code.textContent || '').then(() => {
          b.textContent = 'Copied';
          setTimeout(() => {
            b.textContent = 'Copy';
          }, 1200);
        });
      });
      pre.appendChild(b);
    });

    // Each heading gets a link to itself.
    all('section > h2, h3[id], h4[id]', main).forEach((h) => {
      const id = h.id || (h.parentElement && h.parentElement.id);
      if (!id) return;
      const a = el('a', 'hash', '#');
      a.href = '#' + id;
      a.setAttribute('aria-label', 'Link to this heading');
      h.appendChild(a);
    });

    // The reader's place in the contents.
    const links: Record<string, HTMLAnchorElement> = {};
    all<HTMLAnchorElement>("a[href^='#']", toc).forEach((a) => {
      links[(a.getAttribute('href') || '').slice(1)] = a;
    });
    const marks = Object.keys(links)
      .map((id) => document.getElementById(id))
      .filter((m): m is HTMLElement => !!m);
    let current = '';
    const spy = (): void => {
      const line = 110;
      let found: HTMLElement | undefined = marks[0];
      for (const m of marks) {
        if (m.getBoundingClientRect().top <= line) found = m;
        else break;
      }
      if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 2) {
        found = marks[marks.length - 1];
      }
      if (!found || found.id === current) return;
      current = found.id;
      all('a.here', toc).forEach((a) => {
        a.classList.remove('here');
      });
      all('li.open', toc).forEach((li) => {
        li.classList.remove('open');
      });
      const a = links[current];
      a.classList.add('here');
      let top = a.closest('li');
      if (top && top.parentElement && top.parentElement.classList.contains('sub')) top = top.parentElement.closest('li');
      if (top) {
        top.classList.add('open');
      }
      const group = a.closest('details');
      if (group && !group.open) group.open = true;
      top?.querySelector('a')?.classList.add('here');
      const at = a.getBoundingClientRect();
      const frame = pane.getBoundingClientRect();
      if (at.top < frame.top + 8 || at.bottom > frame.bottom - 8) {
        pane.scrollTop += at.top - frame.top - frame.height / 2;
      }
    };
    marks.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    let queued = false;
    window.addEventListener(
      'scroll',
      () => {
        if (queued) return;
        if (typeof requestAnimationFrame !== 'function') {
          spy();
          return;
        }
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          spy();
        });
      },
      { passive: true },
    );
    window.addEventListener('resize', spy);
    spy();

    // Search: the box finds what entries lists, and the arrows, Enter and
    // Escape pick, go to and close its results.
    const index = entries(main);
    let shown: Entry[] = [];
    let picked = 0;
    const pick = (i: number): void => {
      picked = i;
      all('a', list).forEach((a, n) => {
        a.setAttribute('aria-selected', n === i ? 'true' : 'false');
        if (n !== i) return;
        if (a.offsetTop < list.scrollTop) list.scrollTop = a.offsetTop;
        const over = a.offsetTop + a.offsetHeight - list.clientHeight;
        if (over > list.scrollTop) list.scrollTop = over;
      });
    };
    const close = (): void => {
      list.hidden = true;
    };
    const go = (e: Entry): void => {
      close();
      box.blur();
      setMenu(false);
      const target = e.node.id ? e.node : e.node.closest<HTMLElement>('[id]');
      const details = e.node.closest('details:not([open])');
      if (details instanceof HTMLDetailsElement) details.open = true;
      if (e.node.id) history.replaceState(null, '', '#' + e.node.id);
      if (typeof e.node.scrollIntoView === 'function') e.node.scrollIntoView({ block: e.kind === 'Row' ? 'center' : 'start' });
      const flash = e.kind === 'Section' ? target : e.node;
      if (!flash) return;
      flash.classList.remove('flash');
      void flash.offsetWidth;
      flash.classList.add('flash');
    };
    const search = (): void => {
      const asked = words(box.value);
      list.textContent = '';
      shown = [];
      if (!asked.length) return close();
      shown = rank(index, asked);
      if (!shown.length) list.appendChild(el('p', 'none', 'Nothing matches.'));
      shown.forEach((e, i) => {
        const a = el('a');
        a.href = '#' + (e.node.id || '');
        a.setAttribute('role', 'option');
        const wrap = el('span');
        wrap.appendChild(el('span', 'badge ' + e.kind.toLowerCase().split(' ')[0], e.kind));
        a.appendChild(wrap);
        const t = el('span', 't');
        t.appendChild(marked(e.title, asked));
        a.appendChild(t);
        const w = el('span', 'w');
        w.appendChild(marked(snippet(e, asked), asked));
        a.appendChild(w);
        a.addEventListener('click', (ev) => {
          ev.preventDefault();
          go(e);
        });
        a.addEventListener('mousemove', () => {
          if (picked !== i) pick(i);
        });
        list.appendChild(a);
      });
      list.hidden = false;
      list.scrollTop = 0;
      if (shown.length) pick(0);
    };
    box.addEventListener('input', search);
    box.addEventListener('focus', () => {
      if (box.value.trim()) search();
    });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && shown.length) {
        e.preventDefault();
        pick((picked + 1) % shown.length);
      } else if (e.key === 'ArrowUp' && shown.length) {
        e.preventDefault();
        pick((picked + shown.length - 1) % shown.length);
      } else if (e.key === 'Enter' && shown[picked]) {
        e.preventDefault();
        go(shown[picked]);
      } else if (e.key === 'Escape') {
        close();
        box.blur();
      }
    });
    document.addEventListener('click', (e) => {
      if (!(e.target instanceof Element && e.target.closest('.search'))) close();
    });
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement ? document.activeElement.tagName : '');
      if ((e.key === '/' && !typing) || (e.key === 'k' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        setMenu(true);
        box.focus();
        box.select();
      }
    });
  }

  if (typeof document !== 'undefined') start();
}
