// The checks TestTheColoursFollowTheTheme runs on the page of a fixture,
// with the TOML view of its first step open: in every style of the
// page's sheets and the default, in light and dark, with no colour-vision
// correction and with each one, the page's background, a track and a
// string token take the colours of their variables, light and dark tell
// them apart, each style has a background of its own, and the looks
// change each of the three. The styles and corrections are
// read from the sheets, so none is named here.
(() => {
  const errs = [];
  addEventListener('error', (e) => errs.push(e.message));
  const $ = (s) => document.querySelector(s);
  const looks = (attr) => {
    const out = new Set();
    const re = new RegExp(':root\\[' + attr + '="([^"]+)"\\]');
    for (const sheet of document.styleSheets) for (const r of sheet.cssRules) if (r.selectorText && re.test(r.selectorText)) out.add(re.exec(r.selectorText)[1]);
    return [...out];
  };
  const probe = (value) => {
    const el = document.createElement('span');
    el.style.color = value;
    document.body.append(el);
    const c = getComputedStyle(el).color;
    el.remove();
    return c;
  };
  const run = () => {
    const html = document.documentElement;
    $('#lm-page-map .lm-map .st.stop[data-step]:not([data-step="inputs"])')?.click();
    $('#lm-page-map .spot [data-card][data-view="toml"]').click();
    const track = $('#lm-page-map .lm-map .e.main');
    const str = $('#lm-insp pre.code .t-str');
    if (!track || !str) throw new Error('the page has no track or no string token in its TOML view');
    const palettes = looks('data-palette');
    const visions = looks('data-vision');
    if (palettes.length < 2 || !visions.length) throw new Error('the sheets hold ' + palettes.length + ' styles and ' + visions.length + ' corrections');
    const seen = { bg: new Set(), track: new Set(), str: new Set() };
    // base is the background of each style, in light and dark, in standard
    // vision.
    const base = {};
    for (const palette of ['', ...palettes]) {
      for (const vision of ['', ...visions]) {
        const got = {};
        for (const theme of ['light', 'dark']) {
          const set = (name, v) => (v ? html.setAttribute(name, v) : html.removeAttribute(name));
          set('data-palette', palette);
          set('data-vision', vision);
          set('data-theme', theme);
          const where = (palette || 'the default') + ', ' + theme + ', ' + (vision || 'standard vision');
          const now = { bg: getComputedStyle(document.body).backgroundColor, track: getComputedStyle(track).stroke, str: getComputedStyle(str).color };
          const want = { bg: probe('var(--bg)'), track: probe('var(--edge)'), str: probe('var(--syn-string)') };
          for (const k of Object.keys(now)) {
            if (now[k] !== want[k]) throw new Error(where + ': the ' + k + ' is ' + now[k] + ', not its variable ' + want[k]);
            seen[k].add(now[k]);
          }
          got[theme] = now;
        }
        if (!vision) base[palette] = got.light.bg + ' ' + got.dark.bg;
        for (const k of Object.keys(got.light)) if (got.light[k] === got.dark[k]) throw new Error((palette || 'the default') + ', ' + (vision || 'standard vision') + ': the ' + k + ' is the same in light and dark');
      }
    }
    for (const k of Object.keys(seen)) if (seen[k].size < 3) throw new Error('every look gives the ' + k + ' one of only ' + seen[k].size + ' colours');
    for (const palette of palettes) if (base[palette] === base['']) throw new Error('the style ' + palette + ' gives the page the background of the default');
    if (errs.length) throw new Error(errs.join('; '));
  };
  addEventListener('load', () =>
    setTimeout(() => {
      try {
        run();
        document.body.dataset.test = 'passed';
      } catch (e) {
        document.body.dataset.failure = String(e.message || e);
      }
    }, 30),
  );
})();
