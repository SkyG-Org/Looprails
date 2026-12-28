// live-notes.ts feeds the live page of rows.toml a faked run with log
// records and checks what of the margin notes of live-notes.js needs a
// real browser: the notes sit in the margin beside the column on a wide
// Line pane, a stop's note level with its row, and under their nodes when
// the trail panel is dragged wide and on a phone; and the toggle, off at
// the end, stays off over a reload, which ?phase=reload checks before it
// turns them on again. ?phase=still runs under prefers-reduced-motion: a
// record pings its node with no animation class, and Follow live brings a
// stop into view in the frame that painted it, which it reads on
// looprail-update, rather than gliding there. What a note says, a click on
// a note line, the pulse and the toggle are expert/notes/notes.component.ts's
// in jsdom, and where the notes go for a width live-notes-model.test.ts's.
//
// It waits only on looprail-notes, which says the notes were drawn, and
// takes what it checks of the page when that event fires, never later, for
// a Line drawn anew by a resize replaces the elements it holds.
{
  const { $, $$, maybe, until, click } = looprailTest;

  // Drawing is what the page showed as it drew the notes: the mode, how
  // many notes, the widths of the pane and the column, the notes out of
  // the margin and those not under their nodes, whether the check stop's
  // note is level with its row, the toggle, and what the plan stop says.
  interface Drawing {
    mode: string;
    notes: number;
    pane: number;
    col: number;
    margin: string;
    under: string;
    level: boolean;
    pressed: string | null;
    lnOn: boolean;
    stored: string | null;
    plan: string;
  }

  looprailTest.runCheck(async () => {
    const R = looprail.records;
    const P = looprail.panel;
    const line = $('.railhost > .line');
    const wide = innerWidth >= 900;
    const phase = new URLSearchParams(location.search).get('phase');
    const at = (s: number): string => new Date(Date.UTC(2026, 10, 12, 1, 0, 0) + s * 1000).toISOString();
    const view = (name: string, status: string, more?: object): LooprailStepView =>
      ({ name, path: name, kind: name === 'check' ? 'shell-gate' : 'shell', status, loops: 1, started: at(0), ...(status === 'running' ? {} : { finished: at(5) }), ...more }) as LooprailStepView;
    let seq = 0;
    let clock = 0;
    const rec = (step: string, source: string, kind: string, text: string, more?: object): LooprailRecord => {
      seq++;
      clock += 0.5;
      return { v: 1, id: 'r' + seq, seq, at: at(clock), session: 1, source, kind, step, loop: 1, item: null, block: '', text, data: null, ...more } as LooprailRecord;
    };
    const node = (k: string, sel: string): HTMLElement | undefined => $$(`.railhost .line ${sel}[data-node="${k}"]`).filter((e) => !e.closest('[hidden]'))[0];
    const noteOf = (el: HTMLElement | undefined): HTMLElement | null => (el ? maybe(':scope > .rl-row > .rl-tx > .ln-note', el) : null);
    const box = (el: Element): DOMRect => el.getBoundingClientRect();
    const toggle = (): HTMLElement => $('.ln-toggle');
    const body = (): HTMLElement => $('.rl-body');

    // Where the notes are, which the snapshot of each drawing holds.
    const outOfMargin = (): string => {
      const right = box(body()).right;
      return $$('.ln-note')
        .filter((n) => box(n).left < right + 10)
        .map((n) => n.dataset.noteKey)
        .join(', ');
    };
    const notUnder = (): string =>
      $$('.ln-note')
        .filter((n) => {
          const host = n.closest('.rl-item, .rl-r, .rl-ns, .rl-fold, .rl-r-more');
          return !host || box(n).left < box(host).left - 1 || box(n).right > box(body()).right + 1 || getComputedStyle(n).position !== 'static';
        })
        .map((n) => n.dataset.noteKey)
        .join(', ');
    const snapshot = (mode: string): Drawing => {
      const stop = node('check', '.rl-item');
      const note = noteOf(stop);
      const row = stop ? maybe(':scope > .rl-row', stop) : null;
      return {
        mode,
        notes: $$('.ln-note').length,
        pane: box(line).width,
        col: box($('.rl-col')).width,
        margin: outOfMargin(),
        under: notUnder(),
        level: !!(note && row && box(note).top >= box(row).top && box(note).top < box(row).top + 30 && box(note).width >= 240 && box(note).right <= box(line).right),
        pressed: toggle().getAttribute('aria-pressed'),
        lnOn: line.classList.contains('ln-on'),
        stored: localStorage.getItem('looprail-notes'),
        plan: noteOf(node('plan', '.rl-item'))?.textContent ?? '',
      };
    };
    const drawings: Drawing[] = [];
    looprail.dom.on('looprail-notes', (d) => drawings.push(snapshot(d.mode)));
    // drawn waits until the notes were drawn, after the from-th drawing, as
    // a snapshot that ok holds for says, and answers that snapshot.
    const drawn = async (ok: (d: Drawing) => boolean, what: string, from = 0): Promise<Drawing> => until(() => drawings.slice(from).find(ok), what);
    const feed = (record: LooprailRecord): Promise<void> => push({ type: 'record', record });

    await until(() => document.body.dataset.rail === 'on' && maybe('.rl-item[data-path="check"]') && maybe('.ln-toggle'), 'the Line view and the notes toggle');
    const steps = [
      view('plan', 'passed'),
      view('check', 'running', {
        labels: ['"dns"', '"tls"', '"disk"'],
        items: [{ index: 0, status: 'passed', ended: at(3) }],
        lines: { 0: [{ item: 0, kind: 'log', text: 'dns is fine' }], 1: [{ item: 1, kind: 'log', text: 'tls checking' }], 2: [{ item: 2, kind: 'log', text: 'disk checking' }] },
      }),
    ];
    const seeds = [rec('plan', 'shell', 'call', 'sh plan.sh', { data: { index: 0 } }), rec('plan', 'shell', 'result', 'exit 0', { data: { index: 0, exit: 0 } })];
    const snap = { type: 'snapshot', run: { state: 'running', loop: 'rows', inputs: { '': {} } }, requests: [], steps, records: seeds };

    if (phase === 'reload') {
      looprailTest.check(toggle().getAttribute('aria-pressed') === 'false' && !line.classList.contains('ln-on'), 'the notes are on again after a reload');
      await send(snap);
      looprailTest.check(!maybe('.ln-note'), 'a note shows with the notes off after a reload');
      click(toggle());
      const s = await drawn((d) => d.notes > 0 && d.plan !== '', 'the notes drawn on again');
      looprailTest.check(s.pressed === 'true' && s.lnOn && s.stored === '1', 'the toggle did not keep the notes on');
      return;
    }
    looprailTest.check(toggle().getAttribute('aria-pressed') === 'true' && line.classList.contains('ln-on'), 'the notes do not start on');
    await send(snap);

    if (phase === 'still') {
      // A record bumps its node's ping, with no animation class.
      await drawn((d) => d.notes > 0, 'the notes drawn');
      const pinged: string[] = [];
      const animated: string[] = [];
      new MutationObserver((ms) => {
        for (const m of ms) {
          const e = m.target as HTMLElement;
          if (m.attributeName === 'data-ping') pinged.push(e.dataset.node ?? '');
          else if (e.classList.contains('ln-ping') && !/(^|\s)ln-ping(\s|$)/.test(m.oldValue || '')) animated.push(e.dataset.node ?? '');
        }
      }).observe(line, { attributes: true, attributeFilter: ['data-ping', 'class'], attributeOldValue: true, subtree: true });
      await feed(rec('check', 'shell', 'call', 'echo disk', { item: 2, data: { index: 0 } }));
      await until(() => pinged.includes('check[2]') && pinged.includes('check'), 'the ping of the row and its stop');
      looprailTest.check(!animated.length && !maybe('.ln-ping'), `a record animated ${animated.join(', ')} under prefers-reduced-motion`);

      // Follow live brings the stop the run is at into view in the frame
      // that painted it, not over the frames after.
      const scroller = $('.railhost .rl-scroll');
      const inView = (el: Element | undefined): boolean => {
        if (!el) return false;
        const r = box(el);
        const sr = box(scroller);
        return r.top >= sr.top && r.bottom <= sr.bottom + 1;
      };
      line.style.height = '240px';
      await until(() => !inView(node('region', '.rl-item')), 'the region stop below the fold');
      scroller.scrollTop = 0;
      let painted: { top: number; shown: boolean } | null = null;
      const hear = (): void => {
        const it = node('region', '.rl-item');
        if (!painted && it && it.classList.contains('is-active')) painted = { top: scroller.scrollTop, shown: inView(it) };
      };
      document.addEventListener('looprail-update', hear);
      await send({ type: 'step', step: view('region', 'running', { kind: 'looprail' }) });
      document.removeEventListener('looprail-update', hear);
      const got = painted as { top: number; shown: boolean } | null;
      looprailTest.check(got !== null && got.top > 0 && got.shown, `the Line did not follow the region stop in the frame that painted it: ${JSON.stringify(got)}`);
      line.style.height = '';
      return;
    }

    // Where the notes sit: in the margin beside the column on a wide pane,
    // under their nodes on a phone, once the settled stop says its summary.
    let s = await drawn((d) => R.summary('plan', 1) !== '' && d.plan.includes(R.summary('plan', 1)), "the plan stop's summary");
    if (wide) looprailTest.check(s.mode === 'margin' && s.margin === '' && s.col >= 600 && s.col <= 720, `the notes are not in the margin beside the column: ${JSON.stringify(s)}`);
    else looprailTest.check(s.mode === 'under' && s.under === '' && s.notes > 0, `the notes are not under their nodes on a phone: ${JSON.stringify(s)}`);

    // The check stop's note, which rolls up the newest line from inside
    // it, is level with its row in the margin.
    await feed(rec('check', 'agent', 'call', 'Read deploy.yaml', { item: 1, block: '9', data: { id: 't1', name: 'Read' } }));
    await feed(rec('check', 'agent', 'result', 'done: Read deploy.yaml', { item: 1, block: '9', data: { id: 't1' } }));
    s = await drawn((d) => d.notes > 0 && (noteOf(node('check', '.rl-item'))?.textContent ?? '').includes('Read deploy.yaml'), "the check stop's rolled-up line");
    looprailTest.check(s.level === wide, `the check stop's note is not level with its row: ${JSON.stringify(s)}`);

    // The trail panel dragged wide leaves the Line pane narrow: the notes
    // go under their nodes, and back to the margin when it narrows again.
    if (wide) {
      const mount = P.mount();
      if (mount) mount.head.textContent = 'Trail';
      const grip = $('.lp-grip');
      const from = drawings.length;
      grip.focus();
      grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
      s = await drawn((d) => d.mode === 'under' && d.pane < 900 && d.notes > 0, 'the notes under their nodes with the panel wide', from);
      looprailTest.check(s.under === '', `a note is not under its node: ${s.under}`);
      const back = drawings.length;
      grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
      s = await drawn((d) => d.mode === 'margin' && d.notes > 0, 'the notes back in the margin', back);
      looprailTest.check(s.margin === '', `a note is not in the margin: ${s.margin}`);
    }

    // Off, for the reload to find off.
    const from = drawings.length;
    click(toggle());
    s = await drawn((d) => d.mode === 'off', 'the notes drawn off', from);
    looprailTest.check(s.pressed === 'false' && s.notes === 0 && !s.lnOn && s.stored === '0', `the toggle did not hide the notes or keep its state: ${JSON.stringify(s)}`);
  });
}
