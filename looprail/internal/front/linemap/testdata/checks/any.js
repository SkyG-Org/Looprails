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

  const lineIs = (f, when) => {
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
