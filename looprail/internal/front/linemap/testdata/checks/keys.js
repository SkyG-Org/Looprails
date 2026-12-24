// The checks TestTheKeyboardWalksTheLine runs on the page of any looprail
// file: the stops are in
// reading order, so Tab reaches them so; the arrow keys walk the line, Home
// and End go to the termini; pressing a stop picks it and pressing it again
// ends the pick; a pick moves with the focus; Escape ends it and leaves the
// focus on its stop, but does nothing while the Theme dialog is open. Under
// reduced motion nothing animates, and a file with an on_fail draws its way
// back, so its drift is among what holds still.
(() => {
  const errors = [];
  addEventListener('error', (e) => errors.push('error: ' + e.message));
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const tick = () => new Promise((r) => setTimeout(r, 30));
  const stops = () => $$('#lm-page-map .lm-map .st.stop');
  const focused = () => document.activeElement?.dataset?.step;
  const press = async (key) => {
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await tick();
  };
  const want = (what, got, ok) => {
    if (got !== ok) throw new Error(what + ' is ' + JSON.stringify(got) + ', want ' + JSON.stringify(ok));
  };
  const sel = () => {
    const m = /[#&]sel=([^&]*)/.exec(location.hash);
    return m ? decodeURIComponent(m[1]) : null;
  };

  const still = () => {
    const moving = document.getAnimations();
    if (moving.length) throw new Error(moving.length + ' animations run');
    for (const el of [document.documentElement, ...$$('*')]) {
      const cs = getComputedStyle(el);
      if (cs.transitionDuration.split(',').some((t) => parseFloat(t) > 0)) throw new Error(el.tagName + '.' + el.getAttribute('class') + ' has a transition');
      if (cs.animationName !== 'none') throw new Error(el.tagName + '.' + el.getAttribute('class') + ' has an animation');
    }
  };

  const run = async () => {
    const order = stops().map((b) => b.dataset.step);
    // Reading order: left to right, then top to bottom, on the wide map;
    // top to bottom on the narrow one. Nothing takes a stop out of Tab.
    const wide = $('#lm-mhost').dataset.map === 'wide';
    const at = stops().map((b) => b.querySelector('.si').getBoundingClientRect());
    for (let i = 1; i < at.length; i++) {
      const [a, b] = [at[i - 1], at[i]];
      const [ax, bx] = [(a.left + a.right) / 2, (b.left + b.right) / 2];
      const ok = wide ? ax < bx - 1 || (Math.abs(ax - bx) <= 1 && a.top < b.top) : a.top < b.top;
      if (!ok) throw new Error(order[i] + ' comes after ' + order[i - 1] + ' but sits before it');
    }
    if (stops().some((b) => b.hasAttribute('tabindex'))) throw new Error('a stop sets tabindex');
    if (order[0] !== 'inputs' || order[order.length - 1] !== 'outputs') throw new Error('the line runs ' + order.join(', '));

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
    await press('ArrowLeft');
    want('the focus before the start', focused(), 'inputs');
    await press('End');
    want('the focus after End', focused(), 'outputs');
    await press('Home');

    document.activeElement.click();
    await tick();
    want('the pick', sel(), 'inputs');
    want('the focus after the pick', focused(), 'inputs');
    want("the picked stop's aria-pressed", document.activeElement.getAttribute('aria-pressed'), 'true');
    await press('ArrowRight');
    want('the pick after a move', sel(), order[1]);
    want('the focus after a move', focused(), order[1]);
    want('the stops pressed', $$('#lm-page-map .st.stop[aria-pressed="true"]').map((b) => b.dataset.step).join(), order[1]);
    $('#theme-open').click();
    await tick();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();
    want('the pick after Escape in the Theme dialog', sel(), order[1]);
    $('dialog[open] [data-thm-close]').click();
    await tick();
    stops()
      .find((b) => b.dataset.step === order[1])
      .focus();
    await press('Escape');
    want('the pick after Escape', sel(), null);
    want('the focus after Escape', focused(), order[1]);
    document.activeElement.click();
    await tick();
    document.activeElement.click();
    await tick();
    want('the pick after pressing the picked stop', sel(), null);
    want('the focus after pressing the picked stop', focused(), order[1]);

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const d = JSON.parse(document.getElementById('looprail-definition').textContent);
      if (d.files[d.root].steps.some((s) => s.on_fail) && !$('#lm-page-map .lm-map .e.fail')) throw new Error('the page draws no way back to hold still');
      still();
    }
    if (errors.length) throw new Error(errors.join('; '));
  };

  addEventListener('load', () =>
    setTimeout(() => {
      run().then(
        () => {
          document.body.dataset.test = 'passed';
        },
        (e) => {
          document.body.dataset.failure = String(e.message || e);
        },
      );
    }, 30),
  );
})();
