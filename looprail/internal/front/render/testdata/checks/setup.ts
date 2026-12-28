// setup.ts drives the Setup view of setup.toml's page and marks the body
// data-test="passed" when every check holds: the header opens it in place
// of the Line, its links open a step's details, and Escape goes back to
// the Line. The page is a static one, with no live prelude, so the check
// brings its own helpers. TestSetupInTheBrowser runs it in jsdom, where no
// sheet loads: what shows is what the attributes and modes the scripts set
// say, which the page's styles follow.
(() => {
  window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
  window.addEventListener('error', (e) => {
    document.body.dataset.failure = e.message + ' at ' + e.lineno;
  });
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
  const mode = () => document.body.dataset.mode;
  const text = (e: Element | null) => e?.textContent ?? '';
  document.addEventListener('DOMContentLoaded', async () => {
    try {
      await until(() => mode() === 'line' && document.body.dataset.rail === 'on', 'the Line view');
      const setup = $('.setup');
      const lineTab = $('.pageswitch a[data-to="expert"]');
      const setupTab = $('.pageswitch a[data-to="setup"]');
      check(setup && lineTab && setupTab, 'the page has no Setup or no selector of the views');
      check(lineTab.textContent === 'Expert' && !$$('.top a').some((a) => a.textContent === 'Line'), 'the selector names the Line Line');
      // On the Line the Setup is not the view's mode, which is what hides
      // it (.js .setup and .view[data-mode="setup"] in page.css).
      const view = setup.closest<HTMLElement>('.view');
      check(view, 'the Setup is in no view');
      check(view.dataset.mode !== 'setup', 'the Setup shows on the Line');
      check(!setupTab.closest('[hidden]') && lineTab.getAttribute('aria-current') === 'page', 'the header does not mark the Line');

      setupTab.click();
      await until(() => mode() === 'setup', 'the Setup view');
      check(view.dataset.mode === 'setup' && document.body.dataset.rail === 'off', 'the Setup does not show in place of the Line');
      check(setupTab.getAttribute('aria-current') === 'page' && !lineTab.hasAttribute('aria-current'), 'the header does not mark the Setup');
      check(document.title.startsWith('Setup - '), 'the title is ' + document.title);
      const agents = $$('[data-agent]', setup).map((e) => e.dataset.agent);
      check(agents.join(' ') === 'coder prober sorter reviewer', 'the named agents are ' + agents);
      check(text($('tr[data-limit="agent.grok"] .lmax', setup)) === 'no cap', 'agent.grok is not shown with no cap');
      check(!$('td.luse', setup), 'a static page counts slots');

      // A step's link opens its details, and Escape returns to the Line.
      $('a[href="#step-probe"]', setup)?.click();
      await until(() => mode() === 'detail', 'the details of probe');
      check(text($('.panel .name')) === 'probe', 'the details show ' + text($('.panel .name')));
      location.hash = '#overview~setup';
      await until(() => mode() === 'setup', 'the Setup by its address');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await until(() => mode() === 'line' && document.body.dataset.rail === 'on', 'the Line after Escape');
      check(view.dataset.mode !== 'setup', 'the Setup still shows on the Line');
      document.body.dataset.test = 'passed';
    } catch (e) {
      document.body.dataset.failure = e instanceof Error ? e.message : String(e);
    }
  });
})();
