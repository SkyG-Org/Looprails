// live-parity.ts feeds the live page the snapshot the server sends for a
// recorded run, window.testSnapshot, with every record of the run for the
// trail's search, window.testRecords, waits until the page drew it, with
// the first failure shown in the failure modal, and reads the facts each
// element of window.testElements shows: a list of { web, facts }, each a
// data-el and the facts to read off it, as front/parity.toml names them.
// The requests are read off the rows of #requests, and the typed
// questions off the request modal, which it opens from each question's
// row in turn. It puts what it read on the body as data-facts, JSON of
// { <data-el>: { <fact>: [lines] } }, for front/parity's replay, which
// reads the same facts off the TUI's panes and compares them. Each fact
// reads as the TUI's reader does, one line per row: see facts.go in
// front/parity for the words of each.
{
  const { $, $$, maybe } = looprailTest;
  // jsdom has no modal dialog, so on a component run a <dialog>'s
  // showModal and close set and clear open, as migrate.component.ts gives
  // them, and the offer to update the files opens.
  if (document.documentElement.hasAttribute('data-component')) {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement): void {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement): void {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  }
  // text is the words of e, or none.
  const text = (e: Node | null): string => (e ? (e.textContent ?? '') : '').replace(/\s+/g, ' ').trim();
  const words = (sel: string, el: ParentNode): string => text(maybe(sel, el));
  const isFailure = (r: LooprailRequestView): boolean => r.kind === 'question' && !r.about && !!r.failure;
  const stops = (el: ParentNode): HTMLElement[] => $$('.rl-item[data-path]', el);
  const data = (e: HTMLElement, key: string): string => e.dataset[key] ?? '';

  // shown opens the request of a row in the request modal, closing what is
  // open before it, and gives the modal's sheet, or null.
  const shown = (row: HTMLElement): HTMLElement | null => {
    const ov = $('.lm-ov[data-el="requests"]');
    const sheet = $('.lm-sheet', ov);
    for (let i = 0; i < 50; i++) {
      if (!ov.hidden && data(sheet, 'lrqId') === data(row, 'lrqReq')) return sheet;
      const open = looprail.modal.open();
      if (open) open.close(true);
      else click(row);
    }
    return null;
  };

  const readers: Record<string, (el: HTMLElement) => string[]> = {
    // run: the run bar's pill.
    run: (el) => [words('.runstate', el)],
    // steps: each stop of the Line, its path and the words of its state.
    steps: (el) => stops(el).map((it) => `${data(it, 'path')} ${words(':scope > .rl-row .rl-stw', it) || '(no state)'}`),
    // counts: the run, retry or executions a stop says it is on.
    counts: (el) =>
      stops(el).flatMap((it) =>
        words(':scope > .rl-row .rl-live', it)
          .split(' · ')
          .filter((n) => /^(retry|run) \d+$|^\d+ executions$/.test(n))
          .map((n) => `${data(it, 'path')} ${n}`),
      ),
    // items: each row of a for_each step, its label and the words of its
    // state, or a fold and what it holds.
    items: (el) => {
      const it = el.closest<HTMLElement>('.rl-item[data-path]');
      const path = it ? data(it, 'path') : '?';
      const rows = maybe('.rl-fe-rows', el);
      if (!rows) {
        const m = /^Show (\d+) rows?$/.exec(words('.rl-fe-head .rl-fe-tog', el));
        return [`${path} folded ${m ? `${m[1]} items` : '?'}`];
      }
      return [...rows.children].flatMap((r) =>
        r.classList.contains('rl-r')
          ? [`${path} ${words('.rl-r-name', r)} ${words('.rl-stw', r)}`]
          : r.classList.contains('rl-fold')
            ? [`${path} folded ${words('.rl-fold-n', r)}`]
            : [],
      );
    },
    // children: each step of a looprail step's child runs, as the outline
    // nests it under its top-level step: that step, its name and the words
    // of its state, waiting while it has none.
    children: (el) =>
      $$('.tree > li[data-path]', el).flatMap((top) =>
        $$('li[data-path]', top).map((li) => {
          const p = data(li, 'path');
          return `${data(top, 'path')} ${p.slice(p.lastIndexOf('/') + 1)} ${words(':scope > a .st, :scope > details > summary .st', li) || 'waiting'}`;
        }),
      ),
    // requests: what each open request is about, off its row: a failure or
    // a question and its step, operator, or the kind of request.
    requests: (el) =>
      $$('.lrq-row', el).map((r) => {
        const kind = data(r, 'kind');
        return kind === 'failure' || kind === 'question' ? `${kind} ${words('.lrq-rowstep', r)}` : kind || '?';
      }),
    // asks: each open typed question, a step's agent's or a human step's with
    // input, read off the request modal, opened from its row in turn: its
    // kind by the control it draws, the ids of its options, in the order they
    // show, and proposal when the operator's proposal shows. A question with
    // no kind draws no control, and reads as nothing.
    asks: (el) =>
      el.id !== 'requests'
        ? []
        : $$('.lrq-qrow[data-kind="question"]', el).flatMap((r) => {
            const c = shown(r);
            if (!c || !maybe('.lra-vbody', c)) return [];
            const kind = maybe('[data-lra="confirm"]', c)
              ? 'confirm'
              : maybe('.lra-choices input[type="radio"]', c)
                ? 'choice'
                : maybe('.lra-choices input[type="checkbox"]', c)
                  ? 'multi_choice'
                  : maybe('textarea.lra-text', c)
                    ? 'text'
                    : maybe('.lra-answer .lrq-field', c)
                      ? 'form'
                      : '?';
            const options = [...c.querySelectorAll<HTMLInputElement>('.lra-choices input')].map((b) => b.value);
            return [[kind, ...options, ...(maybe('.lra-proposal', c) ? ['proposal'] : [])].join(' ')];
          }),
    // migrate: the open dialog of the offer to update the files, each file
    // with its counts and what runs it, each place left by hand with where it
    // is and its guide step, and each choice, sorted: the buttons of its
    // footer, without their key, and show the diff, which each file draws.
    migrate: (el) =>
      $$('dialog.lrm-sheet[open]', el).flatMap((d) => {
        const files = $$('.lrm-file', d);
        const label = (b: HTMLElement): string => {
          const s = text(b.firstChild);
          return s.charAt(0).toLowerCase() + s.slice(1);
        };
        const toggle = maybe('.lrm-toggle', d);
        return files
          .map(
            (f) =>
              `file ${words('.lrm-path', f)}: ${words('.lrm-counts', f)}, ${
                maybe('.lrm-by code', f) ? `run by step ${words('.lrm-by code', f)}` : 'the looprail'
              }`,
          )
          .concat(
            files.flatMap((f) =>
              $$('.lrm-place', f).map(
                (p) =>
                  `place ${words('.lrm-path', f)} ${words('.lrm-at', p).replace(/ · /g, ', ') || 'anywhere'}: guide step ${words('.lrm-guide code', p)}`,
              ),
            ),
          )
          .concat(
            $$('.lrq-acts button', d)
              .concat(toggle ? [toggle] : [])
              .map((b) => `choice ${label(b)}`)
              .sort(),
          );
      }),
    // choices: the decision bar of the failure shown, each button's words.
    choices: (el) => $$('.lrq-acts .lrq-btn', el).map((b) => words('span:not([class])', b).replace(/…$/, '')),
    // trail: each run of a step the trail has an episode for, its step, as
    // its key, and its run, once, sorted.
    trail: (el) =>
      [
        ...new Set(
          $$('.tr-h', el)
            .filter((h) => Number(data(h, 'loop')) > 0)
            .map((h) => `${data(h, 'key')} run ${data(h, 'loop')}`),
        ),
      ].sort(),
  };

  looprailTest.runCheck(async () => {
    const snap = window.testSnapshot;
    looprailTest.check(snap, 'the test put no snapshot on the page');
    const requests = snap.requests ?? [];
    // A run that offers to update its files has no design yet, and the page
    // draws no Line until one comes.
    if (window.testDesign) await until(() => document.body.dataset.rail === 'on', 'the Line view');
    window.searchRecords = window.testRecords ?? [];
    await send(snap);
    if (requests.some((r) => r.kind === 'migrate'))
      await until(() => maybe('[data-el="requests"] dialog.lrm-sheet[open]'), 'the offer to update the files');
    // What the page draws after the snapshot, each once it shows.
    const listed = (snap.steps ?? []).filter((s) => (s.items ?? []).length && s.status !== 'pending');
    await until(
      () => listed.every((s) => maybe(`.rl-item[data-path="${s.path}"] [data-el="rows"]`)),
      'the rows of each for_each step',
    );
    if ((snap.records ?? []).length) await until(() => $$('[data-el="trail"] .tr-h').length > 0, 'the trail');
    // showFailure shows the first failure in the failure modal: a modal open
    // before it closes, and the queue opens the failure, else its row does.
    const showFailure = (): boolean => {
      if (!$('[data-el="failure"]').hidden && $$('[data-el="failure"] .lrq-acts .lrq-btn').length > 0) return true;
      const open = looprail.modal.open();
      const row = maybe('#requests .lrq-row[data-lrq-open]');
      if (open) open.close(true);
      else if (row) click(row);
      return false;
    };
    if (requests.some(isFailure)) await until(showFailure, 'the failure');

    const facts: Record<string, Record<string, string[]>> = {};
    for (const e of window.testElements ?? []) {
      const of: Record<string, string[]> = {};
      facts[e.web] = of;
      for (const f of e.facts) {
        const read = readers[f];
        looprailTest.check(read, `no reader of the fact ${f}`);
        of[f] = $$(`[data-el="${e.web}"]`).flatMap(read);
      }
    }
    document.body.dataset.facts = JSON.stringify(facts);
  });
}
