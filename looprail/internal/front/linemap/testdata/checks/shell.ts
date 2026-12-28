// The checks of the page's shell on a phone that TestTheShell runs, which
// only a browser measures: on each page the menu opens, nothing is wider
// than the window, and the menu's links and the Theme button are 40 px
// square at least. What the menu shows and marks, the title, the history
// and what the page leaves out are cases of
// ts/linemap/shell/shell.component.js. It runs first in the head, so it sees
// every error and blocked request of the page's own scripts.
(() => {
  const { $, $$ } = looprailTest;
  const errors: string[] = [];
  addEventListener('error', (e) => errors.push('error: ' + e.message));
  addEventListener('securitypolicyviolation', (e) => errors.push('blocked: ' + e.blockedURI + ' by ' + e.violatedDirective));

  const sized = (page: string) => {
    const width = document.documentElement.scrollWidth;
    looprailTest.check(width <= innerWidth, 'on ' + page + ', the page is ' + width + ' px wide in a ' + innerWidth + ' px window');
    for (const el of [...$$('nav.lmap-menu a'), $('#theme-open')]) {
      const r = el.getBoundingClientRect();
      looprailTest.check(r.width >= 40 && r.height >= 40, 'on ' + page + ', ' + (el.textContent?.trim() || el.id) + ' is ' + Math.round(r.width) + ' by ' + Math.round(r.height));
    }
  };

  const run = async () => {
    looprailTest.check(innerWidth < 900, 'the shell is measured on a phone, not at ' + innerWidth + ' px');
    for (const page of ['state', 'setup', 'map']) {
      $('nav.lmap-menu a[data-page="' + page + '"]').click();
      await looprailTest.tick(30);
      looprailTest.check(!$('#lmap-page-' + page).hidden, 'the menu does not open ' + page);
      sized(page);
    }
    looprailTest.check(!errors.length, errors.join('; '));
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
