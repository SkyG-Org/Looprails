// live-state-io-legible.ts checks, on the live page of state.toml fed
// live-state-run.ts, that the State part of In and out keeps its text
// readable in both themes, at 4.5 to 1, and never overflows its modal: for
// fix of ticket 415, with its runs and changes, and for ticket, with the
// state of each of its runs. Only a page laid out can say so, so
// TestLiveStateIOIsLegibleInEachTheme runs it in Chromium at a phone's
// width, where the modal is narrowest; live-state-io.ts checks what the
// part says in jsdom.
(() => {
  document.addEventListener('DOMContentLoaded', async () => {
    const L = looprail.live;
    const IO = looprail.io;
    const run: TestStateRun = window.testStateRun;
    await until(() => L.design() && document.body.dataset.rail === 'on', 'the Line view');
    const shown = () => $('.lio-ov:not([hidden]) .lio-body');
    const part = (): HTMLElement | null => {
      const b = shown();
      return b && $('.lio-stpart .lio-state', b);
    };
    const thePart = (): HTMLElement => {
      const p = part();
      check(p, 'no State part');
      return p;
    };
    const ready = () => !!part() && !/Reading/.test(thePart().textContent ?? '');
    const btn = (key: string) => $$('.railhost .line [data-io]').filter((b) => b.dataset.io === key)[0];
    const open = async (key: string) => {
      IO.close(false);
      await until(() => btn(key), 'the In and out button ' + key);
      click(btn(key));
      await until(() => shown(), 'the modal of ' + key);
    };
    const toggle = (key: string) => $(`.railhost .line [data-tog="${key}"]`);
    const tog = async (key: string) => {
      await until(() => toggle(key), 'the toggle ' + key);
      const t = toggle(key);
      check(t, 'no toggle ' + key);
      if (t.dataset.on !== '1') click(t);
      await until(() => toggle(key)?.dataset.on === '1', key + ' open');
    };

    window.searchRecords = run.records;
    await send({
      type: 'snapshot',
      run: { state: 'running', loop: 'ship-tickets' },
      requests: [],
      steps: run.steps,
      states: run.states.map((s) => (s.key === '' ? run.view('', 9.9) : s)),
    });
    await until(() => toggle('r|ticket') || toggle('x|ticket[1]/'), 'the rows of ticket');
    if (toggle('r|ticket')) await tog('r|ticket');
    await tog('x|ticket[1]/');
    await open('io|ticket[1]/fix');
    await until(ready, 'the State part of fix');
    contrast(thePart());
    await open('io|ticket');
    await until(() => part() && $('.lio-st-child', part()), 'the State part of ticket');
    contrast(thePart());
    IO.close(false);
    pass();
  });

  // contrast checks each text of the part in light and dark, at 4.5 to 1,
  // and that it is no wider than the modal.
  function contrast(root: HTMLElement): void {
    type RGBA = [number, number, number, number];
    const rgba = (c: string): RGBA => {
      const n = (c.match(/-?[\d.]+(e-?\d+)?/g) || []).map(Number);
      return c.startsWith('color(') ? [n[0] * 255, n[1] * 255, n[2] * 255, n.length > 3 ? n[3] : 1] : [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
    };
    const over = (top: RGBA | number[], under: number[]): number[] => [0, 1, 2].map((i) => top[i] * (top[3] ?? 1) + under[i] * (1 - (top[3] ?? 1)));
    const lum = (c: number[]) => {
      const f = (v: number) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const background = (e: Element, theme: string): number[] => {
      const layers: RGBA[] = [];
      for (let n: Element | null = e; n && n.nodeType === 1; n = n.parentElement) {
        const c = rgba(getComputedStyle(n).backgroundColor);
        if (c[3] > 0) {
          layers.push(c);
          if (c[3] >= 1) break;
        }
      }
      let base: number[] = theme === 'dark' ? [0, 0, 0] : [255, 255, 255];
      for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
      return base;
    };
    const was = document.documentElement.dataset.theme;
    // The buttons fade to a theme's colours, which the check does not wait
    // for.
    for (const b of $$('.btn', root)) b.style.transition = 'none';
    for (const theme of ['light', 'dark']) {
      document.documentElement.dataset.theme = theme;
      let n = 0;
      for (const e of [root].concat($$('*', root)).filter((e) => [...e.childNodes].some((x) => x.nodeType === 3 && (x.textContent ?? '').trim()))) {
        const st = getComputedStyle(e);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        const bg = background(e, theme);
        const fg = over(rgba(st.color), bg);
        const a = lum(fg);
        const b = lum(bg);
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        check(ratio >= 4.5, theme + ': ' + JSON.stringify((e.textContent ?? '').slice(0, 40)) + ' (' + e.className + ') has a contrast of ' + ratio.toFixed(2));
        n++;
      }
      check(n > 5, theme + ': the contrast checked ' + n + ' texts');
    }
    if (was) document.documentElement.dataset.theme = was;
    else delete document.documentElement.dataset.theme;
    const body = root.closest('.lio-body');
    check(body, 'the State part is in no modal');
    check(
      body.scrollWidth <= body.clientWidth + 1 && $$('*', root).every((e) => e.getBoundingClientRect().right <= body.getBoundingClientRect().right + 1),
      'the State part is wider than the modal: ' + body.scrollWidth + ' > ' + body.clientWidth,
    );
  }
})();
