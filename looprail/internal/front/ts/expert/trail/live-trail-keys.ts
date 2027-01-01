// live-trail-keys gives the trail of live-trail its keys and its
// search, on the Line view, through what looprail.trail gives every view.
// The keys are vim-like: / searches, n and N walk the matches, Esc clears
// the search and then the selection, j and k move the selection, gg and G
// go to the top and the bottom, o or Enter open the selected row's node,
// [ and ] move between episodes, za folds or opens one and t collapses or
// opens the panel. None acts while the focus is in a field or a dialog is
// open, a modal of looprail.modal among them, which it reads at ready
// time or later, never as this script loads. The search box sits in the
// trail's head; a search asks the server's search for any record of the
// run, within the trail's scope, counts the matches, selects each hit in
// its episode, fetched around it when it is not on the page, and marks
// the matching text of every hit drawn. A line of the keys sits at the
// panel's foot on a desktop. What each key does, the chords and the walk of
// the matches, the pages it asks and the replies it takes, are
// looprail.trailModel's; this script reads the events and the page.
namespace looprail.trailKeys {
  // Box is the search box, once built.
  interface Box {
    box: HTMLElement;
    input: HTMLInputElement;
    said: HTMLElement;
  }

  looprail.kit.ready(() => {
    const T = looprail.trail;
    const TM = looprail.trailModel;
    const R = looprail.records;
    const P = looprail.panel;
    // A second key of gg or za counts within TM.TWICE ms of the first. Q is
    // the search, its walk by TM.seek and TM.took, and f what it asks.
    let ui: Box | null = null;
    let chord: looprail.trailModel.Chord = { key: '', at: 0 };
    let Q = TM.walk(0);
    let f: looprail.records.Filter | null = null;
    function phone(): boolean {
      return window.matchMedia('(max-width: 899px)').matches;
    }

    // ---- the box and the foot ----

    function build(): void {
      const slot = T.slot();
      if (ui || !slot) return;
      const box = document.createElement('div');
      box.className = 'tk-search';
      box.innerHTML =
        '<input type="search" class="tk-q" placeholder="/  search the records" aria-label="Search the records of the run" autocomplete="off" spellcheck="false"><span class="tk-n" aria-live="polite"></span>';
      slot.appendChild(box);
      // The HTML just set holds both, so neither is missing.
      const input = looprail.dom.one(box, '.tk-q', HTMLInputElement);
      const said = looprail.dom.one(box, '.tk-n');
      if (!input || !said) return;
      ui = { box, input, said };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          confirm();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          clear();
        }
      });
      const lp = slot.closest('.lp');
      const body = lp && lp.querySelector<HTMLElement>('.lp-body');
      if (body) {
        body.tabIndex = -1;
        const foot = document.createElement('div');
        foot.className = 'tk-keys';
        foot.textContent = '/ search · n N · Esc · j k · gg G · o open · [ ] episode · za fold · t';
        body.insertAdjacentElement('afterend', foot);
      }
    }

    function trailBody(): HTMLElement | null {
      const lp = ui && ui.box.closest('.lp');
      return lp ? lp.querySelector<HTMLElement>('.lp-body') : null;
    }
    function toTrail(): void {
      const b = trailBody();
      if (b) b.focus({ preventScroll: true });
    }

    function paint(): void {
      if (!ui) return;
      const said = ui.said;
      const c = TM.counter({ q: Q.q, asked: !!f, busy: Q.busy, error: Q.error, count: Q.count, capped: Q.capped, i: Q.i });
      said.textContent = c.text;
      said.classList.toggle('is-bad', c.bad);
      said.title = c.title;
    }

    // ---- the search ----

    // filter is what the search asks: the text, the trail's scope, and no
    // step records unless the view draws them.
    function filter(q: string): looprail.records.Filter {
      const s = T.scope();
      const f: looprail.records.Filter = s ? R.search.filter(s, null) : {};
      f.q = q;
      if (!T.steps()) f.kind = '!step';
      return f;
    }
    function sig(): string {
      return T.scope() + '|' + T.steps();
    }

    function confirm(): void {
      if (!ui) return;
      const q = ui.input.value.trim();
      toTrail();
      if (!q) {
        clear();
        return;
      }
      run(q);
    }

    // run searches anew for q, from the newest match.
    function run(q: string): void {
      unmark();
      Q = TM.begin(Q, q, sig());
      f = filter(q);
      if (ui && ui.input.value.trim() !== q) ui.input.value = q;
      paint();
      T.follow(false);
      ask({ page: 'first' });
    }

    // ask asks the search for the page a, and takes its answer unless a
    // search began since.
    function ask(a: looprail.trailModel.Ask): void {
      if (!f) return;
      const mine = Q.asked;
      Q = TM.asking(Q);
      const o: looprail.records.At & { count?: number } =
        a.page === 'first' ? { limit: TM.PAGE, count: 1 } : a.page === 'older' ? { limit: TM.PAGE, before: a.before } : { limit: TM.PAGE, after: a.after, count: 1 };
      void R.search.page(f, o).then((p) => {
        const t = TM.took(Q, mine, a, p);
        if (t.w === Q) return;
        Q = t.w;
        if (t.go !== null) go(t.go);
        else paint();
      });
    }

    function go(i: number): void {
      const mine = Q.asked;
      Q = Object.assign({}, Q, { i });
      paint();
      const id = R.id(Q.list[i]);
      void T.select(id).then(() => {
        if (mine === Q.asked) {
          mark();
          paint();
        }
      });
    }

    // next walks the matches: n to older ones, N to newer ones, as TM.seek
    // says.
    function next(dir: number): void {
      const s = TM.seek(Q, dir, R.id);
      if (!s) return;
      if ('go' in s) go(s.go);
      else ask(s.ask);
    }

    function clear(): void {
      Q = TM.walk(Q.asked + 1);
      f = null;
      unmark();
      if (ui) ui.input.value = '';
      paint();
      toTrail();
      T.bottom();
    }

    // ---- the marks ----

    function unmark(): void {
      const b = trailBody();
      if (!b) return;
      b.querySelectorAll('.tk-hits').forEach((x) => {
        x.remove();
      });
      b.querySelectorAll('mark.tk-m').forEach((m) => {
        const p = m.parentNode;
        m.replaceWith(document.createTextNode(m.textContent || ''));
        if (p) p.normalize();
      });
      b.querySelectorAll<HTMLElement>('.is-hit').forEach((x) => {
        x.classList.remove('is-hit');
        delete x.dataset.marked;
      });
    }

    // words marks every match of the text in the text nodes under el.
    function words(el: HTMLElement, q: string): void {
      const low = q.toLowerCase();
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      let n: Node | null;
      while ((n = walk.nextNode())) {
        const p = n.parentElement;
        if (n instanceof Text && p && !p.closest('mark, button, .tr-t') && (n.nodeValue || '').toLowerCase().indexOf(low) >= 0) nodes.push(n);
      }
      nodes.forEach((t) => {
        t.replaceWith(looprail.dom.frag(TM.pieces(t.nodeValue || '', q).map((p) => (p.hit ? looprail.dom.el('mark', { class: 'tk-m' }, p.text) : document.createTextNode(p.text)))));
      });
    }

    // under is whether a hit of the step run key~loop lies in the episode
    // of the header h: its own, or that of a step inside it.
    function under(h: HTMLElement, key: string, loop: number): boolean {
      return TM.under(h.dataset.key || '', Number(h.dataset.loop), key, loop, R.inside);
    }

    // mark marks the hits drawn, and counts on each header the hits held
    // in its episode.
    function mark(): void {
      if (!Q.q || !Q.list.length) return;
      const q = Q.q;
      const ids = new Set(Q.list.map(R.id));
      T.rows().forEach((r) => {
        if (!r.ids.some((id) => ids.has(id))) return;
        if (r.el.dataset.marked === q) return;
        r.el.classList.add('is-hit');
        r.el.dataset.marked = q;
        words(r.el, q);
      });
      const b = trailBody();
      const runs = Q.list.map((r) => ({ key: R.key(r), loop: r.loop || 0 }));
      if (!b) return;
      b.querySelectorAll<HTMLElement>('[data-ep][data-key]').forEach((h) => {
        const n = runs.filter((x) => under(h, x.key, x.loop)).length;
        let tag = h.querySelector(':scope > .tk-hits');
        const text = n ? n + (n === 1 ? ' hit' : ' hits') : '';
        if (tag && tag.textContent === text) return;
        if (tag) tag.remove();
        if (!n) return;
        tag = document.createElement('span');
        tag.className = 'tk-hits';
        tag.textContent = text;
        h.insertBefore(tag, h.querySelector(':scope > .rl-st'));
      });
    }

    // ---- the keys ----

    // field is whether a key belongs where it was pressed: in a field, or in
    // an open dialog, a modal of looprail.modal among them. It reads
    // looprail.modal as each key comes, at ready time or later, never as
    // this script loads.
    function field(t: EventTarget | null): boolean {
      if (looprail.modal && looprail.modal.openName()) return true;
      if (document.querySelector('.rl-ov:not([hidden])')) return true;
      return t instanceof Element && !!t.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [aria-modal="true"]');
    }

    // control is whether Enter belongs to the element: a button, a link or
    // anything else focusable, but the trail's body.
    function control(t: EventTarget | null): boolean {
      return t instanceof Element && !!t.closest('button, a[href], summary, [role="button"], [role="separator"], [tabindex]:not(.lp-body)');
    }

    function openPanel(): void {
      const o = TM.reopen(P.collapsed(), phone(), P.sheet());
      if (o.open) P.open();
      if (o.sheet) P.sheet(o.sheet);
    }

    function key(e: KeyboardEvent): void {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.body.dataset.mode !== 'line' || !ui || field(e.target)) return;
      const input = ui.input;
      const collapsed = P.collapsed();
      const p = TM.press(chord, e.key, Date.now(), {
        collapsed,
        searching: !!(Q.q || input.value),
        selected: !!T.selected(),
        control: control(e.target),
      });
      chord = p.chord;
      switch (p.act) {
        case 'panel':
          if (collapsed) openPanel();
          else P.collapse();
          break;
        case 'search':
          openPanel();
          input.focus();
          input.select();
          break;
        case 'fold':
          T.toggle();
          break;
        case 'chord':
          break;
        case 'next':
          next(1);
          break;
        case 'prev':
          next(-1);
          break;
        case 'clear':
          clear();
          break;
        case 'unselect':
          T.unselect();
          break;
        case 'down':
          T.step(1);
          break;
        case 'up':
          T.step(-1);
          break;
        case 'top':
          T.step(-Infinity);
          T.top();
          break;
        case 'wait':
          break;
        case 'bottom':
          T.step(Infinity);
          T.bottom();
          break;
        case 'open':
          T.open();
          break;
        case 'back':
          T.move(-1);
          break;
        case 'forth':
          T.move(1);
          break;
        case '':
          return;
      }
      e.preventDefault();
    }

    document.addEventListener('keydown', key);
    document.addEventListener('looprail-trail', () => {
      build();
      if (!Q.q) return;
      if (sig() !== Q.sig) {
        run(Q.q);
        return;
      }
      mark();
    });
  });
}
