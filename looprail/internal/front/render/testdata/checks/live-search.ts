// live-search.ts is the fake of the content route's search that
// live-prelude.ts answers a live page's GET content?of=search with, and
// that web's TestTheLivePreludeSearchesAsTheServerDoes holds to the server's
// answers. It needs no window, so Node runs it as it is.

// SearchRecord is one record of a run as the search answers it: the
// fields the search filters on, then the rest of a record, which it hands
// on as it is.
interface SearchRecord {
  id: string;
  text: string;
  source?: string;
  kind?: string;
  step?: string;
  loop_path?: string;
  item?: number | null;
  loop?: number;
  v?: number;
  seq?: number;
  at?: string;
  session?: number;
  block?: string;
  data?: unknown;
}

// SearchAnswer is the status and the body the search answers a query with.
interface SearchAnswer {
  status: number;
  body: {
    error?: string;
    records?: SearchRecord[];
    before?: string;
    after?: string;
    count?: number;
    capped?: boolean;
  };
}

// fakeSearch answers params from records, the run's records oldest first,
// as the search contract says. It stops counting at cap, as the server
// does at 10000. It lies on globalThis, as prelude.d.ts declares it, for
// live-prelude.ts and web's driver.
globalThis.fakeSearch = (records: readonly SearchRecord[], cap: number, params: URLSearchParams): SearchAnswer => {
  const bad = (error: string): SearchAnswer => ({ status: 400, body: { error } });
  const get = (k: string): string => params.get(k) ?? '';
  const list = (v: string): ((x: string | undefined) => boolean) => {
    const not = v.startsWith('!');
    const set = v.replace(/^!/, '').split(',');
    return (x) => set.includes(x ?? '') !== not;
  };
  const num = (k: string): boolean => !params.has(k) || /^\d+$/.test(get(k));
  if (!num('item') || !num('loop') || !num('count')) return bad('item, loop and count are numbers');
  const limit = params.has('limit') ? Number(get('limit')) : 100;
  if (!(limit >= 1 && limit <= 1000)) return bad('limit is a number from 1 to 1000');
  const ways = ['before', 'after', 'around'].filter((k) => params.has(k));
  if (ways.length > 1) return bad('at most one of before, after and around');
  const at = ways.length ? records.findIndex((r) => r.id === get(ways[0])) : -1;
  if (ways.length && at < 0) return bad(`${ways[0]} is no record id`);
  const q = get('q').toLowerCase();
  const step = get('step');
  const src = params.has('source') ? list(get('source')) : () => true;
  const kind = params.has('kind') ? list(get('kind')) : () => true;
  // within says a record's step, or its loop path, is step or lies within
  // it, as the server's filter does: a step with its loops, as
  // checks@2[1]/probe, picks by the loop path.
  const within = (name: string | undefined): boolean =>
    !!name && (name === step || name.startsWith(`${step}/`) || name.startsWith(`${step}[`));
  const hits = records
    .map((r, i) => ({ r, i }))
    .filter(
      ({ r }) =>
        (!q || r.text.toLowerCase().includes(q)) &&
        src(r.source) &&
        kind(r.kind) &&
        (!step || within(r.step) || within(r.loop_path)) &&
        (!params.has('item') || r.item === Number(get('item'))) &&
        (!params.has('loop') || r.loop === Number(get('loop'))),
    );
  const older = hits.filter((h) => h.i < at).reverse();
  const newer = hits.filter((h) => h.i > at);
  let got: typeof hits;
  if (ways[0] === 'before') got = older.slice(0, limit);
  else if (ways[0] === 'after') got = newer.slice(0, limit);
  else if (ways[0] === 'around') {
    // The record and the older matches take the larger half, the newer
    // matches the rest, and each side takes what the other leaves.
    const upto = hits.filter((h) => h.i <= at).reverse();
    let o = Math.min(upto.length, Math.ceil(limit / 2));
    const n = Math.min(newer.length, limit - o);
    o = Math.min(upto.length, limit - n);
    got = upto.slice(0, o).concat(newer.slice(0, n));
  } else got = hits.slice(-limit);
  got.sort((a, b) => b.i - a.i);
  const oldest = got.length ? got[got.length - 1].i : -1;
  const newest = got.length ? got[0].i : -1;
  const body: SearchAnswer['body'] = {
    records: got.map((h) => h.r),
    before: got.length && hits.some((h) => h.i < oldest) ? got[got.length - 1].r.id : '',
    after: got.length && hits.some((h) => h.i > newest) ? got[0].r.id : '',
  };
  if (get('count') === '1') Object.assign(body, { count: Math.min(hits.length, cap), capped: hits.length > cap });
  return { status: 200, body };
};
