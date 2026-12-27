// The checks of any looprail file's page: no script error, both termini,
// one stop per step of the file shown, and nothing wider than the window,
// also with a stop picked. Then it dives into each looprail step, at any
// depth, once for each step of each file, and finds the same there, and
// Back brings back the line it left. It runs first in the head, so it sees
// every error of the page's own scripts. A check put after it in the head,
// as keys.js is, sets window.afterAny to the checks it runs once the stop is
// picked, before the dives, and an error of the page while they run fails
// the load too. When one of those checks fails, the page's errors are added
// to its failure.
(() => {
  const errors = [];
  addEventListener('error', (e) => errors.push('error: ' + e.message));
  addEventListener('unhandledrejection', (e) => errors.push('rejection: ' + e.reason));
  const logged = console.error;
  console.error = (...a) => {
    errors.push('console: ' + a.join(' '));
    logged.apply(console, a);
  };
  const $$ = (s) => [...document.querySelectorAll(s)];
  const tick = () => new Promise((r) => setTimeout(r, 30));

  const readingOrder = () => {
    const stops = () => $$('#lm-page-map .lm-map .st.stop');
    const order = stops().map((b) => b.dataset.step);
    // Reading order: left to right, then top to bottom, on the wide map;
    // top to bottom on the narrow one. Nothing takes a stop out of Tab.
    const wide = document.querySelector('#lm-mhost').dataset.map === 'wide';
    const at = stops().map((b) => b.querySelector('.si').getBoundingClientRect());
    for (let i = 1; i < at.length; i++) {
      const [a, b] = [at[i - 1], at[i]];
      const [ax, bx] = [(a.left + a.right) / 2, (b.left + b.right) / 2];
      const ok = wide ? ax < bx - 1 || (Math.abs(ax - bx) <= 1 && a.top < b.top) : a.top < b.top;
      if (!ok) throw new Error(order[i] + ' comes after ' + order[i - 1] + ' but sits before it');
    }
    if (stops().some(b => b.hasAttribute('tabindex') || b.matches(':disabled') || b.closest('[inert]') || getComputedStyle(b).visibility !== 'visible' || b.tabIndex !== 0 || !b.getClientRects().length)) throw new Error('a stop is outside natural Tab order');
    if (order[0] !== 'inputs' || order[order.length - 1] !== 'outputs') throw new Error('the line runs ' + order.join(', '));
  };

  const lineIs = (f, when) => {
    readingOrder();
    const got = $$('#lm-page-map .lm-map .st.stop').map((b) => b.dataset.step);
    const want = ['inputs', ...f.steps.map((s) => s.name), 'outputs'];
    if (got.slice().sort().join('|') !== want.slice().sort().join('|')) throw new Error(when + ': the stops are ' + got.join(', ') + ', want ' + want.join(', '));
  };
  const fits = (when) => {
    if (document.documentElement.scrollWidth > innerWidth) throw new Error(when + ': the page is ' + document.documentElement.scrollWidth + ' px wide in a ' + innerWidth + ' px window');
  };

  const dives = async (d, key, path, seen) => {
    const f = d.files[key];
    for (const s of f.steps) {
      if (!s.runs && s.kind !== 'looprail') continue;
      const where = [...path, s.name].join('/');
      if (!s.runs || !d.files[s.runs.file]) throw new Error(where + ' runs no file of the document');
      if (seen.has(key + '>' + s.name)) continue;
      seen.add(key + '>' + s.name);
      const chip = $$('#lm-page-map .lm-map button.nest[data-nest]').find((b) => b.dataset.nest === where);
      if (!chip) throw new Error(where + ' has no Dive in');
      chip.click();
      await tick();
      const when = 'dived into ' + where;
      lineIs(d.files[s.runs.file], when);
      fits(when);
      if (!location.hash.includes('at=')) throw new Error(when + ', the address is ' + location.hash);
      await dives(d, s.runs.file, [...path, s.name], seen);
      const back = document.querySelector('#lm-trail button.lm-back');
      if (!back) throw new Error(when + ', there is no Back');
      back.click();
      await tick();
      lineIs(f, 'back from ' + where);
    }
  };

  const run = async () => {
    const query = new URLSearchParams(location.search);
    const viewport = innerWidth + ',' + innerHeight;
    if (query.has('viewport') && query.get('viewport') !== viewport) throw new Error('actual viewport ' + viewport + ', wanted ' + query.get('viewport'));
    if (query.has('motion') && !matchMedia('(prefers-reduced-motion: reduce)').matches) throw new Error('reduced motion was not enabled');
    const d = JSON.parse(document.getElementById('looprail-definition').textContent);
    const key = d.folder ? (d.folder.entries.find((e) => e.key && d.files[e.key]) || {}).key : d.root;
    const f = d.files[key];
    if (!f) throw new Error('the page shows no looprail');
    lineIs(f, 'on load');
    fits('on load');
    const first = $$('#lm-page-map .lm-map .st.stop')[0];
    first.click();
    await tick();
    if (!location.hash.includes('sel=')) throw new Error('pressing a stop picks nothing');
    lineIs(f, 'with a stop picked');
    fits('with a stop picked');
    if (window.afterAny) {
      try {
        await window.afterAny();
      } catch (e) {
        // A page error while the walk runs is most often why the walk
        // failed, so it goes with the walk's own failure.
        const failure = String(e.message || e);
        throw new Error(errors.length ? failure + '; with ' + errors.join('; ') : failure);
      }
    }
    if (!window.afterAny) {
      $$('#lm-page-map .lm-map .st.stop')[0].click();
      await tick();
      if (location.hash.includes('sel=')) throw new Error('pressing the picked stop left it picked');
    }
    await dives(d, key, [], new Set());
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
