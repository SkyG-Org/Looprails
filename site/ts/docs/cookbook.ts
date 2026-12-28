// The cookbook: filter by word and by group, mark the recipe being read,
// open the bullets, and play stop and resume.
namespace looprail.site.docs.cookbook {
  // A Flow step of stop and resume: the command typed and its output, the
  // run's state colour and word, each step's state, or its state and word,
  // and the checkpoint's line, all HTML but cmd.
  interface Flow {
    cmd: string;
    out: string;
    run: [colour: string, word: string];
    s: (string | [state: string, word: string])[];
    ck: string;
    cap: string;
    next: string;
  }

  // The js class marks a page whose scripts run, so the list of recipes can
  // be a drawer on a phone.
  document.documentElement.classList.add('js');

  looprail.kit.ready(() => {
    const D = looprail.site.docs.demo;
    const { $, $$ } = D;
    const secs = $$('.sec');
    const q = $<HTMLInputElement>('#q');
    let group = '';
    const links = $$('#toc a');
    const rail = D.rail($('#page'), () => secs);

    const filter = (): void => {
      const words = q.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
      let shown = 0;
      for (const s of secs) {
        const hay = (s.dataset.k + ' ' + $('h2', s).textContent).toLowerCase();
        const hit = (!group || s.dataset.g === group) && words.every((w) => hay.indexOf(w) >= 0);
        s.hidden = !hit;
        if (hit) shown++;
        $('#toc a[href="#' + s.id + '"]').hidden = !hit;
      }
      for (const g of $$('#toc .grp')) g.hidden = !links.some((a) => a.dataset.g === g.dataset.g && !a.hidden);
      $('#shown').textContent = shown === secs.length ? '' : shown + ' of ' + secs.length + ' recipes shown';
      $('#none').hidden = shown > 0;
      rail.rebuild();
      current();
    };
    q.addEventListener('input', filter);
    for (const b of $$('.side .chips .btn')) {
      b.addEventListener('click', () => {
        group = b.dataset.g || '';
        for (const x of $$('.side .chips .btn')) x.setAttribute('aria-pressed', String(x === b));
        filter();
      });
    }
    $('#clear').addEventListener('click', () => {
      q.value = '';
      $('.side .chips .btn').click();
      q.focus();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !(e.target as Element).closest('input, textarea')) {
        nav(true, false);
        q.focus();
        e.preventDefault();
      }
    });

    // The list marks the recipe being read, by the rule the rail uses.
    const current = (): void => {
      const line = innerHeight * 0.42;
      let at: HTMLElement | undefined | null = null;
      for (const s of secs) if (!s.hidden && (at === null || s.getBoundingClientRect().top <= line)) at = s;
      if (at && innerHeight + scrollY >= document.documentElement.scrollHeight - 4) at = secs.filter((s) => !s.hidden).pop();
      for (const a of links) {
        if (at && a.getAttribute('href') === '#' + at.id) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      }
    };
    let pend = 0;
    addEventListener(
      'scroll',
      () => {
        if (!pend)
          pend = requestAnimationFrame(() => {
            pend = 0;
            current();
          });
      },
      { passive: true },
    );
    current();

    // On a phone the list is a drawer that the bar's menu button opens,
    // shut at first. Its close button, picking a recipe, Escape or a tap
    // beside it shuts it. While it is open the page behind is inert, so Tab
    // stays in the drawer.
    const menu = $('#menu');
    const side = $('#side');
    const root = document.documentElement;
    const phone = matchMedia('(max-width: 860px)');
    function nav(open: boolean, focus?: boolean): void {
      open = open && phone.matches;
      if (open === root.classList.contains('nav-open')) return;
      root.classList.toggle('nav-open', open);
      menu.setAttribute('aria-expanded', String(open));
      for (const el of [$('.top'), $('#bar'), $('#page'), $('.foot')]) {
        if (el) el.inert = open;
      }
      if (open && focus !== false) {
        const at = $('#toc a[aria-current]');
        if (at) side.scrollTop = at.offsetTop - side.clientHeight / 2;
        side.focus({ preventScroll: true });
      }
      if (!open && focus) menu.focus();
    }
    menu.addEventListener('click', () => nav(menu.getAttribute('aria-expanded') !== 'true'));
    $('#scrim').addEventListener('click', () => nav(false));
    $('#shut').addEventListener('click', () => nav(false, true));
    side.addEventListener('click', (e) => {
      if ((e.target as Element).closest('a')) nav(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && root.classList.contains('nav-open')) nav(false, true);
    });
    phone.addEventListener('change', () => nav(false));

    const all = $('#openall');
    all.addEventListener('click', () => {
      const open = all.getAttribute('aria-pressed') !== 'true';
      all.setAttribute('aria-pressed', String(open));
      all.textContent = open ? 'Close every "good to know"' : 'Open every "good to know"';
      for (const d of $$<HTMLDetailsElement>('details.know:not(.sup)')) d.open = open;
    });

    // See the looprail: the steps of fix-and-review, each drawn as its kind.
    looprail.markup.put(
      $('#see-steps'),
      [
        ['inputs', 'inputs'],
        ['agent', 'code'],
        ['shell-gate', 'tests'],
        ['shell', 'diff'],
        ['decision-model', 'size'],
        ['agent-gate', 'review'],
      ]
        .map((s) => D.step(s[0], s[1]))
        .join(''),
    );
    $$('#see-steps .step').forEach((el, n) => {
      $('.sw', el).textContent = ['what you give it', 'agent', 'shell-gate', 'shell', 'decision-model', 'agent-gate'][n];
    });

    // Stop a run, then resume it.
    const ID = 'a-028aac4ddb2f';
    const term = D.terminal($('#stop-term'));
    const state = $('#stop-state');
    const ck = $('#stop-ck');
    looprail.markup.put($('#stop-steps'), D.step('agent', 'code') + D.step('shell-gate', 'tests') + D.step('agent-gate', 'review'));
    const els = $$('#stop-steps .step');
    const flow: Flow[] = [
      {
        cmd: 'looprail run --detach fix-and-review \'{"task":"Fix the flaky test"}\'',
        out: ID,
        run: ['running', 'running'],
        s: ['running', 'pending', 'pending'],
        ck: 'Checkpoint: nothing has finished yet.',
        cap: '<b>The run starts in the background</b> and prints its run id. <code>code</code> is running.',
        next: 'ask how it is doing.',
      },
      {
        cmd: 'looprail runs status ' + ID,
        out: 'fix-and-review   running\n  code     passed\n  tests    running\n  review   not started',
        run: ['running', 'running'],
        s: ['passed', 'running', 'pending'],
        ck: 'Checkpoint: <code>code</code> passed.',
        cap: '<b><code>code</code> passed, and the checkpoint has it.</b> <code>tests</code> is mid-way.',
        next: 'stop the run for today.',
      },
      {
        cmd: 'looprail runs',
        out: ID + '   fix-and-review   running\n<span class="cm">Enter</span> opens the run, <span class="cm">s</span> stops it\n<span class="bad">stopped</span>, the checkpoint stays',
        run: ['asking', 'stopped'],
        s: ['passed', 'interrupted', 'pending'],
        ck: 'Checkpoint kept: <code>code</code> passed.',
        cap: '<b>You stopped it.</b> <code>tests</code> was cut off mid-way. What had finished is kept. <code>Ctrl-C</code> then "kill" does the same from the terminal UI.',
        next: 'come back tomorrow and look for the run.',
      },
      {
        cmd: 'looprail runs',
        out: ID + '   fix-and-review   interrupted   resumable',
        run: ['asking', 'stopped'],
        s: ['passed', 'interrupted', 'pending'],
        ck: 'Checkpoint kept: <code>code</code> passed.',
        cap: '<b>Nothing was lost overnight.</b> The run is listed as resumable.',
        next: 'continue it. The start of the id is enough.',
      },
      {
        cmd: 'looprail runs resume a-028a',
        out: '  code     passed, not run again\n  tests    running',
        run: ['running', 'running'],
        s: [['passed', 'passed, kept'], ['running', 'running again'], 'pending'],
        ck: 'Checkpoint: <code>code</code> passed.',
        cap: '<b>It carries on from the checkpoint.</b> <code>code</code> is skipped. <code>tests</code> was mid-way, so it runs again. Same thing from a run folder: <code>looprail run --continue</code>.',
        next: 'the tests pass and the review starts.',
      },
      {
        cmd: 'looprail runs status --watch a-028a',
        out: '  tests    <span class="ok">passed</span>\n  review   running',
        run: ['running', 'running'],
        s: [['passed', 'passed, kept'], 'passed', 'running'],
        ck: 'Checkpoint: <code>code</code> and <code>tests</code> passed.',
        cap: '<b><code>tests</code> passed.</b> <code>review</code> is running. Ctrl-C here stops watching, not the run.',
        next: 'the last step passes.',
      },
      {
        cmd: 'looprail runs status --watch a-028a',
        out: '  tests    <span class="ok">passed</span>\n  review   <span class="ok">passed</span>\n<span class="ok">fix-and-review passed</span>',
        run: ['passed', 'passed'],
        s: [['passed', 'passed, kept'], 'passed', 'passed'],
        ck: 'Checkpoint removed: there is nothing left to resume.',
        cap: '<b>The run passed.</b> A run that passes removes its checkpoint.',
        next: '',
      },
    ];
    D.fit(ck, () => flow.map((f) => f.ck));
    // The last step goes on watching with the command of the step before:
    // the terminal shows that command once, with the new output, and does
    // not type it again.
    D.player($('#stop-player'), flow, (i, forward) => {
      const f = flow[i];
      const same = i > 0 && flow[i - 1].cmd === f.cmd && i === 6;
      const done = flow
        .slice(0, same ? i - 1 : i)
        .filter((x, n, a) => !(n < a.length - 1 && a[n + 1].cmd === x.cmd && n === 5))
        .map((x): looprail.site.docs.demo.Line => [x.cmd, x.out]);
      term(done, f.cmd, f.out, forward && !same);
      state.className = 'runstate st-' + f.run[0];
      state.textContent = f.run[1];
      looprail.markup.put(ck, f.ck);
      f.s.forEach((s, n) => {
        if (typeof s === 'string') D.setStep(els[n], s);
        else D.setStep(els[n], s[0], s[1]);
      });
    });
  });
}
