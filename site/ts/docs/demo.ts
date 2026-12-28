// What the cookbook's scripts share: copy buttons, state icons, the Line's
// steps, a step-through player, a terminal that types, and the robot on its
// rail. render's looprail.kit draws the kinds, and site/ts/snippets.ts holds
// the copy button and the fit check of a snippet.
namespace looprail.site.docs.demo {
  const kit = looprail.kit;
  const esc = looprail.escape.esc;

  // reduced is whether the reader asked for less motion.
  export const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // $ is the first element under r, or the document, that s selects: the
  // page's scripts only select what the page holds.
  export function $<E extends Element = HTMLElement>(s: string, r?: ParentNode): E {
    return (r || document).querySelector<E>(s) as E;
  }

  // $$ is every element under r, or the document, that s selects.
  export function $$<E extends Element = HTMLElement>(s: string, r?: ParentNode): E[] {
    return Array.from((r || document).querySelectorAll<E>(s));
  }

  // sti is render's icon of a run state.
  export function sti(state: string): string {
    return '<svg class="sti" viewBox="2 2 28 28" aria-hidden="true" focusable="false"><use href="#st-' + esc(state) + '"/></svg>';
  }

  // Every pre gets a copy button, but a terminal.
  export function snippets(root: ParentNode): void {
    const s = looprail.site.snippets;
    for (const p of $$('pre:not(.term):not(.nocopy)', root)) {
      if (p.parentElement && p.parentElement.classList.contains('snip')) continue;
      const w = document.createElement('div');
      const b = document.createElement('button');
      w.className = 'snip';
      p.before(w);
      w.append(p);
      b.type = 'button';
      b.className = 'btn copy';
      b.textContent = 'Copy';
      b.setAttribute('aria-label', 'Copy this snippet');
      w.append(b);
      s.copyButton(b, () => s.textOf(p));
      // A snippet wider than its box keeps its first line clear of the button.
      s.fit(w, p, b);
    }
  }

  // A table marked stack carries each column's name on its cells, so a
  // phone can show a row as a small card. The roles keep it a table to a
  // screen reader.
  export function labels(root: ParentNode): void {
    for (const t of $$('table.stack', root)) {
      const heads = $$('tr:first-child > th', t).map((h) => h.textContent);
      t.classList.add('lab');
      t.setAttribute('role', 'table');
      $$('tr', t).forEach((r, n) => {
        r.setAttribute('role', 'row');
        if (!n) r.classList.add('hd');
        for (const c of $$('th', r)) c.setAttribute('role', 'columnheader');
        $$('td', r).forEach((c, i) => {
          c.setAttribute('role', 'cell');
          c.dataset.th = heads[i] || '';
        });
      });
      for (const g of $$('tbody', t)) g.setAttribute('role', 'rowgroup');
    }
    // A long name in a table may break after _ . or /, which a phone's
    // styles allow, so a column need not be as wide as the name.
    for (const c of $$('td code', root)) {
      const text = c.textContent || '';
      if (!c.children.length && /[_./]\w/.test(text)) looprail.markup.put(c, esc(text).replace(/([_./])(?=\w)/g, '$1<wbr>'));
    }
  }

  // step is a step as the Line's rows draw it; setStep gives it a state.
  const WORDS: Record<string, string> = {
    pending: 'not started',
    running: 'running',
    passed: 'passed',
    failed: 'failed',
    waiting: 'waiting on you',
    interrupted: 'stopped, checkpoint kept',
    skipped: 'skipped',
    cancelled: 'cancelled',
  };
  const COLOUR: Record<string, string> = {
    waiting: 'asking',
    interrupted: 'asking',
    cancelled: 'skipped',
  };

  export function step(kind: string, name: string): string {
    return '<li class="step st-pending" data-step="' + esc(name) + '">' + kit.mini(kind, 30) + '<span class="nm">' + esc(name) + '</span><span class="sw"></span></li>';
  }

  export function setStep(el: HTMLElement, state: string, word?: string): void {
    if (el.dataset.state === state && el.dataset.word === (word || '')) return;
    el.dataset.state = state;
    el.dataset.word = word || '';
    el.className = 'step st-' + (COLOUR[state] || state) + (state === 'running' || state === 'waiting' ? ' is-active' : '');
    looprail.markup.put($('.sw', el), (state === 'pending' || state === 'skipped' ? '' : sti(state)) + esc(word || WORDS[state]));
    void el.offsetWidth;
    el.classList.add('is-new');
  }

  // fit keeps el as tall as the tallest of the texts it will show, htmls(),
  // at the page's width now and after a resize, so nothing below it moves.
  export function fit(el: HTMLElement, htmls: () => string[]): void {
    const measure = (): void => {
      const c = el.cloneNode(false) as HTMLElement;
      c.removeAttribute('id');
      c.removeAttribute('aria-live');
      c.style.cssText = 'position:absolute;visibility:hidden;min-height:0;box-sizing:border-box;width:' + el.getBoundingClientRect().width + 'px';
      const parent = el.parentNode as ParentNode;
      parent.append(c);
      let max = 0;
      for (const h of htmls()) {
        looprail.markup.put(c, h);
        max = Math.max(max, c.offsetHeight);
      }
      c.remove();
      el.style.minHeight = max + 'px';
    };
    let w = 0;
    let pend = 0;
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => {
        const n = el.getBoundingClientRect().width;
        if (Math.abs(n - w) < 1) return;
        w = n;
        cancelAnimationFrame(pend);
        pend = requestAnimationFrame(measure);
      }).observe(el);
    }
    measure();
    w = el.getBoundingClientRect().width;
  }

  // keep scrolls a figure that is wider than its box, as on a phone, so x
  // of its viewBox is in view.
  export function keep(svg: SVGSVGElement, x: number): void {
    const box = svg.parentNode as HTMLElement;
    if (box.scrollWidth <= box.clientWidth + 1) return;
    const vb = svg.viewBox.baseVal;
    const px = ((x - vb.x) / vb.width) * svg.getBoundingClientRect().width;
    box.scrollTo({ left: px - box.clientWidth / 2, behavior: reduced ? 'auto' : 'smooth' });
  }

  // Step is one step of a player: cap, what happened, and next, what comes.
  export interface Step {
    cap: string;
    next?: string;
  }

  // Player is a player once drawn: go shows step n, and at is the step it
  // shows.
  export interface Player {
    go(n: number): void;
    at(): number;
  }

  // player steps el through a flow. show(i, forward) draws step i whole, so
  // Back and Restart need no undo.
  export function player(el: HTMLElement, steps: Step[], show: (i: number, forward: boolean) => void): Player {
    let i = 0;
    let timer = 0;
    const bar = $('.pl-bar', el);
    const cap = $('.pl-cap', el);
    looprail.markup.put(
      bar,
      '<button class="btn" type="button" data-act="back">Back</button><button class="btn primary" type="button" data-act="next">Next</button>' +
        '<button class="btn" type="button" data-act="play" aria-pressed="false">Play</button><button class="btn" type="button" data-act="reset">Restart</button>' +
        '<span class="pl-dots" aria-hidden="true">' +
        steps.map(() => '<i></i>').join('') +
        '</span><span class="pl-count"></span>',
    );
    const back = $<HTMLButtonElement>('[data-act="back"]', bar);
    const next = $<HTMLButtonElement>('[data-act="next"]', bar);
    const play = $<HTMLButtonElement>('[data-act="play"]', bar);
    const count = $('.pl-count', bar);
    const dots = $$('.pl-dots i', bar);
    const text = (s: Step): string => '<span>' + s.cap + '</span><span class="nx">' + (s.next || '') + '</span>';
    const draw = (forward: boolean): void => {
      back.disabled = i === 0;
      next.disabled = i === steps.length - 1;
      count.textContent = 'Step ' + (i + 1) + ' of ' + steps.length;
      dots.forEach((d, n) => {
        d.className = n < i ? 'on' : n === i ? 'now' : '';
      });
      looprail.markup.put(cap, text(steps[i]));
      show(i, forward);
    };
    fit(cap, () => steps.map(text));
    const stop = (): void => {
      clearInterval(timer);
      timer = 0;
      play.textContent = 'Play';
      play.setAttribute('aria-pressed', 'false');
    };
    const go = (n: number, forward: boolean): void => {
      i = Math.max(0, Math.min(steps.length - 1, n));
      draw(forward);
      if (i === steps.length - 1) stop();
    };
    bar.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('button');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'play') {
        if (timer) {
          stop();
          return;
        }
        if (i === steps.length - 1) go(0, false);
        play.textContent = 'Pause';
        play.setAttribute('aria-pressed', 'true');
        timer = setInterval(() => go(i + 1, true), el.dataset.pace ? +el.dataset.pace : 2600);
        return;
      }
      stop();
      if (act === 'back') go(i - 1, false);
      else if (act === 'next') go(i + 1, true);
      else go(0, false);
    });
    el.addEventListener('keydown', (e) => {
      if ((e.target as Element).closest('input, textarea, select')) return;
      if (e.key === 'ArrowRight') {
        stop();
        go(i + 1, true);
        e.preventDefault();
      } else if (e.key === 'ArrowLeft') {
        stop();
        go(i - 1, false);
        e.preventDefault();
      }
    });
    draw(false);
    return {
      go(n) {
        stop();
        go(n, false);
      },
      at: () => i,
    };
  }

  // A Line is a command the terminal shows and its output, as HTML.
  export type Line = [cmd: string, out: string];

  // terminal gives show(done, cmd, out, type) for pre: the lines of the
  // earlier steps at once, then cmd typed and out, HTML, printed. With
  // reduced motion, or type false, all of it at once.
  export function terminal(pre: HTMLElement): (done: Line[], cmd: string, out: string, type: boolean) => void {
    let t = 0;
    const line = (cmd: string, out: string): string => '<span class="pr">$ </span><span class="cm">' + esc(cmd) + '</span>\n' + (out ? '<span class="out">' + out + '</span>\n' : '');
    return (done, cmd, out, type) => {
      clearTimeout(t);
      const head = done.map((d) => line(d[0], d[1])).join('');
      let n = 0;
      if (reduced || !type) {
        looprail.markup.put(pre, head + line(cmd, out));
        pre.scrollTop = pre.scrollHeight;
        return;
      }
      const tick = (): void => {
        looprail.markup.put(pre, head + '<span class="pr">$ </span><span class="cm">' + esc(cmd.slice(0, n)) + '</span><span class="cur"></span>');
        pre.scrollTop = pre.scrollHeight;
        if (n < cmd.length) {
          n += 2;
          t = setTimeout(tick, 22);
        } else
          t = setTimeout(() => {
            looprail.markup.put(pre, head + line(cmd, out));
            pre.scrollTop = pre.scrollHeight;
          }, 260);
      };
      tick();
    };
  }

  // Rail is a rail once drawn: rebuild draws it again for the sections
  // shown now, with no stop passed.
  export interface Rail {
    rebuild(): void;
  }

  // rail draws one rail down the page's gutter with a stop at each heading
  // of the sections pick() gives, and the robot rides to the section being
  // read. A stop runs while the reader is in its section and has passed
  // once left. With reduced motion the robot goes in hops.
  export function rail(page: HTMLElement, pick: () => HTMLElement[]): Rail {
    // The HTML parser puts an <svg> in the SVG namespace, so the script
    // need not name it.
    const holder = document.createElement('div');
    holder.innerHTML = '<svg></svg>';
    const svg = holder.firstChild as SVGSVGElement;
    let ys: number[] = [];
    let secs: HTMLElement[] = [];
    let cur = -1;
    let y = 0;
    let to = 0;
    let from = 0;
    let t0 = 0;
    let dur = 0;
    let raf = 0;
    let left: Record<number, boolean> = {};
    let bot!: SVGElement;
    let gone!: SVGElement;
    let hot!: SVGElement;
    let stops: SVGElement[] = [];
    let X = 0;
    let builtH = 0;
    let builtW = 0;
    svg.setAttribute('class', 'rail');
    svg.setAttribute('aria-hidden', 'true');
    page.prepend(svg);
    // The robot waits just above a stop, so the stop's icon stays in view.
    const spot = (n: number): number => ys[n] - 27;
    const paint = (): void => {
      const top = Number(svg.dataset.top);
      bot.setAttribute('transform', 'translate(' + X + ' ' + y.toFixed(1) + ')');
      gone.setAttribute('d', 'M' + X + ' ' + top + 'V' + Math.max(top, y).toFixed(1));
      const riding = Math.abs(to - y) > 0.5;
      hot.classList.toggle('off', !riding);
      if (riding) hot.setAttribute('d', 'M' + X + ' ' + y.toFixed(1) + 'V' + to.toFixed(1));
      svg.dataset.y = y.toFixed(1);
      svg.dataset.riding = riding ? '1' : '';
    };
    const mark = (): void => {
      stops.forEach((s, n) => {
        s.setAttribute('class', 'stop st-' + (n === cur ? 'running' : left[n] ? 'passed' : 'pending'));
      });
    };
    const build = (): void => {
      const root = getComputedStyle(document.documentElement);
      const gut = parseFloat(root.getPropertyValue('--gut')) * parseFloat(root.fontSize);
      const small = gut < 60;
      const pr = page.getBoundingClientRect();
      const tiny = gut < 40;
      const off = tiny ? 0 : small ? 21 : 30;
      const sc = small ? 0.72 : 1;
      secs = pick().filter((s) => s.offsetParent !== null);
      if (!secs.length) {
        svg.innerHTML = '';
        return;
      }
      const first = (secs[0].querySelector('.in') || secs[0]).getBoundingClientRect();
      X = first.left - pr.left + gut - (tiny ? 19 : small ? 13 : 20);
      ys = secs.map((s) => {
        const h = s.querySelector('h2') || s;
        return h.getBoundingClientRect().top - pr.top + (h.querySelector('small') ? 34 : 16);
      });
      builtH = page.offsetHeight;
      builtW = page.offsetWidth;
      svg.setAttribute('width', String(X + 30));
      svg.setAttribute('height', String(builtH));
      const top = Math.max(8, ys[0] - 46);
      const end = builtH - 14;
      const out: string[] = [];
      out.push('<path class="e" d="M' + X + ' ' + top + 'V' + end + '"/><path class="e gone" id="rl-gone" d=""/><path class="e hot off" id="rl-hot" d=""/>');
      for (const sy of ys) {
        out.push(
          '<g class="stop st-pending" transform="translate(' +
            X +
            ' ' +
            sy +
            ')"><circle class="ring" r="13"/><circle class="dot" r="6"/><use class="i-run" href="#st-running" x="-10" y="-10" width="20" height="20"/><use class="i-ok" href="#st-passed" x="-10" y="-10" width="20" height="20"/></g>',
        );
      }
      out.push(
        '<g class="bot" id="rl-bot"><line class="axle" x1="0" y1="0" x2="' +
          -off +
          '" y2="0"/><circle class="wheel" r="4.5"/><g transform="translate(' +
          -off +
          ' 0) scale(' +
          sc +
          ')"><rect x="-13" y="-13" width="26" height="26" rx="4" fill="var(--f-agent)"/><path d="M-11 -13H11Q13 -13 13 -11V-6L-13 -9V-11Q-13 -13 -11 -13z" fill="var(--f-cap)"/><circle cx="4" cy="4" r="5" fill="var(--f-eye)"/><circle cx="3.2" cy="4.8" r="2.1" fill="var(--f-pupil)"/></g></g>',
      );
      looprail.markup.put(svg, out.join(''));
      bot = $<SVGElement>('#rl-bot', svg);
      gone = $<SVGElement>('#rl-gone', svg);
      hot = $<SVGElement>('#rl-hot', svg);
      stops = $$<SVGElement>('.stop', svg);
      svg.dataset.top = String(top);
      if (cur >= secs.length) cur = secs.length - 1;
      if (cur < 0) {
        y = top;
        paint();
      } else {
        to = spot(cur);
        if (!raf) y = to;
        paint();
      }
      mark();
    };
    const frame = (now: number): void => {
      let k = Math.min(1, (now - t0) / dur);
      k = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      y = from + (to - from) * k;
      paint();
      raf = k < 1 ? requestAnimationFrame(frame) : 0;
    };
    const go = (n: number): void => {
      if (n === cur || !secs.length) return;
      if (cur >= 0) left[cur] = true;
      cur = n;
      to = spot(n);
      mark();
      svg.dataset.at = String(n);
      if (reduced) {
        cancelAnimationFrame(raf);
        raf = 0;
        y = to;
        paint();
        return;
      }
      from = y;
      t0 = performance.now();
      dur = Math.max(280, Math.min(900, Math.abs(to - from) * 1.1));
      if (!raf) raf = requestAnimationFrame(frame);
    };
    // The reader is in the last section whose top has passed a line 42%
    // down the window, and at the page's foot in the last.
    const where = (): void => {
      if (!secs.length) return;
      const line = innerHeight * 0.42;
      let n = 0;
      secs.forEach((s, i) => {
        if (s.getBoundingClientRect().top <= line) n = i;
      });
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) n = secs.length - 1;
      go(n);
    };
    let pend = 0;
    const later = (): void => {
      if (!pend)
        pend = requestAnimationFrame(() => {
          pend = 0;
          where();
        });
    };
    addEventListener('scroll', later, { passive: true });
    // The rebuild runs on the next frame, as the snippets' check does.
    let grow = 0;
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => {
        cancelAnimationFrame(grow);
        grow = requestAnimationFrame(() => {
          if (page.offsetHeight !== builtH || page.offsetWidth !== builtW) {
            build();
            where();
          }
        });
      }).observe(page);
    }
    build();
    where();
    return {
      rebuild() {
        cur = -1;
        left = {};
        build();
        where();
      },
    };
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
      snippets(document);
      labels(document);
    });
  }
}
