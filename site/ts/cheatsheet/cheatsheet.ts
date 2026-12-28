// The cheat sheet: a click copies a command or a snippet, the chips show one
// part, the box finds a word, and the print button prints the sheet. The
// script runs after the page, at the end of the body.
namespace looprail.site.cheatsheet {
  const snippets = looprail.site.snippets;

  function $<E extends Element = HTMLElement>(s: string, r?: ParentNode): E | null {
    return (r || document).querySelector<E>(s);
  }
  function $$<E extends Element = HTMLElement>(s: string, r?: ParentNode): E[] {
    return Array.from((r || document).querySelectorAll<E>(s));
  }

  // words is what the box asks for: its words, in lower case.
  export function words(query: string): string[] {
    return query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  }

  // has is whether text, in lower case, holds every word, and there is one.
  export function has(text: string, words: string[]): boolean {
    return !!words.length && words.every((w) => text.indexOf(w) >= 0);
  }

  // found is the line under the box: how many rows match the words asked
  // for, of which there are asked.
  export function found(asked: number, hits: number): string {
    if (!asked) return '';
    return hits ? hits + (hits === 1 ? ' match' : ' matches') + '. Enter goes to the first.' : 'Nothing matches.';
  }

  // breaks is a long name in the parts it may break between: after _ . or
  // /, before a word's character.
  export function breaks(name: string): string[] {
    return name.split(/(?<=[_./])(?=\w)/);
  }

  // A row is a command with its line, a table's row, a snippet or a note.
  function rows(sec: Element): Element[][] {
    const out: Element[][] = [];
    $$('dt', sec).forEach((dt) => {
      const dd = dt.nextElementSibling;
      out.push(dd ? [dt, dd] : [dt]);
    });
    $$('tr, .snip, p, .states', sec).forEach((el) => {
      if (!el.querySelector('th')) out.push([el]);
    });
    return out;
  }

  function start(): void {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const secs = $$('.cs');
    const q = $<HTMLInputElement>('#sq');
    const toast = $('#toast');
    let group = '';
    let tt = 0;
    if (!q) return;
    const box = q;

    // A snippet's button copies it and confirms on itself, keeping its
    // width. A snippet wider than its box keeps its first line clear of
    // the button; on a phone the button is small and takes a row only when
    // the first line reaches it.
    $$('.snip').forEach((w) => {
      const p = $('pre', w);
      const b = $('.copy', w);
      if (!p || !b) return;
      snippets.copyButton(b, () => snippets.textOf(p));
      snippets.fit(w, p, b);
    });

    // A long name in a table may break after _ . or /, which a phone's
    // styles allow, so a column need not be as wide as the name.
    $$('td code').forEach((c) => {
      const name = c.textContent || '';
      if (c.children.length || !/[_./]\w/.test(name)) return;
      const parts = breaks(name);
      c.textContent = '';
      parts.forEach((part, i) => {
        if (i) c.append(document.createElement('wbr'));
        c.append(part);
      });
    });

    $('#grid')?.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLElement>('.cmd') : null;
      if (!b) return;
      const text = (b.textContent || '').trim().replace(/\s+/g, ' ');
      void looprail.kit.copy(text).then((ok) => {
        $$('.cmd.copied').forEach((x) => {
          x.classList.remove('copied');
        });
        if (ok) {
          void b.offsetWidth;
          b.classList.add('copied');
        }
        if (toast) {
          toast.textContent = ok ? 'Copied: ' + text : 'Could not copy';
          toast.classList.add('on');
        }
        snippets.say(ok ? 'Copied ' + text : 'Could not copy');
        clearTimeout(tt);
        tt = setTimeout(() => {
          toast?.classList.remove('on');
          b.classList.remove('copied');
        }, 1500);
      });
    });

    // find marks the rows that hold every word, fades the parts with none
    // and says how many there are, giving the first row shown.
    const find = (): Element | null => {
      const asked = words(box.value);
      let hits = 0;
      let first: Element | null = null;
      secs.forEach((sec) => {
        let any = false;
        const title = has(($('h2', sec)?.textContent || '').toLowerCase(), asked);
        rows(sec).forEach((r) => {
          const text = r
            .map((el) => el.textContent)
            .join(' ')
            .toLowerCase();
          const hit = has(text, asked);
          r.forEach((el) => {
            el.classList.toggle('hit', hit);
          });
          if (hit) {
            any = true;
            if (!sec.hidden) {
              hits++;
              first = first || r[0];
            }
          }
        });
        sec.classList.toggle('miss', !!asked.length && !any && !title);
      });
      const line = $('#found');
      if (line) line.textContent = found(asked.length, hits);
      return first;
    };
    const show = (): void => {
      secs.forEach((s) => {
        s.hidden = !!group && s.dataset.g !== group;
      });
      find();
    };
    box.addEventListener('input', find);
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const first = find();
      if (!first) return;
      if (typeof first.scrollIntoView === 'function') {
        first.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
      }
      const b = first.querySelector<HTMLElement>('.cmd');
      if (b) b.focus({ preventScroll: true });
    });
    const chips = $$('.find .chips .btn[data-g]');
    chips.forEach((b) => {
      b.addEventListener('click', () => {
        group = b.dataset.g || '';
        chips.forEach((x) => {
          x.setAttribute('aria-pressed', String(x === b));
        });
        show();
      });
    });
    $('#print')?.addEventListener('click', () => {
      print();
    });
    document.addEventListener('keydown', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (e.key === '/' && !target?.closest('input, textarea')) {
        box.focus();
        e.preventDefault();
      }
      if (e.key === 'Escape' && target === box) {
        box.value = '';
        find();
      }
    });
  }

  if (typeof document !== 'undefined') start();
}
