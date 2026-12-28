// live-trail-flat is the flat view of the trail (live-trail): the rows
// the trail chose, oldest first, as one table with the Ledger's seven
// columns: the time, the type, the step's kind, name and id, its inputs, and
// the text with how it ended. A call and its result, or a block, is one row.
// From 640 px of panel all seven show; narrower, the time, the type, a short
// step and the text, and the selected row opens to the rest; on a phone each
// row is two lines. A folded episode, a for_each's quiet group, a gap of
// rows not drawn and a send-back are a row each, and the step events are
// rows of their own once "hide step events" is off. It keeps the reader's
// view in localStorage. It builds its elements with looprail.dom, takes its
// lines and what each says from looprail.trailModel's entries, and appends
// a line that comes, leaving the lines drawn the same as they are. It
// draws only what the trail chose; the trail handles every data-act.
namespace looprail.trailFlat {
  type Episode = looprail.trail.Episode;

  // Line is what line draws a row of the table with.
  interface Line {
    at?: string | null;
    type: looprail.dom.Child;
    text: string;
    tail?: looprail.trail.Tail | null;
    cls?: (string | false)[];
    marks?: Record<string, string | null>;
    title?: string;
    open?: boolean;
  }

  looprail.kit.ready(() => {
    const T = looprail.trail;
    const TM = looprail.trailModel;
    const L = looprail.live;
    const R = looprail.records;
    const F = looprail.format;
    const D = looprail.dom;
    const WIDE = 640;
    const VIEW_KEY = 'looprail-trail-view';
    const STEPS_KEY = 'looprail-trail-steps';
    let hide = stored(STEPS_KEY) !== 'shown';
    let view = stored(VIEW_KEY) || 'episodes';
    let watched: Element | null = null;

    function stored(key: string): string | null {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    }
    function store(key: string, value: string): void {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* the choice lasts until the page reloads */
      }
    }
    // at is the marks of a line of the episode e: its key and its loop.
    function at(e: Episode): Record<string, string> {
      return { key: e.key, loop: String(e.loop) };
    }

    // id is the episode's step id from its crumbs, an item as [its label],
    // each part a button that scopes the trail to it; short keeps the last
    // step and its item.
    function id(e: Episode, short: boolean): looprail.dom.Child[] {
      const p = TM.idParts(e, short);
      const out: looprail.dom.Child[] = [p.lead || null];
      p.parts.forEach((x) => {
        out.push(x.slash ? '/' : null, D.el('button', { type: 'button', class: 'tr-cr', dataset: { act: 'scope', scope: x.key }, title: 'Show only ' + x.label }, x.words));
      });
      if (p.run) out.push(' ', D.el('span', { class: 'fl-run' }, p.run));
      return out;
    }

    function chip(source: string, kind: string, cls?: string): HTMLElement {
      return D.el('span', { class: ['fl-chip', 's-' + (source || 'looprail'), cls] }, (source || 'looprail') + ' ' + kind);
    }

    function given(e: Episode): HTMLElement {
      return looprail.json.valueEl(e.given, { label: 'what ' + e.title + ' was given' });
    }

    // more is what a narrow table leaves out of a row, shown under it when
    // it is selected.
    function more(e: Episode): HTMLElement {
      return D.el(
        'div',
        { class: 'fl-more' },
        D.el('span', { class: 'fl-mk' }, T.shapeEl(e.kind, 18), e.kind || null),
        D.el('b', null, TM.nameOf(e)),
        D.el('span', { class: 'fl-mid' }, id(e, false)),
        e.input ? D.el('span', { class: 'fl-min' }, given(e)) : null,
      );
    }

    // line is one row of the table: its marks, its type and its text, with
    // the step's columns from the episode e.
    function line(e: Episode, o: Line): HTMLElement {
      const when = TM.real(o.at);
      const cell = (cls: string | null, ...kids: looprail.dom.Child[]): HTMLElement => D.el('span', { class: cls || undefined, attrs: { role: 'cell' } }, kids);
      return D.el(
        'div',
        { class: ['fl-r', ...(o.cls || [])], dataset: Object.assign(at(e), o.marks || {}), title: o.title, attrs: { role: 'row' } },
        cell('fl-t', when ? F.timeOfDay(when) : null),
        cell('fl-ty', o.type),
        cell('fl-k', T.shapeEl(e.kind, 18)),
        cell('fl-n', TM.nameOf(e)),
        cell('fl-id', id(e, false)),
        cell('fl-s', id(e, true)),
        cell('fl-in', e.input ? given(e) : null),
        cell('fl-x', D.el('span', { class: 'fl-xt' }, o.text), o.tail ? [' ', D.el('span', { class: 'tr-tail ' + o.tail.cls }, o.tail.text)] : null),
        o.open ? more(e) : null,
      );
    }

    function row(e: Episode, w: looprail.records.Row, open: boolean): HTMLElement {
      const tail = T.tail(w);
      return line(e, {
        at: w.began,
        type: chip(w.source, w.kind, w.failed ? 'is-bad' : ''),
        text: TM.flatText(w),
        tail: tail.text ? tail : null,
        cls: [w.failed && 'is-bad', w.kind === 'thought' && 'is-think'],
        marks: { id: w.id },
        title: w.type,
        open,
      });
    }

    // of names the episode a gap is of: its step, and its run when it ran
    // more than once.
    function of(e: Episode, run: boolean): HTMLElement {
      return D.el('span', { class: 'fl-of' }, TM.nameOf(e) + (run && e.many ? ' r' + e.loop : ''));
    }

    function gap(e: Episode, words: string, act?: string | null, cls?: string): HTMLElement {
      return D.el(
        'div',
        { class: ['fl-gap', cls] },
        words,
        act ? [' ', D.el('button', { type: 'button', class: 'tr-more', dataset: { act, ep: e.id } }, TM.actLabel(act))] : null,
        ' ',
        of(e, true),
      );
    }

    // head is the marks of an episode's own lines: its header's id, and its
    // record's when it has one.
    function head(e: Episode): Record<string, string | null> {
      return { ep: e.id, id: e.record || null };
    }

    // draw is a line of the table, as entries lists it.
    function draw(x: looprail.trailModel.Entry): HTMLElement {
      const e = x.e;
      switch (x.is) {
        case 'start':
          return line(e, { at: x.at, type: chip('looprail', 'step'), text: 'running', cls: ['is-step'], marks: head(e), open: x.open });
        case 'folded':
          return line(e, {
            at: x.at,
            type: [
              D.el('button', { type: 'button', class: 'tr-tw', dataset: { act: 'fold' }, attrs: { 'aria-expanded': 'false', 'aria-label': 'Open ' + e.title } }, '▸'),
              D.el('span', { class: 'fl-chip is-fold' }, 'folded'),
            ],
            text: x.words,
            cls: ['is-folded', 'st-' + e.state, e.old && 'is-old'],
            marks: x.marked ? head(e) : {},
            title: 'Folded: open it to list its rows',
            open: x.open,
          });
        case 'fold': {
          const w = TM.foldWords(x.fold);
          const words = [D.el('b', null, w.bold), w.calls];
          return D.el(
            'div',
            { class: 'fl-gap is-fold st-' + TM.foldState(x.fold.group) },
            x.fold.eps ? D.el('button', { type: 'button', class: 'tr-more', dataset: { act: 'quiet', ep: e.id } }, '▸ ', words, ' · show') : words,
            ' ',
            of(e, false),
          );
        }
        case 'refold':
          return D.el('div', { class: 'fl-gap is-fold' }, D.el('button', { type: 'button', class: 'tr-more', dataset: { act: 'quiet', ep: e.id } }, '▴ fold ' + x.n + ' again'), ' ', of(e, false));
        case 'gap':
          return gap(e, x.words, x.act, x.bad ? 'is-bad' : '');
        case 'row':
          return row(e, x.row, x.open);
        case 'end':
          return line(e, { at: x.at, type: chip('looprail', 'step'), text: x.words, cls: ['is-step'], marks: { id: e.record || null } });
        case 'back':
          return D.el(
            'div',
            { class: 'fl-back', dataset: Object.assign(at(e), { back: e.id + '~back' }) },
            '↩ ' + TM.nameOf(e) + (e.many ? ' r' + e.loop : '') + ' sent the run back to ' + x.back.to + ' (' + TM.backWords(x.back) + ')',
          );
      }
    }

    // fit marks the table wide when the panel is: the panel, not the window,
    // is what its columns share.
    function fit(host: HTMLElement): void {
      const lp = host.closest('.lp') || host;
      const wide = lp.getBoundingClientRect().width >= WIDE;
      host.classList.toggle('is-wide', wide);
      if (watched !== lp && typeof ResizeObserver !== 'undefined') {
        watched = lp;
        new ResizeObserver(() => {
          const h = document.querySelector<HTMLElement>('.lp .tr-host.fl');
          if (h) fit(h);
        }).observe(lp);
      }
    }

    function skeleton(host: HTMLElement): void {
      host.classList.add('fl');
      const col = (cls: string | null, words: string): HTMLElement => D.el('span', { class: cls || undefined, attrs: { role: 'columnheader' } }, words);
      host.replaceChildren(
        D.el(
          'div',
          { class: 'fl-top' },
          D.el(
            'div',
            { class: 'fl-bar' },
            D.el('label', { class: 'fl-steps' }, D.el('input', { type: 'checkbox', dataset: { fl: 'steps' } }), ' hide step events'),
            D.el('span', { class: 'fl-hint' }, 'Drag the trail to 640 px or wider for every column.'),
          ),
          D.el(
            'div',
            { class: 'fl-r fl-hd', attrs: { role: 'row' } },
            col(null, 'time'),
            col(null, 'type'),
            col('fl-k', 'kind'),
            col('fl-n', 'name'),
            col('fl-id', 'step.id'),
            col('fl-s', 'step'),
            col('fl-in', 'inputs'),
            col(null, 'text'),
          ),
        ),
        D.el('div', { class: 'fl-rows', attrs: { role: 'rowgroup' } }),
      );
      host.setAttribute('role', 'table');
      host.setAttribute('aria-label', 'The rows of the run, oldest first');
    }

    T.view('flat', {
      label: 'flat',
      draw: (host, model) => {
        if (!host.classList.contains('fl')) skeleton(host);
        fit(host);
        const steps = D.one(host, '[data-fl="steps"]', HTMLInputElement);
        if (steps) steps.checked = hide;
        const sel = T.selected();
        const lines = TM.entries(model.list, {
          hide,
          selRow: sel && !sel.header ? sel.id : null,
          selEp: sel && sel.header ? sel.key + '~' + sel.loop : null,
          says: L.says,
          error: (key, loop) => {
            const st = R.status(key, loop);
            return (st && st.error) || '';
          },
        }).map(draw);
        const list = D.one(host, '.fl-rows');
        if (list) T.patch(list, lines.length ? lines : [D.el('p', { class: 'tr-empty' }, L.all().length ? 'No step has started yet.' : 'The run is starting.')]);
      },
    });

    document.addEventListener('change', (e) => {
      const t = D.asInput(e.target);
      if (!t || !t.matches('.lp [data-fl="steps"]')) return;
      hide = t.checked;
      store(STEPS_KEY, hide ? '' : 'shown');
      T.repaint();
    });
    document.addEventListener('looprail-trail', (e) => {
      const d = e.detail;
      if (d.view !== view) {
        view = d.view;
        store(VIEW_KEY, view);
      }
    });
    if (view === 'flat') T.show('flat');
  });
}
