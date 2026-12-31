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

// SearchIndex is what fakeSearch keeps of one array of records between
// queries, so a run of many pages reads each record once rather than at
// every page: seen, the records it indexed, in order, ids the place of
// each id's first record, and hits, for each filter, the places of the
// records that match it, oldest first, and how far it looked.
interface SearchIndex {
  seen: SearchRecord[];
  ids: Map<string, number>;
  hits: Map<string, { upto: number; at: number[] }>;
}
const searchIndexes = new WeakMap<readonly SearchRecord[], SearchIndex>();

// searchVisited counts the records fakeSearch looked at, to index them or
// to check what it answers, so a test can tell a page from a scan.
globalThis.searchVisited = 0;

// fakeSearch answers params from records, the run's records oldest first,
// as the search contract says. It stops counting at cap, as the server
// does at 10000. It lies on globalThis, as prelude.d.ts declares it, for
// live-prelude.ts and web's driver.
//
// It indexes records as they are added to the array, and the records each
// filter matches, and pages by place. It indexes again from nothing when
// the array is shorter than it indexed, or when a record it answers with,
// or the cursor's, is no longer the one it indexed or no longer matches.
// A check that changes a record it never answered with so that it newly
// matches gives the search a new array.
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
  const q = get('q').toLowerCase();
  const step = get('step');
  const src = params.has('source') ? list(get('source')) : () => true;
  const kind = params.has('kind') ? list(get('kind')) : () => true;
  // within says a record's step, or its loop path, is step or lies within
  // it, as the server's filter does: a step with its loops, as
  // checks@2[1]/probe, picks by the loop path.
  const within = (name: string | undefined): boolean =>
    !!name && (name === step || name.startsWith(`${step}/`) || name.startsWith(`${step}[`));
  const matches = (r: SearchRecord): boolean =>
    (!q || r.text.toLowerCase().includes(q)) &&
    src(r.source) &&
    kind(r.kind) &&
    (!step || within(r.step) || within(r.loop_path)) &&
    (!params.has('item') || r.item === Number(get('item'))) &&
    (!params.has('loop') || r.loop === Number(get('loop')));
  const filter = JSON.stringify(['q', 'step', 'source', 'kind', 'item', 'loop'].map((k) => params.get(k)));
  // index brings the index of records up to date, from nothing when anew,
  // and is the places of the records that match.
  const index = (anew: boolean): { x: SearchIndex; hits: number[] } => {
    let x = searchIndexes.get(records);
    if (!x || anew || records.length < x.seen.length) {
      x = { seen: [], ids: new Map(), hits: new Map() };
      searchIndexes.set(records, x);
    }
    for (let i = x.seen.length; i < records.length; i++) {
      globalThis.searchVisited++;
      x.seen.push(records[i]);
      if (!x.ids.has(records[i].id)) x.ids.set(records[i].id, i);
    }
    let h = x.hits.get(filter);
    if (!h) {
      h = { upto: 0, at: [] };
      x.hits.set(filter, h);
    }
    for (; h.upto < records.length; h.upto++) {
      globalThis.searchVisited++;
      if (matches(records[h.upto])) h.at.push(h.upto);
    }
    return { x, hits: h.at };
  };
  // first is the first place of hits past i, or at it with on.
  const first = (hits: number[], i: number, on: boolean): number => {
    let lo = 0;
    let hi = hits.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (hits[mid] < i || (!on && hits[mid] === i)) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const answer = (anew: boolean): SearchAnswer | null => {
    const { x, hits } = index(anew);
    const cursor = ways.length ? get(ways[0]) : '';
    const at = ways.length ? (x.ids.get(cursor) ?? -1) : -1;
    if (at >= 0 && (records[at] !== x.seen[at] || records[at].id !== cursor)) return null;
    if (ways.length && at < 0) return bad(`${ways[0]} is no record id`);
    // older ends at the first hit at or after at, newer starts at the
    // first after it.
    const older = first(hits, at, true);
    const newer = first(hits, at, false);
    let got: number[];
    if (ways[0] === 'before') got = hits.slice(Math.max(0, older - limit), older);
    else if (ways[0] === 'after') got = hits.slice(newer, newer + limit);
    else if (ways[0] === 'around') {
      // The record and the older matches take the larger half, the newer
      // matches the rest, and each side takes what the other leaves.
      let o = Math.min(newer, Math.ceil(limit / 2));
      const n = Math.min(hits.length - newer, limit - o);
      o = Math.min(newer, limit - n);
      got = hits.slice(newer - o, newer + n);
    } else got = hits.slice(-limit);
    for (const i of got) {
      globalThis.searchVisited++;
      if (records[i] !== x.seen[i] || !matches(records[i])) return null;
    }
    got.reverse();
    const oldest = got.length ? got[got.length - 1] : -1;
    const newest = got.length ? got[0] : -1;
    const body: SearchAnswer['body'] = {
      records: got.map((i) => records[i]),
      before: got.length && hits[0] < oldest ? records[oldest].id : '',
      after: got.length && hits[hits.length - 1] > newest ? records[newest].id : '',
    };
    if (get('count') === '1') Object.assign(body, { count: Math.min(hits.length, cap), capped: hits.length > cap });
    return { status: 200, body };
  };
  return answer(false) ?? answer(true) ?? bad('the records changed under the search');
};
