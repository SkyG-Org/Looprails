// live-link.ts feeds the live page of rows.toml a faked run and checks
// live-link.ts, which links the margin notes and the trail: a click on a
// note line opens its node on the Line and selects its record in the
// trail, fetching the episode that holds it when its rows are not on the
// page, and the line stays marked; on a phone the tap leaves the sheet as
// it was and sets the peek bar to that episode; the ⟩ of a note, an empty
// one too, scopes the trail; and the Line has no Trail buttons. On a wide
// page a mouse over an episode rings its node, or the nearest drawn node
// above it, and lights its note, one over a node, a note or a note line
// lights its episode and row, the lights hold through a repaint of either
// side and go when the mouse leaves, and a second view links the same way;
// a touch lights nothing.
//
// It runs in jsdom (live-trail.component.ts, the page's data-component),
// which checks everything but what needs a browser, and in Chromium
// (TestLiveLink), which checks only that: the row a note line selects
// scrolled into sight. A replay (data-replay) checks both in Chromium.
{
  const { $, $$, maybe, until, frame, click } = looprailTest;
  const check: (cond: unknown, msg: string) => asserts cond = looprailTest.check;

  // InView stands in for the viewport jsdom lacks: every node the notes
  // watch is in view, as the nodes this run draws are in a browser, so
  // the notes ask for their rows. It is put on the window before the
  // page's scripts run.
  class InView implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin = '0px';
    readonly scrollMargin = '0px';
    readonly thresholds = [0];
    readonly fn: IntersectionObserverCallback;
    constructor(fn: IntersectionObserverCallback) {
      this.fn = fn;
    }
    observe(target: Element): void {
      queueMicrotask(() => {
        const r = target.getBoundingClientRect();
        this.fn([{ target, isIntersecting: true, intersectionRatio: 1, boundingClientRect: r, intersectionRect: r, rootBounds: null, time: 0 }], this);
      });
    }
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }
  if (document.documentElement.hasAttribute('data-component') && !Reflect.has(window, 'IntersectionObserver')) window.IntersectionObserver = InView;

  looprailTest.runCheck(async () => {
    const component = document.documentElement.hasAttribute('data-component');
    // model is whether the checks that need no browser run, browser
    // whether those that need one do.
    const model = component || document.documentElement.hasAttribute('data-replay');
    const browser = !component;
    const T = looprail.trail;
    const P = looprail.panel;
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

    // The run's records, oldest first; the search answers from them.
    let seq = 0;
    const all: LooprailRecord[] = [];
    window.searchRecords = [];
    const rec = (t: number, step: string, source: string, kind: string, text: string, more?: Partial<LooprailRecord>): LooprailRecord => {
      const r: LooprailRecord = Object.assign({ v: 1, id: 'r' + ++seq, seq, at: at(t), session: 1, source, kind, step, loop: 1, item: null, block: '', text, data: null }, more);
      all.push(r);
      window.searchRecords.push(r);
      return r;
    };
    const shell = (t: number, step: string, cmd: string, exit: number, more?: Partial<LooprailRecord>): LooprailRecord => {
      const i = seq;
      rec(t, step, 'shell', 'call', cmd, Object.assign({ data: { index: i } }, more));
      return rec(t + 0.5, step, 'shell', 'result', 'exit ' + exit, Object.assign({ data: { index: i, exit } }, more));
    };
    shell(0.1, 'plan', 'sh rollout.sh plan', 0);
    for (let i = 0; i < 10; i++) shell(8.1 + i * 0.05, 'check', "sh rollout.sh check 'c" + i + "'", 0, { item: i, loop: 2 });
    const agent = (t: number, kind: string, text: string, more?: Partial<LooprailRecord>): LooprailRecord => rec(t, 'check', 'agent', kind, text, Object.assign({ item: 10, loop: 2 }, more));
    agent(12, 'thought', 'The canary config pins two zones.', { block: 'b1' });
    const diff = agent(13.5, 'call', 'Bash git diff', { block: '8', data: { id: 't2', name: 'Bash' } });
    agent(13.6, 'result', 'done: Bash git diff', { block: '8', data: { id: 't2' } });
    shell(9.1, 'region[0]/zones', 'sh rollout.sh zones eu', 0);
    shell(10.2, 'region[0]/zone[1]/canary', 'sh rollout.sh canary eu-b', 0);
    // What the snapshot carries: the canary's run 2 and the zones of us.
    // The rows of c10 are only in the logs.
    const seeds = [
      rec(12.8, 'region[0]/zone[1]/canary', 'mcp', 'call', 'create_issue on tracker', { loop: 2 }),
      rec(12.9, 'region[0]/zone[1]/canary', 'mcp', 'result', 'ok', { loop: 2, data: { is_error: false } }),
      rec(13.1, 'region[1]/zones', 'shell', 'call', 'sh rollout.sh zones us', { data: { index: 0 } }),
    ];

    const labels = Array.from({ length: 12 }, (_, i) => '"c' + i + '"');
    const begun: Record<number, string> = {};
    labels.forEach((_, i) => {
      if (i < 11) begun[i] = at(8.1 + i * 0.05);
    });
    const checkView = (more?: Partial<LooprailStepView>): LooprailStepView =>
      view(
        'check',
        'running',
        Object.assign(
          {
            loops: 2,
            started: at(8),
            labels,
            begun,
            attempts: [{ kind: 'iteration', loop: 1, status: 'passed', started: at(1), finished: at(5) }],
            items: labels.slice(0, 10).map((_, index) => ({ index, status: 'passed', ended: at(9) })),
            lines: { 10: [{ item: 10, kind: 'log', text: 'c10 runs' }] },
          },
          more,
        ),
      );
    const steps = [
      view('plan', 'passed', { loops: 2, started: at(6), finished: at(7), attempts: [{ kind: 'iteration', loop: 1, status: 'passed', started: at(0), finished: at(1) }] }),
      checkView(),
      view('region', 'running', { started: at(9), labels: ['{"region":"eu"}', '{"region":"us"}'] }),
      view('region[0]/zones', 'passed', { started: at(9), finished: at(9.6) }),
      view('region[0]/zone', 'running', { kind: 'looprail', started: at(10), labels: ['{"region":"eu","zone":"a"}', '{"region":"eu","zone":"b"}'] }),
      view('region[0]/zone[1]/canary', 'running', { loops: 2, started: at(12), attempts: [{ kind: 'iteration', loop: 1, status: 'passed', started: at(10.1), finished: at(10.8) }] }),
      view('region[1]/zones', 'running', { started: at(13) }),
    ];
    const inputs = { '': {}, 'region[0]/': { region: 'eu' }, 'region[1]/': { region: 'us' }, 'region[0]/zone[1]/': { region: 'eu', zone: 'b' } };

    await until(() => document.body.dataset.rail === 'on' && maybe('.rl-item[data-path="check"]'), 'the Line view');
    // c10 is folded in the trail, so its rows are not on the page.
    T.fold('check[10]', 2, false);
    await send({ type: 'snapshot', run: { state: 'running', loop: 'rows', inputs }, requests: [], steps, records: seeds });
    await until(() => maybe('.lp .tr-h'), 'the episodes');
    await frame();

    const body = $('.lp-body');
    const node = (k: string, sel?: string): HTMLElement | undefined => $$(`.railhost .line ${sel || ''}[data-node="${k}"]`).filter((e) => !e.closest('[hidden]'))[0];
    const noteOf = (el: Element | null | undefined): HTMLElement | null => (el ? (el.matches('.rl-item') ? maybe(':scope > .rl-row > .rl-tx > .ln-note', el) : maybe(':scope > .ln-note', el)) : null);
    // theNote is the note of el, which is there.
    const theNote = (el: Element | null | undefined): HTMLElement => {
      const n = noteOf(el);
      check(n, 'no note of ' + el?.outerHTML.slice(0, 80));
      return n;
    };
    const ep = (key: string, loop: number): HTMLElement => $(`.lp .tr-h[data-ep="${key}~${loop}"]`);
    const row = (id: string): HTMLElement | null => maybe(`.lp .tr-host [data-id="${id}"]:not([data-ep])`);
    const box = (el: Element): DOMRect => el.getBoundingClientRect();
    const seen = (el: Element | null): boolean => {
      if (!el) return false;
      const r = box(el);
      const b = box(body);
      return r.height > 0 && r.bottom > b.top && r.top < b.bottom;
    };
    const c10 = (): HTMLElement | undefined => node('check[10]', '.rl-r');
    const lit = (el: Element | null | undefined, cls: string): boolean => !!el && el.classList.contains(cls);
    const noteLine = (id: string, root?: Element | null): HTMLElement | null => (root === null ? null : maybe('.ln-l[data-record="' + id + '"]', root));

    if (model) {
      // ---- the Line has no Trail buttons; every note has a ⟩, an empty one too ----
      check(!$$('.railhost .line button').some((b) => tx(b).trim() === 'Trail'), 'the Line has a Trail button');
      await until(() => maybe('.ln-note.is-empty'), 'the note of a node with no rows');
      check(
        $$('.ln-note').every((n) => maybe(':scope > .ln-sc', n)),
        'a note has no ⟩',
      );
    }

    // ---- a note line finds its record in the trail, fetching it ----
    await until(() => noteLine(diff.id, noteOf(c10())), 'the note of c10 with its newest row');
    if (model) check(!row(diff.id) && !maybe('.tr-r', ep('check[10]', 2).parentElement ?? document), 'the rows of c10 are on the page already');
    const sheet = P.sheet();
    const n0 = searches.length;
    click($('.ln-l[data-record="' + diff.id + '"]', theNote(c10())));
    await until(() => T.selected()?.id === diff.id && lit(row(diff.id), 'is-sel'), 'the record of the note line selected in the trail');
    if (browser && !phone) check(seen(row(diff.id)), 'the selected row is not in view');
    if (!model) return;
    check(
      searches.slice(n0).some((q) => q.get('around') === diff.id),
      'the trail did not fetch the record around ' + diff.id,
    );
    check(lit(ep('check[10]', 2).parentElement, 'is-open'), 'the episode of c10 did not open');
    await until(() => maybe('.lio-ov:not([hidden]) .lio-live .lv-feed') && tx(maybe('.lio-sub')).startsWith('check[10]'), 'the stream of c10 opened in its modal');
    looprail.io.close(false);
    check(lit(noteLine(diff.id, noteOf(c10())), 'lk-sel'), 'the clicked note line is not marked');
    check(P.sheet() === sheet, 'the note click moved the sheet from ' + sheet + ' to ' + P.sheet());
    // The mark holds when the notes draw again.
    click($('.ln-toggle'));
    await frame();
    click($('.ln-toggle'));
    await until(() => noteLine(diff.id), 'the notes drawn again');
    check($$('.ln-l.lk-sel').length && $$('.ln-l.lk-sel').every((l) => l.dataset.record === diff.id), 'the mark went with a repaint');

    // ---- the ⟩ scopes the trail, an empty note's too ----
    const rail = node('region[0]', '.rl-r.is-rail');
    check(rail, 'no row of region[0] on the Line');
    click($(':scope > .ln-sc', theNote(rail)));
    await until(() => T.scope() === 'region[0]', 'the trail scoped to region[0]');
    check(!rail.classList.contains('is-open') && !maybe('.rl-ns', rail.parentElement ?? document), 'the ⟩ opened the row');
    const empty = $('.ln-note.is-empty > .ln-sc');
    click(empty);
    await until(() => empty.dataset.scope && T.scope() === empty.dataset.scope, 'the trail scoped by an empty note to ' + empty.dataset.scope);
    const d1 = drawn;
    T.scope('');
    await until(() => drawn > d1, 'the trail drawn for the whole run');

    // pointer sends a pointer event of type, from a mouse or a touch, to
    // el; jsdom has no PointerEvent, so there it is a mouse event that
    // says its pointerType.
    const pointer = (type: string, el: Element | null | undefined, kind: 'mouse' | 'touch'): void => {
      check(el, 'nothing to point at');
      const ev = typeof PointerEvent === 'function' ? new PointerEvent(type, { bubbles: true, pointerType: kind }) : Object.defineProperty(new MouseEvent(type, { bubbles: true }), 'pointerType', { value: kind });
      el.dispatchEvent(ev);
    };

    if (phone) {
      // ---- a tap sets the peek bar to the episode and leaves the sheet ----
      P.sheet('peek');
      const plan = $('.ln-l.is-sum', theNote(node('plan', '.rl-item')));
      click(plan);
      await until(() => T.selected()?.id === 'plan~2', 'the plan header selected');
      await until(() => tx(maybe('.lp-peek-t')).startsWith('plan · '), 'the peek bar on plan, not ' + tx(maybe('.lp-peek-t')));
      check(maybe('.lp-peek-t .mini.k-shell') && P.sheet() === 'peek', 'the peek bar has no shape, or the sheet moved to ' + P.sheet());
      check(maybe('.lio-ov:not([hidden])') && tx($('.lio-name')) === 'plan', 'the plan tap did not open its modal');
      looprail.io.close(false);
      check(plan.classList.contains('lk-sel'), 'the summary line is not marked');
      const d0 = drawn;
      await push({ type: 'record', record: rec(15, 'region[1]/zones', 'shell', 'call', 'sh rollout.sh zones us again', { data: { index: 1 } }) });
      await until(() => drawn > d0, 'the trail drawn after a record');
      check(tx($('.lp-peek-t')).startsWith('plan · '), 'the trail took the peek bar back: ' + tx($('.lp-peek-t')));
      // A touch lights nothing.
      pointer('pointerover', ep('check', 2), 'touch');
      check(!maybe('.lk-ring, .lk-on'), 'a touch lit ' + maybe('.lk-ring, .lk-on')?.className);
      const d2 = drawn;
      P.sheet('half');
      await until(() => drawn > d2, 'the trail drawn in the half sheet');
      check(T.selected()?.id === 'plan~2', 'the sheet lost the selection');
      // jsdom boots this at a phone's width alone, and goes on to what a
      // desktop checks, which no width changes; Chromium stops here.
      if (!component) return;
      P.sheet('full');
    }

    // ---- hovering an episode rings its node and lights its note ----
    const over = (el: Element | null | undefined): void => {
      pointer('pointerover', el, 'mouse');
    };
    const stop0 = (): HTMLElement => $('.rl-item[data-path="check"]');
    let stop = stop0();
    over(maybe('.tr-name', ep('check', 2)));
    check(lit(stop, 'lk-ring') && lit(noteOf(stop), 'lk-on'), 'the check header did not ring its stop or light its note');
    // A node folded away on the Line rings the nearest drawn one above it.
    over(ep('region[0]/zone[1]/canary', 2));
    const railNow = node('region[0]', '.rl-r.is-rail');
    check(
      !node('region[0]/zone[1]/canary') && lit(railNow, 'lk-ring') && lit(noteOf(railNow), 'lk-on') && !lit(stop0(), 'lk-ring'),
      'the canary rang ' +
        $$('.lk-ring').map((e) => e.className + ' ' + (e.dataset.node || '')) +
        (node('region[0]/zone[1]/canary') ? ', with the canary drawn' : '') +
        ', its note lit: ' +
        lit(noteOf(railNow), 'lk-on'),
    );

    // The lights hold through a repaint of the trail, of the Line and of the notes.
    over(ep('check[10]', 2));
    check(lit(c10(), 'lk-ring'), 'the c10 header did not ring its row');
    const before = ep('check[10]', 2);
    await push({ type: 'record', record: rec(16, 'check', 'shell', 'call', 'echo c10', { item: 10, loop: 2, data: { index: 30 } }) });
    await until(() => maybe('.lp .tr-h[data-ep="check[10]~2"]') !== before, 'the trail drawn anew');
    await frame();
    check(lit(c10(), 'lk-ring') && lit(noteOf(c10()), 'lk-on'), 'the ring went with a repaint of the trail or the notes');
    await send({ type: 'step', step: checkView({ lines: { 10: [{ item: 10, kind: 'log', text: 'c10 runs' }, { item: 10, kind: 'log', text: 'c10 again' }] } }) });
    await frame();
    check(lit(c10(), 'lk-ring'), 'the ring went with a repaint of the Line');
    over(document.body);
    check(!maybe('.lk-ring, .lk-on'), 'the lights stayed when the mouse left: ' + $$('.lk-ring, .lk-on').map((e) => e.className));

    // ---- hovering a node, a note or a note line lights its episode and row ----
    over(maybe('.rl-r-main', c10()));
    check(lit(ep('check[10]', 2), 'lk-on') && lit(noteOf(c10()), 'lk-on'), 'the c10 row did not light its episode or note');
    stop = stop0();
    over(noteOf(stop));
    check(lit(ep('check', 2), 'lk-on') && !lit(maybe('.lp .tr-h[data-ep="check~1"]'), 'lk-on'), 'the check note did not light its episode');
    // The newest record of c10 has a note line now; it lights its row.
    const nid = $('.ln-l[data-record]:not([data-record=""])', theNote(c10())).dataset.record ?? '';
    const nl = (): HTMLElement | null => noteLine(nid);
    await until(() => row(nid), 'the row of ' + nid + ' in the trail');
    over(nl());
    check(lit(row(nid), 'lk-on') && lit(ep('check[10]', 2), 'lk-on'), 'the note line did not light its row');
    // And back: a row lights its note line.
    over(document.body);
    over(row(nid));
    check(lit(nl(), 'lk-on') && lit(c10(), 'lk-ring'), 'the row did not light its note line');
    over(document.body);

    // ---- a second view links the same way ----
    T.view('second', {
      label: 'second',
      draw: (host, m) => {
        host.replaceChildren(
          looprail.dom.el(
            'table',
            { class: 'second' },
            m.list.map((e) => e.rows.map((w) => looprail.dom.el('tr', { dataset: { key: e.key, loop: e.loop, id: w.id } }, looprail.dom.el('td', null, T.text(w))))),
          ),
        );
      },
    });
    T.show('second');
    await until(() => maybe('.tr-host table.second tr'), 'the second view');
    const tr = (id: string): HTMLElement | null => maybe(`.tr-host tr[data-id="${id}"]`);
    over(tr(nid));
    check(lit(c10(), 'lk-ring') && lit(nl(), 'lk-on'), 'a row of the second view did not ring its node');
    over(nl());
    check(lit(tr(nid), 'lk-on'), 'a note line did not light the row of the second view');
    over(document.body);
    const other = all.find((r) => r.step === 'region[0]/zone[1]/canary' && r.loop === 2 && r.kind === 'call');
    check(other, 'no call of the canary');
    await until(() => noteLine(other.id), 'a note line of the canary');
    click($(`.ln-l[data-record="${other.id}"]`));
    await until(() => T.selected()?.id === other.id && lit(tr(other.id), 'is-sel'), 'the note line selected in the second view');
    T.show('episodes');
    await redrawn();
    check(document.body.dataset.failure === undefined, document.body.dataset.failure || '');
  });
}
