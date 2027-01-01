// look checks what only a browser that lays the page out can: a page of the
// built site, after guard.ts, in headless Chromium. It marks the body
// data-test="passed" when every check holds. The query says what the tab
// emulates: dark (browsertest.Dark), reduced (browsertest.ReducedMotion)
// and phone (a 375 px viewport, browsertest.ExactViewport). With looks it
// checks the page twice in one load, a look each: 1280 px wide and light,
// then on a phone, dark and with reduced motion. Everything a script
// decides with no layout under it is held by the node tests in ../node/
// instead.
namespace looprailSite.look {
  const check: (cond: unknown, msg: string) => asserts cond = looprailTest.check;
  const { tick, $, $$, maybe } = looprailTest;
  const query = new URLSearchParams(location.search);
  // dark, reduced and phone are what the look the checks run in emulates.
  let dark = query.has('dark');
  let reduced = query.has('reduced');
  let phone = query.has('phone');
  // home says the page is Home; the head runs before the body is there.
  const home = (): boolean => document.body.classList.contains('page-landing');

  const style = (el: Element, pseudo?: string): CSSStyleDeclaration => getComputedStyle(el, pseudo);

  // colourOf is what CSS makes of value as a background, here.
  function colourOf(value: string): string {
    const probe = document.createElement('span');
    probe.style.background = value;
    document.body.appendChild(probe);
    const c = style(probe).backgroundColor;
    probe.remove();
    return c;
  }

  function luminance(rgb: string): number {
    const c = (rgb.match(/[\d.]+/g) || []).slice(0, 3).map((v) => {
      const x = Number(v) / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function contrast(a: string, b: string): number {
    const x = luminance(a);
    const y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  const box = (el: Element): string => JSON.stringify(el.getBoundingClientRect());

  // theme is the window the tab emulates, and the page's colours in it.
  function theme(): void {
    check(matchMedia('(prefers-color-scheme: dark)').matches === dark, 'the browser did not apply the colour scheme as asked');
    check(matchMedia('(prefers-reduced-motion: reduce)').matches === reduced, 'the browser did not apply prefers-reduced-motion as asked');
    check(innerWidth === (phone ? 375 : 1280), 'the page is ' + innerWidth + ' px wide');
    const bg = style(document.body).backgroundColor;
    check(bg === colourOf('var(--bg)') && bg === (dark ? 'rgb(31, 22, 17)' : 'rgb(255, 250, 240)'), 'the page is not on the ' + (dark ? 'dark' : 'light') + ' --bg: ' + bg);

    const rails = style(document.body, '::before');
    const mask = rails.maskImage || rails.webkitMaskImage;
    check(
      rails.content !== 'none' && rails.display !== 'none' && rails.position === 'fixed' && rails.top === '0px' && rails.bottom === '0px',
      'the rail background does not fill the window: ' + [rails.content, rails.display, rails.position, rails.top, rails.bottom].join(' '),
    );
    check(/^url\("data:image\/svg\+xml/.test(mask), 'the rail background has no tracks: its mask is ' + mask);
    check(rails.backgroundColor === colourOf('var(--rails)') && rails.backgroundColor !== 'rgba(0, 0, 0, 0)', 'the rails are ' + rails.backgroundColor + ', not --rails');

    const tokens = $$('pre [class^="tk-"]');
    check(tokens.length > 0, 'no code is highlighted');
    check(
      tokens.some((s) => {
        const pre = s.closest('pre');
        return !!pre && style(s).color !== style(pre).color;
      }),
      "the highlighted tokens are all in the code's own colour",
    );
  }

  // header is the header's layout: the label under the wordmark, beside the
  // logo, readable and making the header no taller; one row when wide, two
  // when narrow; sticky when wide.
  function header(): void {
    const top = $('header.top');
    const label = $('#release');
    const logo = $('.brand svg', top).getBoundingClientRect();
    const word = $('.brand .nm', top).getBoundingClientRect();
    const at = label.getBoundingClientRect();
    const s = style(label);
    const rem = parseFloat(style(document.documentElement).fontSize);
    check(
      at.left >= logo.right && at.top >= word.top + word.height / 2 && at.bottom <= logo.bottom + 0.5,
      'the label is not under the wordmark, beside the logo: label ' + box(label) + ', logo ' + JSON.stringify(logo) + ', wordmark ' + JSON.stringify(word),
    );
    check(/monospace/.test(s.fontFamily) && s.fontWeight === '500' && Math.abs(parseFloat(s.fontSize) - 0.69 * rem) < 0.01, "the label's font is " + s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily);
    const ratio = contrast(s.color, style(top).backgroundColor);
    check(ratio >= 4.5, 'the label reads at ' + ratio.toFixed(2) + ':1 on the header');
    const height = top.getBoundingClientRect().height;
    label.style.display = 'none';
    const without = top.getBoundingClientRect().height;
    label.style.display = '';
    check(height === without, 'the header is ' + height + 'px high with the label and ' + without + 'px without it');

    const mark = $('.mark', top).getBoundingClientRect();
    const tools = $('.tools', top).getBoundingClientRect();
    const links = $$('.pages .btn', top).map((a) => a.getBoundingClientRect());
    check(
      links.every((r) => r.top === links[0].top && r.left >= 0 && r.right <= innerWidth),
      'the pages are not on one row within the window: ' + JSON.stringify(links),
    );
    check(tools.top < mark.bottom && tools.bottom > mark.top, "the tools are not on the brand's row: tools " + JSON.stringify(tools) + ', brand ' + JSON.stringify(mark));
    check(phone ? links[0].top >= Math.max(mark.bottom, tools.bottom) : links[0].top < mark.bottom, phone ? 'on a phone the pages are not on a row of their own' : "the pages are not on the brand's row");
    check(style(top).position === (phone ? 'static' : 'sticky'), 'the header is ' + style(top).position);
    const theme = $('#theme-open').getBoundingClientRect();
    check(theme.width >= 44 && theme.height >= 40, 'the Theme button is ' + theme.width + ' by ' + theme.height + ' px');
    check(document.documentElement.scrollWidth <= innerWidth, 'the page scrolls sideways: ' + document.documentElement.scrollWidth + ' px in ' + innerWidth);
  }

  // motion is what moves: nothing under reduced motion, else the ride's
  // and the mock's animations on Home.
  async function motion(): Promise<void> {
    if (reduced) {
      await tick(300);
      const moving = document.getAnimations().filter((a) => a.playState === 'running');
      check(moving.length === 0, 'with reduced motion ' + moving.length + ' animations run, as ' + moving.map((a) => (a as CSSAnimation).animationName || a.id).join(' '));
      const named = $$('body *').filter((el) => style(el).animationName !== 'none');
      check(named.length === 0, 'with reduced motion these still animate: ' + named.slice(0, 5).map((el) => el.tagName + '.' + el.getAttribute('class')).join(', '));
      return;
    }
    if (!home()) return;
    check(style($('#hot')).animationName === 'drift', 'the hot track does not drift');
    check(style($('#runstate'), '::before').animationName === 'live-pulse', 'the running pill does not pulse');
  }

  // landing is Home's own layout: the sticky figure, which on a phone
  // scrolls in its own box under a swipe hint, its sublabels, the TOML's
  // colours, and the Theme dialog where it opens.
  async function landing(): Promise<void> {
    const fig = $('#fig');
    check(style(fig).position === (phone ? 'static' : 'sticky'), 'the figure is ' + style(fig).position);
    const hint = $('.hint', fig);
    if (phone) {
      check(style(hint).display === 'block', 'the swipe hint is hidden on a phone');
      check(fig.scrollWidth > fig.clientWidth && style(fig).overflowX === 'auto', 'the figure does not scroll in its own box');
    } else check(style(hint).display === 'none', 'the swipe hint shows on a wide screen');
    const subs = $$('#fig .sub');
    check(subs.length === 9 && subs.every((s) => style(s).display !== 'none'), 'the Read figure hides its sublabels');

    // The TOML's headers, keys, strings, numbers, booleans and templates
    // each have a colour of their own, all readable on the pre.
    const toml = $('pre > span[data-n="1"]').parentElement;
    check(toml, 'Home prints no TOML');
    const ink: string[] = [];
    for (const c of ['h', 'k', 's', 'n', 'b', 't']) {
      const probe = document.createElement('span');
      probe.className = 'tk-' + c;
      toml.appendChild(probe);
      ink.push(style(probe).color);
      probe.remove();
      const ratio = contrast(ink[ink.length - 1], style(toml).backgroundColor);
      check(ratio >= 4.5, '.tk-' + c + ' reads at ' + ratio.toFixed(2) + ':1 on the pre');
    }
    check(new Set([...ink, style(toml).color]).size === 7, 'two kinds of TOML token share a colour: ' + ink.join(' '));

    // The Theme dialog opens under the button, right-aligned to it, or on a
    // phone as a sheet across the bottom whose controls are 44 px high.
    const opener = $('#theme-open');
    const dialog = $('#theme-dialog');
    check(dialog instanceof HTMLDialogElement, 'the page has no Theme dialog');
    opener.click();
    check(dialog.open, 'the Theme dialog did not open');
    for (const a of dialog.getAnimations()) a.finish();
    const ob = opener.getBoundingClientRect();
    const at = dialog.getBoundingClientRect();
    const root = document.documentElement;
    if (phone) {
      check(Math.abs(at.bottom - root.clientHeight) < 1 && Math.abs(at.left) < 1 && Math.abs(at.width - root.clientWidth) < 1, 'on a phone the dialog is not a sheet across the bottom: ' + JSON.stringify(at));
      for (const c of $$('select, button', dialog)) check(c.getBoundingClientRect().height >= 44, 'on a phone ' + (c.id || c.textContent) + ' is ' + c.getBoundingClientRect().height + ' px high');
      check(root.scrollWidth <= innerWidth && dialog.scrollWidth <= dialog.clientWidth, 'the open dialog scrolls sideways');
    } else {
      check(Math.abs(at.top - ob.bottom - 8) < 1.5 && Math.abs(at.right - ob.right) < 1.5, 'the dialog is not under the button, right-aligned to it: ' + JSON.stringify(at) + ' for ' + JSON.stringify(ob));
      check(Math.abs(at.width - 21.5 * parseFloat(style(root).fontSize)) < 1, 'the dialog is ' + at.width + ' px wide');
    }
    dialog.close();
    await tick(50);
  }

  async function run(): Promise<void> {
    theme();
    header();
    if (home()) await landing();
    await motion();
    const gh = maybe('header .tools a.github');
    check(gh && gh.tabIndex === 0, 'the GitHub link is out of the tab order');
    gh.focus();
    check(document.activeElement === gh, 'the GitHub link takes no focus');
    gh.blur();
    const problems = window.testProblems();
    check(problems.length === 0, problems.join('; '));
  }

  // all runs the checks in the look the tab loaded in, or with looks in
  // each of the two.
  async function all(): Promise<void> {
    if (!query.has('looks')) return run();
    const looks: looprailTest.Look[] = [
      { width: 1280, height: 900 },
      { width: 375, height: 800, dark: true, still: true },
    ];
    await looprailTest.eachLook(looks, async (l) => {
      [dark, reduced, phone] = [!!l.dark, !!l.still, l.width < 600];
      scrollTo(0, 0);
      await run();
    });
  }

  window.addEventListener('load', () => {
    setTimeout(() => {
      all().then(
        () => {
          document.body.dataset.test = 'passed';
        },
        (e: unknown) => {
          document.body.dataset.failure = looprailTest.formatError(e);
        },
      );
    }, 1000);
  });
}
