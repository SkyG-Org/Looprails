// views-check.ts runs on the Expert page after clicking Setup or State from
// the Simple page, verifying the opened view, selector entries, active mark
// and tab title.
looprailTest.runCheck(async () => {
  const { $, $$, until } = looprailTest;
  const { to, title, views } = looprailSimpleTest.readData<{
    to: string;
    title: string;
    views: string;
  }>();
  await until(
    () => document.body.dataset.mode === to,
    `the ${title} view, not ${document.body.dataset.mode ?? ''}`,
  );
  looprailTest.check(
    location.pathname === '/run/expert' && location.hash === `#overview~${to}`,
    `the press opened ${location.href}`,
  );
  await sendParts({ views });
  const nav = $('header.top .pageswitch');
  looprailTest.check(
    $$('a', nav)
      .map((a) => a.firstChild?.textContent ?? '')
      .join() === 'Gen,Simple,Expert,Setup,State',
    `the selector is ${nav.outerHTML}`,
  );
  looprailTest.check(
    $$('a[aria-current]', nav)
      .map((a) => a.dataset.to ?? '')
      .join() === to,
    `the selector marks ${nav.outerHTML}`,
  );
  looprailTest.check(
    document.title.startsWith(`${title} - `),
    `the tab says ${document.title}`,
  );
});
