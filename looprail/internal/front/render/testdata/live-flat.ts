// live-flat.ts feeds the live page of rows.toml the faked run of
// live-trail.ts and checks the flat view of live-trail-flat.ts: the
// trail's toggle switches to it and back, and the choice lasts; a panel of
// 640 px or more shows the seven columns, in time order, a call and its
// result one row; a narrower one shows four and opens the selected row to
// the rest, and dragging the panel switches between them; the step events
// hide by default and show when asked; the scope set in the Episodes view,
// follow-live and its pill hold; a click opens the node on the Line; a phone
// shows two-line rows; and 300 items stay within about 300 rows. With
// ?phase=reload it checks the view chosen by the first phase.
//
// It runs in jsdom (live-trail.component.ts, the page's data-component),
// which checks everything but what needs a browser, and in Chromium
// (TestLiveFlat), which checks only that: the columns each width shows,
// the drag of the panel, a node shown on the Line, a value opening in the
// native viewer, a phone's two-line rows, follow-live paused and resumed
// by scrolling, and the view kept over a reload. A replay (data-replay)
// checks both in Chromium.
{
  const { $, $$, maybe, until, frame, click } = looprailTest;
  const check: (cond: unknown, msg: string) => asserts cond = looprailTest.check;

  looprailTest.runCheck(async () => {
    const component = document.documentElement.hasAttribute('data-component');
    // model is whether the checks that need no browser run, browser
    // whether those that need one do.
    const model = component || document.documentElement.hasAttribute('data-replay');
    const browser = !component;
    const T = looprail.trail;
    const M = looprail.items;
    const P = looprail.panel;
    const reload = new URLSearchParams(location.search).get('phase') === 'reload';
    const base = Date.UTC(2026, 10, 12, 1, 0, 0);
    const at = (s: number): string => new Date(base + s * 1000).toISOString();
    const phone = innerWidth < 900;
    const kinds: Record<string, string> = { plan: 'shell', check: 'shell-gate', region: 'looprail' };
    const view = (name: string, status: string, more?: Partial<LooprailStepView>): LooprailStepView =>
      Object.assign(
        { name, path: name.replace(/\[\d+\]/g, ''), kind: kinds[name] || 'shell', status, loops: status === 'pending' ? 0 : 1 },
        status === 'pending' ? {} : { started: at(0) },
        status === 'running' || status === 'pending' ? {} : { finished: at(5) },
        more,
      );
    const tx = (e: Element | null | undefined): string => (e ? (e.textContent ?? '') : '');
    let drawn = 0;
    document.addEventListener('looprail-trail', () => drawn++);
    const redrawn = async (what?: string): Promise<void> => {
      const n = drawn;
      await until(() => drawn > n, what || 'the trail drawn');
    };
    const tap = async (e: HTMLElement | null | undefined): Promise<void> => {
      check(e, 'nothing to tap');
      const n = drawn;
      click(e);
      await until(() => drawn > n, 'the trail drawn after a click');
    };
    const feed = (r: LooprailRecord): void => {
      window.feed?.onmessage?.({ data: JSON.stringify({ type: 'record', record: r }) });
    };

    let seq = 0;
    const all: LooprailRecord[] = [];
    window.searchRecords = [];
    const rec = (t: number, step: string, source: string, kind: string, text: string, more?: Partial<LooprailRecord>): LooprailRecord => {
      const r: LooprailRecord = Object.assign({ v: 1, id: 'r' + ++seq, seq, at: at(t), session: 1, source, kind, step, loop: 1, item: null, block: '', text, data: null }, more);
      all.push(r);
      window.searchRecords.push({ ...r, item: r.item ?? undefined });
      return r;
    };
    const status = (t: number, step: string, s: string, more?: Partial<LooprailRecord>): LooprailRecord =>
      rec(t, step, 'looprail', 'step', s, Object.assign({ data: { status: s, loops: (more && more.loop) || 1 } }, more));
    const shell = (t: number, step: string, cmd: string, exit: number, more?: Partial<LooprailRecord>): LooprailRecord => {
      const i = seq;
      rec(t, step, 'shell', 'call', cmd, Object.assign({ data: { index: i } }, more));
      return rec(t + 0.5, step, 'shell', 'result', 'exit ' + exit, Object.assign({ data: { index: i, exit } }, more));
    };
    status(0, 'plan', 'running');
    shell(0.1, 'plan', 'sh rollout.sh plan', 0);
    status(1, 'plan', 'passed');
    status(1, 'check', 'running');
    ['dns', 'tls', 'disk'].forEach((c, i) => shell(1.2 + i * 0.1, 'check', "sh rollout.sh check '" + c + "'", i === 1 ? 1 : 0, { item: i }));
    const out = Array.from({ length: 15 }, (_, i) => 'tls: line ' + (i + 1)).join('\n');
    rec(4, 'check', 'shell', 'output', out.slice(0, 40), { item: 1, block: 'o1', data: { index: 3 } });
    rec(4.1, 'check', 'shell', 'output', out.slice(40) + '\n', { item: 1, block: 'o1', data: { index: 3 } });
    status(5, 'check', 'failed');
    status(6, 'plan', 'running', { loop: 2 });
    shell(6.1, 'plan', 'sh rollout.sh plan', 0, { loop: 2 });
    status(7, 'plan', 'passed', { loop: 2 });
    status(8, 'check', 'running', { loop: 2 });
    for (let i = 0; i < 10; i++) shell(8.1 + i * 0.05, 'check', "sh rollout.sh check 'c" + i + "'", 0, { item: i, loop: 2 });
    const agent = (t: number, kind: string, text: string, more?: Partial<LooprailRecord>): LooprailRecord => rec(t, 'check', 'agent', kind, text, Object.assign({ item: 10, loop: 2 }, more));
    agent(12, 'thought', 'The canary config ', { block: 'b1' });
    agent(12.2, 'thought', 'pins two zones.', { block: 'b1' });
    agent(12.4, 'call', 'Read deploy.yaml', { block: '7', data: { id: 't1', name: 'Read' } });
    agent(12.6, 'result', 'done: Read deploy.yaml', { block: '7', data: { id: 't1' } });
    status(9, 'region', 'running');
    shell(9.1, 'region[0]/zones', 'sh rollout.sh zones eu', 0);
    shell(10.1, 'region[0]/zone[0]/canary', 'sh rollout.sh canary eu-a', 0);
    shell(10.2, 'region[0]/zone[1]/canary', 'sh rollout.sh canary eu-b', 0);
    shell(11.1, 'region[0]/zone[1]/probe', 'sh rollout.sh probe eu-b', 1);
    const seeds = [
      rec(12.8, 'region[0]/zone[1]/canary', 'mcp', 'call', 'create_issue on tracker', { loop: 2 }),
      rec(12.9, 'region[0]/zone[1]/canary', 'mcp', 'result', 'ok', { loop: 2, data: { is_error: false } }),
      status(13, 'region[1]/zones', 'running'),
      rec(13.1, 'region[1]/zones', 'shell', 'call', 'sh rollout.sh zones us', { data: { index: 0 } }),
      agent(13.2, 'message', 'The plan ', { block: 'm1' }),
      agent(13.3, 'message', 'looks right.', { block: 'm1' }),
      rec(13.4, 'region[1]/zones', 'harness', 'stderr', 'warming up'),
      agent(13.5, 'call', 'Bash git diff', { block: '8', data: { id: 't2', name: 'Bash' } }),
      agent(13.6, 'result', 'done: Bash git diff', { block: '8', data: { id: 't2' } }),
      status(13.7, 'check', 'running', { item: 10, loop: 2 }),
    ];
    // A snapshot of ten records, as many as the server keeps, says the page
    // did not see the run from its start.
    const byId = new Map(all.map((r) => [r.id, r]));

    const labels = Array.from({ length: 12 }, (_, i) => '"c' + i + '"');
    const run1: LooprailAttemptView = {
      kind: 'retry',
      loop: 1,
      status: 'failed',
      started: at(1),
      finished: at(5),
      labels: ['"dns"', '"tls"', '"disk"'],
      error: 'item 1: exit 1',
      items: [
        { index: 0, status: 'passed', ended: at(2) },
        { index: 1, status: 'failed', error: 'run[0] (sh rollout.sh check tls) exited 1', ended: at(4) },
        { index: 2, status: 'passed', ended: at(2) },
      ],
      begun: { 0: at(1.2), 1: at(1.3), 2: at(1.4) },
    };
    const begun: Record<number, string> = {};
    labels.forEach((_, i) => {
      if (i < 11) begun[i] = at(8.1 + i * 0.05);
    });
    const steps = [
      view('plan', 'passed', { loops: 2, started: at(6), finished: at(7), attempts: [{ kind: 'iteration', loop: 1, status: 'passed', started: at(0), finished: at(1) }] }),
      view('check', 'running', {
        loops: 2,
        started: at(8),
        labels,
        begun,
        attempts: [run1],
        items: labels.slice(0, 10).map((_, index) => ({ index, status: 'passed', ended: at(9) })),
        lines: { 10: [{ item: 10, kind: 'log', text: 'c10 runs' }] },
      }),
      view('region', 'running', { started: at(9), labels: ['{"region":"eu"}', '{"region":"us"}'] }),
      view('region[0]/zones', 'passed', { started: at(9), finished: at(9.6) }),
      view('region[0]/zone', 'running', { kind: 'looprail', started: at(10), labels: ['{"region":"eu","zone":"a"}', '{"region":"eu","zone":"b"}'], items: [{ index: 0, status: 'passed', ended: at(11.5) }] }),
      view('region[0]/zone[0]/canary', 'passed', { started: at(10), finished: at(10.6) }),
      view('region[0]/zone[1]/canary', 'running', { loops: 2, started: at(12), attempts: [{ kind: 'iteration', loop: 1, status: 'passed', started: at(10.1), finished: at(10.8) }] }),
      view('region[0]/zone[1]/probe', 'pending', { kind: 'shell-gate', loops: 1, attempts: [{ kind: 'retry', loop: 1, status: 'failed', started: at(11), finished: at(11.8), error: 'the probe failed' }] }),
      view('region[1]/zones', 'running', { started: at(13) }),
    ];
    const inputs = {
      '': {},
      'region[0]/': { region: 'eu' },
      'region[1]/': { region: 'us', note: 'a rollout note long enough that a line of eighty characters cannot hold it whole' },
      'region[0]/zone[0]/': { region: 'eu', zone: 'a' },
      'region[0]/zone[1]/': { region: 'eu', zone: 'b' },
    };

    const toggle = (): HTMLElement => $('.lp .tr-views');
    const flat = (): HTMLElement | null => maybe('.lp .tr-host.fl');
    const table = (): HTMLElement => $('.lp .tr-host.fl');
    const shown = (el: Element | null): boolean => !!el && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0;
    const heads = (): string =>
      $$('.fl-hd > span', table())
        .filter(shown)
        .map((e) => e.textContent)
        .join();
    const rows = (): HTMLElement[] => {
      const f = flat();
      return f ? $$('.fl-rows > .fl-r', f) : [];
    };
    const recRows = (): HTMLElement[] => rows().filter((r) => r.dataset.id && !r.dataset.ep && !r.classList.contains('is-step'));
    const cell = (r: Element | null | undefined, c: string): string => tx(r ? maybe('.fl-' + c, r) : null);
    const rowOf = (id: string): HTMLElement | undefined => rows().find((r) => r.dataset.id === id);
    const theRow = (id: string): HTMLElement => {
      const r = rowOf(id);
      check(r, 'no row of ' + id);
      return r;
    };

    await until(() => document.body.dataset.rail === 'on' && maybe('.rl-item[data-path="check"]'), 'the Line view');
    if (model) check(T.views().join() === 'episodes,flat', 'the trail offers the views ' + T.views());

    if (reload) {
      check(T.current() === 'flat', 'the flat view is not in place after a reload: ' + T.current());
      await send({ type: 'snapshot', run: { state: 'running', loop: 'rows', inputs }, requests: [], steps, records: seeds });
      await until(() => flat() && rows().length, 'the flat table after a reload');
      check($('[data-view="flat"]', toggle()).classList.contains('is-on'), 'the toggle does not say flat after a reload');
      await tap($('[data-view="episodes"]', toggle()));
      check(T.current() === 'episodes' && localStorage.getItem('looprail-trail-view') === 'episodes', 'the episodes were not kept');
      return;
    }

    if (model) check(T.current() === 'episodes' && localStorage.getItem('looprail-trail-view') === null, 'the trail does not start on the episodes');
    await send({ type: 'snapshot', run: { state: 'running', loop: 'rows', inputs }, requests: [], steps, records: seeds });
    await until(() => maybe('.lp .tr-h'), 'the episodes');
    // The sheet grows on compositor frames, which a busy machine lets fall
    // behind the virtual clock, and follow-live below reads the body's
    // height. This tests the flat view, not that animation, so the sheet
    // opens at once.
    if (phone) {
      $('.lp').style.transition = 'none';
      P.sheet('full');
    }
    await frame();

    // ---- the toggle, and a scope set in the Episodes view ----
    if (model) {
      check(
        !toggle().hidden &&
          $$('button', toggle())
            .map((b) => b.textContent)
            .join() === 'episodes,flat',
        'the toggle shows ' + toggle().outerHTML,
      );
      await tap($$('.tr-crumbs .tr-cr', $('.tr-h[data-ep="region[0]/zone[1]/canary~2"]')).find((b) => b.textContent === 'eu/b'));
      check(T.scope() === 'region[0]/zone[1]', 'the crumb scoped the trail to ' + T.scope());
    }
    await tap($('[data-view="flat"]', toggle()));
    check(T.current() === 'flat' && flat() && !maybe('.lp .tr-h'), 'the flat view did not draw');
    if (model) {
      check(localStorage.getItem('looprail-trail-view') === 'flat', 'the flat view was not kept');
      await until(() => recRows().length, 'the rows of eu/b');
      check(T.scope() === 'region[0]/zone[1]' && rows().every((r) => !r.dataset.key || r.dataset.key.startsWith('region[0]/zone[1]')), 'the scope did not hold: ' + rows().map((r) => r.dataset.key));
      check(
        $$('.tr-scope .tr-cr')
          .map((b) => b.textContent)
          .join() === 'run,region,eu,zone,eu/b,✕',
        'the scope bar says ' + $$('.tr-scope .tr-cr').map((b) => b.textContent),
      );
      await tap($('.tr-scope .tr-x'));
      check(T.scope() === '', 'the bar did not widen to the run');
    }

    // ---- the rows, oldest first, a call and its result one row ----
    const tls = all.find((r) => r.step === 'check' && r.item === 1 && r.kind === 'call');
    const tlsResult = all.find((r) => r.step === 'check' && r.item === 1 && r.kind === 'result');
    check(tls && tlsResult, 'no call of tls');
    await until(() => rowOf(tls.id), 'the call of tls, fetched');
    const mcp = seeds[0];
    if (model) {
      const times = recRows().map((r) => Date.parse(byId.get(r.dataset.id ?? '')?.at ?? ''));
      check(
        times.every((t, i) => !i || t >= times[i - 1]),
        'the rows are not in time order: ' + recRows().map((r) => r.dataset.id),
      );
      check(!rowOf(tlsResult.id) && T.rows().every((r) => r.id !== tlsResult.id), 'the result of tls is a row of its own');
      check(
        cell(theRow(tls.id), 'ty') === 'shell call' && cell(theRow(tls.id), 'xt') === "sh rollout.sh check 'tls'" && tx(maybe('.tr-tail', theRow(tls.id))).startsWith('✗ exit 1'),
        'the call of tls says ' + tx(theRow(tls.id)),
      );
      check(cell(theRow(mcp.id), 'ty') === 'mcp call' && tx(maybe('.tr-tail', theRow(mcp.id))).startsWith('✓ ok') && !rowOf(seeds[1].id), 'the mcp call says ' + tx(theRow(mcp.id)));
      const stepIds = new Set(all.filter((r) => r.kind === 'step').map((r) => r.id));
      check(T.rows().length && T.rows().every((r) => r.key && Number.isInteger(r.loop) && !stepIds.has(r.id)), 'the rows are not marked, or a step record is a row');
      // Every row holds all seven columns: the width of the panel decides
      // which show.
      check(cell(theRow(mcp.id), 's') === '…/canary r2', 'the short step is ' + cell(theRow(mcp.id), 's'));
      const r = theRow(mcp.id);
      check(
        maybe('.fl-k .mini.k-shell', r) && cell(r, 'n') === 'canary' && cell(r, 'id') === 'region[eu]/zone[eu/b]/canary r2' && cell(r, 'in') === '{"region":"eu","zone":"b"}' && cell(r, 'xt') === 'create_issue on tracker',
        'the row of the mcp call says ' + [cell(r, 'n'), cell(r, 'id'), cell(r, 'in'), cell(r, 'xt')].join(' | '),
      );
      check(cell(theRow(tls.id), 'id') === 'check[tls]' && cell(theRow(tls.id), 'in') === '{"each":"tls"}', 'the row of tls says ' + cell(theRow(tls.id), 'id') + ' | ' + cell(theRow(tls.id), 'in'));
    }

    if (browser) {
      // ---- the width of the panel, not the window, decides the columns ----
      check(!table().classList.contains('is-wide'), 'the table is wide at ' + $('.lp').getBoundingClientRect().width + ' px');
      const narrow = phone ? '' : 'time,type,step,text';
      check(heads() === narrow, 'the narrow table heads ' + heads());
      check(shown(maybe('.fl-s', theRow(mcp.id))) && !shown(maybe('.fl-id', theRow(mcp.id))) && !shown(maybe('.fl-in', theRow(mcp.id))), 'the narrow row shows the full id or the inputs');
      if (!phone) {
        const grip = $('.lp-grip');
        const y = grip.getBoundingClientRect().top + 200;
        const x0 = grip.getBoundingClientRect().left + 2;
        const pointer = (type: string, x: number): void => {
          grip.dispatchEvent(
            new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }),
          );
        };
        pointer('pointerdown', x0);
        pointer('pointermove', x0 - 200);
        pointer('pointerup', x0 - 200);
        await until(() => table().classList.contains('is-wide'), 'the table wide at 660 px');
        check(heads() === 'time,type,kind,name,step.id,inputs,text', 'the wide table heads ' + heads());
        check(!shown(maybe('.fl-more', theRow(mcp.id))), 'a wide row opens under itself');
        const x1 = grip.getBoundingClientRect().left + 2;
        pointer('pointerdown', x1);
        pointer('pointermove', x1 + 200);
        pointer('pointerup', x1 + 200);
        await until(() => !table().classList.contains('is-wide'), 'the table narrow again at 460 px');
        check(heads() === narrow, 'the table dragged narrow heads ' + heads());
      }
    }

    // ---- selecting a row opens it to the rest, and its node on the Line ----
    click(theRow(tls.id));
    await until(() => M.sel.get('check') === 0, 'the run switch flipped to run 1');
    await until(() => {
      const r = rowOf(tls.id);
      return r && r.classList.contains('is-sel') && maybe('.fl-more', r);
    }, 'the selected row');
    const more = $('.fl-more', theRow(tls.id));
    if (model) {
      check(
        T.selected()?.id === tls.id &&
          maybe('.mini.k-shell-gate', more) &&
          tx(more).includes('shell-gate') &&
          tx(maybe('b', more)) === 'check' &&
          tx(maybe('.fl-mid', more)) === 'check[tls]' &&
          tx(maybe('.fl-min', more)) === '{"each":"tls"}',
        'the selected row opens to ' + tx(more),
      );
    }
    const tlsLine = (): HTMLElement | null => maybe('.railhost .line .rl-r[data-node="check[1]"]');
    if (model) {
      await until(() => tlsLine(), 'tls drawn on the Line');
      check(!maybe('.lio-ov:not([hidden])'), 'selecting a row opened the modal');
    }
    if (browser) {
      check(shown(more), 'the selected row does not show what it opens to');
      await until(() => {
        const l = tlsLine();
        return l && l.getClientRects().length > 0;
      }, 'tls shown on the Line');
      // A value chip in a row opens the viewer, and leaves the selection,
      // follow-live and the Line as they were.
      T.follow(true);
      const zonesIn = rows()
        .map((r) => maybe('.fl-in .jv-chip', r))
        .find((b) => b && b.closest<HTMLElement>('.fl-r')?.dataset.key === 'region[1]/zones');
      check(zonesIn, 'the inputs of us are no chip');
      const n1 = drawn;
      click(zonesIn);
      const zonesView = maybe('dialog.jv-dlg[open]');
      check(
        zonesView && T.selected()?.id === tls.id && T.follow() && drawn === n1 && M.sel.get('check') === 0 && zonesIn.isConnected,
        'the input chip of us also pressed its row: ' + [!!zonesView, T.selected()?.id, T.follow(), drawn - n1],
      );
      click($('.jv-close', zonesView));
      T.follow(false);
      if (phone) {
        const r = theRow(mcp.id);
        const t = $('.fl-t', r).getBoundingClientRect();
        const x = $('.fl-x', r).getBoundingClientRect();
        check(x.top >= t.bottom - 1 && x.left - r.getBoundingClientRect().left < 20, 'a phone row is not two lines: ' + JSON.stringify([t, x]));
      }
    }

    if (model) {
      // ---- the step events: hidden by default, shown when asked ----
      const steps0 = (): HTMLInputElement => {
        const b = $('[data-fl="steps"]', table());
        check(b instanceof HTMLInputElement, 'the step events have no box');
        return b;
      };
      check(steps0().checked && !maybe('.fl-r.is-step', table()), 'the step events show by default');
      let n = drawn;
      steps0().click();
      await until(() => drawn > n && maybe('.fl-r.is-step', table()), 'the step events');
      const ev = $$('.fl-r.is-step', table());
      check(
        ev.every((r) => cell(r, 'ty') === 'looprail step') && ev.some((r) => cell(r, 'xt') === 'passed') && ev.some((r) => cell(r, 'xt') === 'running'),
        'the step events say ' + ev.map((r) => cell(r, 'xt')),
      );
      check(localStorage.getItem('looprail-trail-steps') === 'shown', 'the step events were not kept');
      n = drawn;
      steps0().click();
      await until(() => drawn > n && !maybe('.fl-r.is-step', table()), 'the step events hidden again');
    }

    // ---- follow-live and its pill hold in the flat view ----
    const body = $('.lp-body');
    const burst = (n0: number, from: number): LooprailRecord[] =>
      Array.from({ length: n0 }, (_, i) => rec(14 + (from + i) * 0.01, 'check', 'shell', 'call', 'sh rollout.sh check c10 #' + (from + i), { item: 10, loop: 2, data: { index: 100 + from + i } }));
    T.follow(true);
    for (const r of burst(60, 0)) feed(r);
    await redrawn('the table after sixty records');
    await frame();
    if (model) check(recRows().pop()?.dataset.id === all[all.length - 1].id, 'the newest row is not the last');
    if (browser) {
      check(body.scrollHeight > body.clientHeight + 100 && body.scrollHeight - body.scrollTop - body.clientHeight < 4, 'the following table is not at its bottom');
      const scroll = (y: number): void => {
        body.scrollTop = y;
        body.dispatchEvent(new Event('scroll'));
      };
      scroll(0);
      check(!T.follow(), 'scrolling up did not pause');
    } else T.follow(false);
    for (const r of burst(3, 60)) await push({ type: 'record', record: r });
    await frame();
    if (model) check(!$('.tr-pill').hidden && tx($('.tr-pill')) === '↓ 3 new', 'the pill says ' + tx($('.tr-pill')));
    await tap($('.tr-pill'));
    check(T.follow() && $('.tr-pill').hidden, 'the pill did not resume following');
    if (browser) check(body.scrollHeight - body.scrollTop - body.clientHeight < 4, 'the pill did not scroll to the bottom');

    if (model) {
      // ---- 300 items stay within about 300 rows ----
      const many = Array.from({ length: 300 }, (_, i) => '"x' + i + '"');
      const items: LooprailItemView[] = many
        .map((_, index) => ({ index, status: index < 290 ? 'passed' : index < 294 ? 'failed' : 'running', ended: at(21) }))
        .filter((it) => it.status !== 'running');
      const begun2: Record<number, string> = {};
      many.forEach((_, i) => {
        begun2[i] = at(20);
      });
      const big: LooprailRecord[] = [];
      many.forEach((_, i) => {
        big.push(rec(20 + i * 0.001, 'check', 'shell', 'call', 'x' + i, { item: i, loop: 2, data: { index: 1000 + i } }));
      });
      for (let i = 294; i < 300; i++) for (let j = 0; j < 80; j++) big.push(rec(21 + j * 0.01, 'check', 'shell', 'call', 'x' + i + ' #' + j, { item: i, loop: 2, data: { index: 5000 + i * 100 + j } }));
      const running: Record<number, LooprailLiveLine[]> = {};
      for (let i = 294; i < 300; i++) running[i] = [{ item: i, kind: 'log', text: 'x' + i + ' runs' }];
      await send({ type: 'step', step: view('check', 'running', { loops: 2, started: at(20), labels: many, begun: begun2, attempts: [run1], items, lines: running }) });
      for (const r of big) feed(r);
      await redrawn('the table after the burst');
      await frame();
      const lines = $$('.fl-rows > *', table()).length;
      check(recRows().length <= 300 && recRows().length >= 150 && lines <= 340, 'the table draws ' + recRows().length + ' rows in ' + lines + ' lines');
      check(
        $$('.fl-gap.is-fold', table()).some((g) => /290 passed/.test(tx(g))),
        'the quiet items do not fold into a line',
      );
    }
    check(document.body.dataset.failure === undefined, document.body.dataset.failure || '');
  });
}
