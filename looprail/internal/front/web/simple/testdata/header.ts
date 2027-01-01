// header.ts checks the Simple page's header at a phone's width and a
// desktop's, in each theme, in one load, a look each: no row of it runs past the window, the description keeps to
// one line until a press opens it whole, the folded status bar holds its
// progress bar on a row of its own across its width, the button rows are
// centred, Pause and Stop… alike wide, and the status bar takes at most a
// third of the window. The title row holds Ask Operator, the selector of
// the views with its five entries, State with a count of three digits, in
// one row, each at least 44px high and none cut, and the theme button,
// none over another. Scrolled down, only the title row and the status bar
// under it are left at the top. The run's events offer its controls,
// which the Expert page's script draws in the status bar.
window.requestAnimationFrame = (cb: FrameRequestCallback): number =>
  window.setTimeout(() => cb(performance.now()), 16);
looprailTest.installMockEventSource((s) => {
  if (s.url !== 'events') return;
  window.setTimeout(() => {
    s.push('message', { type: 'design', design: { looprail: 'wave_tickets', steps: [] } });
    s.push('message', { type: 'snapshot', run: { state: 'running', controls: true }, steps: [], requests: [], limits: {} });
  });
});

looprailTest.runCheck(async () => {
  const { $, $$, until } = looprailTest;
  const { box, shown } = simpleTest;
  const failures: string[] = [];
  const fail = (m: string): void => {
    failures.push(m);
  };
  await until(
    () => shown(document.querySelector('.runcontrols .runkill')),
    `the controls: ${document.querySelector('.runcontrols')?.outerHTML ?? 'none'}`,
  );
  await simpleTest.settled();
  const looks = [
    { width: 390, height: 844 },
    { width: 390, height: 844, dark: true },
    { width: 1440, height: 900 },
    { width: 1440, height: 900, dark: true },
  ];
  await looprailTest.eachLook(looks, async (l) => {
  const at = `${looprailTest.lookName(l)}: `;
  const from = failures.length;
  const narrow = innerWidth < 700;
  const doc = document.documentElement;
  if (doc.scrollWidth > doc.clientWidth) fail(`the page is ${doc.scrollWidth}px wide in ${doc.clientWidth}`);
  for (const s of ['.toprow', '.lrline', '.runbar', '.inrow', '.nowbox']) {
    const e = $(s);
    if (e.scrollWidth > e.clientWidth + 1 || box(s).right > innerWidth + 0.5) {
      fail(`${s} runs past the window: ${e.scrollWidth} > ${e.clientWidth}`);
    }
  }
  if (box('.top .lead').height > 30) fail(`the description is ${box('.top .lead').height}px high`);
  const lead = $('.top .lead') as HTMLDetailsElement;
  const sum = $('.top .lead > summary');
  sum.click();
  if (!lead.open) fail('a press does not open the description');
  else if (
    box(lead).height <= 30 ||
    box(lead).right > innerWidth + 0.5 ||
    sum.scrollWidth > sum.clientWidth + 1 ||
    sum.scrollHeight > sum.clientHeight + 1
  ) {
    fail(
      `the open description is ${box(lead).height}px high, ${sum.scrollWidth}px wide in ${sum.clientWidth}, ${sum.scrollHeight}px of ${sum.clientHeight}`,
    );
  }
  sum.click();
  if ($$('.pathchip').length !== 3) fail(`the header has ${$$('.pathchip').length} chips`);
  const nav = $('.hdr-right .pageswitch');
  const entries = $$('a', nav);
  const boxes = entries.map((a) => a.getBoundingClientRect());
  if (entries.map((a) => a.firstChild?.textContent ?? '').join() !== 'Gen,Simple,Expert,Setup,State' || $('.stcount', nav).textContent !== '123') {
    fail(`the selector is ${nav.outerHTML}`);
  }
  boxes.forEach((b, i) => {
    const e = entries[i];
    if (Math.abs(b.top - boxes[0].top) > 1 || b.height < 44 || b.right > innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1) {
      fail(`${e.textContent} is at ${b.left}..${b.right}, ${b.top}+${b.height}, ${e.scrollWidth}px wide in ${e.clientWidth}`);
    }
  });
  const row = ['.hdr-right .opctl', '.hdr-right .pageswitch', '.hdr-right .theme-open'].map((s) => box(s));
  row.forEach((b, i) => {
    const mid = (r: DOMRect) => (r.top + r.bottom) / 2;
    if (b.height === 0 || (i > 0 && b.left < row[i - 1].right - 0.5) || Math.abs(mid(b) - mid(row[0])) > 2) {
      fail(`Ask Operator, the selector and the theme are ${row.map((r) => `${r.left}..${r.right}@${r.top}`).join(' ')}`);
    }
  });
  if (box('.nowbox').height > innerHeight / 3 + 1) fail(`the status bar is ${box('.nowbox').height}px of ${innerHeight}`);
  const segs = box('.nowmini .segs');
  const step = box('.nowmini .nowstep');
  const body = box('.nowbody');
  if (segs.width < body.width - 2 || segs.top < step.bottom - 1) {
    fail(`the folded progress bar is ${segs.width}px of ${body.width}, at ${segs.top} under ${step.bottom}`);
  }
  const pause = box('.runcontrols .runpause');
  const stop = box('.runcontrols .runkill');
  if (narrow) {
    if (Math.abs(pause.width - stop.width) > 1) fail(`Pause is ${pause.width}px and Stop… ${stop.width}`);
    const ctl = box('.runcontrols');
    const bar = box('.nowbox');
    if (Math.abs(ctl.left - bar.left - (bar.right - ctl.right)) > 24) {
      fail(`the controls are not centred: ${ctl.left}..${ctl.right} in ${bar.left}..${bar.right}`);
    }
    const right = box('.hdr-right');
    const w = doc.clientWidth;
    if (right.width < w * 0.85 || Math.abs(right.left - (w - right.right)) > 2) {
      fail(`the title row's buttons are ${right.left}..${right.right} of ${w}`);
    }
  }
  const spacer = document.createElement('div');
  spacer.style.height = '4000px';
  document.body.append(spacer);
  scrollTo(0, 2000);
  await looprailTest.tick(50);
  const top = box('.toprow');
  const now = box('.nowbox');
  if (Math.abs(top.top) > 1) fail(`scrolled, the title row is at ${top.top}`);
  if (Math.abs(now.top - top.bottom) > 1) fail(`scrolled, the status bar is at ${now.top}, not under the title row at ${top.bottom}`);
  for (const s of ['.lrline', '.runbar', '.inrow']) {
    if (box(s).bottom > 0) fail(`scrolled, ${s} is still on the page at ${box(s).bottom}`);
  }
  if (narrow && getComputedStyle($('.nowbody .sline')).display !== 'none') fail('scrolled on a phone, the status bar keeps its full form');
  spacer.remove();
  scrollTo(0, 0);
  await looprailTest.tick(50);
  for (let i = from; i < failures.length; i++) failures[i] = at + failures[i];
  });
  looprailTest.check(failures.length === 0, failures.join('; '));
});
