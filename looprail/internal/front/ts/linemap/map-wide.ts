// The wide map: the line left to right, its stages in columns and its
// lanes in rows. The stops are buttons placed over one SVG of the tracks,
// which is aria-hidden.
namespace looprail.linemap.wide {
  type FileDef = looprail.linemap.data.FileDef;
  type Node = looprail.linemap.layout.Node;
  type StepDef = looprail.linemap.data.StepDef;
  const layout = looprail.linemap.layout;
  const marks = looprail.linemap.marks;
  const data = looprail.linemap.data;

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
  // step's nested chip (L13).
  export function columns(f: FileDef): Columns {
    const L = layout.of(f);
    const w = L.cols.map((col) => {
      let x = geo.pitch;
      if (col.length > 1) x = Math.max(x, geo.pitch + 10 + (col.length > 2 ? 16 : 0));
      if (col.some((n) => n.real && layout.fanCount(f, data.step(f, n.id)))) x = Math.max(x, 2 * geo.fan + 2 * geo.r);
      if (col.some((n) => n.real && marks.nests(data.step(f, n.id)))) x = Math.max(x, geo.nest);
      return x;
    });
    const x = [w[0] / 2];
    for (let g = 1; g < w.length; g++) x[g] = x[g - 1] + (w[g - 1] + w[g]) / 2;
    return { w, x, W: x[x.length - 1] + w[w.length - 1] / 2 };
  }

  // width is the wide map's natural width.
  export function width(f: FileDef): number {
    return columns(f).W;
  }

  // draw draws f, the looprail at the end of at, into map, scaled by zoom,
  // with the spotlight card of the stop picked, if any, under the line.
  export function draw(map: HTMLElement, f: FileDef, at: string[], zoom: number, picked: string | null): void {
    const G = geo;
    const L = layout.of(f);
    const C = columns(f);
    const half = G.disc / 2;
    const node = (id: string): Node => L.nodes.get(id)!;
    const X = (id: string): number => C.x[node(id).stage];
    const isUp = (id: string): boolean => node(id).k > 1 && node(id).pos === -(node(id).k - 1) / 2;
    const fanN = (id: string): number => layout.fanCount(f, data.step(f, id));
    const gap = L.cols.some((col) => col.length > 1 && col.some((n) => n.real && marks.nests(data.step(f, n.id)))) ? G.nestGap : G.gap;

    // The stops first, so their words can be measured.
    let h = '';
    for (const id of L.order) {
      const s = data.step(f, id);
      const up = isUp(id);
      const fan = fanN(id);
      const y = node(id).pos * gap;
      const fh = fan ? Math.max(G.disc, (fan - 1) * G.fd + 30) : 0;
      const edge = fan ? fh / 2 : half;
      const pos = up ? 'bottom:' + marks.f1(-(y + edge)) + 'px' : 'top:' + marks.f1(y - edge) + 'px';
      const look = { narrow: false, fan, disc: fan ? 'height:' + fh + 'px' : '', picked: picked === marks.key(at, id) };
      const nest = marks.nests(s);
      const wide = nest ? ' nestw' : fan ? ' fanw' : '';
      h += '<div class="sw' + (up ? ' up' : '') + wide + '" style="left:' + marks.f1(X(id)) + 'px;' + pos + '">' + marks.stop(f, at, id, look) + (nest ? marks.nestChip(at, s!) : '') + '</div>';
    }
    map.className = 'lm-map hmap';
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
    let p = '';
    let top = '';
    const P = (id: string) => {
      const n = node(id);
      const x = C.x[n.stage];
      const f2 = n.real && fanN(id) ? G.fan : 0;
      return { x, c: n.pos * gap, i: x - f2, o: x + f2, n };
    };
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
      const n = fanN(id);
      const s = data.step(f, id);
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

    // The ways back: over the line, or under it when both ends sit in
    // lanes below the middle; arrows that overlap stack 20 px apart, the
    // shortest span first.
    let minT = Math.min(...sT);
    let maxB = Math.max(...sB);
    const placed: { g1: number; g2: number; y: number; under: boolean }[] = [];
    const span = (s: StepDef): number => Math.abs(node(s.name).stage - node(s.on_fail!.step).stage);
    const backs = f.steps.filter((s) => s.on_fail && L.nodes.has(s.on_fail.step)).sort((a, b) => span(a) - span(b));
    for (const s of backs) {
      const A = P(s.name);
      const B = P(s.on_fail!.step);
      const g1 = Math.min(A.n.stage, B.n.stage);
      const g2 = Math.max(A.n.stage, B.n.stage);
      const under = A.n.pos > 0 && B.n.pos > 0;
      let y = under ? Math.max(...sB.slice(g1, g2 + 1)) + 14 : Math.min(...sT.slice(g1, g2 + 1)) - 16;
      for (const q of placed) if (q.under === under && q.g1 <= g2 && g1 <= q.g2) y = under ? Math.max(y, q.y + 20) : Math.min(y, q.y - 20);
      placed.push({ g1, g2, y, under });
      // An end leaves or enters from the side when a lane sits above it.
      const self = s.name === s.on_fail!.step;
      const side = (id: string): boolean => under || self || L.cols[node(id).stage].some((n) => n.pos < node(id).pos) || isUp(id);
      const ax = side(s.name) ? A.x + C.w[A.n.stage] / 2 - 4 : A.x;
      const bx = side(s.on_fail!.step) ? B.x - C.w[B.n.stage] / 2 + 4 : B.x;
      const from: [number, number][] = side(s.name) ? [[A.x + half + 11, A.c], [ax, A.c]] : [[A.x, A.c - half - 3]];
      const to: [number, number][] = side(s.on_fail!.step) ? [[bx, B.c], [B.x - half - 7, B.c]] : [[B.x, B.c - half - 7]];
      p += marks.wayBack(s, [...from, [ax, y], [bx, y], ...to], 14);
      if (under) maxB = Math.max(maxB, y + 12);
      else minT = Math.min(minT, y - 12);
    }

    // The spotlight card, under all of it.
    const spot = looprail.linemap.spotlight.idOf(f, at, picked);
    let lead = '';
    if (spot) {
      const sw = [...lay.querySelectorAll<HTMLElement>(':scope > .sw')].find((el) => el.querySelector<HTMLElement>('.st')!.dataset.step === spot)!;
      const placed = looprail.linemap.spotlight.place(lay, f, at, spot, X(spot), sw.offsetTop + sw.offsetHeight, maxB, C.W);
      lead = placed.lead;
      maxB = placed.bottom;
    }

    const Y = 10 - minT;
    const H = Y + maxB + 8;
    lay.style.top = marks.f1(Y) + 'px';
    map.style.height = marks.f1(H) + 'px';
    const svg = map.querySelector('svg.trk')!;
    svg.setAttribute('height', marks.f1(H));
    looprail.markup.put(svg, looprail.kit.defs('lm') + '<g transform="translate(0 ' + marks.f1(Y) + ')">' + p + top + lead + '</g>');
    map.style.zoom = String(zoom);
  }
}
