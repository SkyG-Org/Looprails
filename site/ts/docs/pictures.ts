// The cookbook's pictures: a run's life, who answers, the lanes of a limit,
// and where time goes.
namespace looprail.site.docs.pictures {
  const esc = looprail.escape.esc;

  // The robot of the run's life, as the rail draws it.
  const BOT =
    '<rect x="-13" y="-13" width="26" height="26" rx="4" fill="var(--f-agent)"/><path d="M-11 -13H11Q13 -13 13 -11V-6L-13 -9V-11Q-13 -13 -11 -13z" fill="var(--f-cap)"/><circle cx="4" cy="4" r="5" fill="var(--f-eye)"/><circle cx="3.2" cy="4.8" r="2.1" fill="var(--f-pupil)"/>';

  function ease(k: number): number {
    return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  }

  // ---- A run's life ----
  // A Box is a state's box: x, y, width, height, its name, what it means,
  // its colour's state and its icon's, '' for none.
  type Box = [x: number, y: number, w: number, h: number, name: string, meaning: string, colour: string, icon: string];

  // A LifeStep is a step of the run's life: the state it is in, and the
  // edge it took there.
  interface LifeStep extends looprail.site.docs.demo.Step {
    st: string;
    edge?: string;
  }

  function life(): void {
    const D = looprail.site.docs.demo;
    const { $ } = D;
    const fig = $<SVGSVGElement>('#life-fig');
    const B: Record<string, Box> = {
      paused: [375, 14, 230, 58, 'Paused', 'nothing new starts', 'pending', ''],
      running: [375, 128, 230, 64, 'Running', 'steps start and finish', 'running', 'running'],
      waiting: [10, 128, 210, 64, 'Waiting on you', 'a question is open', 'asking', 'waiting'],
      stopped: [760, 128, 210, 64, 'Stopped', 'checkpoint kept', 'skipped', 'interrupted'],
      passed: [375, 262, 230, 58, 'Passed', 'checkpoint removed', 'passed', 'passed'],
    };
    const E: Record<string, string> = {
      pause: 'M460 128V77',
      unpause: 'M520 72V123',
      ask: 'M375 148H225',
      answer: 'M220 174H370',
      stop: 'M605 148H755',
      resume: 'M760 174H610',
      pass: 'M490 192V257',
      astop: 'M115 192V236H865V197',
    };
    const out = [looprail.kit.defs('lf')];
    for (const k of Object.keys(E)) out.push('<path class="e" id="lf-' + esc(k) + '" d="' + esc(E[k]) + '" marker-end="url(#lf-arrow)"/>');
    out.push(
      '<text class="c" x="452" y="106" text-anchor="end">p · Pause button</text><text class="c" x="528" y="106">p again</text>' +
        '<text class="m" x="298" y="140" text-anchor="middle">a failure · a human step</text><text class="c" x="298" y="192" text-anchor="middle">looprail runs answer</text>' +
        '<text class="c" x="682" y="140" text-anchor="middle">Ctrl-C, then kill</text><text class="c" x="682" y="192" text-anchor="middle">looprail runs resume</text>' +
        '<text class="m" x="500" y="222">every step passed</text><text class="m" x="128" y="228">answer "stop"</text><text class="m" x="978" y="256" text-anchor="end">--unattended: stops here, asks nobody</text>',
    );
    for (const k of Object.keys(B)) {
      const b = B[k];
      out.push(
        '<g class="sbox" id="sb-' +
          esc(k) +
          '" style="--st: var(--st-' +
          esc(b[6]) +
          ')"><rect class="ring" x="' +
          (b[0] - 4) +
          '" y="' +
          (b[1] - 4) +
          '" width="' +
          (b[2] + 8) +
          '" height="' +
          (b[3] + 8) +
          '" rx="14"/><rect class="b" x="' +
          b[0] +
          '" y="' +
          b[1] +
          '" width="' +
          b[2] +
          '" height="' +
          b[3] +
          '" rx="10"/>' +
          (b[7] ? '<use href="#st-' + esc(b[7]) + '" x="' + (b[0] + 12) + '" y="' + (b[1] + b[3] / 2 - 11) + '" width="22" height="22"/>' : '') +
          '<text class="t" x="' +
          (b[0] + b[2] / 2 - 2) +
          '" y="' +
          (b[1] + b[3] / 2 - 3) +
          '" text-anchor="middle">' +
          esc(b[4]) +
          '</text><text class="m" x="' +
          (b[0] + b[2] / 2 - 2) +
          '" y="' +
          (b[1] + b[3] / 2 + 15) +
          '" text-anchor="middle">' +
          esc(b[5]) +
          '</text></g>',
      );
    }
    out.push('<path id="lf-measure" d="" fill="none" stroke="none"/><g id="lf-bot"><g transform="scale(.85)">' + BOT + '</g><circle class="wheel" cy="13.5" r="3.5" style="fill: var(--wheel)"/></g>');
    looprail.markup.put(fig, out.join(''));
    const bot = $<SVGGElement>('#lf-bot', fig);
    const measure = $<SVGPathElement>('#lf-measure', fig);
    let raf = 0;
    let was = 'running';
    let settle = 0;
    const anchor = (k: string): [number, number] => {
      const b = B[k];
      return [b[0] + b[2] - 24, b[1] + b[3] / 2];
    };
    const place = (x: number, y: number): void => {
      bot.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')');
      fig.dataset.bot = x.toFixed(0) + ',' + y.toFixed(0);
    };
    const mark = (edge: string, cls: string): void => {
      for (const k of Object.keys(E)) {
        const p = $<SVGPathElement>('#lf-' + k, fig);
        const on = k === edge;
        p.setAttribute('class', 'e' + (on ? ' ' + cls : ''));
        p.setAttribute('marker-end', 'url(#lf-arrow' + (on ? '-hot' : '') + ')');
      }
    };
    const flow: LifeStep[] = [
      {
        st: 'running',
        cap: '<b>A run is going.</b> Steps start and finish, and each finished step goes into the checkpoint.',
        next: 'hold it a moment: <code>p</code> in the terminal UI, or Pause on the page.',
      },
      {
        st: 'paused',
        edge: 'pause',
        cap: '<b>Paused.</b> Running steps finish, nothing new starts, and agent sessions stay live.',
        next: '<code>p</code> again.',
      },
      {
        st: 'running',
        edge: 'unpause',
        cap: '<b>Running again.</b> A pause loses nothing.',
        next: 'a gate fails and the file sends it nowhere else.',
      },
      {
        st: 'waiting',
        edge: 'ask',
        cap: '<b>Waiting on you.</b> <code>looprail runs status &lt;run-id&gt;</code> shows the question, with the exact command that answers it.',
        next: "<code>looprail runs answer &lt;run-id&gt; retry 'Run the tests first.'</code>",
      },
      {
        st: 'running',
        edge: 'answer',
        cap: '<b>Your answer retried the step.</b> <code>skip</code> would have gone on without it, and <code>stop</code> would have stopped the run.',
        next: 'stop for today: <code>Ctrl-C</code> or <code>q</code>, then choose to kill.',
      },
      {
        st: 'stopped',
        edge: 'stop',
        cap: '<b>Stopped, checkpoint kept.</b> An <code>--unattended</code> run lands here by itself instead of asking.',
        next: 'tomorrow: <code>looprail runs resume &lt;run-id&gt;</code>.',
      },
      {
        st: 'running',
        edge: 'resume',
        cap: '<b>Resumed from the checkpoint.</b> Finished steps are skipped. A step that was mid-way runs again. <code>looprail run --continue</code> does the same from a run folder.',
        next: 'every step passes.',
      },
      {
        st: 'passed',
        edge: 'pass',
        cap: '<b>Passed.</b> The checkpoint is removed, so there is nothing left to resume. <code>looprail run --fresh my.toml</code> starts over.',
        next: '',
      },
    ];
    D.player($('#life-player'), flow, (i, forward) => {
      const f = flow[i];
      const a = anchor(was);
      const b = anchor(f.st);
      cancelAnimationFrame(raf);
      clearTimeout(settle);
      raf = 0;
      for (const k of Object.keys(B)) $<SVGGElement>('#sb-' + k, fig).setAttribute('class', 'sbox' + (k === f.st ? ' on' : ''));
      fig.dataset.state = f.st;
      was = f.st;
      D.keep(fig, B[f.st][0] + B[f.st][2] / 2);
      // The robot hops where it cannot ride: going back, with no edge, with
      // reduced motion, or with no path geometry to ride along.
      const edge = f.edge;
      if (!forward || !edge || D.reduced || typeof measure.getTotalLength !== 'function') {
        mark(forward && edge ? edge : '', 'gone');
        place(b[0], b[1]);
        return;
      }
      mark(edge, 'hot');
      measure.setAttribute('d', 'M' + a[0] + ' ' + a[1] + 'L' + E[edge].slice(1) + 'L' + b[0] + ' ' + b[1]);
      const len = measure.getTotalLength();
      const t0 = performance.now();
      const dur = Math.max(700, Math.min(1500, len * 2.4));
      const frame = (now: number): void => {
        const k = Math.min(1, (now - t0) / dur);
        const p = measure.getPointAtLength(len * ease(k));
        place(p.x, p.y);
        if (k < 1) raf = requestAnimationFrame(frame);
        else {
          raf = 0;
          settle = setTimeout(() => mark(edge, 'gone'), 900);
        }
      };
      raf = requestAnimationFrame(frame);
    });
  }

  // ---- Who is watching ----
  // A Way is how a run is watched: its command, its file, and who answers,
  // as HTML.
  type Way = [cmd: string, file: string, answers: string];

  function who(): void {
    const D = looprail.site.docs.demo;
    const { $, $$ } = D;
    const W: Record<string, Way> = {
      web: ['looprail run --web', 'my.toml', '<b>You answer</b>, on the live page in the browser.'],
      tui: ['looprail run --tui', 'my.toml', '<b>You answer</b>, in the terminal UI.'],
      detach: [
        'looprail run --detach',
        'my.toml',
        '<b>Nobody yet.</b> The run waits for whoever attaches: <code>looprail runs status &lt;run-id&gt;</code> shows the question and <code>looprail runs answer</code> answers it.',
      ],
      mcp: ['looprail install', '', '<b>Your agent answers</b> through <code>provide_looprail_input</code>, usually after asking you. It runs <code>looprail mcp</code> for you.'],
      std: ['looprail run --std', 'my.toml', '<b>A program answers</b>, in JSON lines on stdin. Events come out on stdout.'],
    };
    let way = 'web';
    const box = $<HTMLInputElement>('#unatt');
    for (const p of $$('.way .pic')) looprail.markup.put(p, looprail.kit.mini(p.dataset.k || '', 30));
    const NOBODY =
      '<b>Nobody answers.</b> Wherever the run would ask a person, it stops and keeps its checkpoint. Resume it with a person around: <code>looprail runs resume</code>.';
    const ans = (html: string, icon: string): string => D.sti(icon) + '<span>' + html + '</span>';
    const draw = (): void => {
      const w = W[way];
      const un = box.checked && way !== 'mcp';
      box.disabled = way === 'mcp';
      // The command in the build's shell colours: the command's name, then
      // its flags.
      looprail.markup.put(
        $('#who-cmd code'),
        (w[0] + (un ? ' --unattended' : '') + (w[1] ? ' ' + w[1] : ''))
          .split(' ')
          .map((word, n) => {
            if (!n) return '<span class="tk-h">' + esc(word) + '</span>';
            if (word.indexOf('--') === 0) return '<span class="tk-k">' + esc(word) + '</span>';
            return esc(word);
          })
          .join(' '),
      );
      looprail.markup.put($('#who-ans'), un ? ans(NOBODY, 'interrupted') : ans(w[2], 'waiting'));
    };
    for (const b of $$('.way')) {
      b.addEventListener('click', () => {
        way = b.dataset.w || '';
        for (const x of $$('.way')) x.setAttribute('aria-pressed', String(x === b));
        draw();
      });
    }
    box.addEventListener('change', draw);
    draw();
    D.fit($('#who-ans'), () =>
      Object.keys(W)
        .map((k) => ans(W[k][2], 'waiting'))
        .concat(ans(NOBODY, 'interrupted')),
    );
  }

  // ---- The lanes of a limit ----
  function limit(): void {
    const D = looprail.site.docs.demo;
    const { $ } = D;
    const range = $<HTMLInputElement>('#par-n');
    const lanes = $('#par-lanes');
    const cap = $('#par-cap');
    const queue = $('#par-queue');
    const play = $('#par-play');
    let t = 0;
    let timer = 0;
    const ITEMS = 6;
    const rounds = (): number => Math.ceil(ITEMS / +range.value);
    // text is the caption of round at, of R, with a limit of n.
    const text = (n: number, at: number): string => {
      const R = Math.ceil(ITEMS / n);
      const started = Math.min(ITEMS, at * n);
      const running = at >= 1 && at <= R ? Math.min(n, ITEMS - (at - 1) * n) : 0;
      const done = Math.min(ITEMS, Math.max(0, at - 1) * n);
      const waiting = ITEMS - started;
      return at === 0
        ? '<span><b>Six steps are ready.</b> The limit opens ' +
            n +
            (n === 1 ? ' slot.' : ' slots.') +
            '</span><span class="nx">the first ' +
            (n === 1 ? 'one takes the slot.' : Math.min(n, ITEMS) + ' take a slot each.') +
            '</span>'
        : at <= R
          ? '<span><b>Round ' +
            at +
            ' of ' +
            R +
            '.</b> ' +
            running +
            ' running, ' +
            waiting +
            ' waiting for a slot, ' +
            done +
            ' done.</span><span class="nx">' +
            (at < R ? 'they finish, and the slots they free go to the next waiting steps.' : 'the last ones finish.') +
            '</span>'
          : '<span><b>All six passed, in ' +
            R +
            (R === 1 ? ' round.' : ' rounds.') +
            '</b> ' +
            (n < ITEMS ? "A higher limit means fewer rounds, until the machine's own limit caps it." : 'Nothing waited: every step had a slot.') +
            '</span><span class="nx"></span>';
    };
    const draw = (): void => {
      const n = +range.value;
      const R = rounds();
      let html = '<div class="lane ticks"><span></span>' + [1, 2, 3, 4, 5, 6].map((r) => '<span>' + (r <= R ? 'round ' + r : '') + '</span>').join('') + '</div>';
      for (let l = 0; l < ITEMS; l++) {
        html += '<div class="lane' + (l < n ? '' : ' shut') + '"><span>slot ' + (l + 1) + '</span>';
        for (let r = 0; r < 6; r++) {
          const item = r * n + l;
          const has = l < n && item < ITEMS;
          const state = !has || r > t - 1 ? '' : r === t - 1 ? 'run' : 'done';
          html += '<span class="cell ' + state + '">' + (state ? looprail.kit.mini('agent', 20) + 'item ' + (item + 1) + D.sti(state === 'run' ? 'running' : 'passed') : '') + '</span>';
        }
        html += '</div>';
      }
      looprail.markup.put(lanes, html);
      const waiting = ITEMS - Math.min(ITEMS, t * n);
      looprail.markup.put(queue, waiting ? looprail.kit.mini('agent', 22).repeat(waiting) : '<span>nobody</span>');
      $('#par-out').textContent = String(n);
      // The build coloured the TOML; only its number changes.
      $('#par-toml .tk-n').textContent = String(n);
      $<HTMLButtonElement>('#par-back').disabled = t === 0;
      $<HTMLButtonElement>('#par-next').disabled = t > R;
      looprail.markup.put(cap, text(n, t));
      lanes.dataset.t = String(t);
    };
    const stop = (): void => {
      clearInterval(timer);
      timer = 0;
      play.textContent = 'Play';
      play.setAttribute('aria-pressed', 'false');
    };
    const go = (n: number): void => {
      t = Math.max(0, Math.min(rounds() + 1, n));
      draw();
      if (t > rounds()) stop();
    };
    $('#par-next').addEventListener('click', () => {
      stop();
      go(t + 1);
    });
    $('#par-back').addEventListener('click', () => {
      stop();
      go(t - 1);
    });
    $('#par-reset').addEventListener('click', () => {
      stop();
      go(0);
    });
    play.addEventListener('click', () => {
      if (timer) {
        stop();
        return;
      }
      if (t > rounds()) go(0);
      play.textContent = 'Pause';
      play.setAttribute('aria-pressed', 'true');
      timer = setInterval(() => go(t + 1), 1700);
    });
    range.addEventListener('input', () => go(Math.min(t, 1)));
    draw();
    D.fit(cap, () => {
      const all: string[] = [];
      for (let n = 1; n <= ITEMS; n++) for (let k = 0; k <= Math.ceil(ITEMS / n) + 1; k++) all.push(text(n, k));
      return all;
    });
  }

  // ---- Why slow ----
  function slow(): void {
    const D = looprail.site.docs.demo;
    const { $, $$ } = D;
    const tl = $('#tl');
    const segs = $$('.seg', tl);
    const cards = $$('#lg > div');
    let picked = '';
    looprail.markup.add($('#lg [data-c="wait"]'), 'afterbegin', D.sti('waiting'));
    looprail.markup.add($('#lg [data-c="run"]'), 'afterbegin', D.sti('running'));
    const show = (c: string | undefined, flash?: boolean): void => {
      tl.classList.toggle('has', !!c);
      for (const s of segs) {
        s.classList.toggle('hi', s.dataset.c === c);
        s.setAttribute('aria-pressed', String(!!picked && s.dataset.c === picked));
      }
      for (const d of cards) {
        const on = d.dataset.c === c;
        d.classList.toggle('hi', on);
        d.classList.remove('flash');
        if (on && flash) {
          void d.offsetWidth;
          d.classList.add('flash');
        }
      }
    };
    for (const s of segs) {
      s.addEventListener('click', () => {
        picked = picked === s.dataset.c ? '' : s.dataset.c || '';
        show(picked, true);
        if (picked) looprail.site.snippets.say($('#lg [data-c="' + picked + '"]').textContent || '');
      });
      s.addEventListener('mouseenter', () => show(s.dataset.c));
      s.addEventListener('mouseleave', () => show(picked));
      s.addEventListener('focus', () => show(s.dataset.c));
      s.addEventListener('blur', () => show(picked));
    }
  }

  looprail.kit.ready(() => {
    life();
    who();
    limit();
    slow();
  });
}
