// live-nodes-reveal.ts feeds the live page of rows.toml the run of
// live-nodes.ts, a gate sent back after a run of twelve checks and a
// looprail step's items with nested looprail items, and checks that
// looprail.nodes' open scrolls the line to the node it opens: a row of an
// earlier run behind a fold, and a step three levels inside a looprail
// item. Where a node lies is layout, so TestLiveNodesReveal runs it in
// Chromium; live-nodes.ts checks the rest in jsdom, and there that open
// asks the line to reveal the node.
(() => {
  document.addEventListener('DOMContentLoaded', async () => {
    const N = looprail.nodes;
    const at = (s: number) => new Date(Date.UTC(2026, 10, 12, 1, 0, s)).toISOString();
    const kinds: Record<string, string> = { plan: 'shell', check: 'shell-gate', region: 'looprail' };
    const view = (name: string, status: string, more?: Record<string, unknown>) => ({
      name,
      path: name.replace(/\[\d+\]/g, ''),
      kind: kinds[name] || 'shell',
      status,
      loops: status === 'pending' ? 0 : 1,
      ...(status === 'pending' ? {} : { started: at(0) }),
      ...(status === 'running' || status === 'pending' ? {} : { finished: at(5) }),
      ...more,
    });
    // inView says e is drawn and its top lies within the line's scroller.
    const inView = (e: Element) => {
      const scroller = $('.rl-scroll');
      check(scroller, 'the line has no scroller');
      const r = e.getBoundingClientRect();
      const s = scroller.getBoundingClientRect();
      return r.height > 0 && r.top >= s.top - 1 && r.top < s.bottom;
    };

    await until(() => document.body.dataset.rail === 'on' && $('.rl-item[data-path="check"]'), 'the Line view');
    const labels = Array.from({ length: 12 }, (_, i) => '"c' + i + '"');
    const first = {
      kind: 'retry',
      loop: 1,
      status: 'failed',
      started: at(0),
      finished: at(5),
      labels,
      error: 'item 11: exit 1',
      items: labels.map((_, i) => (i < 11 ? { index: i, status: 'passed' } : { index: i, status: 'failed', error: 'run[0] (echo c11) exited 1' })),
      lines: { 3: [{ item: 3, kind: 'log', text: 'c3 is fine' }] },
    };
    await send({
      type: 'snapshot',
      run: { state: 'running', loop: 'rows', inputs: { '': {} } },
      requests: [],
      steps: [
        view('plan', 'passed', { loops: 2, started: at(6), finished: at(7), attempts: [{ kind: 'iteration', loop: 1, status: 'passed', started: at(0), finished: at(1) }] }),
        view('check', 'running', { loops: 2, started: at(8), labels: ['"dns"', '"tls"'], items: [{ index: 0, status: 'passed' }], attempts: [first] }),
        view('region', 'running', { labels: ['{"region":"eu"}', '{"region":"us"}'] }),
        view('region[0]/zones', 'passed'),
        view('region[0]/zone', 'running', { kind: 'looprail', labels: ['{"region":"eu","zone":"a"}', '{"region":"eu","zone":"b"}'], items: [{ index: 0, status: 'passed' }] }),
        view('region[0]/zone[0]/canary', 'passed'),
        view('region[0]/zone[0]/probe', 'passed', { kind: 'shell-gate' }),
        view('region[0]/zone[1]/canary', 'running', {
          loops: 2,
          started: at(3),
          attempts: [{ kind: 'iteration', loop: 1, status: 'passed', started: at(1), finished: at(2) }],
        }),
        view('region[0]/zone[1]/probe', 'pending', {
          kind: 'shell-gate',
          loops: 1,
          attempts: [{ kind: 'retry', loop: 1, status: 'failed', started: at(2), finished: at(3), error: 'the probe failed' }],
        }),
      ],
    });

    // open flips the switch to run 1, unfolds the group and scrolls to the row.
    const row = N.open('check[3]', 1, 'stream');
    check(row, 'open answers no row');
    check(row?.matches('.rl-r[data-node="check[3]"][data-loop="1"]'), 'open answers ' + row?.outerHTML.slice(0, 120));
    await until(() => inView(row), 'the row in view');
    looprail.io.close(false);

    // A step three levels inside a looprail item: each line opens down to it,
    // and the line scrolls to it.
    const probe = N.open('region[0]/zone[1]/probe', 2);
    check(probe, 'open answers no nested stop');
    check(probe?.matches('.rl-ns') && probe.dataset.node === 'region[0]/zone[1]/probe', 'open answers ' + probe?.outerHTML.slice(0, 120));
    await until(() => inView(probe), 'the nested step in view');
    looprail.io.close(false);
    pass();
  });
})();
