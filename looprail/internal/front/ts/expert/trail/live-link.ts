// live-link links the two views of a run's log records on the live
// page: the margin notes beside the nodes of the Line (live-notes.js) and
// the trail in the panel (live-trail), in whichever view draws it.
//
// - A click on a note line opens its node on the Line, as live-notes.js
//   does, and selects its record in the trail, which fetches and opens the
//   episode that holds it; a summary line selects its episode's header.
//   The note lines of the trail's selection stay marked (lk-sel). On a
//   phone the tap leaves the sheet as it was and sets its peek bar to the
//   episode, until the sheet moves, when the trail scrolls to the
//   selection again.
// - The ⟩ of a note scopes the trail to its node's subtree.
// - A mouse over an episode's header or row rings its node on the Line, or
//   the nearest drawn node that holds it, and lights its note, and a row
//   its note lines; one over a node or a note lights its note and its
//   episode, and one over a note line its record's row too (lk-ring,
//   lk-on). A touch lights nothing. The lights go on again after each
//   repaint of either side.
//
// It reaches the trail only through looprail.trail and the marks every view
// puts on its headers and rows: data-key, data-loop, data-id, data-ep. What
// it decides with no page under it, what lights, what the selection marks
// and the pin, is looprail.linkModel's (live-link-model.ts).
namespace looprail.link {
  type Hover = looprail.linkModel.Hover & { note?: Element | null };
  type Sel = looprail.linkModel.Sel;
  type Pin = looprail.linkModel.Pin;

  looprail.kit.ready(() => {
    const T = looprail.trail;
    const N = looprail.nodes;
    const P = looprail.panel;
    const K = looprail.linkModel;
    const found = document.querySelector('.railhost .line');
    if (!N || !found) return;
    const root: Element = found;
    const phone = window.matchMedia('(max-width: 899px)');
    // hover is what the mouse is over, sel the selection the note lines
    // mark, seen the trail's selection last told, pin what the peek bar
    // says and peeked the peek bar's element for it.
    let hover: Hover | null = null;
    let told = '';
    let sel: Sel | null = null;
    let seen = '';
    let pin: Pin | null = null;
    let peeked: { pin: Pin; el: HTMLElement } | null = null;
    let lit = false;

    function each(list: NodeListOf<HTMLElement> | HTMLElement[], fn: (e: HTMLElement) => void): void {
      Array.prototype.forEach.call(list, fn);
    }
    function num(v: string | undefined): number | null {
      return v === undefined || v === '' ? null : +v;
    }
    function body(): HTMLElement | null {
      return document.querySelector<HTMLElement>('.railhost .lp-body');
    }
    function on(e: Element, cls: string): void {
      e.classList.add(cls);
      lit = true;
    }
    function noteLines(): HTMLElement[] {
      return Array.from(root.querySelectorAll<HTMLElement>('.ln-l'));
    }
    function lineMark(l: HTMLElement): looprail.linkModel.Mark {
      const d = l.dataset;
      return { key: d.rowKey || '', loop: d.rowLoop || '', record: d.record || '', sum: l.classList.contains('is-sum') };
    }

    // ---- what the mouse is over

    // at is what the element t stands for: the node keys, the loop and the
    // record of a trail header or row, a note line, a note or a node.
    function at(target: EventTarget | null): Hover | null {
      const t = looprail.dom.asElement(target, Element);
      if (!t) return null;
      const b = body();
      let x: HTMLElement | null;
      if (b && b.contains(t)) {
        x = t.closest<HTMLElement>('[data-key]');
        if (!x || !b.contains(x)) return null;
        return { trail: true, keys: [x.dataset.key || ''], loop: num(x.dataset.loop), record: x.dataset.ep || x.dataset.back ? '' : x.dataset.id || '' };
      }
      if (!root.contains(t)) return null;
      if ((x = t.closest<HTMLElement>('.ln-l'))) return { keys: [x.dataset.rowKey || ''], loop: num(x.dataset.rowLoop), record: x.dataset.record || '', note: x.closest('.ln-note') };
      if ((x = t.closest<HTMLElement>('.ln-note'))) return { keys: (x.dataset.noteKey || '').split(' '), loop: num(x.dataset.noteLoop), record: '', note: x };
      const n = N.of(t);
      const f = t.closest<HTMLElement>('.rl-fold[data-hides]');
      if (f && (!n || n.el.contains(f))) return { keys: (f.dataset.hides || '').split(' '), loop: num(f.dataset.loop), record: '' };
      return n ? { keys: n.keys, loop: n.loop, record: '' } : null;
    }

    function point(h: Hover | null): void {
      const now = K.said(h);
      if (now === told) return;
      told = now;
      hover = h;
      paint();
    }

    // ---- the lights

    // notes are the notes of the node k, else of the nearest node above it
    // that has one.
    function notes(k: string): HTMLElement[] {
      const all = Array.from(root.querySelectorAll<HTMLElement>('.ln-note[data-note-key]'));
      return K.nearest(
        all.map((n) => (n.dataset.noteKey || '').split(' ')),
        k,
      ).map((i) => all[i]);
    }

    // onLine rings the node of a trail header or row, lights its note, and
    // a row's note lines.
    function onLine(h: Hover): void {
      const k = h.keys[0];
      const el = N.find(k, h.loop) || N.find(k, null);
      if (el) on(el, 'lk-ring');
      notes(k).forEach((n) => {
        on(n, 'lk-on');
      });
      if (h.record)
        each(noteLines(), (l) => {
          if (l.dataset.record === h.record) on(l, 'lk-on');
        });
    }

    // onTrail lights the episodes of a node, a note or a note line, and a
    // note line's row; a view without headers lights the node's rows.
    function onTrail(h: Hover): void {
      const b = body();
      const ks = h.keys.join(' ');
      each(root.querySelectorAll<HTMLElement>('.ln-note[data-note-key]'), (n) => {
        if (n === h.note || (!h.note && n.dataset.noteKey === ks)) on(n, 'lk-on');
      });
      if (!b) return;
      const els = Array.from(b.querySelectorAll<HTMLElement>('[data-ep], [data-id]'));
      const marks = els.map((e) => ({ head: e.dataset.ep !== undefined, key: e.dataset.key ?? null, loop: e.dataset.loop || '', record: e.dataset.id || '' }));
      K.lit(
        h,
        marks,
        marks.some((m) => m.head),
      ).forEach((i) => {
        on(els[i], 'lk-on');
      });
    }

    // paint puts the lights and the marks on again, after a repaint of
    // either side dropped them.
    function paint(): void {
      if (lit) {
        lit = false;
        each(document.querySelectorAll<HTMLElement>('.lk-on, .lk-ring, .lk-sel'), (e) => {
          e.classList.remove('lk-on', 'lk-ring', 'lk-sel');
        });
      }
      if (hover) {
        if (hover.trail) onLine(hover);
        else onTrail(hover);
      }
      if (sel) {
        const ls = noteLines();
        K.marked(ls.map(lineMark), sel).forEach((i) => {
          on(ls[i], 'lk-sel');
        });
      }
    }

    // ---- the selection

    // heard takes the trail's selection, once it changed, as the one the
    // note lines mark.
    function heard(): void {
      const s = T.selected();
      const h = K.heard(seen, s, sel, pin);
      seen = h.seen;
      sel = h.sel;
      pin = h.pin;
    }

    function find(d: Sel): Promise<boolean> {
      const ep = d.key + '~' + d.loop;
      const got = d.record ? T.select(d.record).then((ok) => ok || T.reveal(ep)) : Promise.resolve(T.reveal(ep));
      return got.catch(() => false);
    }

    // peek sets the phone's peek bar to the episode pinned, as the trail
    // says the one that runs.
    function peek(): void {
      const p = pin;
      const m = p && T.model();
      const e = p && m && m.byId && m.byId.get(p.ep);
      const bar = document.querySelector('.railhost .lp-peek-t');
      if (!p || !e || !bar || (peeked && peeked.pin === p && bar.contains(peeked.el))) return;
      const names: string[] = [];
      for (let x: looprail.trail.Episode | null = e; x; x = x.parent) names.unshift(x.title);
      // An episode of no kind shows the shape of a shell step, as shape does.
      const span = T.peekOf('tr-peek st-' + e.state, e.kind || 'shell', names.join(' ▸ ') + (p.text ? ' · ' + p.text : ''));
      peeked = { pin: p, el: span };
      P.peek(span);
    }

    document.addEventListener('looprail-note', (ev) => {
      const d = ev.detail;
      const tx = d.line && d.line.querySelector('.ln-tx');
      const t = K.tapped({ record: d.record, key: d.key, loop: d.loop }, phone.matches, P.sheet(), tx ? tx.textContent || '' : '');
      sel = t.sel;
      paint();
      pin = t.pin;
      void find(d).then(() => {
        heard();
        paint();
        peek();
      });
    });

    // The sheet moved: the trail shows the selection a tap pinned.
    document.addEventListener('looprail-panel', (ev) => {
      const detail: looprail.panel.Detail | null = ev.detail;
      const m = detail && K.moved(pin, detail.sheet);
      if (!m) return;
      pin = null;
      if (m.find) void find(m.find);
    });

    // ---- the ⟩

    document.addEventListener(
      'click',
      (ev) => {
        const b = looprail.dom.closest(ev.target, '.railhost .line .ln-sc');
        if (!b) return;
        ev.stopPropagation();
        ev.preventDefault();
        if (P.collapsed()) P.open();
        T.scope(b.dataset.scope);
      },
      true,
    );

    // ---- when

    document.addEventListener('pointerover', (ev) => {
      if (ev.pointerType !== 'touch') point(at(ev.target));
    });
    document.addEventListener('pointerout', (ev) => {
      if (!ev.relatedTarget && ev.pointerType !== 'touch') point(null);
    });
    document.addEventListener('looprail-trail', () => {
      heard();
      paint();
      peek();
    });
    ['looprail-notes', 'looprail-nodes', 'looprail-line-drawn', 'looprail-update'].forEach((name) => {
      document.addEventListener(name, paint);
    });
  });
}
