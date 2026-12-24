// The checks of the rows of VISUALS.md, one per row id, which
// TestEachRowIsDrawn runs on the page of each fixture. Each takes what it
// expects from the page's definition document, and answers '' when its
// row is drawn so, else what is wrong. The body gets the answers as JSON,
// in data-rows, and data-dived when the page dived into a looprail step.
// TestEveryRowHasASubTest reads the ids of rows below.
addEventListener('load', () => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const d = JSON.parse($('#looprail-definition').textContent);
  const firstKey = d.folder ? (d.folder.entries.find((e) => e.key && d.files[e.key]) || {}).key || '' : d.root;
  const root = d.files[firstKey];
  const none = d.folder ? d.folder.path : '';
  const is = (what, got, want) => (got === want ? '' : what + ' is ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
  const big = (el) => {
    const r = el.getBoundingClientRect();
    return r.width >= 40 && r.height >= 40 ? '' : (el.textContent.trim() || el.getAttribute('aria-label')) + ' is ' + Math.round(r.width) + ' by ' + Math.round(r.height);
  };
  const shown = (el) => !!el && el.getClientRects().length > 0;
  const tick = () => new Promise((r) => setTimeout(r, 30));
  const foot = (path) => {
    const t = $('.lm-foot').textContent.replace(/\s+/g, ' ');
    if (!t.includes('Rendered by looprail render from ' + path + '.')) return 'the footer reads ' + JSON.stringify(t) + ', and names no ' + path;
    if (!t.includes('A static reading of the file: what the looprail is set to do, not a run of it.')) return 'the footer lacks the static-reading sentence';
    return t.includes(d.version) ? '' : 'the footer lacks the version ' + d.version;
  };
  // dive is the first looprail step of the root whose looprail the
  // document holds.
  const dive = root && root.steps.find((s) => s.runs && d.files[s.runs.file]);

  const rows = {
    H1: () => {
      const a = $('.lm-head h1 a');
      if (!a) return 'the h1 holds no link';
      return is('the name', a.textContent, root ? root.name : none) || is('its link', a.getAttribute('href'), '#map');
    },
    H2: () => {
      const path = $('#lm-path');
      const lead = $('#lm-lead');
      if (!root) return path.hidden ? '' : 'a page with no file shows a path';
      const bad = is('the path', path.textContent, root.path) || (shown(path) ? '' : 'the path does not show');
      if (bad) return bad;
      if (!root.description) return lead.hidden ? '' : 'a file with no description shows one';
      if (lead.textContent !== root.description || lead.title !== root.description) return 'the description is ' + JSON.stringify(lead.textContent);
      const narrow = innerWidth < 900;
      const lines = lead.getBoundingClientRect().height / parseFloat(getComputedStyle(lead).lineHeight);
      if (narrow && lines > 2.1) return 'the description takes ' + lines.toFixed(1) + ' lines on a phone';
      return '';
    },
    H3: () => {
      const links = $$('nav.lm-menu a');
      const words = links.map((a) => a.textContent + ' ' + a.getAttribute('href')).join(', ');
      const bad = is('the menu', words, 'Line map #map, State #state, Setup #setup');
      if (bad) return bad;
      const current = links.filter((a) => a.getAttribute('aria-current') === 'page');
      if (current.length !== 1 || current[0].dataset.page !== 'map') return 'the menu marks ' + current.map((a) => a.textContent).join(', ');
      return links.map(big).find((s) => s) || '';
    },
    H4: () => {
      const b = $('#theme-open');
      if (!b || b.getAttribute('aria-haspopup') !== 'dialog') return 'no Theme button';
      const sized = big(b);
      if (sized) return sized;
      b.click();
      const dlg = $('dialog#theme-dialog.thm');
      const open = !!dlg && dlg.open && !!dlg.querySelector('select[data-thm="style"]');
      if (dlg) dlg.close();
      return open ? '' : 'the Theme button opens no Theme dialog';
    },
    // Z1 runs before H5, which dives.
    Z1: () => foot(root ? root.path : none) || is('the title', document.title, (root ? root.name : none) + ': Line map - looprail'),
    H5: async () => {
      if (!dive) return is('the header', $('#lm-name').textContent, root ? root.name : none);
      location.hash = '#map&at=' + encodeURIComponent(dive.name);
      await tick();
      const child = d.files[dive.runs.file];
      document.body.dataset.dived = dive.name;
      return (
        is('the header dived in', $('#lm-name').textContent, root.name) ||
        is('the path dived in', $('#lm-path').textContent, root.path) ||
        is('the title dived in', document.title, child.name + ': Line map - looprail') ||
        foot(child.path)
      );
    },
  };

  setTimeout(async () => {
    const out = {};
    for (const [id, check] of Object.entries(rows)) {
      try {
        out[id] = await check();
      } catch (e) {
        out[id] = 'threw ' + e;
      }
    }
    document.body.dataset.rows = JSON.stringify(out);
    document.body.dataset.test = 'passed';
  }, 30);
});
