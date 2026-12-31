// The reader's moves on the Line map, decided with no page: each takes
// the place the page shows, the order of the line shown and one action,
// and gives the next place with what the page does after it draws it, as
// a Move. It reads no document, no address and no focus; app.ts and
// map.ts read the events and carry the Move out (apply in app.ts), and
// nav.test.ts and line/line.component.ts hold every move to what a reader
// sees, on every route of every looprail, with no window.
//
//   key       An arrow key, Home or End on the stop of step from: the
//             focus walks the line in order, held at its termini, and the
//             spotlight moves with it while a stop is picked. A key with
//             a modifier, or another key, is no move.
//   escape    Does nothing while a dialog is open or off the Line map;
//             else closes the full card first, then ends the spotlight,
//             then clears the marks of a state key.
//   press     A press on a stop: picks it, or ends the pick of the stop
//             picked.
//   select    Puts a stop in the spotlight, as app.select says, or ends
//             it for null.
//   end       Ends the spotlight with the focus back on its stop, or with
//             none picked clears the marks of a state key.
//   dive      Shows the looprail at the end of at, as app.dive says.
//   layer     Shows a layer on the line, or stops showing it.
//   touch     Marks the steps of a state key, or clears the marks.
namespace looprail.linemap.nav {
  type Place = looprail.linemap.address.Place;
  type Definition = looprail.linemap.data.Definition;
  const data = looprail.linemap.data;

  // History says how the place goes in the address: a new entry, in place
  // of the current one, or not at all.
  export type History = 'push' | 'replace' | 'none';

  // Scroll is what the page brings into view once it drew the place: the
  // top of the page then what the address points at (app.settle(true)),
  // the stop in the spotlight and its card, or nothing.
  export type Scroll = 'top' | 'spot' | 'none';

  // Focus is where the keyboard's focus goes last: the stop of key, the
  // spotlight card's Full card, Back on the trail, the nested chip of key
  // (else the first stop), the first stop, or the heading of the Setup
  // page's block; null leaves it.
  export type Focus = { to: 'stop'; key: string } | { to: 'card' } | { to: 'back' } | { to: 'nest'; key: string } | { to: 'first' } | { to: 'block' } | null;

  export interface Move {
    place: Place;
    // draw says the page draws the place again; a move that only moves
    // the focus draws nothing and writes no address.
    draw: boolean;
    history: History;
    scroll: Scroll;
    focus: Focus;
  }

  // Keys are the modifiers of a key press.
  export interface Keys {
    alt?: boolean;
    ctrl?: boolean;
    meta?: boolean;
    shift?: boolean;
  }

  export type Action =
    | ({ type: 'key'; key: string; from: string } & Keys)
    | { type: 'escape'; dialog: boolean }
    | { type: 'press'; key: string }
    | { type: 'select'; key: string | null; card?: boolean; view?: 'card' | 'toml'; still?: boolean }
    | { type: 'end' }
    | { type: 'dive'; at: string[]; block?: string }
    | { type: 'layer'; id: string }
    | { type: 'touch'; key: string | null };

  // steps are the moves of the keys along the line's order.
  export const steps: ReadonlyMap<string, number> = new Map<string, number>([
    ['ArrowRight', 1],
    ['ArrowDown', 1],
    ['ArrowLeft', -1],
    ['ArrowUp', -1],
    ['Home', -Infinity],
    ['End', Infinity],
  ]);

  const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((s, i) => s === b[i]);
  const keyOf = (at: readonly string[], id: string): string => [...at, id].join('/');

  // move is the Move to p, which draws.
  const move = (p: Place, history: History, scroll: Scroll, focus: Focus = null): Move => ({ place: p, draw: true, history, scroll, focus });

  // walk is the stop the key k takes the focus to from the stop at i of
  // order, held at both ends.
  export function walk(order: readonly string[], i: number, k: number): string {
    return order[Math.max(0, Math.min(order.length - 1, i + k))];
  }

  // select is app.select's move: a key that names no stop of the looprail
  // it names ends the spotlight; one of another looprail dives there, as a
  // new entry from the top, as from another page; else it brings the stop
  // into view unless still.
  function select(d: Definition, place: Place, key: string | null, o: { card?: boolean; view?: 'card' | 'toml'; still?: boolean }): Move {
    const parts = key ? key.split('/') : [];
    const at = parts.slice(0, -1);
    const f = data.at(d, place.file, at);
    if (!f || !data.isStop(f, parts[parts.length - 1] || '')) key = null;
    const p: Place = { ...place, at: [...place.at], layers: [...place.layers] };
    const moved = !!key && !same(at, place.at);
    if (moved) {
      p.at = at;
      p.state = null;
      p.block = null;
    }
    p.sel = key;
    p.card = !!key && !!o.card;
    p.view = p.card ? o.view || place.view : 'card';
    if (key) p.touch = null;
    p.page = 'map';
    const push = place.page !== 'map' || moved;
    return move(p, push ? 'push' : 'replace', push ? 'top' : o.still ? 'none' : 'spot');
  }

  // touch is app.setTouch's move: it marks the steps of the state key k
  // of the looprail shown, which ends the spotlight, and from another page
  // shows the Line map as a new entry from the top; for null, or a key the
  // looprail lacks, it clears the marks in place.
  function touch(d: Definition, place: Place, k: string | null): Move {
    const f = data.at(d, place.file, place.at);
    const p: Place = { ...place, touch: k && f && data.isState(f, k) ? k : null };
    if (p.touch) {
      p.sel = null;
      p.card = false;
      p.view = 'card';
    }
    if (p.touch && p.page !== 'map') {
      p.page = 'map';
      p.state = null;
      p.block = null;
      return move(p, 'push', 'top');
    }
    return move(p, 'replace', 'none');
  }

  // end ends the spotlight, the focus back on its stop, or with none
  // picked clears the marks of a state key.
  function end(d: Definition, place: Place): Move {
    if (!place.sel && place.touch) return touch(d, place, null);
    const m = select(d, place, null, { still: true });
    if (place.sel) m.focus = { to: 'stop', key: place.sel };
    return m;
  }

  // dive is app.dive's move: the looprail at the end of at, or the root
  // for at that names none, with nothing picked, as a new entry from the
  // top. With block, a block of that looprail's Setup page, the focus on
  // its heading; else the focus goes to Back, or at the root to the chip
  // of the step it came out of.
  function dive(d: Definition, place: Place, to: string[], block?: string): Move {
    const at = data.at(d, place.file, to) ? [...to] : [];
    const p: Place = { ...place, at, layers: [...place.layers], sel: null, touch: null, state: null, card: false, view: 'card', block: null };
    const f = data.at(d, place.file, at);
    if (block && f && data.blocks(f).includes(block)) {
      p.page = 'setup';
      p.block = block;
      return move(p, 'push', 'top', { to: 'block' });
    }
    const from = place.at;
    const out = from.length > at.length && same(from.slice(0, at.length), at) ? keyOf(at, from[at.length]) : null;
    return move(p, 'push', 'top', at.length ? { to: 'back' } : out ? { to: 'nest', key: out } : { to: 'first' });
  }

  // step is the Move action makes from place, with order the line of the
  // looprail shown, in d; null when the action is no move, and the page
  // leaves the event to the browser.
  export function step(d: Definition, place: Place, order: readonly string[], a: Action): Move | null {
    switch (a.type) {
      case 'key': {
        const k = steps.get(a.key);
        const i = order.indexOf(a.from);
        if (k === undefined || i < 0 || a.alt || a.ctrl || a.meta || a.shift) return null;
        const to = keyOf(place.at, walk(order, i, k));
        if (!place.sel) return { place, draw: false, history: 'none', scroll: 'none', focus: { to: 'stop', key: to } };
        const m = select(d, place, to, { still: true });
        m.focus = { to: 'stop', key: to };
        return m;
      }
      case 'escape':
        if (a.dialog || place.page !== 'map') return null;
        if (place.sel && place.card) {
          const m = select(d, place, place.sel, { still: true });
          m.focus = { to: 'card' };
          return m;
        }
        return place.sel || place.touch ? end(d, place) : null;
      case 'press':
        return place.sel === a.key ? end(d, place) : select(d, place, a.key, {});
      case 'select':
        return select(d, place, a.key, a);
      case 'end':
        return end(d, place);
      case 'dive':
        return dive(d, place, a.at, a.block);
      case 'layer': {
        if (!looprail.linemap.address.layers.includes(a.id)) return null;
        const on = !place.layers.includes(a.id);
        const layers = looprail.linemap.address.layers.filter((l) => (l === a.id ? on : place.layers.includes(l)));
        return move({ ...place, layers }, 'replace', 'spot');
      }
      case 'touch':
        return touch(d, place, a.key);
    }
  }
}
