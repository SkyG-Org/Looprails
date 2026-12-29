// design.js holds the steps of each looprail the page shows, in the shape
// the Line view draws them: of(id) answers the looprail of the view id,
// { id, name, summary, steps, byId }. A step is { id, name, kind, parent,
// needs, note, forEach, layer, at, desc, path, onFail: { to, loops }, runs,
// view, brief: { path, text }, reads, writes, when, run, inputs }, its ids
// those of the page's cards, and what a looprail does not say left out.
//
// The live page puts the looprail it drew from the run's design event with
// put(id, looprail); of answers null for a view nothing put.
namespace looprail.design {
  const given = new Map<string, LooprailDesignLooprail>();

  export function of(id: string): LooprailDesignLooprail | null {
    return given.get(id) ?? null;
  }

  export function put(id: string, looprail: LooprailDesignLooprail): void {
    looprail.byId = new Map(looprail.steps.map((s) => [s.id, s]));
    given.set(id, looprail);
  }
}
