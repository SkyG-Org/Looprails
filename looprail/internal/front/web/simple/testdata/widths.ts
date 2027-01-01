// widths.ts checks the Simple page at a desktop's width and a phone's, in
// one load, a look each: on a desktop the panel takes 80% of the window,
// centred, and on a phone the window less its padding. Prose keeps to about 80 characters a line. Run
// details' inputs have no column of their own for a default: an input left
// at its default is marked default after its value, one given in place of
// its default says its default under it, and a state entry's note is under
// its value.
looprailTest.installMockEventSource();

looprailTest.runCheck(async () => {
  const { $, $$, maybe, tick } = looprailTest;
  const { box } = simpleTest;
  await simpleTest.settled();
  await looprailTest.eachLook([{ width: 2000, height: 1000 }, { width: 390, height: 844 }], async () => {
  const w = document.documentElement.clientWidth;
  const panel = box('.panel');
  if (innerWidth > 600) {
    looprailTest.check(
      Math.abs(panel.width - 0.8 * w) <= 1 && Math.abs(panel.left - 0.1 * w) <= 1,
      `the panel is ${panel.width}px wide at ${panel.left}px in a ${w}px viewport`,
    );
  }
  if (innerWidth < 700) looprailTest.check(Math.abs(panel.width - (w - 16)) <= 1, `on a phone the panel is ${panel.width}px of ${w}`);
  const ruler = document.createElement('span');
  ruler.style.cssText = 'display:inline-block;white-space:nowrap';
  ruler.textContent = '0'.repeat(80);
  $('.panel').append(ruler);
  const most = box(ruler).width;
  ruler.remove();
  const md = document.createElement('div');
  md.className = 'md';
  md.textContent = 'Which of the two ways should the page take, now that it has the whole window to itself? '.repeat(6);
  $('.panel').append(md);
  looprailTest.check(box(md).width <= most + 1, `prose runs ${box(md).width}px wide, past 80ch, ${most}px`);
  md.remove();
  ($('details#run-details') as HTMLDetailsElement).open = true;
  await tick(50);
  const rows = $$('.dtab tr') as HTMLTableRowElement[];
  looprailTest.check(
    rows.length === 3 && rows.every((r) => r.cells.length === 2),
    `the card's rows have ${rows.map((r) => r.cells.length)} cells`,
  );
  const row = (name: string): HTMLElement => {
    const r = rows.find((e) => maybe('.dname', e)?.textContent === name);
    looprailTest.check(r, `no row of ${name}`);
    return r;
  };
  const tag = maybe('.dtag', row('issue'));
  looprailTest.check(
    tag && tag.textContent === 'default' && box(tag).left >= box($('.jv', row('issue'))).right,
    'issue has no default marker after its value',
  );
  looprailTest.check(!maybe('.dtag', row('draft')), 'a given value is marked default');
  const def = maybe('.dsub', row('draft'));
  looprailTest.check(def?.textContent === 'default false', `draft says ${def?.textContent}`);
  const note = maybe('.dsub', row('n'));
  looprailTest.check(
    note && note.textContent === '1 change · last set by build' && box(note).top >= box($('.jv', row('n'))).bottom - 1,
    'the state note is not under its value',
  );
  simpleTest.notWide('the page');
  });
});
