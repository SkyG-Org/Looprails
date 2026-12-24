// The checks of the page's shell, which TestTheShell runs: it loads the
// page at an address, and says in the query which page that address opens
// (page) and the address the page writes back (hash). The script runs
// first in the head, so it sees every error and request of the page's own
// scripts.
(() => {
  const errors = [];
  addEventListener('error', (e) => errors.push('error: ' + e.message));
  addEventListener('unhandledrejection', (e) => errors.push('rejection: ' + e.reason));
  addEventListener('securitypolicyviolation', (e) => errors.push('blocked: ' + e.blockedURI + ' by ' + e.violatedDirective));
  const logged = console.error;
  console.error = (...a) => {
    errors.push('console: ' + a.join(' '));
    logged.apply(console, a);
  };

  const q = new URLSearchParams(location.search);
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const tick = () => new Promise((r) => setTimeout(r, 30));
  const names = { map: 'Line map', state: 'State', setup: 'Setup' };

  // showing fails unless page alone shows, the menu marks it, and the tab
  // names it.
  const showing = (page, when) => {
    const open = $$('[data-page-of]').filter((el) => !el.hidden && el.getClientRects().length > 0);
    if (open.length !== 1 || open[0].dataset.pageOf !== page) throw new Error(when + ': the pages shown are ' + open.map((el) => el.dataset.pageOf).join(', ') + ', want ' + page);
    const marked = $$('nav.lm-menu a[aria-current="page"]').map((a) => a.dataset.page);
    if (marked.join() !== page) throw new Error(when + ': the menu marks ' + marked.join(', '));
    if (!document.title.includes(': ' + names[page] + ' - looprail')) throw new Error(when + ': the title is ' + document.title);
  };
  const hashIs = (want, when) => {
    if (location.hash !== want) throw new Error(when + ': the address is ' + location.hash + ', want ' + want);
  };
  // pageIs fails unless the address names page, before its other parts.
  const pageIs = (page, when) => {
    if (location.hash.split('&')[0] !== '#' + page) throw new Error(when + ': the address is ' + location.hash + ', want #' + page + ' first');
  };

  const sized = () => {
    if (document.documentElement.scrollWidth > innerWidth) throw new Error('the page is ' + document.documentElement.scrollWidth + ' px wide in a ' + innerWidth + ' px window');
    for (const el of [...$$('nav.lm-menu a'), $('#theme-open')]) {
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 40) throw new Error((el.textContent.trim() || el.id) + ' is ' + Math.round(r.width) + ' by ' + Math.round(r.height));
    }
  };

  const still = () => {
    const moving = document.getAnimations();
    if (moving.length) throw new Error(moving.length + ' animations run');
    for (const el of [document.documentElement, ...$$('*')]) {
      const cs = getComputedStyle(el);
      if (cs.transitionDuration.split(',').some((t) => parseFloat(t) > 0)) throw new Error(el.tagName + '.' + el.className + ' has a transition');
      if (cs.animationName !== 'none') throw new Error(el.tagName + '.' + el.className + ' has an animation');
    }
  };

  // move clicks the menu's link to page, from far down the page, and
  // fails unless it is one more entry of the history, at the top.
  const move = async (page) => {
    const before = history.length;
    $('[data-page-of]:not([hidden])').style.minHeight = '4000px';
    scrollTo(0, 2000);
    $('nav.lm-menu a[data-page="' + page + '"]').click();
    await tick();
    showing(page, 'after a click on ' + page);
    pageIs(page, 'after a click on ' + page);
    if (history.length !== before + 1) throw new Error('a click on ' + page + ' made ' + (history.length - before) + ' history entries');
    if (scrollY !== 0) throw new Error('a click on ' + page + ' left the page at ' + scrollY);
    for (const el of $$('[data-page-of]')) el.style.minHeight = '';
  };

  const run = async () => {
    const first = q.get('page');
    showing(first, 'on load');
    hashIs(q.get('hash'), 'on load');
    if (performance.getEntriesByType('resource').length) throw new Error('the page fetched ' + performance.getEntriesByType('resource').map((e) => e.name).join(', '));
    const banned = $$('progress, meter, time, input[type="range"]');
    if (banned.length) throw new Error('the page holds ' + banned.map((el) => el.tagName).join(', '));
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) still();
    const others = ['map', 'state', 'setup'].filter((p) => p !== first);
    await move(others[0]);
    await move(others[1]);
    history.back();
    await tick();
    showing(others[0], 'after Back');
    pageIs(others[0], 'after Back');
    history.back();
    await tick();
    showing(first, 'after Back twice');
    history.forward();
    await tick();
    showing(others[0], 'after Forward');
    if (others[0] !== 'map') {
      $('.lm-head h1 a').click();
      await tick();
      showing('map', 'after a click on the name');
    }
    if (innerWidth < 900) {
      for (const page of ['map', 'state', 'setup']) {
        $('nav.lm-menu a[data-page="' + page + '"]').click();
        await tick();
        sized();
      }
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
