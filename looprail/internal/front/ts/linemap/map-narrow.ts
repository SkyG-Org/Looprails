// The narrow map: the line top to bottom, one row per stop, the whole row
// a button, with a looprail step's nested chip under its row, full width,
// after its spotlight card when it has one. The line runs down a gutter on the left, 92 px wide and 30 px
// wider per lane beyond two, up to 136 px; the words sit to the right and
// wrap. The tracks are drawn last, through the discs where the rows put
// them, in one SVG, which is aria-hidden.
namespace looprail.linemap.narrow {
  type FileDef = looprail.linemap.data.FileDef;
  const layout = looprail.linemap.layout;
  const marks = looprail.linemap.marks;
  const data = looprail.linemap.data;

  const disc = 42;
  const half = disc / 2;
  // fd is the space between the thin tracks of a fan, and reach how far
  // above and below its stop they part and meet.
  const fd = 9;
  const reach = 52;

  interface Point {
    x: number;
    y: number;
  }

  // draw draws f, the looprail at the end of at, into map, with the
  // spotlight card of the stop picked, if any, in the line right under its
  // row.
  export function draw(map: HTMLElement, f: FileDef, at: string[], picked: string | null): void {
    const L = layout.of(f);
    const maxK = Math.max(...L.cols.map((c) => c.length));
    const GW = Math.min(136, 92 + Math.max(0, maxK - 2) * 30);
    const lg = maxK > 1 ? Math.min(44, (GW - disc - 8) / (maxK - 1)) : 0;
    const MX = GW / 2;
    const fanN = (id: string): number => layout.fanCount(f, data.step(f, id));
    const tx = (id: string): number => MX + L.nodes.get(id)!.pos * lg;
    const fanW = (id: string): number => Math.max(disc, Math.min((fanN(id) - 1) * fd + 30, 2 * Math.min(tx(id), GW - tx(id)) - 10));
    let h = '';
    for (const col of L.cols) {
      for (const n of col) {
        if (!n.real) continue;
        const fan = fanN(n.id);
        const fw = fan ? fanW(n.id) : 0;
        const look = {
          narrow: true,
          fan,
          disc: 'margin-left:' + marks.f1(tx(n.id) - (fan ? fw / 2 : half)) + 'px' + (fan ? ';width:' + marks.f1(fw) + 'px' : ''),
          picked: picked === marks.key(at, n.id),
        };
        const spot = look.picked ? looprail.linemap.spotlight.card(f, at, n.id, false) : '';
        const s = data.step(f, n.id);
        const nest = marks.nests(s) ? '<div class="vnest">' + marks.nestChip(at, s!) + '</div>' : '';
        h += '<div class="vw' + (fan ? ' fanrow' : '') + (spot ? ' spotted' : '') + '">' + marks.stop(f, at, n.id, look) + spot + nest + '</div>';
      }
    }
    map.className = 'lm-map vmap';
    map.style.zoom = '';
    map.style.removeProperty('--zoom');
    map.style.width = '';
    map.style.height = '';
    map.style.setProperty('--gw', GW + 'px');
    looprail.markup.put(map, '<svg class="trk" aria-hidden="true" focusable="false"></svg>' + h);

    // Where the rows put each disc, and each lane a track passes through:
    // at the middle of its stage's rows.
    const box = map.getBoundingClientRect();
    const c = new Map<string, Point>();
    for (const el of map.querySelectorAll<HTMLElement>(':scope > .vw > .st')) {
      const r = el.querySelector('.si')!.getBoundingClientRect();
      c.set(el.dataset.step!, { x: r.left - box.left + r.width / 2, y: r.top - box.top + r.height / 2 });
    }
    for (const col of L.cols) {
      const ys = col.filter((n) => n.real && c.has(n.id)).map((n) => c.get(n.id)!.y);
      const y = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0;
      for (const n of col) if (!n.real) c.set(n.id, { x: MX + n.pos * lg, y });
    }

    let p = '';
    let top = '';
    const dots = new Set<string>();
    const fh = (id: string): number => (L.nodes.get(id)!.real && fanN(id) ? reach : 0);
    const rOut = new Map<string, number>();
    const rIn = new Map<string, number>();
    for (const e of L.edges) {
      const r = Math.max(14, Math.min(34, (c.get(e.b)!.y - fh(e.b) - c.get(e.a)!.y - fh(e.a)) / 2 - 6));
      rOut.set(e.a, Math.min(rOut.get(e.a) ?? 99, r));
      rIn.set(e.b, Math.min(rIn.get(e.b) ?? 99, r));
    }
    for (const e of L.edges) {
      const A = c.get(e.a)!;
      const B = c.get(e.b)!;
      const an = L.nodes.get(e.a)!;
      const bn = L.nodes.get(e.b)!;
      const ao = A.y + fh(e.a);
      const bi = B.y - fh(e.b);
      const dc = Math.abs(B.x - A.x);
      const forks = an.outs > 1 || !(bn.ins > 1);
      const r = forks ? rOut.get(e.a)! : rIn.get(e.b)!;
      let pts: [number, number][];
      if (dc < 0.5) pts = [[A.x, ao], [B.x, bi]];
      else if (forks) {
        const run = Math.max(6, Math.min(dc, bi - ao - r - (bn.real ? half + 2 : 0)));
        pts = [[A.x, ao], [A.x, ao + r], [B.x, ao + r + run], [B.x, bi]];
      } else {
        const run = Math.max(6, Math.min(dc, bi - ao - r - (an.real ? half + 2 : 0)));
        pts = [[A.x, ao], [A.x, bi - r - run], [B.x, bi - r], [B.x, bi]];
      }
      // One dot where several tracks part or meet, not one per track.
      if (an.outs > 1 && !dots.has('f' + e.a)) {
        dots.add('f' + e.a);
        top += marks.forkDot(e.a, A.x, ao + rOut.get(e.a)!);
      }
      if (bn.ins > 1 && !dots.has('j' + e.b)) {
        dots.add('j' + e.b);
        top += marks.joinDot(e.b, B.x, bi - rIn.get(e.b)!);
      }
      p += marks.track(e.of[0], e.of[1], marks.roundedPath(pts, 12));
    }
    for (const id of L.order) {
      const A = c.get(id);
      if (!A) continue;
      const n = fanN(id);
      const s = data.step(f, id);
      if (n) {
        const gap = (fanW(id) - 30) / (n - 1);
        const slots: [number, number][][] = [];
        for (let i = 0; i < n; i++) {
          const dx = (i - (n - 1) / 2) * gap;
          const a = Math.abs(dx);
          slots.push([[A.x, A.y - reach], [A.x + dx, A.y - reach + 4 + a], [A.x + dx, A.y + reach - 4 - a], [A.x, A.y + reach]]);
        }
        p += marks.fan(id, slots);
        top += marks.fanDots(id, [A.x, A.y - reach], [A.x, A.y + reach]);
      }
      if (s?.gate) top += marks.gateBar(id, A.x - 11, A.y + half + 7, A.x + 11, A.y + half + 7);
    }

    // The ways back, down the left edge, each further one 6 px further
    // left, never left of 3 px.
    let lv = 0;
    for (const s of f.steps) {
      if (!s.on_fail) continue;
      const A = c.get(s.name);
      const B = c.get(s.on_fail.step);
      if (!A || !B) continue;
      const x = Math.max(3, Math.min(A.x, B.x) - half - 14 - 6 * lv++);
      p += marks.wayBack(s, [[A.x - half - 2, A.y], [x, A.y], [x, B.y], [B.x - half - 7, B.y]], 12);
    }
    const svg = map.querySelector('svg.trk')!;
    svg.setAttribute('width', String(map.offsetWidth));
    svg.setAttribute('height', String(map.offsetHeight));
    looprail.markup.put(svg, looprail.kit.defs('lm') + p + top);
  }
}
