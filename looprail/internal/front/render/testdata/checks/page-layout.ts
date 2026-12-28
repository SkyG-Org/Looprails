// page-layout.ts checks what only a layout and the sheets show of the
// folder's page looprail render writes, and marks the body
// data-test="passed" when every check holds: the background with no look
// chosen; the Line's two return paths in lanes that do not cross; the
// panel of a looprail step opened in place; the list of the steps beside a
// step's details on a desktop, over them on a phone, and hiding to a strip;
// the backgrounds the Theme dialog's choices give; and, once dark, moss
// and deuteranopia are chosen, that a fresh copy in the same browser
// applies them before the page paints. It is a static page, with no live
// prelude, so the check brings its own helpers. TestPageLayoutInTheBrowser
// runs it in Chromium at a phone's width and a desktop's; page.ts checks
// the rest in jsdom.
(() => {
  window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
  window.addEventListener('error', (e) => {
    document.body.dataset.failure = e.message + ' at ' + e.lineno;
  });
  const query = new URLSearchParams(location.search);
  document.addEventListener('DOMContentLoaded', async () => {
    // The look the head script applied, before the page's own scripts ran.
    const root = document.documentElement;
    const startLook = { theme: root.dataset.theme || '', palette: root.dataset.palette || '', vision: root.dataset.vision || '' };
    const check: (ok: unknown, message: string) => asserts ok = (ok, message) => {
      if (!ok) throw Error(message);
    };
    const until = async (ok: () => unknown, what: string) => {
      for (const end = Date.now() + 3000; !ok(); ) {
        if (Date.now() > end) throw Error('timed out waiting for ' + what);
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    };
    const $ = (sel: string, el?: ParentNode | null) => (el || document).querySelector<HTMLElement>(sel);
    const $$ = (sel: string, el?: ParentNode | null) => [...(el || document).querySelectorAll<HTMLElement>(sel)];
    const must = <T>(v: T | null | undefined, what: string): T => {
      check(v, what + ' is not there');
      return v;
    };
    const text = (e: Element | null | undefined) => e?.textContent ?? '';
    const shown = (e: Element | null | undefined): e is HTMLElement => !!e && e.getClientRects().length > 0;
    const go = async (hash: string) => {
      location.hash = hash;
      await new Promise((resolve) => setTimeout(resolve, 50));
    };
    const click = (e: Element | null | undefined) => {
      check(e, 'nothing to click');
      e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    };
    const bg = () => getComputedStyle(document.body).backgroundColor;

    // returnPaths reads each on_fail path of the line: its gutter lane and
    // the heights it leaves and arrives at.
    type Path = { from: number; lane: number; to: number };
    const returnPaths = (): Path[] =>
      $$('.rl-svg path.e.fail').map((p) => {
        const n = (p.getAttribute('d')?.match(/-?[\d.]+/g) ?? []).map(Number);
        return { from: n[1], lane: n[3], to: n[9] };
      });
    const noneCross = (paths: Path[]) => {
      for (const p of paths)
        for (const q of paths) {
          if (p === q || p.lane <= q.lane) continue;
          const lo = Math.min(p.from, p.to);
          const hi = Math.max(p.from, p.to);
          check(!(q.from > lo && q.from < hi) && !(q.to > lo && q.to < hi), 'the return paths cross: ' + JSON.stringify(paths));
        }
    };

    try {
      if (query.get('phase') === 'reload') {
        // The parent saved the choice, which a document in another process of
        // the browser does not always see: then the frame saves it itself and
        // loads again, so the look is judged on a load that found it saved.
        const tries = Number(query.get('tries') || 0);
        const stored = localStorage.getItem('looprail-theme-style');
        if (stored !== 'moss' && tries < 3) {
          localStorage.setItem('looprail-theme', 'dark');
          localStorage.setItem('looprail-theme-style', 'moss');
          localStorage.setItem('looprail-color-vision', 'deuteranopia');
          location.replace('?phase=reload&tries=' + (tries + 1));
          return;
        }
        parent.postMessage({ look: startLook, background: bg(), stored, tries }, '*');
        return;
      }
      // This listener runs before the page's own, which route the page.
      await new Promise((resolve) => setTimeout(resolve, 0));
      check(!startLook.theme && !root.dataset.theme, 'a look is set with no choice saved: ' + JSON.stringify(startLook));
      check(bg() === 'rgb(255, 250, 240)', 'with no choice the page does not follow the light device: ' + bg());

      // The line's two return paths do not cross, the shorter innermost.
      await go('ship~line');
      await until(() => document.body.dataset.rail === 'on', 'the Line view');
      await until(() => returnPaths().length > 0, 'the return paths drawn');
      const paths = returnPaths();
      check(paths.length === 2, 'the line draws ' + paths.length + ' return paths');
      noneCross(paths);
      check(paths[0].lane > paths[1].lane, 'the shorter return path is not innermost');

      // A looprail step opened in place has its panel on the tracks.
      const stop = (name: string) => must($$('.rl-item').find((e) => text($('.rl-name', e)) === name), 'the stop ' + name);
      click($('[data-act="here"]', stop('docs')));
      await until(() => $('.rl-svg .rl-prect'), 'the panel of the looprail opened in place');

      // A step's details sit beside the list of the steps on a desktop, and
      // under it on a phone, where Show steps opens it and the scrim closes
      // it; on a desktop the list hides to a strip and comes back.
      await go('ship~join');
      await until(() => document.body.dataset.mode === 'detail', 'the card of join from its address');
      const view = must($('.view[data-view="ship"]'), 'the view of ship');
      const outline = $('.outline', view);
      const wide = innerWidth >= 900;
      check(shown(outline) === wide, 'the step list ' + (wide ? 'does not show beside' : 'covers') + ' the details');
      const showSteps = $('.detail-tools [data-panel]', view);
      check(shown(showSteps) === !wide, 'the Show steps button ' + (wide ? 'shows on a desktop' : 'is missing on a phone'));
      if (!wide) {
        click(showSteps);
        check(shown(outline), 'Show steps did not open the step list');
        click(must($('.scrim'), 'the scrim'));
        check(!shown(outline), 'the scrim did not close the step list');
      } else {
        click($('.panebtn[data-pane="left"]', view));
        check($('.filter', view)?.getClientRects().length === 0 && shown($('.panebtn[data-pane="left"]', view)), 'the step list did not hide to a strip');
        click($('.panebtn[data-pane="left"]', view));
        check(shown($('.filter', view)), 'the step list did not come back');
      }
      click($('.detail-back', view));
      await until(() => document.body.dataset.mode === 'line', 'Back to the line');

      // Each choice of the Theme dialog gives the page its background, and
      // the correction for colour vision moves the kinds alone.
      const themeOpener = must($('#theme-open'), 'the Theme button');
      const themeDialog = must($('#theme-dialog'), 'the Theme dialog') as HTMLDialogElement;
      click(themeOpener);
      check(themeDialog.open, 'the Theme dialog did not open');
      const pick = (choice: string, value: string) => {
        const s = must($('#thm-' + choice), 'the choice ' + choice) as HTMLSelectElement;
        s.value = value;
        s.dispatchEvent(new Event('change', { bubbles: true }));
      };
      pick('mode', 'dark');
      check(bg() === 'rgb(31, 22, 17)', 'Dark did not show: ' + bg());
      pick('style', 'moss');
      check(bg() === 'rgb(22, 24, 15)', 'Moss did not show: ' + bg());
      const fill = getComputedStyle(root).getPropertyValue('--f-agent').trim();
      pick('vision', 'deuteranopia');
      check(getComputedStyle(root).getPropertyValue('--f-agent').trim() !== fill && bg() === 'rgb(22, 24, 15)', 'the correction did not move the kinds alone');
      click($('.thm-foot [data-thm-close]', themeDialog));
      await until(() => !themeDialog.open, 'Done closing the dialog');

      // Load the rendered file again in this session, so the new document
      // reads the choice without racing a browser shutdown and profile
      // flush.
      const frame = document.createElement('iframe');
      type Saved = { look: typeof startLook; background: string };
      const loaded = new Promise<Saved>((resolve) => {
        window.addEventListener('message', function onTheme(event) {
          if (event.source !== frame.contentWindow) return;
          window.removeEventListener('message', onTheme);
          resolve(event.data as Saved);
        });
      });
      frame.src = '?phase=reload';
      document.body.appendChild(frame);
      const saved = await loaded;
      check(
        saved.look.theme === 'dark' && saved.look.palette === 'moss' && saved.look.vision === 'deuteranopia',
        'the look chosen did not survive the reload: ' + JSON.stringify(saved),
      );
      check(saved.background === 'rgb(22, 24, 15)', 'the reloaded page did not apply dark moss: ' + saved.background);
      document.body.dataset.test = 'passed';
    } catch (e) {
      document.body.dataset.failure = e instanceof Error ? e.message : String(e);
    }
  });
})();
