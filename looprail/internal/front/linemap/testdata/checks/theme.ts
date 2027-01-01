// The checks TestTheColoursFollowTheTheme runs on the page of a fixture,
// at a phone's width and a desktop's, with the TOML view of its first step
// open: in every style of the
// page's sheets and the default, in light and dark, with no colour-vision
// correction and with each one, the page's background, a track and a
// string token take the colours of their variables, light and dark tell
// them apart, each style has a background of its own, and the looks
// change each of the three. The styles and corrections are
// read from the sheets, so none is named here.
(() => {
  const { $, maybe } = looprailTest;
  const errs: string[] = [];
  addEventListener('error', (e) => errs.push(e.message));
  const looks = (attr: string) => {
    const out = new Set<string>();
    const re = new RegExp(':root\\[' + attr + '="([^"]+)"\\]');
    for (const sheet of document.styleSheets) {
      for (const r of sheet.cssRules) {
        const m = r instanceof CSSStyleRule ? re.exec(r.selectorText) : null;
        if (m) out.add(m[1]);
      }
    }
    return [...out];
  };
  const probe = (value: string) => {
    const el = document.createElement('span');
    el.style.color = value;
    document.body.append(el);
    const c = getComputedStyle(el).color;
    el.remove();
    return c;
  };
  type Colours = { bg: string; track: string; str: string };
  const names: (keyof Colours)[] = ['bg', 'track', 'str'];
  const run = () => {
    const html = document.documentElement;
    // The first look opens the TOML view of the first step, and the next
    // keep it open.
    if (!document.querySelector('#lmap-insp pre.code .t-str')) {
      maybe('#lmap-page-map .lmap-map .st.stop[data-step]:not([data-step="inputs"])')?.click();
      $('#lmap-page-map .spot [data-card][data-view="toml"]').click();
    }
    const track = document.querySelector('#lmap-page-map .lmap-map .e.main');
    const str = document.querySelector('#lmap-insp pre.code .t-str');
    if (!track || !str) throw new Error('the page has no track or no string token in its TOML view');
    const palettes = looks('data-palette');
    const visions = looks('data-vision');
    if (palettes.length < 2 || !visions.length) throw new Error('the sheets hold ' + palettes.length + ' styles and ' + visions.length + ' corrections');
    const seen = { bg: new Set<string>(), track: new Set<string>(), str: new Set<string>() };
    // base is the background of each style, in light and dark, in standard
    // vision.
    const base: Record<string, string> = {};
    for (const palette of ['', ...palettes]) {
      for (const vision of ['', ...visions]) {
        const got: Record<string, Colours> = {};
        for (const theme of ['light', 'dark']) {
          const set = (name: string, v: string) => (v ? html.setAttribute(name, v) : html.removeAttribute(name));
          set('data-palette', palette);
          set('data-vision', vision);
          set('data-theme', theme);
          const where = (palette || 'the default') + ', ' + theme + ', ' + (vision || 'standard vision');
          const now: Colours = { bg: getComputedStyle(document.body).backgroundColor, track: getComputedStyle(track).stroke, str: getComputedStyle(str).color };
          const want: Colours = { bg: probe('var(--bg)'), track: probe('var(--edge)'), str: probe('var(--syn-string)') };
          for (const k of names) {
            if (now[k] !== want[k]) throw new Error(where + ': the ' + k + ' is ' + now[k] + ', not its variable ' + want[k]);
            seen[k].add(now[k]);
          }
          got[theme] = now;
        }
        if (!vision) base[palette] = got.light.bg + ' ' + got.dark.bg;
        for (const k of names) if (got.light[k] === got.dark[k]) throw new Error((palette || 'the default') + ', ' + (vision || 'standard vision') + ': the ' + k + ' is the same in light and dark');
      }
    }
    for (const k of names) if (seen[k].size < 3) throw new Error('every look gives the ' + k + ' one of only ' + seen[k].size + ' colours');
    for (const palette of palettes) if (base[palette] === base['']) throw new Error('the style ' + palette + ' gives the page the background of the default');
    if (errs.length) throw new Error(errs.join('; '));
  };
  // It runs at a phone's width and a desktop's, in one load, a look each,
  // with reduced motion.
  const sizes: looprailTest.Look[] = [
    { width: 390, height: 844, still: true },
    { width: 1440, height: 1000, still: true },
  ];
  addEventListener('load', () => {
    setTimeout(() => {
      looprailTest.eachLook(sizes, run).then(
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
