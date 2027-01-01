// The wide map: the line left to right, its stages in columns and its
// lanes in rows. The stops are buttons placed over one SVG of the tracks,
// which is aria-hidden. With Conditions on, a zone with its captions
// sits around each stage that runs steps at once, and each way back is
// labelled; with State or Lifetimes on, the ledger runs under the line.
namespace looprail.linemap.wide {
  type Here = looprail.linemap.address.Here;
  type FileDef = looprail.linemap.data.FileDef;
  type Node = looprail.linemap.layout.Node;
  type StepDef = looprail.linemap.data.StepDef;
  const layout = looprail.linemap.layout;
  const marks = looprail.linemap.marks;
  const data = looprail.linemap.data;
  const esc = looprail.escape.esc;
  type Shown = looprail.linemap.marks.Shown;

  // geo is how big the pieces are: the width of a stage, a disc, the gap
  // between lanes, the radius of the bend into a lane, how far the tracks
  // of a fan run to each side of its stop and how far apart they are, and
  // the width of a stop's words, the width of a stage with a looprail
  // step's nested chip, and the gap between lanes of a map where that chip
  // shares its stage with another lane, so it covers no stop below it.
  export const geo = { pitch: 100, disc: 42, gap: 88, r: 37, fan: 82, fd: 9, words: 98, nest: 188, nestGap: 168 };

  export interface Columns {
    // w is the width of each stage, x the middle of each, W the whole.
    w: number[];
    x: number[];
    W: number;
  }

  // columns is where each stage of f sits along the line: 100 px a stage,
  // 110 with two lanes, 126 with more, 238 with a fan, 188 with a looprail
  // step's nested chip (L13). The line moves right when the names of the
  // ledger's rows, room px at the most, do not fit before the first
  // stage.
  export function columns(f: FileDef, room = 0): Columns {
    const L = layout.of(f);
    const w = L.cols.map((col) => {
      let x = geo.pitch;
      if (col.length > 1) x = Math.max(x, geo.pitch + 10 + (col.length > 2 ? 16 : 0));
      if (col.some((n) => n.real && layout.fanCount(f, data.step(f, n.id)))) x = Math.max(x, 2 * geo.fan + 2 * geo.r);
      if (col.some((n) => n.real && marks.nests(data.step(f, n.id)))) x = Math.max(x, geo.nest);
      return x;
    });
    const ox = Math.max(0, room - (w[0] + (w[1] || 0) / 2));
    const x = [ox + w[0] / 2];
    for (let g = 1; g < w.length; g++) x[g] = x[g - 1] + (w[g - 1] + w[g]) / 2;
    return { w, x, W: x[x.length - 1] + w[w.length - 1] / 2 };
  }

  // names are the names the ledger of f writes at its left edge, with
  // the layers shown: its state keys, and what lives across its stops.
  function names(f: FileDef, shown: Shown): string[] {
    return [...(shown.state ? (f.state || []).map((k) => 'state.' + k.name) : []), ...(shown.life ? layout.lives(f).map((l) => l.name) : [])];
  }

  const measured = new Map<string, number>();

  // room is how far from the map's left edge the first stage must sit for
  // the longest name of the ledger to end 40 px before it, as the page
  // measures the names in the ledger's own font; 0 with no ledger.
  export function room(f: FileDef, shown: Shown): number {
    const list = names(f, shown);
    if (!list.length) return 0;
    let probe: HTMLElement | null = null;
    let most = 0;
    for (const n of list) {
      let w = measured.get(n);
      if (w === undefined) {
        if (!probe) {
          probe = document.createElement('span');
          probe.className = 'lmap-lname';
          probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;left:0;top:0';
          document.body.append(probe);
        }
        probe.textContent = n;
        w = probe.getBoundingClientRect().width;
        measured.set(n, w);
      }
      most = Math.max(most, w);
    }
    probe?.remove();
    return 4 + most + 40;
  }

  // width is the wide map's natural width, with the layers shown.
  export function width(f: FileDef, shown: Shown): number {
    return columns(f, room(f, shown)).W;
  }

  // laneGap is the gap between the lanes of f: geo.nestGap when a looprail
  // step's nested chip shares its stage with another lane, else geo.gap.
  export function laneGap(f: FileDef): number {
    return layout.of(f).cols.some((col) => col.length > 1 && col.some((n) => n.real && marks.nests(data.step(f, n.id)))) ? geo.nestGap : geo.gap;
  }

  // isUp says the stop id sits in the top lane of a stage of two or more.
  function isUp(f: FileDef, id: string): boolean {
    const n = layout.of(f).nodes.get(id)!;
    return n.k > 1 && n.pos === -(n.k - 1) / 2;
  }

  // Point is where the node id sits: the middle of its stage x, its lane
  // c, where its tracks come in i and go out o, past its fan if it has
  // one, and the node.
  interface Point {
    x: number;
    c: number;
    i: number;
    o: number;
    n: Node;
  }

  function point(f: FileDef, C: Columns, gap: number, id: string): Point {
    const n = layout.of(f).nodes.get(id)!;
    const x = C.x[n.stage];
    const f2 = n.real && layout.fanCount(f, data.step(f, id)) ? geo.fan : 0;
    return { x, c: n.pos * gap, i: x - f2, o: x + f2, n };
  }

  // L1, L9-L11, L13: stops are the stops of f, the looprail at the end of
  // at, each in its box at its stage and lane, gap px apart, a looprail
  // step's with its nested chip, of the document of here; the stop picked is
  // pressed.
  export function stops(here: Here, f: FileDef, at: string[], C: Columns, gap: number, picked: string | null, shown: Shown): string {
    const G = geo;
    const L = layout.of(f);
    const half = G.disc / 2;
    let h = '';
    for (const id of L.order) {
      const s = data.step(f, id);
      const up = isUp(f, id);
      const fan = layout.fanCount(f, s);
      const y = L.nodes.get(id)!.pos * gap;
      const fh = fan ? Math.max(G.disc, (fan - 1) * G.fd + 30) : 0;
      const edge = fan ? fh / 2 : half;
      const pos = up ? 'bottom:' + marks.f1(-(y + edge)) + 'px' : 'top:' + marks.f1(y - edge) + 'px';
      const look = { narrow: false, fan, disc: fan ? 'height:' + fh + 'px' : '', picked: picked === marks.key(at, id), shown };
      const nest = marks.nests(s);
      const wide = nest ? ' nestw' : fan ? ' fanw' : '';
      h += '<div class="sw' + (up ? ' up' : '') + wide + '" style="left:' + marks.f1(C.x[L.nodes.get(id)!.stage]) + 'px;' + pos + '">' + marks.stop(f, at, id, look) + (nest ? marks.nestChip(here.d, at, s!) : '') + '</div>';
    }
    return h;
  }

  // Lines are the SVG of the line's tracks: the tracks and the thin
  // tracks of the fans, and over them the dots and the gate bars.
  export interface Lines {
    tracks: string;
    top: string;
  }

  // L4-L8, L10: lines are the tracks of f, one per edge of the layout,
  // with its bends, the thin tracks of each fan, a fork dot where two or
  // more tracks leave a stop, a join dot where two or more arrive, the
  // dots where a fan parts and meets, and a gate's bar past its disc.
  export function lines(f: FileDef, C: Columns, gap: number): Lines {
    const G = geo;
    const L = layout.of(f);
    const half = G.disc / 2;
    const P = (id: string): Point => point(f, C, gap, id);
    let p = '';
    let top = '';
    for (const e of L.edges) {
      const A = P(e.a);
      const B = P(e.b);
      const dc = Math.abs(B.c - A.c);
      let pts: [number, number][];
      if (!dc) pts = [[A.o, A.c], [B.i, B.c]];
      else if (A.n.outs > 1 || !(B.n.ins > 1)) {
        const fx = A.o + G.r;
        const run = Math.max(8, Math.min(dc, B.i - fx - (B.n.real ? half + 4 : 0)));
        pts = [[A.o, A.c], [fx, A.c], [fx + run, B.c], [B.i, B.c]];
      } else {
        const j = B.i - G.r;
        const run = Math.max(8, Math.min(dc, j - A.o - (A.n.real ? half + 4 : 0)));
        pts = [[A.o, A.c], [j - run, A.c], [j, B.c], [B.i, B.c]];
      }
      p += marks.track(e.of[0], e.of[1], marks.roundedPath(pts, 12));
    }
    for (const id of L.order) {
      const A = P(id);
      const s = data.step(f, id);
      const n = layout.fanCount(f, s);
      if (A.n.outs > 1) top += marks.forkDot(id, A.o + G.r, A.c);
      if (A.n.ins > 1) top += marks.joinDot(id, A.i - G.r, A.c);
      if (n) {
        const slots: [number, number][][] = [];
        for (let i = 0; i < n; i++) {
          const dy = (i - (n - 1) / 2) * G.fd;
          const a = Math.abs(dy);
          slots.push([[A.i, A.c], [A.i + a + 4, A.c + dy], [A.o - a - 4, A.c + dy], [A.o, A.c]]);
        }
        p += marks.fan(id, slots);
        top += marks.fanDots(id, [A.i, A.c], [A.o, A.c]);
      }
      if (s?.gate) top += marks.gateBar(id, A.x + half + 7, A.c - 11, A.x + half + 7, A.c + 11);
    }
    return { tracks: p, top };
  }

  // draw draws f, the looprail at the end of at, into map, scaled by zoom,
  // with the layers shown, and the spotlight card of the stop picked, if
  // any, under the line, its links those of here, and the ledger under that.
  export function draw(map: HTMLElement, here: Here, f: FileDef, at: string[], zoom: number, picked: string | null, shown: Shown): void {
    const G = geo;
    const L = layout.of(f);
    const C = columns(f, room(f, shown));
    const half = G.disc / 2;
    const node = (id: string): Node => L.nodes.get(id)!;
    const X = (id: string): number => C.x[node(id).stage];
    const gap = laneGap(f);
    const groups = shown.cond ? layout.groups(f) : [];
    const zoned = new Set(groups.map((g) => g.stage));

    // The stops first, so their words can be measured, and the zones'
    // captions, whose width the zone sets, so the text wraps inside it.
    let h = stops(here, f, at, C, gap, picked, shown);
    const span = new Map<number, [number, number]>();
    for (const grp of groups) {
      const g = grp.stage;
      const x1 = grp.fan ? C.x[g] - G.fan : zoned.has(g - 1) ? C.x[g] - C.w[g] / 2 + 3 : C.x[g - 1] + C.w[g - 1] / 2 - (G.pitch / 2 - G.r);
      const x2 = grp.fan ? C.x[g] + G.fan : zoned.has(g + 1) ? C.x[g] + C.w[g] / 2 - 3 : C.x[g + 1] - C.w[g + 1] / 2 + (G.pitch / 2 - G.r);
      span.set(g, [x1, x2]);
      const cap = (end: string, text: string): string =>
        '<span class="zc ' + end + '" data-g="' + g + '" style="left:' + marks.f1(x1 + 4) + 'px;width:' + marks.f1(x2 - x1 - 8) + 'px" title="' + esc(grp.title) + '">' + esc(text) + '</span>';
      h += cap('top', grp.top) + (grp.bottom ? cap('bot', grp.bottom) : '');
    }
    map.className = 'lmap-map hmap';
    map.style.zoom = '';
    map.style.setProperty('--zoom', String(zoom));
    map.style.width = marks.f1(C.W) + 'px';
    map.style.height = '';
    looprail.markup.put(map, '<svg class="trk" width="' + marks.f1(C.W) + '" height="10" aria-hidden="true" focusable="false"></svg><div class="lay">' + h + '</div>');
    const lay = map.querySelector<HTMLElement>('.lay')!;
    const sT: number[] = [];
    const sB: number[] = [];
    for (const el of lay.querySelectorAll<HTMLElement>(':scope > .sw')) {
      const id = el.querySelector<HTMLElement>('.st')!.dataset.step!;
      const g = node(id).stage;
      const t = el.offsetTop;
      const b = t + el.offsetHeight;
      sT[g] = Math.min(sT[g] ?? t, t);
      sB[g] = Math.max(sB[g] ?? b, b);
    }
    L.cols.forEach((col, g) => {
      if (sT[g] === undefined) {
        sT[g] = -half;
        sB[g] = half;
      }
      for (const n of col) {
        sT[g] = Math.min(sT[g], n.pos * gap - 6);
        sB[g] = Math.max(sB[g], n.pos * gap + 6);
      }
    });

    // The tracks.
    const P = (id: string): Point => point(f, C, gap, id);
    const drawn = lines(f, C, gap);
    let p = drawn.tracks;
    const top = drawn.top;

    // C1, C2, C4: the zones, their captions over and under the stage, and
    // the skip track from the fork dot to the join dot: straight down the
    // middle when no lane of the stage takes it, else under the stage.
    let zones = '';
    const zT = sT.slice();
    const zB = sB.slice();
    for (const grp of groups) {
      const g = grp.stage;
      const [x1, x2] = span.get(g)!;
      const capOf = (end: string): HTMLElement | null => lay.querySelector<HTMLElement>('.zc.' + end + '[data-g="' + g + '"]');
      let low = sB[g];
      if (grp.skip) {
        const A = P(grp.skip[0]);
        const B = P(grp.skip[1]);
        const ax = A.o + G.r;
        const bx = B.i - G.r;
        const free = A.c === B.c && !L.cols[g].some((n) => Math.abs(n.pos * gap - A.c) < half + 8);
        if (free) p += marks.skipTrack(g, [[ax, A.c], [bx, B.c]], [C.x[g] + 7, A.c + 14]);
        else {
          const y = sB[g] + 10;
          p += marks.skipTrack(g, [[ax, A.c], [C.x[g] - C.w[g] / 2 + 6, y], [C.x[g] + C.w[g] / 2 - 6, y], [bx, B.c]], [C.x[g] + 7, y + 13]);
          low = y + 16;
        }
      }
      const head = capOf('top');
      const foot = capOf('bot');
      const t = sT[g] - 9 - (head ? head.offsetHeight : 0);
      const b = low + (foot ? foot.offsetHeight + 11 : 8);
      if (head) head.style.top = marks.f1(t + 5) + 'px';
      if (foot) foot.style.top = marks.f1(b - 6 - foot.offsetHeight) + 'px';
      zT[g] = t;
      zB[g] = b;
      zones += '<rect class="zone" data-g="' + g + '" x="' + marks.f1(x1) + '" y="' + marks.f1(t) + '" width="' + marks.f1(x2 - x1) + '" height="' + marks.f1(b - t) + '" rx="12"/>';
    }

    // The ways back: over the line, or under it when both ends sit in
    // lanes below the middle; arrows that overlap stack 20 px apart, the
    // shortest span first. With Conditions on, each has its label (C5).
    let minT = Math.min(...zT);
    let maxB = Math.max(...zB);
    let labels = '';
    const placed: { g1: number; g2: number; y: number; under: boolean }[] = [];
    const spanOf = (s: StepDef): number => Math.abs(node(s.name).stage - node(s.on_fail!.step).stage);
    const backs = f.steps.filter((s) => s.on_fail && L.nodes.has(s.on_fail.step)).sort((a, b) => spanOf(a) - spanOf(b));
    for (const s of backs) {
      const A = P(s.name);
      const B = P(s.on_fail!.step);
      const g1 = Math.min(A.n.stage, B.n.stage);
      const g2 = Math.max(A.n.stage, B.n.stage);
      const under = A.n.pos > 0 && B.n.pos > 0;
      let y = under ? Math.max(...zB.slice(g1, g2 + 1)) + 14 : Math.min(...zT.slice(g1, g2 + 1)) - 16;
      for (const q of placed) if (q.under === under && q.g1 <= g2 && g1 <= q.g2) y = under ? Math.max(y, q.y + 20) : Math.min(y, q.y - 20);
      placed.push({ g1, g2, y, under });
      // An end leaves or enters from the side when a lane sits above it.
      const self = s.name === s.on_fail!.step;
      const side = (id: string): boolean => under || self || L.cols[node(id).stage].some((n) => n.pos < node(id).pos) || isUp(f, id);
      const ax = side(s.name) ? A.x + C.w[A.n.stage] / 2 - 4 : A.x;
      const bx = side(s.on_fail!.step) ? B.x - C.w[B.n.stage] / 2 + 4 : B.x;
      const from: [number, number][] = side(s.name) ? [[A.x + half + 11, A.c], [ax, A.c]] : [[A.x, A.c - half - 3]];
      const to: [number, number][] = side(s.on_fail!.step) ? [[bx, B.c], [B.x - half - 7, B.c]] : [[B.x, B.c - half - 7]];
      p += marks.wayBack(s, [...from, [ax, y], [bx, y], ...to], 14);
      if (shown.cond) labels += marks.wayBackLabel(s, [(ax + bx) / 2, y]);
      if (under) maxB = Math.max(maxB, y + 12);
      else minT = Math.min(minT, y - 12);
    }

    // The spotlight card, under all of it.
    const spot = looprail.linemap.spotlight.idOf(f, at, picked);
    let lead = '';
    if (spot) {
      const sw = [...lay.querySelectorAll<HTMLElement>(':scope > .sw')].find((el) => el.querySelector<HTMLElement>('.st')!.dataset.step === spot)!;
      const placed = looprail.linemap.spotlight.place(lay, here, f, at, spot, X(spot), sw.offsetTop + sw.offsetHeight, maxB, C.W);
      lead = placed.lead;
      maxB = placed.bottom;
    }

    // The ledger, under the card.
    const led = ledger(f, shown, C, maxB);
    if (labels || led.html) looprail.markup.add(lay, 'beforeend', labels + led.html);
    maxB = led.bottom;

    const Y = 10 - minT;
    const H = Y + maxB + 8;
    lay.style.top = marks.f1(Y) + 'px';
    map.style.height = marks.f1(H) + 'px';
    const svg = map.querySelector('svg.trk')!;
    svg.setAttribute('height', marks.f1(H));
    looprail.markup.put(svg, looprail.kit.defs('lmap') + '<g transform="translate(0 ' + marks.f1(Y) + ')">' + zones + led.svg + p + top + lead + '</g>');
    map.style.zoom = String(zoom);
  }

  // Ledger is what ledger draws: the markup of its rows, which sit in the
  // map's layer of stops, the guides and lines it draws in the SVG of the
  // tracks, and where it ends.
  export interface Ledger {
    html: string;
    svg: string;
    bottom: number;
  }

  // S1-S7, F1-F4: ledger is the ledger under the line of f, from top
  // down, with the layers shown: a tick over each stage of steps, with
  // their numbers when Facts is on; with State on the heading "State ·
  // [state.*]" and one row per key, a button that marks the key's steps,
  // holding a mark under each stop that touches the key and the line
  // that joins them; with Lifetimes on the heading "Lives for" and one
  // row per thing that lives across stops, a bar in its colour; then the
  // dotted guide down from each stage of steps. Nothing with neither
  // layer on, or nothing for them to show.
  export function ledger(f: FileDef, shown: Shown, C: Columns, top: number): Ledger {
    const L = layout.of(f);
    const keys = shown.state ? f.state || [] : [];
    const lives = shown.life ? layout.lives(f) : [];
    if (!keys.length && !lives.length) return { html: '', svg: '', bottom: top };
    const X = (id: string): number => C.x[L.nodes.get(id)!.stage];
    const on = (id: string): boolean => L.nodes.has(id);
    const LT = top + 22;
    let y = LT;
    let h = '';
    let svg = '';
    const stages = L.cols.map((col) => col.filter((n) => n.real && data.step(f, n.id)).map((n) => data.step(f, n.id)!));
    stages.forEach((list, g) => {
      if (list.length) h += '<span class="rn" data-g="' + g + '" style="left:' + marks.f1(C.x[g]) + 'px;top:' + marks.f1(LT) + 'px">' + (shown.facts ? list.map((s) => s.number).join('·') : '·') + '</span>';
    });
    if (keys.length) {
      h += '<span class="cap lc" style="top:' + marks.f1(y) + 'px">State · <code>[state.*]</code></span>';
      y += 24;
      for (const k of keys) {
        const m: looprail.linemap.marks.Mark[] = [];
        const name = 'state.' + k.name;
        for (const n of k.set_by.filter(on)) m.push({ how: 'set', x: X(n), title: n + ' sets ' + name });
        for (const n of k.appended_by.filter(on)) m.push({ how: 'append', x: X(n), title: n + ' appends to ' + name });
        for (const n of k.read_by.filter(on)) m.push({ how: 'read', x: X(n), title: 'a template of ' + n + ' reads ' + name });
        for (const n of k.file_read_by.filter((x) => on(x) && !k.read_by.includes(x))) m.push({ how: 'file', x: X(n), title: n + ' reads the whole state file' });
        if (k.outputs.length) m.push({ how: 'output', x: X('outputs'), title: 'becomes ' + k.outputs.map((o) => 'outputs.' + o).join(', ') });
        // Marks under the same stage sit side by side, 20 px apart.
        const at = new Map<number, number>();
        for (const x of m) at.set(x.x, (at.get(x.x) || 0) + 1);
        const seen = new Map<number, number>();
        for (const x of m) {
          const n = at.get(x.x)!;
          const i = seen.get(x.x) || 0;
          seen.set(x.x, i + 1);
          x.x += (i - (n - 1) / 2) * 20;
        }
        const xs = m.map((x) => x.x);
        if (xs.length > 1) svg += '<path class="sln" data-state="' + esc(k.name) + '" d="M' + marks.f1(Math.min(...xs)) + ' ' + marks.f1(y) + 'H' + marks.f1(Math.max(...xs)) + '"/>';
        const said = m.length ? m.map((x) => x.title).join('; ') : 'no step touches it';
        h +=
          '<button class="srow" type="button" data-state="' +
          esc(k.name) +
          '" aria-pressed="false" style="top:' +
          marks.f1(y - 11) +
          'px;width:' +
          marks.f1(C.W) +
          'px" title="Mark the steps that set, append or read ' +
          esc(name) +
          '" aria-label="' +
          esc(name + ': ' + said) +
          '"><span class="skn lmap-lname">' +
          esc(name) +
          '</span>' +
          m.map(marks.stateMark).join('') +
          '</button>';
        y += 22;
      }
      y += 4;
    }
    if (lives.length) {
      h += '<span class="cap lc" style="top:' + marks.f1(y) + 'px">Lives for</span>';
      y += 16;
      const first = C.x[1] - 18;
      const last = C.x[Math.max(1, L.stages)] + 42;
      lives.forEach((l, i) => {
        const look = (left: number, w: number, cls = ''): string =>
          '<div class="lf' + cls + '" data-life="' + i + '" style="top:' + marks.f1(y) + 'px;left:' + marks.f1(left) + 'px;width:' + marks.f1(w) + 'px;--c:var(' + l.colour + ', var(--edge))" title="' + esc(l.name + ': ' + (l.text || l.source)) + '">';
        h += '<span class="ll lmap-lname" data-life="' + i + '" style="top:' + marks.f1(y) + 'px">' + esc(l.name) + '</span>';
        const steps = l.steps.filter(on);
        if (l.whole) h += look(first, last - first) + '<code>' + esc(l.source) + '</code> · ' + esc(l.text) + '</div>';
        else if (l.spots) {
          for (const n of steps) h += look(X(n) - 34, 68) + '<code>' + esc(l.source.replace(/^lifetime = /, '')) + '</code></div>';
          if (steps.length) h += '<span class="lfn" data-life="' + i + '" style="top:' + marks.f1(y) + 'px;left:' + marks.f1(Math.max(...steps.map(X)) + 42) + 'px">' + esc(l.text) + '</span>';
        } else if (steps.length) {
          const a = Math.min(...steps.map(X)) - 34;
          const b = Math.max(...steps.map(X)) + 34;
          const words = [[l.step, 'made'], ...l.readers.filter((r) => on(r.step)).map((r) => [r.step, r.in.join(', ') || 'reads'])];
          h += look(a, b - a, ' chain') + words.map(([n, w]) => '<span class="lw" style="left:' + marks.f1(X(n) - a) + 'px">' + esc(w) + '</span>').join('') + '</div>';
        }
        y += 26;
      });
    }
    const LB = y + 2;
    stages.forEach((list, g) => {
      if (list.length) svg += '<path class="gd" data-g="' + g + '" d="M' + marks.f1(C.x[g]) + ' ' + marks.f1(LT + 9) + 'V' + marks.f1(LB - 4) + '"/>';
    });
    return { html: h, svg, bottom: LB };
  }
}
