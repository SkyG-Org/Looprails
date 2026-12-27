// header-layout.ts checks the Simple page header at both phone and desktop
// widths: no horizontal overflow, collapsible description, view selector,
// operator control, status bar controls, and sticky scroll behaviour.
(() => {
  window.requestAnimationFrame = (cb: FrameRequestCallback): number =>
    window.setTimeout(() => cb(performance.now()), 16);
  const es = looprailTest.installMockEventSource();

  looprailTest.runCheck(async () => {
    const { $, $$, maybe, tick, until } = looprailTest;
    const onPage = (sel: string): boolean => {
      const e = maybe(sel);
      return !!e && e.getClientRects().length > 0;
    };
    const box = (sel: string, root: ParentNode = document): DOMRect =>
      $(sel, root).getBoundingClientRect();

    await until(() => es.latest('events')?.onmessage, 'events stream');
    es.push(
      'message',
      { type: 'design', design: { looprail: 'wave_tickets', steps: [] } },
      'events',
    );
    es.push(
      'message',
      {
        type: 'snapshot',
        run: { state: 'running', controls: true },
        steps: [],
        requests: [],
        limits: {},
      },
      'events',
    );
    await until(
      () => onPage('.runcontrols .runkill'),
      `controls: ${maybe('.runcontrols')?.outerHTML ?? 'none'}`,
    );
    await tick(0);

    const narrow = window.innerWidth < 700;
    looprailTest.check(
      document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      `the page is ${document.documentElement.scrollWidth}px wide in ${document.documentElement.clientWidth}`,
    );
    for (const sel of ['.toprow', '.lrline', '.runbar', '.inrow', '.nowbox']) {
      const e = $(sel);
      looprailTest.check(
        e.scrollWidth <= e.clientWidth + 1 && box(sel).right <= window.innerWidth + 0.5,
        `${sel} runs past the window: ${e.scrollWidth} > ${e.clientWidth}`,
      );
    }
    looprailTest.check(
      box('.top .lead').height <= 30,
      `the description is ${box('.top .lead').height}px high`,
    );
    const lead = $('.top .lead') as HTMLDetailsElement;
    const sum = $('.top .lead > summary');
    sum.click();
    looprailTest.check(lead.open, 'a press does not open the description');
    looprailTest.check(
      box('.top .lead').height > 30 &&
        box('.top .lead').right <= window.innerWidth + 0.5 &&
        sum.scrollWidth <= sum.clientWidth + 1 &&
        sum.scrollHeight <= sum.clientHeight + 1,
      `the open description is ${box('.top .lead').height}px high, ${sum.scrollWidth}px wide in ${sum.clientWidth}, ${sum.scrollHeight}px of ${sum.clientHeight}`,
    );
    sum.click();
    looprailTest.check(
      $$('.pathchip').length === 3,
      `the header has ${$$('.pathchip').length} chips`,
    );
    const nav = $('.hdr-right .pageswitch');
    const entries = $$('a', nav);
    const boxes = entries.map((a) => a.getBoundingClientRect());
    looprailTest.check(
      entries.map((a) => a.firstChild?.textContent ?? '').join() === 'Gen,Simple,Expert,Setup,State' &&
        $('.stcount', nav).textContent === '123',
      `the selector is ${nav.outerHTML}`,
    );
    boxes.forEach((b, i) => {
      looprailTest.check(
        Math.abs(b.top - boxes[0].top) <= 1 &&
          b.height >= 44 &&
          b.right <= window.innerWidth + 0.5 &&
          entries[i].scrollWidth <= entries[i].clientWidth + 1,
        `${entries[i].textContent ?? ''} is at ${b.left}..${b.right}, ${b.top}+${b.height}, ${entries[i].scrollWidth}px wide in ${entries[i].clientWidth}`,
      );
    });
    const row = ['.hdr-right .opctl', '.hdr-right .pageswitch', '.hdr-right .theme-open'].map(
      (s) => box(s),
    );
    row.forEach((b, i) => {
      looprailTest.check(
        b.height > 0 &&
          (i === 0 || b.left >= row[i - 1].right - 0.5) &&
          Math.abs((b.top + b.bottom) / 2 - (row[0].top + row[0].bottom) / 2) <= 2,
        `Ask Operator, the selector and the theme are ${row.map((r) => `${r.left}..${r.right}@${r.top}`).join(' ')}`,
      );
    });
    looprailTest.check(
      box('.nowbox').height <= window.innerHeight / 3 + 1,
      `the status bar is ${box('.nowbox').height}px of ${window.innerHeight}`,
    );
    const segs = box('.nowmini .segs');
    const step = box('.nowmini .nowstep');
    const body = box('.nowbody');
    looprailTest.check(
      segs.width >= body.width - 2 && segs.top >= step.bottom - 1,
      `the folded progress bar is ${segs.width}px of ${body.width}, at ${segs.top} under ${step.bottom}`,
    );
    const pause = box('.runcontrols .runpause');
    const stop = box('.runcontrols .runkill');
    if (narrow) {
      looprailTest.check(
        Math.abs(pause.width - stop.width) <= 1,
        `Pause is ${pause.width}px and Stop… ${stop.width}`,
      );
      const ctl = box('.runcontrols');
      const nowRow = box('.nowbox');
      looprailTest.check(
        Math.abs(ctl.left - nowRow.left - (nowRow.right - ctl.right)) <= 24,
        `the controls are not centred: ${ctl.left}..${ctl.right} in ${nowRow.left}..${nowRow.right}`,
      );
      const right = box('.hdr-right');
      const w = document.documentElement.clientWidth;
      looprailTest.check(
        right.width >= w * 0.85 && Math.abs(right.left - (w - right.right)) <= 2,
        `the title row's buttons are ${right.left}..${right.right} of ${w}`,
      );
    }

    const spacer = document.createElement('div');
    spacer.style.height = '4000px';
    document.body.append(spacer);
    window.scrollTo(0, 2000);
    await tick(50);
    const top = box('.toprow');
    const now = box('.nowbox');
    looprailTest.check(Math.abs(top.top) <= 1, `scrolled, the title row is at ${top.top}`);
    looprailTest.check(
      Math.abs(now.top - top.bottom) <= 1,
      `scrolled, the status bar is at ${now.top}, not under the title row at ${top.bottom}`,
    );
    for (const sel of ['.lrline', '.runbar', '.inrow']) {
      looprailTest.check(
        box(sel).bottom <= 0,
        `scrolled, ${sel} is still on the page at ${box(sel).bottom}`,
      );
    }
    if (narrow) {
      looprailTest.check(
        getComputedStyle($('.nowbody .sline')).display === 'none',
        'scrolled on a phone, the status bar keeps its full form',
      );
    }
  });
})();
