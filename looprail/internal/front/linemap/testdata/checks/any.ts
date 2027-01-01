// The checks of a looprail file's page that only a browser measures, which
// TestTheKeyboardWalksTheLine and TestTheWalkHoldsStillUnderReducedMotion
// run on the files of their walks, at a phone's size and a desktop's in one
// load, a look each: the window has the size and the motion asked for, no script error, the stops in reading order on the page and
// in natural Tab order, both termini, one stop per step of the file shown,
// and nothing wider than the window, also with a stop picked. Then it
// dives into each looprail step, at any depth, once for each step of each
// file, and finds the same there, and Back brings back the line it left.
// It runs first in the head, so it sees every error of the page's own
// scripts. keys.ts, put after it in the head, sets window.afterAny to the
// checks it runs once the stop is picked, before the dives, and an error of
// the page while they run fails the load too. When one of those checks
// fails, the page's errors are added to its failure. TestLineComponents
// checks the same stops and dives in jsdom for every looprail.
(() => {
  const { $, $$ } = looprailTest;
  const errors: string[] = [];
  addEventListener('error', (e) => errors.push('error: ' + e.message));
  addEventListener('unhandledrejection', (e) => errors.push('rejection: ' + String(e.reason)));
  const logged = console.error;
  console.error = (...a: unknown[]) => {
    errors.push('console: ' + a.join(' '));
    logged.apply(console, a);
  };
  const tick = () => looprailTest.tick(30);
  type FileDef = looprail.linemap.data.FileDef;
  type Definition = looprail.linemap.data.Definition;
  const stops = () => $$('#lmap-page-map .lmap-map .st.stop');

  const readingOrder = () => {
    const order = stops().map((b) => b.dataset.step);
    // Reading order: left to right, then top to bottom, on the wide map;
    // top to bottom on the narrow one. Nothing takes a stop out of Tab.
    const wide = $('#lmap-mhost').dataset.map === 'wide';
    const at = stops().map((b) => $('.si', b).getBoundingClientRect());
    for (let i = 1; i < at.length; i++) {
      const [a, b] = [at[i - 1], at[i]];
      const [ax, bx] = [(a.left + a.right) / 2, (b.left + b.right) / 2];
      const ok = wide ? ax < bx - 1 || (Math.abs(ax - bx) <= 1 && a.top < b.top) : a.top < b.top;
      looprailTest.check(ok, order[i] + ' comes after ' + order[i - 1] + ' but sits before it');
    }
    const outside = (b: HTMLElement) =>
      b.hasAttribute('tabindex') || b.matches(':disabled') || !!b.closest('[inert]') || getComputedStyle(b).visibility !== 'visible' || b.tabIndex !== 0 || !b.getClientRects().length;
    looprailTest.check(!stops().some(outside), 'a stop is outside natural Tab order');
    looprailTest.check(order[0] === 'inputs' && order[order.length - 1] === 'outputs', 'the line runs ' + order.join(', '));
  };

  const lineIs = (f: FileDef, when: string) => {
    readingOrder();
    const got = stops().map((b) => b.dataset.step || '');
    const want = ['inputs', ...f.steps.map((s) => s.name), 'outputs'];
    looprailTest.check(got.slice().sort().join('|') === want.slice().sort().join('|'), when + ': the stops are ' + got.join(', ') + ', want ' + want.join(', '));
  };
  const fits = (when: string) => {
    const width = document.documentElement.scrollWidth;
    looprailTest.check(width <= innerWidth, when + ': the page is ' + width + ' px wide in a ' + innerWidth + ' px window');
  };

  const dives = async (d: Definition, key: string, path: string[], seen: Set<string>): Promise<void> => {
    const f = d.files[key];
    for (const s of f.steps) {
      if (!s.runs && s.kind !== 'looprail') continue;
      const where = [...path, s.name].join('/');
      const runs = s.runs;
      looprailTest.check(runs && d.files[runs.file], where + ' runs no file of the document');
      if (seen.has(key + '>' + s.name)) continue;
      seen.add(key + '>' + s.name);
      const chip = $$('#lmap-page-map .lmap-map button.nest[data-nest]').find((b) => b.dataset.nest === where);
      looprailTest.check(chip, where + ' has no Dive in');
      chip.click();
      await tick();
      const when = 'dived into ' + where;
      lineIs(d.files[runs.file], when);
      fits(when);
      looprailTest.check(location.hash.includes('at='), when + ', the address is ' + location.hash);
      await dives(d, runs.file, [...path, s.name], seen);
      const back = document.querySelector<HTMLElement>('#lmap-trail button.lmap-back');
      looprailTest.check(back, when + ', there is no Back');
      back.click();
      await tick();
      lineIs(f, 'back from ' + where);
    }
  };

  const query = new URLSearchParams(location.search);
  const walk = async (l: looprailTest.Look) => {
    const viewport = innerWidth + ',' + innerHeight;
    looprailTest.check(viewport === l.width + ',' + l.height, 'actual viewport ' + viewport + ', wanted ' + l.width + ',' + l.height);
    looprailTest.check(!query.has('motion') || matchMedia('(prefers-reduced-motion: reduce)').matches, 'reduced motion was not enabled');
    const d = looprail.linemap.data.parse($('#looprail-definition').textContent || '{}');
    const key = d.folder ? d.folder.entries.find((e) => e.key && d.files[e.key])?.key || '' : d.root;
    const f = d.files[key];
    looprailTest.check(f, 'the page shows no looprail');
    lineIs(f, 'on load');
    fits('on load');
    stops()[0].click();
    await tick();
    looprailTest.check(location.hash.includes('sel='), 'pressing a stop picks nothing');
    lineIs(f, 'with a stop picked');
    fits('with a stop picked');
    if (window.afterAny) {
      try {
        await window.afterAny();
      } catch (e) {
        // A page error while the walk runs is most often why the walk
        // failed, so it goes with the walk's own failure.
        const failure = looprailTest.formatError(e);
        throw new Error(errors.length ? failure + '; with ' + errors.join('; ') : failure);
      }
    } else {
      stops()[0].click();
      await tick();
      looprailTest.check(!location.hash.includes('sel='), 'pressing the picked stop left it picked');
    }
    await dives(d, key, [], new Set());
    looprailTest.check(!errors.length, errors.join('; '));
  };

  // run walks the page at a phone's size and a desktop's, in one load, a
  // look each, with reduced motion when the query says motion. Before
  // each, the page goes back to the address it loaded at, then takes the
  // look, and walks with no focus, from its top.
  const start = location.hash;
  const run = async () => {
    const still = query.has('motion');
    const sizes: looprailTest.Look[] = [
      { width: 390, height: 844, still },
      { width: 1440, height: 1000, still },
    ];
    for (const l of sizes) {
      if (location.hash !== start) {
        location.hash = start;
        await tick();
      }
      await looprailTest.look(l);
      (document.activeElement as HTMLElement | null)?.blur?.();
      scrollTo(0, 0);
      try {
        await walk(l);
      } catch (e) {
        throw new Error(looprailTest.lookName(l) + ': ' + looprailTest.formatError(e));
      }
    }
  };

  addEventListener('load', () => {
    setTimeout(() => {
      run().then(
        () => {
          document.body.dataset.test = 'passed';
        },
        (e: unknown) => {
          document.body.dataset.failure = looprailTest.formatError(e);
        },
      );
    }, 30);
  });
})();
