// live-trail-episodes is the Episodes view of the trail (live-trail):
// each episode a header that says once what ran, its shape, name, step id
// as crumbs, run, inputs, state and time, or its summary once it settled,
// with its rows under it as short lines, the time, the type, the text and
// how it ended, and the episodes inside it nested under it. The top three
// levels of headers stick. A for_each's quiet items fold into one line per
// group, a send-back is a divider after the run that sent it, and a failed
// output shows open, at most twelve lines. It builds its elements with
// looprail.dom, an opened thought or message as looprail.markdown renders
// it, and takes what each line says from looprail.trailModel. It draws
// only what the trail chose, and draws again only the top episodes that
// changed; the trail handles every data-act.
namespace looprail.trailEpisodes {
  type Episode = looprail.trail.Episode;

  looprail.kit.ready(() => {
    const T = looprail.trail;
    const TM = looprail.trailModel;
    const L = looprail.live;
    const F = looprail.format;
    const D = looprail.dom;

    // at is the marks of a line of the episode e: its key and its loop.
    function at(e: Episode): Record<string, string> {
      return { key: e.key, loop: String(e.loop) };
    }

    function chip(e: Episode, timed: boolean): HTMLElement {
      let t: HTMLElement | null = null;
      if (timed && e.started) {
        t = e.finished || !e.live ? D.el('span', { class: 'rl-time' }, F.elapsed(e.started, e.finished)) : D.el('span', { class: 'rl-time', dataset: { started: e.started } });
      }
      return D.el('span', { class: 'rl-st st-' + e.state }, D.el('span', { class: 'rl-stw' }, TM.stateWord(e, L.says)), t);
    }

    // name is the crumbs above the episode, the nearest one only below the
    // top, then its own name, which never gives way to them.
    function name(e: Episode): looprail.dom.Child[] {
      const c = TM.nameCrumbs(e);
      const h: HTMLElement[] = [];
      if (c.more) {
        h.push(D.el('button', { type: 'button', class: 'tr-cr', dataset: { act: 'scope', scope: c.more.key }, title: c.more.title }, '…'), D.el('span', { class: 'tr-sep' }, '▸'));
      }
      c.crumbs.forEach((x) => {
        h.push(
          D.el('button', { type: 'button', class: 'tr-cr', dataset: { act: 'scope', scope: x.key }, title: 'Show only ' + x.label }, x.label),
          D.el('span', { class: 'tr-sep' }, '▸'),
        );
      });
      return [h.length ? D.el('span', { class: 'tr-crumbs' }, h) : null, D.el('b', { class: 'tr-name' }, e.title)];
    }

    function header(e: Episode): HTMLElement {
      const d = e.depth;
      const stuck = TM.stick(d);
      const style: Record<string, string> = stuck ? { '--d': String(d), top: stuck.top + 'px', 'z-index': String(stuck.z) } : { '--d': String(d), position: 'relative' };
      const tw = TM.twisty(e)
        ? D.el(
            'button',
            { type: 'button', class: 'tr-tw', dataset: { act: 'fold' }, attrs: { 'aria-expanded': String(e.open), 'aria-label': (e.open ? 'Fold' : 'Open') + ' ' + e.title } },
            e.open ? '▾' : '▸',
          )
        : D.el('span', { class: 'tr-tw' });
      const said: HTMLElement[] = [];
      if (e.input) said.push(D.el('span', { class: 'tr-in' }, looprail.json.valueEl(e.given, { label: 'what ' + e.title + ' was given' })));
      if (e.summary) said.push(D.el('span', { class: 'tr-sum', title: e.summary }, e.summary));
      if (!said.length) said.push(D.el('span', { class: 'tr-in' }));
      return D.el(
        'div',
        {
          class: ['tr-h', 'st-' + e.state, e.old && 'is-old', !!e.item && e.item.stopped && 'is-stopped', !!e.summary && 'is-settled'],
          dataset: Object.assign(at(e), { ep: e.id, id: e.record || null }),
          style,
          title: TM.headTitle(e),
        },
        tw,
        T.shapeEl(e.kind, 20),
        name(e),
        e.many ? D.el('span', { class: 'tr-run' }, 'run ' + e.loop) : null,
        said,
        chip(e, !e.summary),
      );
    }

    function row(e: Episode, w: looprail.records.Row, d: number): HTMLElement {
      const t = T.tail(w);
      const tag = T.tag(w);
      const cls: (string | false)[] = ['tr-r', w.failed && 'is-bad', w.kind === 'thought' && 'is-think'];
      const marks = { class: cls, dataset: Object.assign({ id: w.id }, at(e)), style: { '--d': d }, title: w.type };
      const time = D.el('span', { class: 'tr-t' }, F.timeOfDay(w.began));
      if (w.kind === 'output') {
        const out = TM.outputLines(w, T.whole(w.id));
        return D.el(
          'div',
          marks,
          time,
          D.el('span', { class: 'lv-tag t-out' }, 'out'),
          D.el('span', { class: 'tr-x' }, T.text(w)),
          D.el('span', { class: 'tr-tail bad' }, '✗'),
          D.el('pre', { class: 'tr-pre' }, out.lines.join('\n')),
          out.toggle ? D.el('button', { type: 'button', class: 'tr-more', dataset: { act: 'all', row: w.id } }, out.toggle) : null,
        );
      }
      let x: looprail.dom.Child[];
      if (w.kind === 'thought' || w.kind === 'message') {
        const open = T.expanded(w.id);
        if (open) cls.push('is-open');
        x = [
          D.el(
            'button',
            { type: 'button', class: 'tr-op', dataset: { act: 'expand', row: w.id }, attrs: { 'aria-expanded': String(open), 'aria-label': (open ? 'Fold' : 'Open') + ' the ' + w.kind } },
            open ? '▾' : '▸',
          ),
          open ? looprail.markdown.container(w.text) : TM.quote(w.text),
        ];
      } else x = [TM.oneLine(w.text)];
      return D.el(
        'div',
        marks,
        time,
        D.el('span', { class: 'lv-tag ' + TM.tagClass(tag) }, tag),
        D.el('span', { class: 'tr-x' }, x),
        D.el('span', { class: 'tr-tail ' + t.cls }, t.text),
      );
    }

    // line is a line of an episode at depth d: its words, and the button of
    // its act, which acts on ep.
    function line(cls: string, d: number, words: string, ep?: Episode, act?: string | null): HTMLElement {
      return D.el(
        'div',
        { class: cls, style: { '--d': d } },
        words,
        act && ep ? [' ', D.el('button', { type: 'button', class: 'tr-more', dataset: { act, ep: ep.id } }, TM.actLabel(act))] : null,
      );
    }

    function rows(e: Episode): HTMLElement[] {
      const d = e.depth + 1;
      return TM.rowLines(e).map((l) => ('row' in l ? row(e, l.row, d) : line(l.cls, d, l.gap, e, l.act)));
    }

    function folds(e: Episode): HTMLElement[] {
      const d = e.depth + 1;
      const out = e.folds.map((g) => {
        const w = TM.foldWords(g);
        const words = [D.el('b', null, w.bold), w.calls];
        return D.el(
          'div',
          { class: 'tr-fold st-' + TM.foldState(g.group), style: { '--d': d } },
          g.eps ? D.el('button', { type: 'button', class: 'tr-more', dataset: { act: 'quiet', ep: e.id } }, '▸ ', words, ' · show') : words,
        );
      });
      if (e.refold) {
        out.push(D.el('div', { class: 'tr-fold', style: { '--d': d } }, D.el('button', { type: 'button', class: 'tr-more', dataset: { act: 'quiet', ep: e.id } }, '▴ fold ' + e.refold + ' again')));
      }
      return out;
    }

    // episode is the lines of an episode: its section, and the divider of
    // its send-back after it.
    function episode(e: Episode): HTMLElement[] {
      const sec = D.el('section', { class: ['tr-ep', e.open && 'is-open'] }, header(e));
      if (e.open) {
        const more = e.more ? [line('tr-gap', e.depth + 1, TM.count(e.more, 'more item') + ' not drawn.', e, 'more')] : [];
        const kids = [...folds(e), ...more, ...e.shown.flatMap(episode)];
        sec.append(...(e.forEach ? [...kids, ...rows(e)] : [...rows(e), ...kids]));
      }
      if (!e.back) return [sec];
      const back = D.el(
        'div',
        { class: 'tr-back', dataset: { key: e.key, loop: e.loop, back: e.id + '~back' }, style: { '--d': e.depth } },
        '↩ sent back to ' + e.back.to + ' (' + TM.backWords(e.back) + ') · the next run is a new episode',
      );
      return [sec, back];
    }

    T.view('episodes', {
      label: 'episodes',
      draw: (host, model) => {
        host.classList.add('tr-eps');
        const lines = model.roots.flatMap(episode);
        T.patch(host, lines.length ? lines : [D.el('p', { class: 'tr-empty' }, L.all().length ? 'No step has started yet.' : 'The run is starting.')]);
      },
    });
  });
}
