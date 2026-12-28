// The landing page's own script: the ride of the robot down the page, the
// hero's tour, the mock of the run page, the Line figure's callouts and the
// install command that names the host. render's kit draws the step kinds,
// as on a page looprail render wrote, and its theme.js gives the Theme
// button and its dialog.
namespace looprail.site.landing {
  const esc = looprail.escape.esc;
  const mini = looprail.kit.mini;

  interface Point {
    x: number;
    y: number;
  }

  // ease is the robot's pace along a leg: t from 0 to 1, slow at both ends.
  export function ease(t: number): number {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  // installCommand is the install command as served from the page at href:
  // its install.sh is the one beside the page.
  export function installCommand(href: string): string {
    return 'curl -fsSL ' + new URL('install.sh', href).href + ' | sh\nlooprail install';
  }

  // clockText is sec seconds as the mock's clock shows them, m:ss.
  export function clockText(sec: number): string {
    return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2);
  }

  // railPath is the track of the ride: down the gutter at rx to the hero's
  // row at ty, right to lastX, down to ry, back left to the gutter and down
  // to the page's foot at h, with corners of radius r.
  export function railPath(rx: number, ty: number, lastX: number, ry: number, h: number, r: number): string {
    return (
      'M' + rx + ' 0V' + (ty - r) + 'A' + r + ' ' + r + ' 0 0 0 ' + (rx + r) + ' ' + ty + 'H' + (lastX - r) + 'A' + r + ' ' + r + ' 0 0 1 ' + lastX + ' ' + (ty + r) +
      'V' + (ry - r) + 'A' + r + ' ' + r + ' 0 0 1 ' + (lastX - r) + ' ' + ry + 'H' + (rx + r) + 'A' + r + ' ' + r + ' 0 0 0 ' + rx + ' ' + (ry + r) + 'V' + h
    );
  }

  // stopMarkup is a stop of the rail at (x, y): the kind's shape, s wide,
  // in a ring that shows the stop's state.
  export function stopMarkup(x: number, y: number, s: number, kind: string, cls: string): string {
    return (
      '<g class="stop ' + esc(cls) + '"><rect class="ring" x="' + (x - s / 2 - 5) + '" y="' + (y - s / 2 - 5) + '" width="' + (s + 10) + '" height="' + (s + 10) + '" rx="11"/>' +
      '<g class="shape" transform="translate(' + (x - s / 2) + ' ' + (y - s / 2) + ')">' + mini(kind, s) + '</g></g>'
    );
  }

  // The shapes the markup leaves to the kit.
  function drawMinis(): void {
    document.querySelectorAll<HTMLElement | SVGElement>('[data-mini]').forEach((el) => {
      looprail.markup.put(el, mini(el.dataset.mini || '', Number(el.dataset.px) || 28));
    });
  }

  // Served from the site, the install command names the host it came from.
  function nameHost(): void {
    const cmd = document.getElementById('install-cmd');
    if (cmd && /^https?:$/.test(location.protocol)) cmd.textContent = installCommand(location.href);
  }

  // The parts of the rail build draws that the ride moves.
  interface Drawn {
    track: SVGPathElement;
    gone: SVGPathElement;
    hot: SVGPathElement;
    maskp: SVGPathElement;
    bot: SVGGElement;
    body: SVGGElement;
    pupil: SVGCircleElement;
    axle: SVGLineElement;
  }

  // A step of the hero's tour: the stop it goes to, and what happens there.
  interface Leg {
    i: number;
    fail?: boolean;
    back?: boolean;
    end?: boolean;
    reset?: boolean;
  }

  // The ride: one rail from the top of the page, through the hero's stops, around and down the gutter past each section's chip.
  // redraw draws the mock's Line again after a rebuild.
  function ride(reduced: boolean, redraw: () => void): void {
    const pageEl = document.getElementById('page'), railEl = document.querySelector<SVGSVGElement>('#rail');
    const stageEl = document.getElementById('stage'), innerEl = document.querySelector('.in');
    if (!pageEl || !railEl || !stageEl || !innerEl) return;
    const page: HTMLElement = pageEl, rail: SVGSVGElement = railEl, stage: HTMLElement = stageEl, inner: Element = innerEl;
    const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-chip]'));
    const stops = [
      { name: 'branch', kind: 'shell', sub: 'git switch -c' }, { name: 'code', kind: 'agent', sub: 'agent, opus' }, { name: 'checks', kind: 'shell-gate', sub: 'go test, exit 0' },
      { name: 'review', kind: 'agent-gate', sub: 'verdict = approve' }, { name: 'ship', kind: 'human', sub: 'a person decides' }];
    const R = 1.25, OFF = 30, HALF = 13 * R;
    let total = 0, builtH = 0, builtW = 0, stageTop = 0;
    let drawn: Drawn | null = null, heroL: number[] = [], chipL: number[] = [], ringsHero: Element[] = [], ringsChip: Element[] = [];
    let ptr: Point | null = null;
    let cur = 0, from = 0, to = 0, t0 = 0, dur = 0, moving = false, dest = 0, leg: number[] | null = null, painted = '', active = -1, k = -1, dwell = 0, back = false;
    // At review the robot is rejected once and goes back to code, then ships.
    const plan: Leg[] = [{ i: 1 }, { i: 2 }, { i: 3, fail: true }, { i: 1, back: true }, { i: 2 }, { i: 3 }, { i: 4, end: true }, { i: 0, reset: true }];
    // pointAt and lengthOf are the track's geometry, at the origin and of no length where SVG has none, as in jsdom.
    function pointAt(track: SVGPathElement, l: number): Point {
      return typeof track.getPointAtLength === 'function' ? track.getPointAtLength(l) : { x: 0, y: 0 };
    }
    function lengthOf(track: SVGPathElement): number {
      return typeof track.getTotalLength === 'function' ? track.getTotalLength() : 0;
    }
    // build draws the rail for the page as laid out now. A rebuild keeps the ride where it was: the stops' states, the section and the step of the tour, and a ride in progress goes on from where the robot is to its stop on the new track.
    function build(): void {
      const was = { hero: ringsHero.map((r) => r.getAttribute('class') || ''), chip: ringsChip.map((r) => r.getAttribute('class') || '') };
      const rideOn = moving && drawn ? pointAt(drawn.track, cur) : null, left = t0 + dur - performance.now();
      const pr = page.getBoundingClientRect(), narrow = innerWidth < 700, S = narrow ? 28 : 36, r = 18;
      const inr = inner.getBoundingClientRect(), RX = inr.left - pr.left + parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rx')) * 16;
      const st = stage.getBoundingClientRect(), sx = st.left - pr.left, sw = st.width, TY = st.top - pr.top + (narrow ? 36 : 56);
      // The loop's right leg stays far enough from the page's edge for the robot, which rides outside it, to stay on screen.
      const pad = narrow ? 26 : 64, tail = narrow ? 30 : 52, edge = pr.width - OFF - HALF - 4, x0 = sx + pad, x4 = Math.min(sx + sw - pad, edge - tail);
      const xs = stops.map((_s, i) => x0 + ((x4 - x0) * i) / (stops.length - 1));
      const lastX = Math.min(edge, xs[4] + tail), RY = TY + (narrow ? 58 : 82), H = page.offsetHeight;
      const d = railPath(RX, TY, lastX, RY, H, r);
      const out = ['<defs><mask id="hotm" maskUnits="userSpaceOnUse" x="0" y="0" width="' + pr.width + '" height="' + H + '"><path id="maskp" d="' + d + '" fill="none" stroke="#fff" stroke-width="8"/></mask></defs>',
        '<path class="e" id="track" d="' + d + '"/>', '<path class="e gone" id="gone" d="' + d + '"/>', '<path class="e hot off" id="hot" d="' + d + '" mask="url(#hotm)"/>'];
      stops.forEach((s, i) => {
        out.push(stopMarkup(xs[i], TY, S, s.kind, 'hero') + '<text class="lbl" x="' + xs[i] + '" y="' + (TY + S / 2 + 18) + '">' + esc(s.name) + '</text><text class="sub" x="' + xs[i] + '" y="' + (TY + S / 2 + 33) + '">' + esc(s.sub) + '</text>');
      });
      // At a chip the robot waits just above it, its body clear of the heading's text.
      const chips: { y: number; park: number }[] = [];
      sections.forEach((sec, i) => {
        if (i === 0) return;
        const h = (sec.querySelector('h2') || sec).getBoundingClientRect(), y = h.top - pr.top + Math.min(h.height, 44) / 2;
        chips.push({ y, park: Math.min(h.height, 44) / 2 + HALF + 4 });
        out.push(stopMarkup(RX, y, 32, sec.dataset.chip || '', 'chip st-pending'));
      });
      out.push('<g class="bot" id="bot"><line class="axle" id="axle" x1="0" y1="0" x2="0" y2="0"/><circle class="wheel" r="4.5"/><g id="body"><rect x="-13" y="-13" width="26" height="26" rx="4" fill="var(--f-agent)"/><path d="M-11 -13H11Q13 -13 13 -11V-6L-13 -9V-11Q-13 -13 -11 -13z" fill="var(--f-cap)"/><circle cx="4" cy="4" r="5" fill="var(--f-eye)"/><circle id="pupil" cx="3.2" cy="4.8" r="2.1" fill="var(--f-pupil)"/></g></g>');
      builtH = H; builtW = innerWidth; stageTop = st.top + scrollY;
      rail.setAttribute('width', String(pr.width)); rail.setAttribute('height', String(H));
      looprail.markup.put(rail, out.join(''));
      const track = rail.querySelector<SVGPathElement>('#track'), gone = rail.querySelector<SVGPathElement>('#gone'), hot = rail.querySelector<SVGPathElement>('#hot'), maskp = rail.querySelector<SVGPathElement>('#maskp');
      const bot = rail.querySelector<SVGGElement>('#bot'), body = rail.querySelector<SVGGElement>('#body'), pupil = rail.querySelector<SVGCircleElement>('#pupil'), axle = rail.querySelector<SVGLineElement>('#axle');
      drawn = track && gone && hot && maskp && bot && body && pupil && axle ? { track, gone, hot, maskp, bot, body, pupil, axle } : null;
      total = track ? lengthOf(track) : 0;
      ringsHero = Array.from(rail.querySelectorAll('.stop.hero')); ringsChip = Array.from(rail.querySelectorAll('.stop.chip'));
      heroL = xs.map((x) => lenAt(x, TY)); chipL = chips.map((c) => lenAt(RX, c.y) - c.park);
      moving = false; leg = null; painted = '';
      if (active < 0) { cur = heroL[0]; return; }
      was.hero.forEach((c, i) => { ringsHero[i].setAttribute('class', c); }); was.chip.forEach((c, i) => { ringsChip[i].setAttribute('class', c); });
      if (rideOn) { cur = lenAt(rideOn.x, rideOn.y); go(dest, Math.max(250, left)); } else cur = to = spot(dest);
    }
    // lenAt is the length along the track of its point nearest (x, y), to 3px. It samples each track once, as getPointAtLength is slow.
    let pts: Point[] = [], ptsOf: SVGPathElement | null = null;
    function lenAt(x: number, y: number): number {
      if (!drawn) return 0;
      if (ptsOf !== drawn.track) { pts = []; ptsOf = drawn.track; for (let m = 0; m <= total; m += 3) pts.push(pointAt(drawn.track, m)); }
      let best = 0, bd = 1e12;
      for (let j = 0; j < pts.length; j++) { const p = pts[j], dd = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y); if (dd < bd) { bd = dd; best = j * 3; } }
      return best;
    }
    function state(list: Element[], i: number, st: string): void { list[i].setAttribute('class', 'stop ' + (list === ringsHero ? 'hero' : 'chip') + (st ? ' st-' + st : '')); }
    // spot(n) is where the robot stops: the hero's stops are 0 to 4, the sections' chips 5 on.
    function spot(n: number): number { return n < stops.length ? heroL[n] : chipL[n - stops.length]; }
    // go sends the robot to spot n. It rides there; with reduced motion it appears there at once, the leg it skipped stays lit, and it waits as long as the ride would have taken.
    function go(n: number, ms?: number): void {
      const L = spot(n), now = performance.now();
      dest = n; from = cur; to = L; t0 = now; dur = ms || Math.min(2400, Math.max(500, Math.abs(L - cur) / 0.9));
      if (!reduced) { moving = true; return; }
      leg = [Math.min(cur, L), Math.max(cur, L)]; cur = L; arrived(now); paint();
    }
    // paint draws the robot, the passed track and the hot span, and only when one of them or the eye changed.
    function paint(): void {
      if (!drawn) return;
      const { track, gone, hot, maskp, bot, body, pupil, axle } = drawn;
      const key = cur + ' ' + to + ' ' + moving + ' ' + back + ' ' + String(leg) + ' ' + (ptr ? ptr.x + ',' + ptr.y : '');
      if (key === painted) return; painted = key;
      const p = pointAt(track, cur), q = pointAt(track, Math.min(total, cur + 1)), tx = q.x - p.x, ty = q.y - p.y, n = Math.hypot(tx, ty) || 1, nx = ty / n, ny = -tx / n;
      bot.setAttribute('transform', 'translate(' + p.x + ' ' + p.y + ')'); axle.setAttribute('x2', String(nx * OFF)); axle.setAttribute('y2', String(ny * OFF));
      body.setAttribute('transform', 'translate(' + nx * OFF + ' ' + ny * OFF + ') scale(' + R + ')');
      gone.setAttribute('stroke-dasharray', cur + ' ' + total);
      const span = moving ? [Math.min(cur, to), Math.max(cur, to)] : leg || [0, 0];
      maskp.setAttribute('stroke-dasharray', span[1] > span[0] ? '0 ' + span[0] + ' ' + (span[1] - span[0]) + ' ' + total : '0 ' + total);
      hot.classList.toggle('fail', back); hot.classList.toggle('off', !(span[1] > span[0]));
      if (ptr) {
        const ex = p.x + nx * OFF + 4 * R, ey = p.y + ny * OFF + 4 * R, dx = ptr.x - ex, dy = ptr.y - ey, d = Math.hypot(dx, dy) || 1, kk = Math.min(2.4, d / 40);
        pupil.setAttribute('cx', String(4 + (dx / d) * kk)); pupil.setAttribute('cy', String(4 + (dy / d) * kk));
      }
    }
    function arrived(now: number): void {
      if (active > 0) { state(ringsChip, active - 1, 'running'); return; }
      const p: Leg | undefined = plan[k], wait = reduced ? dur : 0;
      if (!p) { state(ringsHero, 0, 'running'); dwell = now + 900 + wait; return; }
      if (p.fail) state(ringsHero, 3, 'failed');
      else if (p.reset) { ringsHero.forEach((_r, i) => { state(ringsHero, i, ''); }); state(ringsHero, 0, 'running'); }
      else state(ringsHero, p.i, 'running');
      if (!reduced) back = false;
      dwell = now + (p.end ? 2200 : p.fail ? 700 : 900) + wait;
    }
    function tourNext(): void {
      k = (k + 1) % plan.length;
      const p = plan[k], prev = k === 0 ? 0 : plan[k - 1].i;
      back = !!p.back;
      if (p.back) [1, 2].forEach((i) => { state(ringsHero, i, ''); });
      else if (!p.reset) state(ringsHero, prev, 'passed');
      else ringsHero.forEach((_r, i) => { state(ringsHero, i, i === 4 ? 'passed' : ''); });
      go(p.i, p.reset ? 1400 : p.back ? 1100 : 900);
    }
    // A section's chip runs while the reader is in it, and the robot goes to it.
    function setActive(i: number): void {
      if (i === active) return; active = i;
      ringsChip.forEach((_r, j) => { state(ringsChip, j, j < i - 1 ? 'passed' : j === i - 1 ? '' : 'pending'); });
      back = false;
      if (i === 0) { k = -1; ringsHero.forEach((_r, j) => { state(ringsHero, j, ''); }); go(0); }
      else { ringsHero.forEach((_r, j) => { state(ringsHero, j, 'passed'); }); go(stops.length + i - 1); }
    }
    // The reader is in the last section whose top has passed a line 42% down the window, or the top of the hero's rail
    // if that is higher, so the hero's tour plays at the top of the page however tall the window; at the page's foot, the last section.
    function onScroll(): void {
      const y = Math.min(innerHeight * 0.42, stageTop);
      let a = 0;
      sections.forEach((s, i) => { if (s.getBoundingClientRect().top <= y) a = i; });
      if (scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2) a = sections.length - 1;
      setActive(a);
    }
    const hasFrames = typeof requestAnimationFrame === 'function';
    function frame(now: number): void {
      if (moving) { const t = Math.min(1, (now - t0) / dur); cur = from + (to - from) * ease(t); if (t >= 1) { moving = false; arrived(now); } }
      else if (active === 0 && now > dwell) tourNext();
      paint(); requestAnimationFrame(frame);
    }
    let rt = 0;
    function rebuild(): void { clearTimeout(rt); rt = setTimeout(() => { build(); onScroll(); paint(); redraw(); }, 60); }
    build(); onScroll(); paint(); addEventListener('scroll', onScroll, { passive: true }); addEventListener('load', rebuild);
    // A phone's address bar showing or hiding resizes the window but not the page: that moves only the reading line.
    addEventListener('resize', () => { if (innerWidth !== builtW || page.offsetHeight !== builtH) rebuild(); else onScroll(); });
    // The page can grow without the window changing, as when a disclosure opens: the chips follow their headings.
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (page.offsetHeight !== builtH) rebuild(); }).observe(page);
    // A disclosure's toggle comes as a task of its own, while a ResizeObserver hears the change only at a frame, which a hidden window may not draw for long.
    page.querySelectorAll('details').forEach((d) => { d.addEventListener('toggle', () => { if (page.offsetHeight !== builtH) rebuild(); }); });
    if (hasFrames) requestAnimationFrame(frame);
    addEventListener('pointermove', (ev) => {
      if (typeof rail.getScreenCTM !== 'function') return;
      const m = rail.getScreenCTM(); if (!m) return;
      const pt = rail.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY; ptr = pt.matrixTransform(m.inverse()); paint();
    });
  }

  // A step of the mock's run: its name, kind and description.
  interface MockStep {
    n: string;
    k: string;
    d: string;
  }

  // Watch it: a condensed mock of run --web, looping. The Trail's tags are the run page's.
  // watch starts it and gives the function that draws its Line again, or null when the page has no mock.
  function watch(reduced: boolean): (() => void) | null {
    const ids = ['mon', 'mlist', 'trail', 'runstate', 'pause', 'kill', 'sum', 'newpill', 'mbody', 'tokens', 'changes', 'clock'];
    const el: Record<string, HTMLElement> = {};
    for (const id of ids) {
      const e = document.getElementById(id);
      if (!e) return null;
      el[id] = e;
    }
    const msvgEl = document.querySelector<SVGSVGElement>('#msvg'), mpupilEl = document.querySelector<SVGCircleElement>('#mpupil');
    if (!msvgEl || !mpupilEl) return null;
    const msvg: SVGSVGElement = msvgEl, mpupil: SVGCircleElement = mpupilEl;
    const { mon, mlist, trail, runstate, pause: pauseB, kill: killB, mbody } = el;
    const steps: MockStep[] = [
      { n: 'branch', k: 'shell', d: 'Makes the branch for the change.' }, { n: 'code', k: 'agent', d: 'An agent fixes the issue on the branch.' },
      { n: 'checks', k: 'shell-gate', d: 'The tests must pass; on_fail = "code".' }, { n: 'lint', k: 'shell-gate', d: 'go vet must pass.' },
      { n: 'review', k: 'agent-gate', d: 'A reviewer reads the diff; accept = "approve".' }, { n: 'ship', k: 'human', d: 'Asks a person whether to merge.' }];
    const items: Record<string, HTMLElement> = {};
    let groups: Record<string, { box: HTMLElement; head: HTMLElement }> = {}, calls: Record<string, HTMLElement> = {};
    let tokens = 0, added = 0, removed = 0, read = 0, newc = 0, sec = 0, mi = 0;
    let timer = 0, over = false, pausing = false, paused = false, killed = false, armed = 0;
    looprail.markup.put(mlist, steps.map((s) => '<div class="rl-item st-pending" id="it-' + esc(s.n) + '"><div class="rl-row">' + mini(s.k, 30) + '<div class="rl-tx"><div class="rl-l1"><span class="rl-name">' + esc(s.n) + '</span><span class="rl-st st-pending">pending</span></div><div class="rl-ds">' + esc(s.d) + '</div><div class="rl-live"></div></div></div></div>').join(''));
    for (const s of steps) {
      const it = document.getElementById('it-' + s.n);
      if (!it) return null;
      items[s.n] = it;
    }
    function stateOf(n: string): string { const m = /st-(\w+)/.exec(items[n].className); return m ? m[1] : ''; }
    function set(n: string, st: string, note?: string | null, time?: string): void {
      const it = items[n]; it.className = 'rl-item st-' + st + (st === 'running' || st === 'asking' ? ' is-active' : '');
      const chip = it.querySelector('.rl-st'); if (chip) { chip.className = 'rl-st st-' + st; chip.textContent = st + (time ? ' · ' + time : ''); }
      const live = it.querySelector('.rl-live'); if (note != null && live) live.textContent = note;
      const c: Record<string, number> = {}; steps.forEach((s) => { const x = stateOf(s.n); c[x] = (c[x] || 0) + 1; });
      el.sum.textContent = steps.length + ' steps · ' + Object.keys(c).map((x) => c[x] + ' ' + x).join(' · ');
      draw(); look();
    }
    function pill(text: string, st: string): void { runstate.className = 'runstate st-' + st; runstate.textContent = text; }
    function span(cls: string, text: string): HTMLSpanElement { const s = document.createElement('span'); s.className = cls; s.textContent = text; return s; }
    // rec adds one record to the Trail: its tag, its text and, for a call, its end (⋯ while it runs, ✓ or ✗ when it ended).
    function rec(n: string, tag: string, text: string, tail?: string, bad?: boolean): void {
      let g = groups[n];
      if (!g) {
        const box = document.createElement('div'), head = document.createElement('div');
        box.className = 'tr-g'; head.className = 'tr-gh'; head.textContent = n; box.appendChild(head); trail.appendChild(box);
        g = groups[n] = { box, head };
      }
      g.head.className = 'tr-gh st-' + stateOf(n);
      const r = document.createElement('div'); r.className = 'tr-r' + (bad ? ' bad' : '');
      r.append(span('tg', tag), span('tx', text), span('tl', tail || '')); g.box.appendChild(r);
      if (tail === '⋯') calls[n] = r;
      newc++; el.newpill.textContent = newc + ' new'; trail.scrollTop = trail.scrollHeight;
    }
    function ended(n: string, tail: string, bad?: boolean): void { const r = calls[n]; if (!r) return; r.children[2].textContent = tail; r.classList.toggle('bad', !!bad); delete calls[n]; }
    function divider(text: string): void { const d = document.createElement('div'); d.className = 'tr-div'; d.textContent = text; trail.appendChild(d); trail.scrollTop = trail.scrollHeight; }
    function draw(): void {
      const br = mbody.getBoundingClientRect();
      if (!br.width) return;
      const ys = steps.map((s) => { const m = (items[s.n].querySelector('.mini') || items[s.n]).getBoundingClientRect(); return { y: m.top + m.height / 2 - br.top, x: m.left + m.width / 2 - br.left, st: stateOf(s.n) }; });
      msvg.setAttribute('width', String(br.width)); msvg.setAttribute('height', String(br.height));
      const x0 = ys[0].x, last = ys.length - 1, out = ['<path class="e" d="M' + x0 + ' ' + ys[0].y + 'V' + ys[last].y + '"/>'];
      let done = -1;
      ys.forEach((p, i) => { if (p.st === 'passed') done = i; });
      if (done > 0) out.push('<path class="e gone" d="M' + x0 + ' ' + ys[0].y + 'V' + ys[done].y + '"/>');
      ys.forEach((p, i) => { if (i > 0 && (p.st === 'running' || p.st === 'asking' || p.st === 'failed')) out.push('<path class="e rl-lane st-' + esc(p.st) + '" d="M' + x0 + ' ' + ys[i - 1].y + 'V' + p.y + '"/>'); });
      if (ys[2].st === 'failed') out.push('<path class="e fail" d="M' + (x0 - 14) + ' ' + ys[2].y + 'C' + (x0 - 40) + ' ' + ys[2].y + ' ' + (x0 - 40) + ' ' + ys[1].y + ' ' + (x0 - 14) + ' ' + ys[1].y + '"/>');
      looprail.markup.put(msvg, out.join(''));
    }
    // The robot in the Line's head looks at the stop the run is at.
    function look(): void {
      const act = document.querySelector('.rl-item.is-active .mini, .rl-item.st-failed .mini'), p = mpupil, e = (p.ownerSVGElement || p).getBoundingClientRect();
      if (!act) { p.setAttribute('cx', '19.2'); p.setAttribute('cy', '20.8'); return; }
      const a = act.getBoundingClientRect(), dx = a.left + a.width / 2 - (e.left + e.width * 0.64), dy = a.top + a.height / 2 - (e.top + e.height * 0.64), d = Math.hypot(dx, dy) || 1;
      p.setAttribute('cx', String(20 + (dx / d) * 2.4)); p.setAttribute('cy', String(20 + (dy / d) * 2.4));
    }
    function tok(n: number): void { tokens = n; el.tokens.textContent = tokens.toLocaleString('en') + ' tokens'; el.changes.textContent = 'changes: +' + added + ' -' + removed + ', ' + read + ' files read'; }
    function reset(): void {
      over = killed = pausing = paused = false; sec = 0; added = removed = read = newc = 0; tok(0); trail.textContent = ''; groups = {}; calls = {}; el.newpill.textContent = '0 new'; el.clock.textContent = '0:00';
      steps.forEach((s) => { set(s.n, 'pending', '', ''); }); pill('running', 'running'); mon.classList.remove('killed');
      pauseB.hidden = killB.hidden = false; pauseB.textContent = 'Pause'; killB.textContent = 'Kill'; killB.classList.remove('armed');
      mbody.classList.remove('is-in-r'); void mbody.offsetWidth; mbody.classList.add('is-in-r'); mi = 0;
    }
    const tl: [number, () => void][] = [
      [300, () => { set('branch', 'running', 'git switch -c feature/222/spec-versioning', '0:00'); rec('branch', '$', 'git switch -c feature/222/spec-versioning', '⋯'); }],
      [900, () => { ended('branch', '✓'); set('branch', 'passed', '', '0:01'); set('code', 'running', 'claude-agent-acp opus · loop 1', '0:01'); rec('code', 'think', 'The loader has to read spec_version first.'); }],
      [1200, () => { rec('code', 'tool', 'Read internal/spec/load.go', '✓'); rec('code', 'file', 'internal/spec/load.go'); set('code', 'running', 'Read internal/spec/load.go'); read++; tok(1842); }],
      [1200, () => { rec('code', 'tool', 'Edit internal/spec/load.go', '✓'); added += 31; removed += 4; tok(5120); set('code', 'running', 'Edit internal/spec/load.go'); }],
      [1200, () => { rec('code', 'msg', 'The loader reads spec_version and refuses a higher major.'); set('code', 'passed', 'The loader reads spec_version and refuses a higher major.', '0:08');
        set('checks', 'running', 'go test ./...', '0:08'); rec('checks', '$', 'go test ./...', '⋯'); set('lint', 'running', 'go vet ./...', '0:08'); rec('lint', '$', 'go vet ./...', '⋯'); }],
      [1500, () => { ended('lint', '✓'); set('lint', 'passed', '', '0:09'); ended('checks', '✗ exit 1', true); rec('checks', 'out', '--- FAIL: TestLoadVersion (0.01s)', '✗', true); set('checks', 'failed', 'exit 1 · sends the run back to code', '0:11'); }],
      [1400, () => { divider('⟲ checks sent the run back to code · 1 of 5'); set('checks', 'pending', '', ''); set('lint', 'pending', '', '');
        set('code', 'running', 'claude-agent-acp opus · loop 2 · fixing TestLoadVersion', '0:13'); rec('code', 'tool', 'Edit internal/spec/load_test.go', '✓'); added += 6; removed += 2; tok(9810); }],
      [1300, () => { set('code', 'passed', 'Fixed the version test.', '0:16'); set('checks', 'running', 'go test ./...', '0:16'); rec('checks', '$', 'go test ./...', '⋯'); set('lint', 'running', 'go vet ./...', '0:16'); rec('lint', '$', 'go vet ./...', '⋯'); }],
      [1300, () => { ended('checks', '✓'); ended('lint', '✓'); set('checks', 'passed', 'exit 0 · accepted', '0:19'); set('lint', 'passed', '', '0:18'); set('review', 'running', 'claude-agent-acp sonnet · reading the diff', '0:19'); read++; }],
      [1400, () => { rec('review', 'msg', 'verdict: approve'); set('review', 'passed', 'verdict = approve · accepted', '0:23'); tok(12950);
        set('ship', 'asking', 'Merge feature/222/spec-versioning into main? · merge / hold', '0:23'); rec('ship', 'ask', 'Merge feature/222/spec-versioning into main?'); }],
      [2400, () => { rec('ship', 'answer', 'merge'); set('ship', 'passed', 'answer: merge', '0:26'); over = true; pill('passed', 'passed'); pauseB.hidden = killB.hidden = true; }],
      [3200, reset],
    ];
    function schedule(): void { timer = setTimeout(fire, tl[mi][0]); }
    function fire(): void {
      timer = 0;
      if (pausing) { pausing = false; paused = true; pill('paused', 'asking'); return; }
      const e = tl[mi]; mi = (mi + 1) % tl.length; e[1](); if (!killed) schedule();
    }
    // Pause lets the running step finish and starts nothing new: the pill reads pausing, then paused, and the button Resume.
    pauseB.addEventListener('click', () => {
      if (over || killed) return;
      if (paused) { paused = false; pauseB.textContent = 'Pause'; pill('running', 'running'); if (!reduced) fire(); return; }
      if (pausing) { pausing = false; pauseB.textContent = 'Pause'; pill('running', 'running'); return; }
      pauseB.textContent = 'Resume';
      if (timer) { pausing = true; pill('pausing', 'asking'); } else { paused = true; pill('paused', 'asking'); }
    });
    // Kill asks first, then ends the run at once; the run keeps its checkpoint, and Replay starts the mock again.
    killB.addEventListener('click', () => {
      if (killed) { reset(); if (!reduced) schedule(); return; }
      if (!armed) { killB.textContent = 'Kill the run?'; killB.classList.add('armed'); armed = setTimeout(() => { armed = 0; killB.textContent = 'Kill'; killB.classList.remove('armed'); }, 4000); return; }
      clearTimeout(armed); armed = 0; clearTimeout(timer); timer = 0; killed = true; pausing = paused = false;
      steps.forEach((s) => { const st = stateOf(s.n); if (st === 'running' || st === 'asking') { ended(s.n, '✗ killed', true); set(s.n, 'failed', 'killed', ''); } });
      divider('looprail: a person killed the run'); pill('killed', 'failed'); mon.classList.add('killed');
      pauseB.hidden = true; killB.classList.remove('armed'); killB.textContent = 'Replay';
    });
    setInterval(() => { if (!over && !killed && !reduced) { sec++; el.clock.textContent = clockText(sec); } }, 1000);
    draw();
    if (reduced) { tl[0][1](); tl[1][1](); tl[2][1](); el.clock.textContent = '0:03'; } else schedule();
    addEventListener('resize', draw);
    return draw;
  }

  // Read a looprail: hovering or focusing a callout dims the rest of the figure and highlights the TOML it comes from.
  function callouts(reduced: boolean): void {
    const figEl = document.getElementById('fig');
    if (!figEl) return;
    const fig: HTMLElement = figEl;
    const all = Array.from(document.querySelectorAll<HTMLElement | SVGElement>('[data-n]'));
    function hi(n: string | null | undefined): void { fig.classList.toggle('has-hi', !!n); all.forEach((el) => { el.classList.toggle('hi', !!n && el.dataset.n === n); }); }
    function show(el: HTMLElement | SVGElement): void {
      const t = document.querySelector('pre [data-n="' + el.dataset.n + '"]');
      if (!t || fig.contains(el)) return;
      if (typeof t.scrollIntoView === 'function') t.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
      document.querySelectorAll<HTMLElement>('pre [data-n="' + el.dataset.n + '"]').forEach((s) => { s.classList.remove('flash'); void s.offsetWidth; s.classList.add('flash'); });
    }
    all.forEach((el) => {
      el.addEventListener('mouseenter', () => { hi(el.dataset.n); }); el.addEventListener('mouseleave', () => { hi(null); });
      el.addEventListener('focus', () => { hi(el.dataset.n); }); el.addEventListener('blur', () => { hi(null); });
      el.addEventListener('click', () => { show(el); });
      el.addEventListener('keydown', (ev) => { if (ev instanceof KeyboardEvent && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); show(el); } });
    });
  }

  function start(): void {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    drawMinis();
    nameHost();
    // The ride draws the mock's Line again when it rebuilds, which the mock gives once it starts.
    let redraw = (): void => {};
    ride(reduced, () => { redraw(); });
    redraw = watch(reduced) || redraw;
    callouts(reduced);
  }

  if (typeof document !== 'undefined') start();
}
