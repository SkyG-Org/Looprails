// The line's layout, the same for any looprail: its stages along the line
// and its lanes across it, the tracks between the stops, where they fork
// and join, and how many tracks a for_each fans into. Nothing here names a
// step or a file: it all comes from the definition document.
//
// A step's stage is one more than the highest stage among its needs, and a
// step with none is in stage 1; inputs is stage 0 and outputs the stage
// after the last. on_fail does not count. The document holds no cycle in
// needs, since spec refuses one, but the layout still ends on one.
namespace looprail.linemap.layout {
  type FileDef = looprail.linemap.data.FileDef;
  type StepDef = looprail.linemap.data.StepDef;

  // Node is a stop, or a lane a track takes through a stage it passes.
  export interface Node {
    id: string;
    stage: number;
    // n orders the nodes of a stage that sit at the same mean lane: the
    // step's place in the file, 0 for inputs, after every step for outputs.
    n: number;
    // real is a stop; a pass-through lane is not.
    real: boolean;
    preds: string[];
    outs: number;
    ins: number;
    // pos is the node's lane, centred on the line: 0 on it, -1 one lane
    // above or left, and so on; k is the number of lanes of its stage.
    pos: number;
    k: number;
  }

  // Edge is one piece of a track, between two nodes of stages next to each
  // other; of is the two stops of the track it is part of.
  export interface Edge {
    a: string;
    b: string;
    of: [string, string];
  }

  export interface Layout {
    nodes: Map<string, Node>;
    // cols holds the nodes of each stage, from inputs to outputs, in lane
    // order.
    cols: Node[][];
    edges: Edge[];
    // order is the line's order: stage by stage, lane by lane, the stops
    // only.
    order: string[];
    // stages is the number of stages of steps, inputs and outputs left out.
    stages: number;
  }

  const inputs = 'inputs';
  const outputs = 'outputs';

  // needsOf is each step's needs that name a step of f.
  function needsOf(f: FileDef): Map<string, string[]> {
    const names = new Set(f.steps.map((s) => s.name));
    return new Map(f.steps.map((s) => [s.name, s.needs.filter((n) => names.has(n))]));
  }

  // stages is the stage of each step of f.
  export function stages(f: FileDef): Map<string, number> {
    const needs = needsOf(f);
    const out = new Map<string, number>();
    const at = (name: string, seen: Set<string>): number => {
      const known = out.get(name);
      if (known) return known;
      if (seen.has(name)) return 1;
      seen.add(name);
      const g = 1 + Math.max(0, ...(needs.get(name) || []).map((n) => at(n, seen)));
      out.set(name, g);
      return g;
    };
    for (const s of f.steps) at(s.name, new Set());
    return out;
  }

  // drawn is the needs of each step a drawing shows: a need that another
  // of its needs already implies is left out, so when c needs a and b and
  // b needs a, only b to c is drawn. The cards still list every need.
  export function drawn(f: FileDef): Map<string, string[]> {
    const needs = needsOf(f);
    const above = new Map<string, Set<string>>();
    const upstream = (name: string, seen: Set<string>): Set<string> => {
      const known = above.get(name);
      if (known) return known;
      const out = new Set<string>();
      if (seen.has(name)) return out;
      seen.add(name);
      for (const n of needs.get(name) || []) {
        out.add(n);
        for (const m of upstream(n, seen)) out.add(m);
      }
      above.set(name, out);
      return out;
    };
    const out = new Map<string, string[]>();
    for (const s of f.steps) {
      const own = needs.get(s.name) || [];
      out.set(
        s.name,
        own.filter((x) => !own.some((y) => y !== x && upstream(y, new Set()).has(x))),
      );
    }
    return out;
  }

  const cache = new WeakMap<FileDef, Layout>();

  // of is the layout of f. A step with no need is joined from inputs, and
  // every step that no step needs to outputs. A track over several stages
  // takes a lane of its own in each stage between, so it never runs
  // through a stop. Stage by stage from the inputs, each node takes the
  // mean lane of the nodes it comes from; the stage is sorted by that,
  // then by file order, and its lanes are centred on the line.
  export function of(f: FileDef): Layout {
    const known = cache.get(f);
    if (known) return known;
    const stage = stages(f);
    const S = Math.max(0, ...stage.values());
    const nodes = new Map<string, Node>();
    const cols: Node[][] = Array.from({ length: S + 2 }, () => []);
    const edges: Edge[] = [];
    const add = (id: string, g: number, n: number, real: boolean): Node => {
      const nd: Node = { id, stage: g, n, real, preds: [], outs: 0, ins: 0, pos: 0, k: 1 };
      nodes.set(id, nd);
      cols[g].push(nd);
      return nd;
    };
    add(inputs, 0, 0, true);
    for (const s of f.steps) add(s.name, stage.get(s.name) || 1, s.number, true);
    add(outputs, S + 1, Number.MAX_SAFE_INTEGER, true);
    const link = (a: string, b: string): void => {
      const from = nodes.get(a)!;
      const to = nodes.get(b)!;
      let prev = a;
      for (let g = from.stage + 1; g < to.stage; g++) {
        const id = '~' + a + '>' + b + '@' + g;
        add(id, g, from.n + 0.5, false);
        edges.push({ a: prev, b: id, of: [a, b] });
        prev = id;
      }
      edges.push({ a: prev, b, of: [a, b] });
    };
    const shown = drawn(f);
    const needed = new Set(f.steps.flatMap((s) => s.needs));
    for (const s of f.steps) {
      const ds = shown.get(s.name) || [];
      if (!ds.length) link(inputs, s.name);
      for (const x of ds) link(x, s.name);
    }
    for (const s of f.steps) if (!needed.has(s.name)) link(s.name, outputs);
    if (!f.steps.length) link(inputs, outputs);
    for (const e of edges) {
      nodes.get(e.b)!.preds.push(e.a);
      nodes.get(e.a)!.outs++;
      nodes.get(e.b)!.ins++;
    }
    const bary = new Map<Node, number>();
    for (const col of cols) {
      for (const nd of col) {
        const ps = nd.preds.map((p) => nodes.get(p)!.pos);
        bary.set(nd, ps.length ? ps.reduce((t, p) => t + p, 0) / ps.length : 0);
      }
      col.sort((x, y) => bary.get(x)! - bary.get(y)! || x.n - y.n);
      col.forEach((nd, i) => {
        nd.pos = i - (col.length - 1) / 2;
        nd.k = col.length;
      });
    }
    const order = cols.flatMap((col) => col.filter((nd) => nd.real).map((nd) => nd.id));
    const out: Layout = { nodes, cols, edges, order, stages: S };
    cache.set(f, out);
    return out;
  }

  // dependents are the steps of f that need the step name, in file order:
  // what it unlocks.
  export function dependents(f: FileDef, name: string): string[] {
    return f.steps.filter((s) => s.needs.includes(name)).map((s) => s.name);
  }

  // atOnce are the other steps of f in the stage of the step name, in file
  // order: the steps that start with it. A terminus has none.
  export function atOnce(f: FileDef, name: string): string[] {
    const stage = stages(f);
    const g = stage.get(name);
    if (!g) return [];
    return f.steps.filter((s) => s.name !== name && stage.get(s.name) === g).map((s) => s.name);
  }

  // edges is the pieces of every track of f.
  export function edges(f: FileDef): Edge[] {
    return of(f).edges;
  }

  // limit is the lowest max_parallel among the limits s counts against,
  // and null when none caps it.
  export function limit(f: FileDef, s: StepDef): number | null {
    const caps = (f.limits || []).filter((l) => s.limit_keys.includes(l.key) && l.max_parallel > 0).map((l) => l.max_parallel);
    return caps.length ? Math.min(...caps) : null;
  }

  // eachAtOnce is how many items of s's for_each the file says can run
  // at once: the smaller of its limit and the most items, and null when it
  // gives neither or s fans out into no tracks.
  export function eachAtOnce(f: FileDef, s: StepDef): number | null {
    if (!s.for_each || s.runs || s.kind === 'looprail') return null;
    const caps = [limit(f, s), s.for_each.max_items ?? null].filter((n): n is number => n !== null);
    return caps.length ? Math.min(...caps) : null;
  }

  // fanCount is how many thin tracks a for_each step fans into: what the
  // file allows at once, at most 8 and at least 2, or 3 when the file says
  // neither, which no caption may state. It is 0 for a step with no
  // for_each, and for a looprail step, which runs every item at once and
  // draws a stacked ring instead.
  export function fanCount(f: FileDef, s: StepDef | undefined): number {
    if (!s?.for_each || s.runs || s.kind === 'looprail') return 0;
    const n = eachAtOnce(f, s);
    return n === null ? 3 : Math.max(2, Math.min(8, n));
  }

  // Life is one output read at two or more later stages: the step that
  // makes it, and each step that reads it, with the keys it is read in.
  export interface Life {
    step: string;
    output: string;
    kind: string;
    readers: { step: string; in: string[] }[];
  }

  // lives are the values of f that travel: each output of a step that
  // steps of two or more later stages read, in file order of the steps
  // that make them, each with its readers in file order.
  export function lives(f: FileDef): Life[] {
    const stage = stages(f);
    const out: Life[] = [];
    for (const s of f.steps) {
      for (const o of s.outputs) {
        const readers = o.read_by.map((name) => {
          const r = f.steps.find((x) => x.name === name);
          const keys = (r?.reads || []).filter((x) => x.scope === 'steps' && x.step === s.name && x.field === 'outputs' && (!x.name || x.name === o.name)).flatMap((x) => x.in);
          return { step: name, in: [...new Set(keys)] };
        });
        const later = new Set(readers.map((r) => stage.get(r.step)).filter((g) => g !== undefined && g > (stage.get(s.name) || 0)));
        if (later.size >= 2) out.push({ step: s.name, output: o.name, kind: s.kind, readers });
      }
    }
    return out;
  }
}
