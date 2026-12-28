// live-detail-layout.ts feeds the live page of ship.toml the run
// live-detail.ts does and checks what only a page laid out shows of a
// step's details: the newest line of the feed in view in the modal of a
// running agent's stop; the step view of review scrolling and staying
// where it was over a repaint; in the step view of notify, a question
// that takes a row of its own under Answer and scrolls; and the contrast
// of every text of the steps' sections in both themes.
// TestLiveDetailInTheBrowser runs it in Chromium at a desktop's size;
// live-detail.ts checks the rest in jsdom.
(() => {
  const visible = (e: Element | null | undefined): e is HTMLElement => !!e && e.getClientRects().length > 0;
  const text = (e: Element | null | undefined) => e?.textContent ?? '';
  const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
  const must = <T>(v: T | null | undefined, what: string): T => {
    check(v, what + ' is not there');
    return v;
  };

  document.addEventListener('DOMContentLoaded', async () => {
    await until(() => document.body.dataset.rail === 'on', 'the Line view');
    const code = {
      name: 'code',
      path: 'code',
      kind: 'agent',
      status: 'running',
      started: ago(65),
      model: 'opus-test',
      tools: 1,
      recent: [
        { kind: 'thought', text: 'Reading the task' },
        { kind: 'tool', text: 'call: Read src/a.go' },
        { kind: 'tool', text: 'done: Read src/a.go' },
        { kind: 'message', text: 'Building the button' },
        { kind: 'message', text: MARKDOWN },
        { kind: 'command', text: 'go test ./...' },
        { kind: 'decision', text: 'the change is ready' },
      ],
    };
    const lint = {
      name: 'lint',
      path: 'lint',
      kind: 'shell',
      status: 'passed',
      started: ago(40),
      finished: ago(30),
      outputs: {
        summary: 'clean',
        report: { warnings: 0, files: ['a.go', 'b.go'] },
        api_token: 'sekret',
        config: { db: { host: 'db.internal', password: 'hunter2' }, ids: Array.from({ length: 60 }, (_, i) => 'id-' + i), retries: 3 },
      },
      tokens: { in: 1200, out: 300 },
      changes: { added: 3, removed: 1, files_edited: 1, files_read: 2 },
      output_log: 'steps/lint/1/output.log',
      recent: [{ kind: 'log', text: 'no findings' }],
    };
    const many = Array.from({ length: 250 }, (_, i) => 'src/file' + i + '.go');
    const vet = {
      name: 'vet',
      path: 'vet',
      kind: 'shell',
      status: 'passed',
      started: ago(40),
      finished: ago(35),
      files: { read: ['go.mod', 'main.go'], edited: many, commands: ['go vet ./...'], commands_dropped: 3 },
    };
    const join = { name: 'join', path: 'join', kind: 'shell-gate', status: 'passed', accepted: true, started: ago(29), finished: ago(28) };
    const reviewLines = Array.from({ length: 40 }, (_, i) => ({ kind: 'message', text: 'review note ' + i }));
    const review = {
      name: 'review',
      path: 'review',
      kind: 'agent-gate',
      status: 'running',
      started: ago(10),
      recent: reviewLines,
      output: MARKDOWN + '\n\n' + Array.from({ length: 30 }, (_, i) => 'output line ' + i).join('\n'),
      attempts: [
        { kind: 'loop', status: 'failed', started: ago(100), finished: ago(90), error: 'first try failed', output: MARKDOWN },
        { kind: 'retry', retry: 1, feedback: 'Check the edge case', status: 'failed', started: ago(80), finished: ago(70), error: 'second try failed' },
      ],
    };
    const notify = {
      name: 'notify',
      path: 'notify',
      kind: 'api',
      status: 'running',
      started: ago(5),
      recent: Array.from({ length: 80 }, (_, i) => ({ kind: 'command', text: 'curl ' + i })),
    };
    const stale = [
      { name: 'docs[0]/stale', path: 'docs/stale', kind: 'decision-model', status: 'passed', started: ago(9), finished: ago(8) },
      { name: 'docs[1]/stale', path: 'docs/stale', kind: 'decision-model', status: 'running', started: ago(4) },
    ];
    const long = 'b'.repeat(300);
    await send({
      type: 'snapshot',
      run: {
        state: 'running',
        loop: 'ship',
        inputs: { '': { task: 'Add a button', branch: long }, 'docs[0]/': { change: 'the readme' }, 'docs[1]/': { change: 'the guide' } },
      },
      steps: [code, lint, vet, join, review, notify, ...stale],
      requests: [],
      limits: {},
    });

    // The newest line of the feed shows in the modal of code's stop.
    click($('.rl-item[data-path="code"] > .rl-row .rl-iob'));
    const det = () => $('.lio-live > .lv');
    await until(() => visible(det()), 'the section in the modal of code');
    await send({ type: 'live', name: 'code', line: { kind: 'message', text: 'A fresh line' } });
    const feedBox = must($('.lv-feed', det()), 'the feed of code');
    check(
      feedBox.scrollHeight <= feedBox.clientHeight + 1 || feedBox.scrollTop + feedBox.clientHeight >= feedBox.scrollHeight - 8,
      'the newest line is not in view',
    );
    click($('.lio-x'));

    // The step view of review scrolls, and stays where it was over a
    // repaint.
    location.hash = '#step-review';
    const rev = () => $('.view:not([hidden]) .panel > .card[data-path="review"] > .lv');
    await until(() => visible(rev()), 'the step view of review');
    const atts = $$('.lv-att', rev()) as HTMLDetailsElement[];
    click($('summary', atts[1]));
    await until(() => atts[1].open, 'the second attempt to open');
    const scroller = (e: Element): Element => {
      for (let p = e.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflowY;
        if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 50) return p;
      }
      return must(document.scrollingElement, 'the page scroller');
    };
    const box = scroller(must(rev(), 'the step view of review'));
    check(box.scrollHeight > box.clientHeight + 50, 'the step view of review does not scroll');
    box.scrollTop = Math.min(300, box.scrollHeight - box.clientHeight);
    const top = box.scrollTop;
    check(top > 0, 'the panel did not scroll');
    await send({ type: 'step', step: { ...review, tokens: { in: 10, out: 5 } } });
    check(text(rev()).includes('10 in / 5 out'), 'review did not repaint');
    check(Math.abs(box.scrollTop - top) <= 1, 'the panel scrolled from ' + top + ' to ' + box.scrollTop);

    // In the step view of notify the question takes a row of its own under
    // the tag and Answer, and scrolls, so a long one keeps Answer in sight.
    const esc = () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const prompt = 'Go on?\n\nPick one:\n\n- `A`: ship it\n- `B`: wait';
    await send({
      type: 'request',
      request: { id: 'q1', kind: 'question', step: 'notify', path: 'notify', prompt, ask: prompt + "\n\nAnswer with one option's id. - `A`: ship it" },
    });
    esc();
    location.hash = '#step-notify';
    const shownAsk = () => $('.view:not([hidden]) .panel > .card[data-path="notify"] > .lv .lv-ask');
    await until(() => visible(shownAsk()), 'the question line in the step view of notify');
    const line = must(shownAsk(), 'the question line');
    const md = must($(':scope > .md', line), 'the question');
    const answer = must($('.lv-answer', line), 'Answer');
    const mr = md.getBoundingClientRect();
    check(
      getComputedStyle(md).overflowY === 'auto' && getComputedStyle(md).maxHeight !== 'none',
      'the question does not scroll: ' + getComputedStyle(md).overflowY + ' ' + getComputedStyle(md).maxHeight,
    );
    check(
      mr.width > line.clientWidth * 0.8 && answer.getBoundingClientRect().bottom <= mr.top + 1,
      'the question does not take a row under Answer: ' + JSON.stringify([mr, answer.getBoundingClientRect(), line.clientWidth]),
    );
    await send({ type: 'closed', id: 'q1' });

    // Every text of the sections keeps its contrast in both themes.
    location.hash = '#step-review';
    await until(() => visible(rev()), 'the step view of review again');
    const first = () => ($$('.lv-att', rev()) as HTMLDetailsElement[])[0];
    click($('summary', first()));
    await until(() => first().open, 'the first attempt to open');
    contrast(must(rev(), 'the step view of review'));
    pass();
  });

  // contrast checks the text of the section keeps a contrast of 4.5 to 1
  // in both themes, as the browser computes its colours.
  function contrast(rev: HTMLElement): void {
    type RGBA = [number, number, number, number];
    const rgba = (c: string): RGBA => {
      const n = (c.match(/-?[\d.]+(e-?\d+)?/g) || []).map(Number);
      if (c.startsWith('color(')) return [n[0] * 255, n[1] * 255, n[2] * 255, n.length > 3 ? n[3] : 1];
      return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
    };
    const over = (top: RGBA, under: number[]): RGBA => {
      const [r, g, b] = [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
      return [r, g, b, 1];
    };
    const lum = (c: number[]) => {
      const f = (v: number) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const background = (e: Element, theme: string): number[] => {
      const layers: RGBA[] = [];
      for (let n: Element | null = e; n; n = n.parentElement) {
        const c = rgba(getComputedStyle(n).backgroundColor);
        if (c[3] > 0) {
          layers.push(c);
          if (c[3] >= 1) break;
        }
      }
      let base: number[] = theme === 'dark' ? [0, 0, 0] : [255, 255, 255];
      for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
      return base;
    };
    const ownText = (e: Element) => [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim());
    for (const theme of ['light', 'dark']) {
      document.documentElement.dataset.theme = theme;
      const checked: Element[] = [];
      for (const root of [rev, ...$$('.cards > .card .lv')]) {
        for (const e of [root, ...$$('*', root)].filter(ownText)) {
          const st = getComputedStyle(e);
          if (st.display === 'none' || st.visibility === 'hidden') continue;
          const bg = background(e, theme);
          const fg = over(rgba(st.color), bg);
          const a = lum(fg);
          const b = lum(bg);
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          check(
            ratio >= 4.5,
            theme +
              ': ' +
              JSON.stringify(text(e).slice(0, 40)) +
              ' (' +
              e.className +
              ') has a contrast of ' +
              ratio.toFixed(2) +
              ', ' +
              st.color +
              ' on ' +
              bg.map(Math.round),
          );
          checked.push(e);
        }
      }
      check(checked.length > 50, theme + ': the contrast checked ' + checked.length + ' texts');
    }
    delete document.documentElement.dataset.theme;
  }

})();
