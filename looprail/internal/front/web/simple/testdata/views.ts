// views.ts runs on the Expert page a press of the Simple page's selector
// opened at a view, after render's live-prelude.js, which stands in for
// the server: the page shows that view, the address names it, the
// selector the Simple page's change draws shows the same entries with that
// one marked, and the tab names the view.
looprailTest.runCheck(async () => {
  const { $, $$, until } = looprailTest;
  const f = simpleTest.fixture();
  const to = simpleTest.need(f.to, 'to');
  const title = simpleTest.need(f.title, 'title');
  await until(() => document.body.dataset.mode === to, `the ${title} view, not ${document.body.dataset.mode}`);
  looprailTest.check(location.pathname === '/run/expert' && location.hash === `#overview~${to}`, `the press opened ${location.href}`);
  await sendParts({ views: simpleTest.need(f.views, 'views') });
  const nav = $('header.top .pageswitch');
  looprailTest.check(
    $$('a', nav).map((a) => a.firstChild?.textContent ?? '').join() === 'Gen,Simple,Expert,Setup,State',
    `the selector is ${nav.outerHTML}`,
  );
  looprailTest.check($$('a[aria-current]', nav).map((a) => a.dataset.to).join() === to, `the selector marks ${nav.outerHTML}`);
  looprailTest.check(document.title.startsWith(`${title} - `), `the tab says ${document.title}`);
});
