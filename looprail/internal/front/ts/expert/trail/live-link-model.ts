// live-link-model is what live-link decides with no page under it, so Node
// tests it (live-link-model.test.ts): what the mouse points at, which
// notes, note lines and trail marks light for it, which note lines mark the
// trail's selection, and what a tap on a phone pins to the peek bar until
// the trail's selection or the sheet moves. It reads no element and keeps
// no state: live-link reads the marks each side puts on its elements, asks
// it, and lights or selects what it answers. As looprail.linkModel:
//
//   above(key)               The keys of the steps and items key lies in.
//   runs(loop, of)           Whether a mark of the run of lights for loop.
//   said(h)                  What a hover is, to tell when it changes.
//   nearest(notes, key)      The notes of key, else of the nearest above it.
//   lit(h, marks, heads)     The trail's marks a hover of the Line lights.
//   marked(lines, sel)       The note lines the selection marks.
//   tapped(line, phone, ...) The selection and the pin of a tap on a line.
//   heard(seen, selected, pin)
//                            The selection once the trail's changed.
//   moved(pin, sheet)        What the sheet's move does to the pin.
namespace looprail.linkModel {
  // Hover is what the mouse is over: the node keys, the loop and the
  // record of a trail header or row, a note line, a note or a node.
  export interface Hover {
    trail?: boolean;
    keys: string[];
    loop: number | null;
    record: string;
  }

  // Sel is the selection the note lines mark. A note's line names no
  // loop: null, as looprail-note says.
  export interface Sel {
    record: string;
    key: string;
    loop: number | null;
  }

  // Pin is what a tap on a phone pinned to the peek bar: the episode, the
  // record, the words of the line and the sheet it was tapped in.
  export interface Pin {
    ep: string;
    record: string;
    text: string;
    sheet: string;
  }

  // Mark is what a trail header or row, or a note line, is marked with:
  // its node key, its loop ('' for none), its record and, for a note line,
  // whether it is a summary.
  export interface Mark {
    key: string;
    loop: string;
    record: string;
    sum?: boolean;
  }

  // Shown is a mark of the trail's body: a header's (head) or a row's,
  // its node key, null when it has none, its loop and its record.
  export interface Shown {
    head: boolean;
    key: string | null;
    loop: string;
    record: string;
  }

  // Selected is the trail's selection as looprail.trail gives it.
  export interface Selected {
    id: string;
    key: string;
    loop: number;
    header: boolean;
  }

  // above is every key key lies in, nearest first: each step and item
  // around it.
  export function above(k: string): string[] {
    const out: string[] = [];
    for (let i = k.length - 1; i > 0; i--) if (k[i] === '/' || k[i] === '[') out.push(k.slice(0, i));
    return out;
  }

  // runs is whether a mark of the run of, '' for a mark of no run, lights
  // for loop, null for any.
  export function runs(loop: number | null, of: string): boolean {
    return loop === null || !of || +of === loop;
  }

  // said is what h is, so a hover is told once until it changes.
  export function said(h: Hover | null): string {
    return h ? [h.trail ? 't' : 'l', h.keys.join(' '), h.loop, h.record].join('|') : '';
  }

  // nearest is the index of each note, of their keys, that stands for key,
  // else for the nearest step or item above it that has one.
  export function nearest(notes: string[][], k: string): number[] {
    const ks = [k].concat(above(k));
    for (let i = 0; i < ks.length; i++) {
      const hit: number[] = [];
      notes.forEach((n, j) => {
        if (n.indexOf(ks[i]) >= 0) hit.push(j);
      });
      if (hit.length) return hit;
    }
    return [];
  }

  // lit is the index of each trail mark a hover of the Line lights: the
  // headers of its nodes' runs, or in a view with none, heads false, their
  // rows; and the row of its record.
  export function lit(h: Hover, marks: Shown[], heads: boolean): number[] {
    const out: number[] = [];
    marks.forEach((m, i) => {
      const run = (heads ? m.head : !!m.record) && m.key !== null && h.keys.indexOf(m.key) >= 0 && runs(h.loop, m.loop);
      if (run || (h.record && m.record === h.record)) out.push(i);
    });
    return out;
  }

  // marked is the index of each note line the selection marks: those of
  // its record, else, once its node settled into a summary, the summary
  // line of its run.
  export function marked(lines: Mark[], s: Sel): number[] {
    const out: number[] = [];
    if (s.record)
      lines.forEach((l, i) => {
        if (l.record === s.record) out.push(i);
      });
    if (out.length) return out;
    lines.forEach((l, i) => {
      if (l.sum && l.key === s.key && Number(l.loop) === s.loop) out.push(i);
    });
    return out;
  }

  // tapped is what a click on a note line of the record in key~loop, whose
  // words are text, selects, and on a phone pins with the sheet as it was.
  export function tapped(line: Sel, phone: boolean, sheet: string, text: string): { sel: Sel; pin: Pin | null } {
    const sel = { record: line.record, key: line.key, loop: line.loop };
    return { sel, pin: phone ? { ep: line.key + '~' + line.loop, record: line.record, text: text.slice(0, 60), sheet } : null };
  }

  // heard is the selection once the trail's selected changed from seen:
  // the one its note lines mark, and the pin, kept only while the trail
  // selects what it pinned. Unchanged, or nothing selected, it keeps sel.
  export function heard(seen: string, selected: Selected | null, sel: Sel | null, pin: Pin | null): { seen: string; sel: Sel | null; pin: Pin | null } {
    const id = selected ? selected.id : '';
    if (id === seen || !selected) return { seen: id, sel, pin };
    const keep = pin && (id === pin.record || id === pin.ep) ? pin : null;
    return { seen: id, sel: { record: selected.header ? '' : selected.id, key: selected.key, loop: selected.loop }, pin: keep };
  }

  // moved is what the sheet's move to sheet does to the pin: it drops the
  // pin and finds its selection in the trail, unless the sheet went to its
  // peek bar; nothing while the sheet stays.
  export function moved(pin: Pin | null, sheet: string): { find: Sel | null } | null {
    if (!pin || sheet === pin.sheet) return null;
    const find = { key: pin.ep.replace(/~\d+$/, ''), loop: +pin.ep.replace(/^.*~/, ''), record: pin.record };
    return { find: sheet === 'peek' ? null : find };
  }
}
