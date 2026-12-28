// What the pages' scripts share: a line read out to a screen reader, and
// the copy button of a snippet, which confirms on itself and keeps its
// width. render's looprail.kit.copy does the copying.
namespace looprail.site.snippets {
  let live: HTMLElement | null = null;

  // say reads text out to a screen reader.
  export function say(text: string): void {
    if (!live) {
      live = document.createElement('div');
      live.className = 'vh';
      live.setAttribute('aria-live', 'polite');
      document.body.append(live);
    }
    const region = live;
    region.textContent = '';
    setTimeout(() => {
      region.textContent = text;
    }, 30);
  }

  // copyButton has b copy text() on a click and confirm on itself for a
  // moment, Copied or Not copied, and tells a screen reader so, as the
  // cheat sheet's and the Docs' snippets both did.
  export function copyButton(b: HTMLElement, text: () => string): void {
    const was = b.textContent;
    let t = 0;
    b.addEventListener('click', () => {
      void looprail.kit.copy(text()).then((ok) => {
        b.textContent = ok ? 'Copied' : 'Not copied';
        b.classList.toggle('copied', ok);
        b.classList.toggle('uncopied', !ok);
        say(ok ? 'Copied the snippet' : 'Could not copy');
        clearTimeout(t);
        t = setTimeout(() => {
          b.textContent = was;
          b.classList.remove('copied', 'uncopied');
        }, 1500);
      });
    });
  }

  // textOf is what the copy button of the snippet p copies: its text, with
  // one newline at its end.
  export function textOf(p: HTMLElement): string {
    return (p.textContent || '').replace(/\s+$/, '') + '\n';
  }

  let pen: CanvasRenderingContext2D | null | undefined;

  // fit marks w, a snippet that holds p and its copy button b, over when p
  // is wider than its box, and clash when p's first line reaches the
  // button, so the styles keep the line clear of it: on a phone the
  // button is small and takes a row only when the first line reaches it.
  // It checks on the next frame after p resizes: a class toggled in the
  // observer itself can resize p again and log a loop error.
  export function fit(w: HTMLElement, p: HTMLElement, b: HTMLElement): void {
    if (typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const check = (): void => {
      const over = p.scrollWidth > p.clientWidth + 1;
      if (over !== w.classList.contains('over')) w.classList.toggle('over', over);
      if (pen === undefined) pen = document.createElement('canvas').getContext('2d');
      if (!pen) return;
      const cs = getComputedStyle(p);
      pen.font = cs.fontSize + ' ' + cs.fontFamily;
      const first = (p.textContent || '').split('\n')[0];
      const clash = parseFloat(cs.paddingLeft) + pen.measureText(first).width + 8 > p.clientWidth - b.offsetWidth - 5;
      if (clash !== w.classList.contains('clash')) w.classList.toggle('clash', clash);
    };
    new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(check);
    }).observe(p);
  }
}
