// The keyboard walk of a looprail file's page. TestLineComponents runs it
// in jsdom on the page of every looprail; TestTheKeyboardWalksTheLine and
// TestTheWalkHoldsStillUnderReducedMotion run it in Chromium on the files
// of their walks, in the one load that runs the checks of any.ts first,
// which sees the page's errors and runs these as its window.afterAny. The
// arrow keys walk the line, Home and End go to the termini, and a key
// with a modifier is left to the browser; pressing a
// stop picks it and pressing it again ends the pick; a pick moves with the
// focus; Escape ends it and leaves the focus on its stop, but does nothing
// while the Theme dialog is open. Another stop, the strip's ← and → move
// the spotlight; the strip's ✕, the card's ✕ and a tap on the empty map
// end it; a step link of the card moves it and the focus, and one clicked
// with Ctrl is left to the browser. A redraw keeps the focus on the stop it
// was on. Enter on a nested chip dives and puts the focus on Back, and
// Enter on Back comes back. What only a browser measures runs only there:
// the Theme dialog, a focused stop with :focus-visible is not dimmed, the
// scroll after a dive, and under reduced motion nothing animates, with a
// stop picked too, and a file with an on_fail draws its way back, so its
// drift is among what holds still.
(() => {
  const { $, $$, maybe } = looprailTest;
  const component = document.documentElement.hasAttribute('data-component');
  const tick = () => (component ? Promise.resolve() : looprailTest.tick(30));
  const stops = () => $$('#lmap-page-map .lmap-map .st.stop');
  const active = () => document.activeElement as HTMLElement | null;
  const focused = () => active()?.dataset?.step;
  const stopOf = (id: string) => {
    const b = stops().find((x) => x.dataset.step === id);
    if (!b) throw new Error('no stop ' + id);
    return b;
  };
  const press = async (key: string) => {
    active()?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await tick();
  };
  const want = (what: string, got: unknown, ok: unknown) => {
    if (got !== ok) throw new Error(what + ' is ' + JSON.stringify(got) + ', want ' + JSON.stringify(ok));
  };
  const sel = () => {
    const m = /[#&]sel=([^&]*)/.exec(location.hash);
    return m ? decodeURIComponent(m[1]) : null;
  };
  const reduced = () => !component && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const still = () => {
    const moving = document.getAnimations();
    if (moving.length) throw new Error(moving.length + ' animations run');
    for (const el of [document.documentElement, ...document.querySelectorAll('*')]) {
      const cs = getComputedStyle(el);
      if (cs.transitionDuration.split(',').some((t) => parseFloat(t) > 0)) throw new Error(el.tagName + '.' + el.getAttribute('class') + ' has a transition');
      if (cs.animationName !== 'none') throw new Error(el.tagName + '.' + el.getAttribute('class') + ' has an animation');
    }
  };

  const run = async () => {
    const order = stops().map((b) => b.dataset.step || '');
    stops()[0].focus();
    for (let i = 1; i < order.length; i++) {
      await press(i % 2 ? 'ArrowRight' : 'ArrowDown');
      want('the focus after ' + i + ' moves on', focused(), order[i]);
    }
    await press('ArrowRight');
    want('the focus past the end', focused(), 'outputs');
    await press('ArrowLeft');
    want('the focus one back', focused(), order[order.length - 2]);
    await press('ArrowUp');
    want('the focus two back', focused(), order[order.length - 3] || 'inputs');
    await press('Home');
    want('the focus after Home', focused(), 'inputs');
    // An arrow key with a modifier is a shortcut's or the browser's: the
    // walk leaves it, and the focus stays.
    for (const mod of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey'] as const) {
      const e = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true, [mod]: true });
      active()?.dispatchEvent(e);
      await tick();
      want('the focus after ' + mod + ' and ArrowRight', focused(), 'inputs');
      want(mod + ' and ArrowRight left to the browser', !e.defaultPrevented, true);
    }
    await press('ArrowLeft');
    want('the focus before the start', focused(), 'inputs');
    await press('End');
    want('the focus after End', focused(), 'outputs');
    await press('Home');

    active()?.click();
    await tick();
    want('the pick', sel(), 'inputs');
    want('the focus after the pick', focused(), 'inputs');
    want("the picked stop's aria-pressed", active()?.getAttribute('aria-pressed'), 'true');
    await press('ArrowRight');
    want('the pick after a move', sel(), order[1]);
    want('the focus after a move', focused(), order[1]);
    want(
      'the stops pressed',
      $$('#lmap-page-map .st.stop[aria-pressed="true"]')
        .map((b) => b.dataset.step)
        .join(),
      order[1],
    );
    if (!component) {
      $('#theme-open').click();
      await tick();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await tick();
      want('the pick after Escape in the Theme dialog', sel(), order[1]);
      $('dialog[open] [data-thm-close]').click();
      await tick();
    }
    stopOf(order[1]).focus();
    await press('Escape');
    want('the pick after Escape', sel(), null);
    want('the focus after Escape', focused(), order[1]);
    active()?.click();
    await tick();
    active()?.click();
    await tick();
    want('the pick after pressing the picked stop', sel(), null);
    want('the focus after pressing the picked stop', focused(), order[1]);

    // The other ways to move the spotlight, and to end it: another stop,
    // the strip's ← and →, which keep the focus, or ✕ once the end is
    // reached; the strip's ✕, the card's ✕ and a tap on the empty map,
    // which put the focus back on the stop.
    const strip = (role: string) => $('#lmap-strip button[data-role="' + role + '"]') as HTMLButtonElement;
    const role = () => active()?.dataset?.role;
    const last = order.length - 1;
    stopOf(order[last]).click();
    await tick();
    stopOf(order[1]).click();
    await tick();
    want('the pick after another stop', sel(), order[1]);
    want(
      'the stops pressed after another stop',
      $$('#lmap-page-map .st.stop[aria-pressed="true"]')
        .map((b) => b.dataset.step)
        .join(),
      order[1],
    );
    strip('prev').focus();
    strip('prev').click();
    await tick();
    want('the pick after ←', sel(), order[0]);
    want('← on the first stop', strip('prev').disabled, true);
    want('the focus after ← to the first stop', role(), 'clear');
    strip('next').focus();
    strip('next').click();
    await tick();
    want('the pick after →', sel(), order[1]);
    want('the focus after →', role(), 'next');
    for (let i = 2; i <= last; i++) {
      strip('next').click();
      await tick();
    }
    want('the pick after → to the end', sel(), order[last]);
    want('→ on the last stop', strip('next').disabled, true);
    want('the focus after → to the last stop', role(), 'clear');
    strip('clear').click();
    await tick();
    want('the pick after the strip ✕', sel(), null);
    want('the focus after the strip ✕', focused(), order[last]);
    want('the strip after the strip ✕', !!maybe('#lmap-strip .gl'), true);
    stopOf(order[0]).click();
    await tick();
    $('#lmap-page-map .spot button.sp-x').click();
    await tick();
    want('the pick after the card ✕', sel(), null);
    want('the focus after the card ✕', focused(), order[0]);
    stopOf(order[0]).click();
    await tick();
    $('#lmap-page-map .lmap-map').click();
    await tick();
    want('the pick after a tap on the empty map', sel(), null);
    want('the focus after a tap on the empty map', focused(), order[0]);
    stopOf(order[0]).click();
    await tick();
    $('#lmap-page-map .spot .sp-d').click();
    await tick();
    want('the pick after a tap on the card', sel(), order[0]);
    // A step link of the card: a click with Ctrl is left to the browser,
    // which opens its address; a plain one moves the spotlight and, from
    // the keyboard, puts the focus on the stop it names. The stop is one
    // whose needs name a step, so its card has a link.
    const { data, app } = looprail.linemap;
    const f = app.shown();
    const from = order.find((id) => (data.step(f, id)?.needs || []).some((n) => data.step(f, n)));
    if (from) {
      stopOf(from).click();
      await tick();
      const link = maybe('#lmap-page-map .spot a.sl[data-key]');
      want('a step link on the card of ' + from, !!link, true);
      if (!link) return;
      const to = link.dataset.key;
      let left: boolean | null = null;
      const keep = (e: Event) => {
        left = !e.defaultPrevented;
        e.preventDefault();
      };
      window.addEventListener('click', keep, { once: true });
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      await tick();
      want('a Ctrl click on a step link left to the browser', left, true);
      want('the pick after a Ctrl click on a step link', sel(), from);
      link.focus();
      link.click();
      await tick();
      want('the pick after a step link', sel(), to);
      want('the focus after a step link', active()?.dataset?.key, to);
      want('the focus after a step link is on a stop', !!active()?.matches('.st.stop'), true);
    }
    // A redraw with no new pick keeps the focus on a neighbour stop, though
    // the strip's → and the card's link carry its key too; and a stop with
    // the keyboard focus is not dimmed, so its ring shows.
    stopOf(order[1]).focus();
    app.render(true);
    await tick();
    want('the focus on a neighbour after a redraw', focused(), order[1]);
    want('the focus after a redraw is on a stop', !!active()?.matches('.st.stop'), true);
    const now = active();
    if (!component && now?.matches(':focus-visible')) want('the opacity of a focused stop', getComputedStyle(now).opacity, '1');
    if (reduced()) still();
    strip('clear').click();
    await tick();

    // Enter on a nested chip dives, at the top at once, and puts the focus
    // on Back; Enter on Back comes back, with the focus on the chip. A
    // button takes Enter as a click.
    const chip = maybe('#lmap-page-map .lmap-map button.nest[data-nest]');
    if (chip) {
      const nest = chip.dataset.nest;
      chip.focus();
      chip.click();
      await tick();
      const back = maybe('#lmap-trail button.lmap-back');
      want('Back after Enter on a nested chip', !!back, true);
      want('the focus after Enter on a nested chip', active() === back, true);
      if (!component) want('the scroll after a dive', scrollY, 0);
      if (reduced()) still();
      back?.click();
      await tick();
      want('the focus after Enter on Back', active()?.dataset?.nest, nest);
    }

    if (reduced()) {
      const d = data.doc();
      if (d.files[d.root].steps.some((s) => s.on_fail) && !maybe('#lmap-page-map .lmap-map .e.fail')) throw new Error('the page draws no way back to hold still');
      still();
    }
  };

  // any.ts leaves its stop picked; pressing it again ends the pick.
  window.afterAny = async () => {
    stops()[0].click();
    await tick();
    want('the pick after pressing the stop any.ts picked', sel(), null);
    await run();
  };
})();
