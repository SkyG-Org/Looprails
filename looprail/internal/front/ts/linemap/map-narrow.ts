// The narrow map: the line top to bottom, one row per stop, the whole row
// a button, with a looprail step's nested chip under its row, full width,
// after its spotlight card when it has one. The line runs down a gutter on
// the left, 92 px wide and 30 px wider per lane beyond two, up to 136 px;
// the words sit to the right and wrap. The tracks are drawn last, through
// the discs where the rows put them, in one SVG, which is aria-hidden.
// With Conditions on, the rows of a stage that runs steps at once sit in a
// zone with its captions; with Lifetimes on, the right edge reserves 14 px
// and 9 px per rail, and the key to the rails sits under the map.
namespace looprail.linemap.narrow {
  type FileDef = looprail.linemap.data.FileDef;
  type Here = looprail.linemap.address.Here;
  const layout = looprail.linemap.layout;
  const marks = looprail.linemap.marks;
  const data = looprail.linemap.data;
  const esc = looprail.escape.esc;
  type Shown = looprail.linemap.marks.Shown;
  type Life = looprail.linemap.layout.Life;

  // most is the most rails the right edge draws; the key lists them all.
  export const most = 5;

  const disc = 42;
  const half = disc / 2;
  // fd is the space between the thin tracks of a fan, and reach how far
  // above and below its stop they part and meet.
  const fd = 9;
  const reach = 52;

  export interface Point {
    x: number;
    y: number;
  }

  // Gutter is the gutter the line of f runs down: its width w, and lane,
  // how far apart its lanes are.
  export interface Gutter {
    w: number;
    lane: number;
  }

  // gutter is the gutter of f: 92 px, 30 px wider per lane beyond two, up
  // to 136 px, its lanes at most 44 px apart.
  export function gutter(f: FileDef): Gutter {
    const maxK = Math.max(...layout.of(f).cols.map((c) => c.length));
    const w = Math.min(136, 92 + Math.max(0, maxK - 2) * 30);
    return { w, lane: maxK > 1 ? Math.min(44, (w - disc - 8) / (maxK - 1)) : 0 };
  }

  // Ruler is where the pieces of f sit across its gutter: the fan count
  // of a stop, the x of its lane, and the width of its fan's capsule.
  interface Ruler {
    fanN: (id: string) => number;
    tx: (id: string) => number;
    fanW: (id: string) => number;
  }

  function ruler(f: FileDef, G: Gutter): Ruler {
    const L = layout.of(f);
    const fanN = (id: string): number => layout.fanCount(f, data.step(f, id));
    const tx = (id: string): number => G.w / 2 + L.nodes.get(id)!.pos * G.lane;
    const fanW = (id: string): number => Math.max(disc, Math.min((fanN(id) - 1) * fd + 30, 2 * Math.min(tx(id), G.w - tx(id)) - 10));
    return { fanN, tx, fanW };
  }

  // L1, L9-L11, L13, P1, C1, C2: rows are the rows of f, the looprail at
  // the end of at, one per stop, its disc at its lane of the gutter, a
  // fan's as a capsule; the stop picked is pressed, with its spotlight
  // card under it; a looprail step's nested chip after that; and with
  // Conditions on, the rows of each stage that runs steps at once in a
  // zone with its captions. The card's links are those of here.
  export function rows(here: Here, f: FileDef, at: string[], picked: string | null, shown: Shown): string {
    const L = layout.of(f);
    const groups = new Map((shown.cond ? layout.groups(f) : []).map((g) => [g.stage, g]));
    const { fanN, tx, fanW } = ruler(f, gutter(f));
    let h = '';
    L.cols.forEach((col, g) => {
      let list = '';
      for (const n of col) {
        if (!n.real) continue;
        const fan = fanN(n.id);
        const fw = fan ? fanW(n.id) : 0;
        const look = {
          narrow: true,
          fan,
          disc: 'margin-left:' + marks.f1(tx(n.id) - (fan ? fw / 2 : half)) + 'px' + (fan ? ';width:' + marks.f1(fw) + 'px' : ''),
          picked: picked === marks.key(at, n.id),
          shown,
        };
        const spot = look.picked ? looprail.linemap.spotlight.card(here, f, at, n.id, false) : '';
        const s = data.step(f, n.id);
        const nest = marks.nests(s) ? '<div class="vnest">' + marks.nestChip(here.d, at, s!) + '</div>' : '';
        list += '<div class="vw' + (fan ? ' fanrow' : '') + (spot ? ' spotted' : '') + '">' + marks.stop(f, at, n.id, look) + spot + nest + '</div>';
      }
      // C1, C2: a stage that runs steps at once, in its zone.
      const grp = groups.get(g);
      if (!grp) h += list;
      else h += '<div class="vzone" data-g="' + g + '" title="' + esc(grp.title) + '"><p class="cap">' + esc(grp.top) + '</p>' + list + (grp.bottom ? '<p class="cap">' + esc(grp.bottom) + '</p>' : '') + '</div>';
    });
    return h;
  }

  // Lines are the SVG of the line's tracks: the tracks, the thin tracks
  // of the fans, the skip tracks and the ways back, and over them the dots
  // and the gate bars.
  export interface Lines {
    tracks: string;
    top: string;
  }

  // L4-L8, L10, L12, C4: lines are the tracks of f through c, where each
  // disc of the map and each lane a track passes through sits, with the
  // layers shown: one per edge of the layout, with its bends, one fork dot
  // where several tracks part and one join dot where several meet, the
  // thin tracks of each fan with the dots where they part and meet, a
  // gate's bar under its disc, the skip tracks with Conditions on, and
  // the ways back.
  export function lines(f: FileDef, c: Map<string, Point>, shown: Shown): Lines {
    const L = layout.of(f);
    const groups = new Map((shown.cond ? layout.groups(f) : []).map((g) => [g.stage, g]));
    const G = gutter(f);
    const GW = G.w;
    const { fanN, tx, fanW } = ruler(f, G);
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

    // C4: the skip track of a stage that shares one when, from the fork
    // dot to the join dot: straight down when no stop of the stage sits in
    // its way, else down the gutter's right edge.
    for (const grp of groups.values()) {
      if (!grp.skip) continue;
      const A = c.get(grp.skip[0]);
      const B = c.get(grp.skip[1]);
      if (!A || !B) continue;
      const ay = A.y + (rOut.get(grp.skip[0]) ?? half);
      const by = B.y - (rIn.get(grp.skip[1]) ?? half);
      const free = Math.abs(A.x - B.x) < 0.5 && !L.cols[grp.stage].some((n) => n.real && Math.abs(tx(n.id) - A.x) < half + 4);
      const edge = GW - 3;
      p += marks.skipTrack(grp.stage, free ? [[A.x, ay], [B.x, by]] : [[A.x, ay], [edge, ay + 14], [edge, by - 14], [B.x, by]], null);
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
    return { tracks: p, top };
  }

  // draw draws f, the looprail at the end of at, into map, with the
  // layers shown, and the spotlight card of the stop picked, if any, in the
  // line right under its row, its links those of here.
  export function draw(map: HTMLElement, here: Here, f: FileDef, at: string[], picked: string | null, shown: Shown): void {
    const L = layout.of(f);
    const lives = shown.life ? layout.lives(f) : [];
    const shownRails = lives.slice(0, most);
    const PR = shownRails.length ? 14 + shownRails.length * 9 : 0;
    const { w: GW, lane: lg } = gutter(f);
    const MX = GW / 2;
    const html = rows(here, f, at, picked, shown);
    map.className = 'lmap-map vmap';
    map.style.zoom = '';
    map.style.removeProperty('--zoom');
    map.style.width = '';
    map.style.height = '';
    map.style.setProperty('--gw', GW + 'px');
    map.style.setProperty('--pr', PR + 'px');
    looprail.markup.put(map, '<svg class="trk" aria-hidden="true" focusable="false"></svg>' + (shownRails.length ? '<p class="cap rcap">Lives for</p>' : '') + html + lifeKey(lives));

    // Where the rows put each disc, and each lane a track passes through:
    // at the middle of its stage's rows.
    const box = map.getBoundingClientRect();
    const c = new Map<string, Point>();
    for (const el of map.querySelectorAll<HTMLElement>(':scope > .vw > .st, :scope > .vzone > .vw > .st')) {
      const r = el.querySelector('.si')!.getBoundingClientRect();
      c.set(el.dataset.step!, { x: r.left - box.left + r.width / 2, y: r.top - box.top + r.height / 2 });
    }
    for (const col of L.cols) {
      const ys = col.filter((n) => n.real && c.has(n.id)).map((n) => c.get(n.id)!.y);
      const y = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0;
      for (const n of col) if (!n.real) c.set(n.id, { x: MX + n.pos * lg, y });
    }

    const drawn = lines(f, c, shown);
    const p = drawn.tracks + rails(shownRails, c, map.offsetWidth - PR);
    const svg = map.querySelector('svg.trk')!;
    svg.setAttribute('width', String(map.offsetWidth));
    svg.setAttribute('height', String(map.offsetHeight));
    looprail.markup.put(svg, looprail.kit.defs('lmap') + p + drawn.top);
  }

  // F1-F4: rails are the rails of lives down the right edge of the map,
  // from x on, 9 px apart, each in its colour and numbered over its top:
  // the length of the line for what lives along all of it, a short piece
  // beside each step for what lives at each step on its own, and from the
  // step that makes it to the last that reads it for an output; c is
  // where each disc of the map sits.
  export function rails(lives: Life[], c: Map<string, Point>, x: number): string {
    let p = '';
    const ys = [...c.entries()].filter(([id]) => !id.startsWith('~')).map(([, q]) => q.y);
    lives.forEach((l, i) => {
      const rx = x + 12 + i * 9;
      const at = l.steps.map((n) => c.get(n)).filter((q): q is Point => !!q);
      let segs: [number, number][];
      if (l.whole) segs = ys.length ? [[Math.min(...ys), Math.max(...ys)]] : [];
      else if (l.spots) segs = at.map((q) => [q.y - 20, q.y + 20]);
      else segs = at.length ? [[Math.min(...at.map((q) => q.y)), Math.max(...at.map((q) => q.y))]] : [];
      if (!segs.length) return;
      for (const [a, b] of segs) p += '<path class="rail" data-life="' + i + '" style="stroke:var(' + l.colour + ', var(--edge))" d="M' + marks.f1(rx) + ' ' + marks.f1(a) + 'V' + marks.f1(b) + '"/>';
      p += '<text class="rno" data-life="' + i + '" x="' + marks.f1(rx) + '" y="' + marks.f1(segs[0][0] - 9) + '">' + (i + 1) + '</text>';
    });
    return p;
  }

  // F5: lifeKey is the key to the rails under the map, "Lives for" and
  // one numbered line per thing that lives across stops, past the rails
  // drawn too: its name, where the file says it, and how long it lives,
  // at which steps; nothing for none.
  export function lifeKey(lives: Life[]): string {
    if (!lives.length) return '';
    const items = lives.map((l, i) => {
      const at = l.whole ? '' : l.what === 'output' ? [l.step + ' (made)', ...l.readers.map((r) => r.step + (r.in.length ? ' (' + r.in.join(', ') + ')' : ''))].join(', ') : l.steps.join(', ');
      const text = [l.text, at].filter(Boolean).join(': ');
      return '<li data-life="' + i + '" style="--c:var(' + l.colour + ', var(--edge))"><b>' + esc(l.name) + '</b> <code>' + esc(l.source) + '</code>' + (text ? '<span>' + esc(text) + '</span>' : '') + '</li>';
    });
    return '<div class="lkey"><p class="cap">Lives for</p><ol>' + items.join('') + '</ol></div>';
  }
}
