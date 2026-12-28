// page.ts drives the page looprail render writes and marks the body
// data-test="passed" when every check holds. The page is the fixtures'
// folder, or with ?page=file ship.toml alone. It is a static page, with no
// live prelude, so the check brings its own helpers. TestPageInTheBrowser
// runs it in jsdom on both pages, at a phone's width and a desktop's,
// where what shows is what the attributes and modes the scripts set say.
// TestPageLayoutInTheBrowser runs it on the folder in Chromium too, where
// it also checks what only a layout and the sheets show: the colours the
// look gives, the return paths that do not cross, the step list beside or
// over the details, and, after the folder's run ends with dark, moss and
// deuteranopia chosen in the Theme dialog, that a fresh copy in the same
// browser applies the saved choice before the page paints.
(() => {
  // layout says the page is drawn with its sheets, in a browser, not in
  // jsdom, which draws nothing.
  const layout = !document.documentElement.hasAttribute('data-component');
  window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
  window.addEventListener('error', (e) => {
    document.body.dataset.failure = e.message + ' at ' + e.lineno;
  });
  if (!layout) {
    // jsdom has no modal dialog, which the Theme dialog is.
    const dialog = HTMLDialogElement.prototype;
    dialog.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    dialog.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
    if (!('open' in dialog)) {
      Object.defineProperty(dialog, 'open', {
        get(this: HTMLDialogElement) {
          return this.hasAttribute('open');
        },
      });
    }
  }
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
    // shown says e shows: in a browser it has a box, in jsdom it lies in
    // nothing hidden.
    const shown = (e: Element | null | undefined): e is HTMLElement => !!e && (layout ? e.getClientRects().length > 0 : !e.closest('[hidden]'));
    const go = async (hash: string) => {
      location.hash = hash;
      await new Promise((resolve) => setTimeout(resolve, 50));
    };
    const click = (e: Element | null | undefined) => {
      check(e, 'nothing to click');
      e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    };

    // noGraph checks the page draws no graph and offers no view but the Line.
    const noGraph = () => {
      check(!$('svg.flow') && !$('.flow .node') && !$('.stage') && !$('.side'), 'the page still draws the graph');
      check(!$('button[data-mode]') && !$('.workspace-nav'), 'the page still offers a switch between views');
      check(!('graph' in looprail) && !('node' in looprail.kit) && !('size' in looprail.kit), 'a script still draws the graph');
      check($$('.stepdata li[data-id]').length > 0, 'the page has no steps for the line to read');
    };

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
        parent.postMessage({ look: startLook, background: getComputedStyle(document.body).backgroundColor, stored, tries }, '*');
        return;
      }
      // This listener runs before the page's own, which route the page.
      await new Promise((resolve) => setTimeout(resolve, 0));
      check(
        !startLook.theme && !startLook.palette && !startLook.vision && !root.dataset.theme,
        'a look is set with no choice saved: ' + JSON.stringify(startLook),
      );
      if (layout) check(getComputedStyle(document.body).backgroundColor === 'rgb(255, 250, 240)', 'with no choice the page does not follow the light device');
      noGraph();
      // The elements a rendered page shares with the live page are found by
      // their data-el, and a folder's chooser too.
      for (const name of ['header', 'version', 'line', 'outline', 'detail', 'setup'].concat(query.get('page') === 'file' ? [] : ['chooser'])) {
        check($('[data-el="' + name + '"]'), 'no element is found by data-el="' + name + '"');
      }

      if (query.get('page') === 'file') {
        check(!$('#lrpick') && !$('.lrpick-open'), 'a single looprail has a chooser');
        await until(() => document.body.dataset.rail === 'on', 'the line of the looprail');
        check($$('.rl-list > .rl-item, .rl-list > .rl-split').length > 0, 'the line of a single looprail is empty');
        check($('.rl-split'), 'the clean split is not drawn as lanes');
        document.body.dataset.test = 'passed';
        return;
      }

      // The chooser lists every looprail, and while searching ranks names,
      // then descriptions, then what the steps and their briefs say.
      check(document.body.dataset.mode === 'index' && shown($('#index')), 'the folder page does not open on its index');
      await go('ship~line');
      await until(() => document.body.dataset.rail === 'on', 'the Line view');
      const opener = $$('.lrpick-open').find(shown);
      click(opener);
      const picker = must($('#lrpick'), 'the chooser');
      check(!picker.hidden, 'the chooser did not open');
      const names = () => $$('#lrpick .lrpick-row:not(.lrpick-home) .lrpick-name').map((e) => e.textContent);
      check(JSON.stringify(names()) === '["fanout","ship","docs"]', 'the chooser lists ' + names());
      check(text($('#lrpick .is-here .lrpick-name')) === 'ship', 'the chooser does not mark the looprail showing');
      const search = async (words: string) => {
        const q = must($('.lrpick-q'), 'the search of the chooser') as HTMLInputElement;
        q.value = words;
        q.dispatchEvent(new Event('input'));
        return names();
      };
      check(JSON.stringify(await search('doc')) === '["docs","ship"]', 'searching doc finds ' + names());
      check(JSON.stringify(await search('reports')) === '["fanout"]', 'searching a description finds ' + names());
      check(JSON.stringify(await search('keep it small')) === '["ship"]', 'searching a brief finds ' + names());
      click($('.lrpick-x'));
      check(picker.hidden, 'the chooser did not close');

      // The line: inputs, a clean split into lanes, two return paths that do
      // not cross, and a looprail step that opens in place or is gone into.
      const items = () =>
        $$('.rl-list > .rl-item, .rl-list > .rl-split').map((e) =>
          e.matches('.rl-split')
            ? '[' +
              $$('.rl-lane', e)
                .map((l) => $$('.rl-name', l).map(text).join(','))
                .join('|') +
              ']'
            : text($('.rl-name', e)),
        );
      check(items().join(' ') === 'inputs code [lint|vet] join review approve notify docs', 'the line reads ' + items().join(' '));
      // The line's tracks are drawn from where its stops lie, which only a
      // browser lays out.
      if (layout) {
        const paths = returnPaths();
        check(paths.length === 2, 'the line draws ' + paths.length + ' return paths');
        noneCross(paths);
        check(paths[0].lane > paths[1].lane, 'the shorter return path is not innermost');
      }
      check(
        $$('.rl-fail').map(text).join('; ') === 'If it fails: back to code, up to 3 times; If it fails: back to code, up to 2 times',
        'the return paths read ' + $$('.rl-fail').map(text),
      );
      const stop = (name: string) => must($$('.rl-item').find((e) => text($('.rl-name', e)) === name), 'the stop ' + name);
      click($(':scope > .rl-row', stop('code')));
      check($('.rl-det', stop('code')), 'a stop does not open its details');
      click($('[data-act="brief"]', stop('code')));
      check(!$('.rl-ov')?.hidden, 'the brief did not open');
      check($('.rl-bb code') && $('.rl-bb .ph') && $('.rl-bb li'), 'the brief is not drawn as markdown with its references marked');
      check(!$('.rl-bnote')?.hidden, 'the brief does not say its references are filled in');
      // Escape closes the brief while the line shows, which the line tells
      // by its offsetParent: in jsdom, which lays out nothing, an element
      // in nothing hidden has its parent for one.
      const offset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
      if (!layout) {
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
          configurable: true,
          get(this: HTMLElement) {
            return this.closest('[hidden]') ? null : this.parentElement;
          },
        });
      }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      if (!layout && offset) Object.defineProperty(HTMLElement.prototype, 'offsetParent', offset);
      check($('.rl-ov')?.hidden, 'Escape did not close the brief');
      const here = $('[data-act="here"]', stop('docs'));
      check(here && here.textContent === 'Show 2 steps here', 'the looprail step offers ' + text(here));
      click(here);
      check(
        !$('.rl-sub', stop('docs'))?.hidden &&
          $$('.rl-sub .rl-name', stop('docs'))
            .map(text)
            .join() === 'inputs,stale,post',
        'the looprail step did not open in place',
      );
      // Its panel is drawn on the tracks, which only a browser lays out.
      if (layout) check($('.rl-svg .rl-prect'), 'the opened looprail has no panel');
      click($('[data-act="in"]', stop('docs')));
      const crumbs = () =>
        $$('.rl-crumbs > *')
          .map(text)
          .join(' ');
      check(!$('.rl-trail')?.hidden && crumbs() === 'ship › docs', 'going inside shows ' + crumbs());
      check(items().join(' ') === 'inputs stale post', 'inside docs the line reads ' + items().join(' '));
      click($('.rl-back'));
      check($('.rl-trail')?.hidden && items()[0] === 'inputs', 'Back did not return to the looprail');

      // A stop links to its card, and Escape goes back to the line.
      click($(':scope > .rl-row', stop('join')));
      click($('.rl-card', stop('join')));
      await until(() => document.body.dataset.mode === 'detail', 'the card of join');
      check(document.body.dataset.rail === 'off' && text($('.panel .name')) === 'join', 'the card of join is not showing');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await until(() => document.body.dataset.mode === 'line', 'the line again');

      // An address of the Graph view, or of the Steps view before it, opens
      // the line.
      for (const mode of ['graph', 'steps']) {
        await go('ship~' + mode);
        await until(() => document.body.dataset.mode === 'line' && document.body.dataset.rail === 'on', 'the line from ~' + mode);
        check($$('.rl-list > .rl-item').length > 0, '~' + mode + ' shows an empty line');
      }

      // A step's details sit beside the list of the steps, with the step
      // marked in it; j steps on, and Back returns to the line. In jsdom
      // the list's place is what the scripts mark on the body: shown or
      // hidden, and hidden to a strip on the left.
      await go('ship~join');
      await until(() => document.body.dataset.mode === 'detail', 'the card of join from its address');
      const view = must($('.view[data-view="ship"]'), 'the view of ship');
      const outline = $('.outline', view);
      const wide = innerWidth >= 900;
      check(text($('.entry[aria-current="step"] .nm', view)) === 'join', 'the step list does not mark join');
      if (layout) check(shown(outline) === wide, 'the step list ' + (wide ? 'does not show beside' : 'covers') + ' the details');
      const showSteps = $('.detail-tools [data-panel]', view);
      const scrim = must($('.scrim'), 'the scrim');
      const panel = () => document.body.dataset.panel;
      const hide = () => document.body.dataset.hide;
      if (layout) check(shown(showSteps) === !wide, 'the Show steps button ' + (wide ? 'shows on a desktop' : 'is missing on a phone'));
      if (!wide) {
        check(panel() === 'hidden' && scrim.hidden, 'the step list covers the details on a phone');
        click(showSteps);
        check((layout ? shown(outline) : panel() === 'shown') && !scrim.hidden, 'Show steps did not open the step list');
        click(scrim);
        check(layout ? !shown(outline) : panel() === 'hidden' && scrim.hidden, 'the scrim did not close the step list');
      } else {
        check(panel() === 'shown' && scrim.hidden, 'the step list does not show beside the details');
        click($('.panebtn[data-pane="left"]', view));
        check(
          layout
            ? $('.filter', view)?.getClientRects().length === 0 && shown($('.panebtn[data-pane="left"]', view))
            : hide() === 'left' && !$('.panebtn[data-pane="left"]', view)?.closest('[hidden]'),
          'the step list did not hide to a strip',
        );
        click($('.panebtn[data-pane="left"]', view));
        check(layout ? shown($('.filter', view)) : hide() === '', 'the step list did not come back');
      }

      // The filter finds a step by a word only its brief has.
      const filter = must($('.filter', view), 'the filter') as HTMLInputElement;
      const entry = (id: string) => must($('.tree li[data-id="' + id + '"]', view), 'the entry ' + id);
      filter.value = 'keep it small';
      filter.dispatchEvent(new Event('input'));
      check(!entry('ship~code').hidden && entry('ship~lint').hidden, 'filtering on a word of its brief does not find code alone');
      filter.value = '';
      filter.dispatchEvent(new Event('input'));
      check(!entry('ship~lint').hidden, 'clearing the filter does not show every step again');
      const cards = $$('.cards > .card', view).map((c) => text($('.name', c)));
      const next = cards[cards.indexOf('join') + 1];
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
      await until(() => text($('.panel .name', view)) === next, 'j stepping on from join to ' + next);
      click($('.detail-back', view));
      await until(() => document.body.dataset.mode === 'line', 'Back to the line');

      // The Theme button opens its dialog with focus on Mode. Each choice
      // shows at once and is saved in the browser; Reset forgets them all, and
      // Done gives the focus back to the button.
      const themeOpener = must($('#theme-open'), 'the Theme button');
      const themeDialog = must($('#theme-dialog'), 'the Theme dialog') as HTMLDialogElement;
      check(
        themeOpener.getAttribute('aria-label') === 'Theme' && themeOpener.getAttribute('aria-haspopup') === 'dialog',
        'the Theme button is not named Theme',
      );
      themeOpener.focus();
      click(themeOpener);
      check(
        themeDialog.open && document.activeElement === $('#thm-mode') && themeOpener.getAttribute('aria-expanded') === 'true',
        'the dialog did not open with focus on Mode',
      );
      check(
        $$('#thm-style option').length === 11 && $$('#thm-mode option').length === 3 && $$('#thm-vision option').length === 4,
        'the dialog does not offer the three choices',
      );
      check(text($('[data-thm-status]', themeDialog)) === '', 'before any change the status says ' + text($('[data-thm-status]', themeDialog)));
      check(text($('#thm-mode-hint')) === 'This device is in light mode now.', 'the Mode hint says ' + text($('#thm-mode-hint')));
      const pick = (choice: string, value: string) => {
        const s = must($('#thm-' + choice), 'the choice ' + choice) as HTMLSelectElement;
        s.value = value;
        s.dispatchEvent(new Event('change', { bubbles: true }));
      };
      // bg is the page's background, which only a browser computes, and
      // bgIs says it is want there; jsdom lays out nothing to read.
      const bg = () => (layout ? getComputedStyle(document.body).backgroundColor : '');
      const bgIs = (want: string) => !layout || bg() === want;
      pick('mode', 'dark');
      check(
        root.dataset.theme === 'dark' && localStorage.getItem('looprail-theme') === 'dark' && bgIs('rgb(31, 22, 17)'),
        'Dark did not show and save: ' + bg(),
      );
      check(text($('#thm-mode-hint')) === 'Stays dark, whatever the device does.', 'the Mode hint under dark says ' + text($('#thm-mode-hint')));
      pick('style', 'moss');
      check(
        root.dataset.palette === 'moss' && localStorage.getItem('looprail-theme-style') === 'moss' && bgIs('rgb(22, 24, 15)'),
        'Moss did not show and save: ' + bg(),
      );
      const fill = getComputedStyle(root).getPropertyValue('--f-agent').trim();
      pick('vision', 'deuteranopia');
      check(root.dataset.vision === 'deuteranopia' && localStorage.getItem('looprail-color-vision') === 'deuteranopia', 'Deuteranopia did not show and save');
      if (layout) {
        check(
          getComputedStyle(root).getPropertyValue('--f-agent').trim() !== fill && bgIs('rgb(22, 24, 15)'),
          'the correction did not move the kinds alone',
        );
      }
      click($('[data-thm-reset]', themeDialog));
      check(
        !root.dataset.theme && !root.dataset.palette && !root.dataset.vision && (must($('#thm-style'), 'the style') as HTMLSelectElement).value === 'autumn',
        'Reset did not return the defaults',
      );
      check(
        ['looprail-theme', 'looprail-theme-style', 'looprail-color-vision'].every((k) => localStorage.getItem(k) === null),
        'Reset did not forget the choices',
      );
      pick('mode', 'dark');
      pick('style', 'moss');
      pick('vision', 'deuteranopia');
      click($('.thm-foot [data-thm-close]', themeDialog));
      await until(
        () => !themeDialog.open && document.activeElement === themeOpener && themeOpener.getAttribute('aria-expanded') === 'false',
        'Done closing the dialog and returning the focus',
      );
      if (layout) {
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
      }
      document.body.dataset.test = 'passed';
    } catch (e) {
      document.body.dataset.failure = e instanceof Error ? e.message : String(e);
    }
  });
})();
