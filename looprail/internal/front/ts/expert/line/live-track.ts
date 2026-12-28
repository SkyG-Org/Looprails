// live-track draws the small track of an item's own run on a row of a
// for_each looprail step on the Line view: the steps of the looprail left
// to right, each the small shape of its kind ringed in its state, the way
// travelled, an arc back from each gate that sent the item's run back with
// how often, a nested for_each step's count of items passed, and a mark on
// a step a loop back happened inside. Each stop is a button that opens the
// modal of the step in the item's run (live-io), and carries the
// step's node key and loop (data-node, data-loop) for live-nodes.
// looprail.track.track(kids, prefix, rec) is the track, as an element.
namespace looprail.track {
  const SLOT = 64;
  const TOP = 20;
  const MINI = 24;

  // A Where is where an item's run stands, as at gives it: a state and
  // its words.
  export interface Where {
    st: string;
    text: string;
  }

  interface Stop {
    c: LooprailDesignStep;
    name: string;
    cr: looprail.items.Run | null;
    st: string;
    x: number;
  }

  export function track(kids: LooprailDesignStep[], prefix: string, rec: looprail.items.Run): HTMLElement {
    const M = looprail.items;
    const L = looprail.live;
    const Kit = looprail.kit;
    const { el, svg } = looprail.dom;
    const w = kids.length * SLOT;
    const cy = TOP + MINI / 2;
    const at: Record<string, number> = {};
    const stops: Stop[] = kids.map((c, i) => {
      const name = prefix + c.name;
      const cr = M.pick(L.step(name), rec);
      at[c.id] = i;
      return { c, name, cr, st: M.state(cr, name), x: i * SLOT + SLOT / 2 };
    });
    const ways: SVGElement[] = [];
    stops.forEach((s, i) => {
      if (!i) return;
      const p = stops[i - 1];
      const gone = M.settled(p.st) && s.st !== 'pending';
      ways.push(svg('path', { class: 'rl-tseg' + (gone ? ' is-gone' : ''), d: 'M' + (p.x + MINI / 2 + 2) + ' ' + cy + 'H' + (s.x - MINI / 2 - 2) }));
    });
    stops.forEach((s) => {
      if (!s.c.onFail || !(s.c.onFail.to in at) || !s.cr) return;
      const b = M.backs(s.cr.v, rec);
      if (!b.n) return;
      const t = stops[at[s.c.onFail.to]];
      const x0 = s.x - 3;
      const x1 = t.x + 3;
      const mid = (x0 + x1) / 2;
      ways.push(
        svg('path', { class: 'rl-tarc', 'marker-end': 'url(#rl-t-arrow-fail)', d: 'M' + x0 + ' ' + (TOP - 1) + 'C' + x0 + ' 3 ' + x1 + ' 3 ' + x1 + ' ' + (TOP - 2) }),
        svg('text', { class: 'rl-tarc-n', x: mid, y: '9', 'text-anchor': 'middle' }, '\u00d7' + b.n + (b.more ? '+' : '')),
      );
    });
    const out = el('span', { class: 'rl-track', attrs: { style: 'width:' + w + 'px' } }, svg('svg', { class: 'rl-tsvg', width: w, height: TOP + MINI + 2, 'aria-hidden': 'true' }, ways));
    stops.forEach((s) => {
      let count: HTMLElement | null = null;
      let inside: HTMLElement | null = null;
      let said = s.c.name + ', ' + L.says(s.st, s.cr ? L.until(s.cr.v) : '');
      if (s.c.forEach && s.cr) {
        const cr = s.cr;
        const rail = s.c.kind === 'looprail';
        const n = M.indices(cr, rail);
        const p = n.filter((i) => M.item(cr, i, rail).status === 'passed').length;
        if (n.length) {
          count = el('span', { class: 'rl-ms-c' }, p + (cr.labels ? '/' + cr.labels.length : ''));
          said += ', ' + p + ' passed' + (cr.labels ? ' of ' + cr.labels.length : '');
        }
      }
      if (s.c.kind === 'looprail' && s.cr) {
        const l = M.loops(s.name + (s.c.forEach ? '[' : '/'), rec);
        if (l.length) {
          inside = el('span', { class: 'rl-ms-loop', attrs: { 'aria-hidden': 'true' } }, '\u21ba');
          said += ', looped back inside';
        }
      }
      const key = 'm|' + s.name + (rec.cur ? '' : '@' + rec.sel);
      const loop = M.loop(s.cr);
      looprail.io.offer(key, () => looprail.io.step(s.c, s.name, s.cr));
      out.append(
        el(
          'button',
          {
            type: 'button',
            class: ['rl-ms', 'st-' + s.st, (s.st === 'running' || s.st === 'asking') && 'is-active'],
            attrs: { style: 'left:' + (s.x - SLOT / 2) + 'px;width:' + SLOT + 'px', 'aria-haspopup': 'dialog', 'aria-label': said },
            dataset: { io: key, node: s.name, loop },
            title: said,
          },
          el('span', { class: 'rl-ms-at' }, Kit.miniEl(s.c.kind, MINI), count, inside),
          el('span', { class: 'rl-ms-n' }, s.c.name),
        ),
      );
    });
    return out;
  }

  // at says where an item's run stands: the step that asks, runs, waits or
  // failed, by name, else done or waiting.
  export function at(kids: LooprailDesignStep[], prefix: string, rec: looprail.items.Run, item: looprail.items.Item): Where {
    const M = looprail.items;
    const L = looprail.live;
    const sts = kids.map((c) => ({ c, st: M.state(M.pick(L.step(prefix + c.name), rec), prefix + c.name) }));
    const pick = (st: string) => sts.filter((s) => s.st === st)[0];
    const x = pick('asking') || pick('running') || pick('waiting') || pick('failed');
    const lead: Record<string, string> = { asking: 'needs input at ', running: 'running ', waiting: 'waiting for its condition at ', failed: 'failed at ' };
    if (x) return { st: x.st, text: lead[x.st] + x.c.name };
    return {
      st: item.status,
      text: item.status === 'passed' ? 'done' : item.status === 'skipped' ? 'skipped' : item.notRun ? 'did not run' : item.status === 'pending' ? 'waiting' : '',
    };
  }
}
