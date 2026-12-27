// page-layout.ts verifies desktop and phone panel width, 80ch prose measure,
// and the Run details table's two-column default/note layout.
(() => {
  looprailTest.installMockEventSource();

  looprailTest.runCheck(async () => {
    const { $, $$, maybe, tick } = looprailTest;
    await tick(0);
    const box = (e: Element): DOMRect => e.getBoundingClientRect();
    const w = document.documentElement.clientWidth;
    const panel = box($('.panel'));
    if (window.innerWidth > 600) {
      looprailTest.check(
        Math.abs(panel.width - 0.8 * w) <= 1 && Math.abs(panel.left - 0.1 * w) <= 1,
        `the panel is ${panel.width}px wide at ${panel.left}px in a ${w}px viewport`,
      );
    }
    if (window.innerWidth < 700) {
      looprailTest.check(
        Math.abs(panel.width - (w - 16)) <= 1,
        `on a phone the panel is ${panel.width}px of ${w}`,
      );
    }

    const ruler = document.createElement('span');
    ruler.style.cssText = 'display:inline-block;white-space:nowrap';
    ruler.textContent = '0'.repeat(80);
    $('.panel').append(ruler);
    const most = box(ruler).width;
    ruler.remove();

    const md = document.createElement('div');
    md.className = 'md';
    md.textContent =
      'Which of the two ways should the page take, now that it has the whole window to itself? '.repeat(
        6,
      );
    $('.panel').append(md);
    looprailTest.check(
      box(md).width <= most + 1,
      `prose runs ${box(md).width}px wide, past 80ch, ${most}px`,
    );
    md.remove();

    ($('details#run-details') as HTMLDetailsElement).open = true;
    await tick(50);
    const rows = $$('.dtab tr') as HTMLTableRowElement[];
    looprailTest.check(
      rows.length === 3 && rows.every((r) => r.cells.length === 2),
      `the card's rows have ${rows.map((r) => r.cells.length).join(',')} cells`,
    );
    const row = (name: string): HTMLTableRowElement => {
      const found = rows.find((r) => maybe('.dname', r)?.textContent === name);
      looprailTest.check(found, `missing row ${name}`);
      return found;
    };
    const issueRow = row('issue');
    const tag = maybe('.dtag', issueRow);
    looprailTest.check(
      tag && tag.textContent === 'default' && box(tag).left >= box($('.jv', issueRow)).right,
      'issue has no default marker after its value',
    );
    const draftRow = row('draft');
    looprailTest.check(!maybe('.dtag', draftRow), 'a given value is marked default');
    const def = maybe('.dsub', draftRow);
    looprailTest.check(
      def && def.textContent === 'default false',
      `draft says ${def ? def.textContent ?? '' : 'none'}`,
    );
    const nRow = row('n');
    const note = maybe('.dsub', nRow);
    looprailTest.check(
      note &&
        note.textContent === '1 change · last set by build' &&
        box(note).top >= box($('.jv', nRow)).bottom - 1,
      'the state note is not under its value',
    );
    looprailTest.check(
      document.documentElement.scrollWidth <= w,
      `the page is ${document.documentElement.scrollWidth}px wide in ${w}`,
    );
  });
})();
