// live-rows-rail.ts feeds the live page of rows.toml a run whose gate check
// sends the run back, and checks the rail the Line view draws once laid
// out: its on_fail path unused until the gate sends the run back, then
// taken, with how often. The rail measures its stops, so TestLiveRowsRail
// runs it in Chromium; live-rows.ts checks the rest of the rows in jsdom.
(() => {
  document.addEventListener('DOMContentLoaded', async () => {
    const at = (s: number) => new Date(Date.UTC(2026, 10, 12, 1, 0, s)).toISOString();
    const kinds: Record<string, string> = { plan: 'shell', check: 'shell-gate', region: 'looprail' };
    const view = (name: string, status: string, more?: Record<string, unknown>) => ({
      name,
      path: name,
      kind: kinds[name] || 'shell',
      status,
      loops: status === 'pending' ? 0 : 1,
      ...(status === 'pending' ? {} : { started: at(0) }),
      ...(status === 'running' || status === 'pending' ? {} : { finished: at(5) }),
      ...more,
    });
    const step = (name: string, status: string, more?: Record<string, unknown>) => ({ type: 'step', step: view(name, status, more) });

    await until(() => document.body.dataset.rail === 'on' && $('.rl-item[data-path="check"]'), 'the Line view');
    await send({
      type: 'snapshot',
      run: { state: 'running', loop: 'rows', inputs: { '': {} } },
      requests: [],
      steps: [view('plan', 'passed'), view('check', 'running', { labels: ['"dns"', '"tls"'] }), view('region', 'pending')],
    });
    await until(() => $('.rl-svg path.e.fail'), 'the on_fail path drawn');
    check($('.rl-svg path.e.fail.unused') && !$('.rl-svg path.e.fail.taken'), 'the unused on_fail path is not told apart');

    const first = {
      kind: 'retry',
      loop: 1,
      status: 'failed',
      started: at(0),
      finished: at(5),
      labels: ['"dns"', '"tls"'],
      items: [
        { index: 0, status: 'passed' },
        { index: 1, status: 'failed', error: 'run[0] (echo tls) exited 1' },
      ],
      error: 'item 1: exit 1',
    };
    await send(
      step('plan', 'passed', { loops: 2, started: at(6), finished: at(7), attempts: [{ kind: 'iteration', loop: 1, status: 'passed', started: at(0), finished: at(1) }] }),
    );
    await send(step('check', 'running', { loops: 2, started: at(8), labels: ['"dns"', '"tls"'], attempts: [first] }));
    await until(() => $('.rl-svg path.e.fail.taken'), 'the taken on_fail path drawn');
    const taken = $('.rl-svg .rl-taken')?.textContent;
    check(taken === 'taken ×1', 'the taken path says ' + taken);
    pass();
  });
})();
