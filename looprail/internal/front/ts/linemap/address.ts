// The address of the page: which of its three pages shows, and what the
// reader picked on it, in the part after #. A page is #map, #state or
// #setup, or #state=<key> for the State page at a key. After it, joined by
// &, come the parts, each optional:
//
//   file=<key>         the file of the folder shown, on a folder's page
//   at=<step>/<step>   the looprail steps dived through
//   layers=cond+state  the layers shown on the line
//   sel=<path>/<stop>  the stop in the spotlight, after the steps it sits in
//   touch=<key>        the state key whose steps are marked
//   card=1             the full card is open
//   view=toml          the full card shows the source: with card=1, or
//                      the overview's, on the Line map with nothing picked
//   block=<table>      the block of the Setup page a table link goes to
//
// Every part is read against the document, and one that names nothing in
// it is dropped, never an error.
namespace looprail.linemap.address {
  export type Page = 'map' | 'state' | 'setup';

  // pages are the page names of the menu, in its order.
  export const pages: Record<Page, string> = { map: 'Line map', state: 'State', setup: 'Setup' };

  export interface Layer {
    // id is how the address names it.
    id: string;
    name: string;
    // says is what it adds to the line, the title of its chip.
    says: string;
  }

  // shows are the layers of the line, the one list of them: in the order
  // the Show chips draw them and the address writes them.
  export const shows: Layer[] = [
    { id: 'cond', name: 'Conditions', says: 'when, at once, for each, on_fail' },
    { id: 'state', name: 'State', says: 'which step sets, appends and reads each state key' },
    { id: 'life', name: 'Lifetimes', says: 'what lives across which stops' },
    { id: 'facts', name: 'Facts', says: "the step's number, description and short facts" },
  ];

  // layers are the ids of the layers, in that order.
  export const layers = shows.map((l) => l.id);

  export interface Place {
    page: Page;
    // file is the key of the file the page starts from: the root, or the
    // file of the folder shown.
    file: string;
    at: string[];
    layers: string[];
    // sel is the stop in the spotlight: the steps it sits in, then its
    // name, joined by /.
    sel: string | null;
    touch: string | null;
    // state is the key the State page is at.
    state: string | null;
    card: boolean;
    view: 'card' | 'toml';
    block: string | null;
  }

  type Definition = looprail.linemap.data.Definition;
  const data = looprail.linemap.data;

  // Here is what a renderer draws from, given to it, never read from the
  // page: the definition document and the place shown. Its place.file is
  // the file the page starts from, the root of the trail and of every
  // crumb, and its links are written from its place.
  export interface Here {
    d: Definition;
    place: Place;
  }

  const isPage = (s: string): s is Page => s === 'map' || s === 'state' || s === 'setup';

  const decode = (s: string): string | null => {
    try {
      return decodeURIComponent(s);
    } catch {
      return null;
    }
  };

  // steps reads a list of names joined by /, or null when one does not
  // decode or is empty.
  const steps = (s: string): string[] | null => {
    const out: string[] = [];
    for (const part of s.split('/')) {
      const name = decode(part);
      if (!name) return null;
      out.push(name);
    }
    return out;
  };

  // same says a and b name the same steps, in order: two dives, or two
  // paths of a key.
  export const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((s, i) => s === b[i]);

  // viewed says p shows a full card that has a view: the open full card of
  // the stop in the spotlight, or the overview, which the Line map shows
  // while nothing is picked.
  const viewed = (p: Place): boolean => (p.sel ? p.card : p.page === 'map');

  // start is the place a page with no address shows: the Line map of the
  // first file it can show.
  export function start(d: Definition): Place {
    return { page: 'map', file: data.keys(d)[0] || '', at: [], layers: [], sel: null, touch: null, state: null, card: false, view: 'card', block: null };
  }

  // read is the place hash names in d, each part it does not name in d
  // left out.
  export function read(hash: string, d: Definition): Place {
    const p = start(d);
    const q = new Map<string, string>();
    let page: Page | null = null;
    for (const part of hash.replace(/^#/, '').split('&')) {
      if (!part) continue;
      const i = part.indexOf('=');
      if (i < 0) {
        if (isPage(part) && !page) page = part;
      } else if (!q.has(part.slice(0, i))) q.set(part.slice(0, i), part.slice(i + 1));
    }
    const file = q.has('file') ? decode(q.get('file')!) : null;
    if (d.folder && file && data.keys(d).includes(file)) p.file = file;
    if (!d.files[p.file]) return p;
    p.layers = layers.filter((l) => (q.get('layers') || '').split('+').includes(l));
    const at = q.has('at') ? steps(q.get('at')!) : null;
    if (at && data.at(d, p.file, at)) p.at = at;
    const sel = q.has('sel') ? steps(q.get('sel')!) : null;
    if (sel) {
      const stop = sel.pop()!;
      const f = data.at(d, p.file, sel);
      if (f && data.isStop(f, stop)) {
        // With no looprail dived into, a stop of a looprail further in
        // dives into it.
        if (!p.at.length) p.at = sel;
        if (same(sel, p.at)) p.sel = [...sel, stop].join('/');
      }
    }
    const shown = data.at(d, p.file, p.at)!;
    const key = (name: string): string | null => {
      const v = q.has(name) ? decode(q.get(name)!) : null;
      return v && data.isState(shown, v) ? v : null;
    };
    p.state = key('state');
    p.touch = p.sel ? null : key('touch');
    p.page = page || (q.has('state') ? 'state' : 'map');
    p.card = !!p.sel && q.get('card') === '1';
    p.view = viewed(p) && q.get('view') === 'toml' ? 'toml' : 'card';
    const block = q.has('block') ? decode(q.get('block')!) : null;
    if (p.page === 'setup' && block && data.blocks(shown).includes(block)) p.block = block;
    return p;
  }

  // write is the address of p, as read reads it back: the page first, and
  // then only the parts that differ from where a page starts.
  export function write(p: Place, d: Definition): string {
    const enc = (names: string[]): string => names.map(encodeURIComponent).join('/');
    const parts: string[] = [p.page === 'state' && p.state ? 'state=' + encodeURIComponent(p.state) : p.page];
    if (d.folder && p.file && p.file !== start(d).file) parts.push('file=' + encodeURIComponent(p.file));
    if (p.at.length) parts.push('at=' + enc(p.at));
    if (p.layers.length) parts.push('layers=' + layers.filter((l) => p.layers.includes(l)).join('+'));
    if (p.sel) parts.push('sel=' + enc(p.sel.split('/')));
    if (p.touch) parts.push('touch=' + encodeURIComponent(p.touch));
    if (p.sel && p.card) parts.push('card=1');
    if (viewed(p) && p.view === 'toml') parts.push('view=toml');
    if (p.page === 'setup' && p.block) parts.push('block=' + encodeURIComponent(p.block));
    return '#' + parts.join('&');
  }

  // link is the address of the Line map of h with the stop of key in the
  // spotlight: a step link's href.
  export function link(h: Here, key: string): string {
    return write({ ...h.place, page: 'map', sel: key, touch: null, card: false }, h.d);
  }
}
