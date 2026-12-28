// live-design.js draws the looprail of the live page from the run's design
// event, before the page's other scripts start: the identity line and the
// description in the header, and one view as
// looprail render draws a file, with its overview, the outline of its
// steps, the detail, Setup, a card for each step and the step data. The
// page's scripts read them as they read a rendered page, and the Line view
// gets its steps straight from the design through looprail.design. What the design does not say, such as what a step
// reads and writes, its scripts or its looprail's inputs, the page does not
// show. Each brief the design names is read from content before the page
// starts, so a step's details show its text.
//
// TestThePageReadsWhatItConsumesOfTheDesign in front/parity reads this
// file for each field of the design the page consumes, as a dot and its
// name, so it reads each field of the design as one.
namespace looprail.design {
  // Runs is the looprail a looprail step runs, as the design event names
  // it: the fields of the DesignRuns of protocol/events the page reads.
  export interface Runs {
    looprail: string;
    path: string;
    state?: LooprailDesignState[];
    state_outputs?: Record<string, string>;
  }

  // Step is a step of the design event: what Std.DesignStep declares, and
  // the fields of the DesignStep of protocol/events only the Expert page
  // reads.
  export interface Step extends Std.DesignStep {
    brief?: string;
    max_loops?: number;
    agents?: string[];
    runtime?: string;
    state?: string[];
    state_file?: boolean;
    runs?: Runs;
  }

  // Llm is a model an agent's session tries: the DesignLLM of
  // protocol/events.
  export interface Llm {
    provider?: string;
    model?: string;
    command?: string[];
  }

  // Agent is a named agent of the design: the DesignAgent of protocol/events.
  export interface Agent {
    name: string;
    lifetime: string;
    llm: Llm[];
    files: string[];
  }

  // Design is the design event as the page reads it: what Std.Design
  // declares, but its event, which the server's message names by its
  // type, and the fields of the Design of protocol/events only the Expert
  // page reads.
  export interface Design extends Omit<Std.Design, 'event' | 'steps'> {
    steps: Step[];
    agents?: Agent[];
    state?: LooprailDesignState[];
  }

  // Node is a step as the page draws it: its id, its parent, its layer
  // among the steps beside it, its place in the design and the steps of a
  // looprail step inside it.
  interface Node {
    d: Step;
    id: string;
    path: string;
    name: string;
    kind: string;
    at: number;
    kids: Node[];
    layer: number;
    parent: Node | null;
  }

  // Drawn is the design as model gives it: the design, its top level,
  // every step in the order the page lists them, and each step by its
  // path.
  interface Drawn {
    d: Design;
    top: Node[];
    order: Node[];
    byPath: Map<string, Node>;
  }

  // Brief is a brief the page read, or why it could not.
  interface Brief {
    text?: string;
    error?: string;
  }

  const L = looprail.live;
  const K = looprail.kit;
  const { el, frag } = looprail.dom;
  const VIEW = 'overview';
  // The ids the page's own elements take, which no step may: pageIDs in
  // render/model.go without the icons, which a Go test keeps the same.
  const TAKEN = [
    'index', VIEW, 'prev', 'next', 'counter', 'picker', 'arrow', 'arrow-fail', 'arrow-hot',
    'runbar', 'requests', 'theme-open', 'theme-dialog', 'thm-title', 'thm-mode', 'thm-mode-hint', 'thm-style', 'thm-vision', 'thm-vision-hint', 'lrpick',
    'lrq-title', 'lrq-panel', 'lrq-error', 'lrq-text', 'lrq-fix', 'lrc-title', 'lrc-sub', 'lrm-title', 'lrm-sub', 'lio-title', 'lop-box',
    'rout-title', 'runkill-title', 'runkill-words', 'signal-title', 'signal-words',
  ];

  function slug(text: string): string {
    const s = String(text).replace(/[^A-Za-z0-9._-]/g, '_');
    return s || '_';
  }
  function last(path: string): string {
    const i = path.lastIndexOf('/');
    return i < 0 ? path : path.slice(i + 1);
  }
  function up(path: string): string {
    const i = path.lastIndexOf('/');
    return i < 0 ? '' : path.slice(0, i);
  }
  function count(n: number, one: string): string {
    return n + ' ' + one + (n === 1 ? '' : 's');
  }

  // model is the design as the page draws it: each step with its id, its
  // parent, the steps it needs and its on_fail by id, its layer among the
  // steps beside it, and the steps of a looprail step inside it, every
  // level in the order its steps run.
  function model(d: Design): Drawn {
    const ids = new Set(TAKEN.concat(Array.from(document.querySelectorAll('[id]')).map((e) => e.id)));
    const byPath = new Map<string, Node>();
    const all: Node[] = [];
    (d.steps || []).forEach((ds, i) => {
      const base = 'step-' + ds.step.split('/').map(slug).join('.');
      let id = base;
      for (let n = 2; ids.has(id); n++) id = base + '-' + n;
      ids.add(id);
      const s: Node = { d: ds, id, path: ds.step, name: last(ds.step), kind: ds.kind, at: i, kids: [], layer: 0, parent: null };
      byPath.set(ds.step, s);
      all.push(s);
    });
    const top: Node[] = [];
    all.forEach((s) => {
      const p = byPath.get(up(s.path));
      if (p) {
        s.parent = p;
        p.kids.push(s);
      } else top.push(s);
    });
    function level(steps: Node[]): Node[] {
      const here = new Set(steps.map((s) => s.path));
      const memo = new Map<string, number>();
      function layer(s: Node, seen: Set<string>): number {
        const known = memo.get(s.path);
        if (known !== undefined) return known;
        if (seen.has(s.path)) return 0;
        seen.add(s.path);
        let l = 0;
        (s.d.needs || []).forEach((n) => {
          const t = byPath.get(n);
          if (t && here.has(n)) l = Math.max(l, layer(t, seen) + 1);
        });
        memo.set(s.path, l);
        return l;
      }
      steps.forEach((s) => {
        s.layer = layer(s, new Set());
      });
      // As render orders a level: by layer, then near the steps each needs.
      const out = steps.slice().sort((a, b) => a.layer - b.layer || a.at - b.at);
      const at = new Map<string, number>();
      const rank = (s: Node): number => {
        const ns = (s.d.needs || []).filter((n) => at.has(n));
        return (ns.reduce((sum, n) => sum + (at.get(n) || 0), 0) / Math.max(1, ns.length)) | 0;
      };
      for (let i = 0; i < out.length; ) {
        let j = i;
        while (j < out.length && out[j].layer === out[i].layer) j++;
        const group = out.slice(i, j).map((s, k) => ({ s, k, r: rank(s) }));
        group.sort((a, b) => a.r - b.r || a.k - b.k);
        group.forEach((g, k) => {
          out[i + k] = g.s;
          at.set(g.s.path, k);
        });
        i = j;
      }
      out.forEach((s) => {
        s.kids = level(s.kids);
      });
      return out;
    }
    const steps = level(top);
    const order: Node[] = [];
    function walk(list: Node[]): void {
      list.forEach((s) => {
        order.push(s);
        walk(s.kids);
      });
    }
    walk(steps);
    return { d, top: steps, order, byPath };
  }

  // The views below are drawn as nodes, with the text between their
  // blocks, NL, that render writes between them too.
  const NL = '\n';
  type Child = looprail.dom.Child;

  function ref(m: Drawn, path: string): HTMLElement {
    const s = m.byPath.get(path);
    return s ? el('a', { href: '#' + s.id }, el('code', null, s.name)) : el('code', null, last(path));
  }
  // joined is each of parts with sep between them.
  function joined(parts: Child[], sep: () => Child): Child[] {
    return parts.map((x, i) => (i ? [sep(), x] : x));
  }
  function refs(m: Drawn, paths: string[]): Child[] {
    return joined(
      paths.map((p) => ref(m, p)),
      () => ', ',
    );
  }
  function dl(rows: [string, Child][]): HTMLElement {
    return el('dl', null, joined(rows.map((r) => [el('dt', null, r[0]), NL, el('dd', null, r[1])]), () => NL));
  }
  function pill(kind: string): HTMLElement {
    return el('span', { class: 'pill k-' + kind }, K.iconEl(kind), kind);
  }
  function code(words: string): HTMLElement {
    return el('code', null, words);
  }
  function note(words: string): HTMLElement {
    return el('span', { class: 'note' }, words);
  }

  // ahead is whether a gate's on_fail goes on to a step after it.
  function ahead(m: Drawn, s: Node): boolean {
    const to = s.d.on_fail ? m.byPath.get(s.d.on_fail) : undefined;
    return !!to && to.at > s.at;
  }

  function flowRows(m: Drawn, s: Node): [string, Child][] {
    const rows: [string, Child][] = [];
    const sibs = s.parent ? s.parent.kids : m.top;
    const needs = s.d.needs || [];
    if (needs.length) rows.push(['needs', refs(m, needs)]);
    const then = sibs.filter((t) => (t.d.needs || []).indexOf(s.path) >= 0).sort((a, b) => a.at - b.at);
    if (then.length) rows.push(['then', refs(m, then.map((t) => t.path))]);
    if (s.d.for_each) rows.push(['for_each', code(s.d.for_each)]);
    if (s.d.on_fail) {
      const why = ahead(m, s) ? 'a rejection goes on to this step, and the run then returns to the gate' : 'a failure sends the run back to this step';
      rows.push(['on_fail', [ref(m, s.d.on_fail), ' ', note(why)]]);
    }
    return rows;
  }

  function crumbs(m: Drawn, s: Node): Child[] {
    const out = [{ id: VIEW, name: m.d.looprail }];
    const chain: Node[] = [];
    for (let p = s.parent; p; p = p.parent) chain.unshift(p);
    chain.forEach((p) => {
      out.push({ id: p.id, name: p.name + ' (' + (p.d.runs ? p.d.runs.looprail : p.name) + ')' });
    });
    return joined(
      out.map((c) => el('a', { href: '#' + c.id }, c.name)),
      () => el('span', { class: 'sep', attrs: { 'aria-hidden': 'true' } }, '\u203a'),
    );
  }

  // sec is a section of a card: its heading, then parts, each a line.
  function sec(cls: string, heading: string, ...parts: Child[]): HTMLElement {
    return el('section', { class: cls }, NL, el('h3', null, heading), NL, parts);
  }

  function card(m: Drawn, s: Node, briefs: Map<string, Brief>): HTMLElement {
    const d = s.d;
    const secs: Child[] = [NL];
    const flow = flowRows(m, s);
    if (flow.length) secs.push(sec('sec', 'Flow', dl(flow), NL), NL);
    if (d.runs) {
      secs.push(
        sec(
          'sec run',
          'Runs a looprail',
          el(
            'div',
            { class: 'runhead' },
            el('code', { class: 'inname' }, d.runs.looprail),
            d.runs.path ? el('span', { class: 'path' }, d.runs.path) : null,
            el('span', { class: 'type' }, count(s.kids.length, 'step')),
          ),
          NL,
          d.for_each ? [el('p', { class: 'idesc' }, 'Once for each item of ', code(d.for_each), ', all at the same time.'), NL] : null,
          s.kids.length ? [el('p', { class: 'open' }, el('a', { class: 'btn', href: '#' + s.kids[0].id }, 'Open its first step \u2192')), NL] : null,
        ),
        NL,
      );
    }
    if (d.brief) {
      const b = briefs.get(d.brief) || { error: 'it was not read' };
      const text = b.text || '';
      const shown = b.error
        ? el('p', { class: 'empty' }, 'The page could not read the brief: ' + b.error)
        : text.trim()
          ? el('pre', { class: 'brieftext' }, text)
          : el('p', { class: 'empty' }, 'The brief file is empty.');
      secs.push(sec('sec brief', 'Brief', el('p', { class: 'path' }, d.brief), NL, shown, NL), NL);
    }
    const conf: [string, Child][] = [];
    if (d.runtime) conf.push(['runtime', code(d.runtime)]);
    for (const a of d.agents || []) conf.push(['agent', [code(a), ' ', note('a named agent')]]);
    if (conf.length) secs.push(sec('sec', 'Configuration', dl(conf), NL), NL);
    return el(
      'article',
      { class: 'card k-' + s.kind, id: s.id, dataset: { path: s.path } },
      NL,
      el('nav', { class: 'crumbs', attrs: { 'aria-label': 'Looprails this step sits in' } }, crumbs(m, s)),
      NL,
      el(
        'div',
        { class: 'chead' },
        el('h2', { class: 'name' }, s.name),
        pill(s.kind),
        d.for_each ? el('span', { class: 'pill foreach', title: 'for_each ' + d.for_each }, K.iconEl('foreach'), 'for_each') : null,
      ),
      NL,
      d.description ? [el('p', { class: 'desc' }, d.description), NL] : null,
      el('div', { class: 'secs' }, secs),
      NL,
    );
  }

  function outline(list: Node[]): Child[] {
    return joined(
      list.map((s) => {
        const text = (s.name + ' ' + (s.d.description || '')).toLowerCase();
        const a = el('a', { class: 'entry k-' + s.kind, href: '#' + s.id, title: s.d.description || '' }, K.iconEl(s.kind), el('span', { class: 'nm' }, s.name), el('span', { class: 'kd' }, s.kind));
        const dataset = { id: s.id, path: s.path, text, reads: '' };
        if (s.kids.length) return el('li', { class: 'group', dataset }, NL, el('details', null, el('summary', null, a), NL, el('ul', null, outline(s.kids), NL)));
        return el('li', { dataset }, a);
      }),
      () => NL,
    );
  }

  function stepdata(m: Drawn, list: Node[]): Child[] {
    return joined(
      list.map((s) => {
        const note = [s.d.runs ? 'runs ' + s.d.runs.looprail : '', s.d.for_each ? 'for_each' : ''].filter(Boolean).join(', ');
        const needs = known(m, s.d.needs || []);
        const fail = s.d.on_fail ? m.byPath.get(s.d.on_fail) : undefined;
        return el(
          'li',
          {
            dataset: {
              id: s.id,
              name: s.name,
              kind: s.kind,
              layer: s.layer,
              path: s.path,
              note: note || null,
              needs: needs.length ? needs.map((n) => n.id + ' ').join('') : null,
              fail: fail ? fail.id : null,
              failLabel: fail ? 'on_fail' : null,
              foreach: !!s.d.for_each,
            },
          },
          s.kids.length ? el('ol', null, stepdata(m, s.kids), NL) : null,
        );
      }),
      () => NL,
    );
  }

  // known are the steps of the design at paths, leaving out a path it
  // does not hold.
  function known(m: Drawn, paths: string[]): Node[] {
    const out: Node[] = [];
    paths.forEach((p) => {
      const s = m.byPath.get(p);
      if (s) out.push(s);
    });
    return out;
  }

  // SHOWN is how many of an agent's files show before its +N more chip.
  const SHOWN = 5;

  // badge is the agent's steps in its header: unused, or a button that
  // shows the links to the steps that name it.
  function badge(m: Drawn, name: string): { head: HTMLElement; list: Child } {
    const on = m.order.filter((s) => (s.d.agents || []).indexOf(name) >= 0);
    if (!on.length) return { head: el('span', { class: 'sbadge' }, 'unused'), list: null };
    return {
      head: el('button', { class: 'sbadge on', type: 'button', attrs: { 'aria-expanded': 'false' }, title: on.map((s) => s.path).join(', ') }, count(on.length, 'step')),
      list: [
        el(
          'p',
          { class: 'used', hidden: true },
          'Used by ',
          joined(
            on.map((s) => el('a', { href: '#' + s.id }, code(s.path))),
            () => ', ',
          ),
        ),
        NL,
      ],
    };
  }

  // shared is the folder every path sits in, with its last slash.
  function shared(paths: string[]): string {
    if (!paths.length) return '';
    let dir = up(paths[0]) + '/';
    paths.forEach((p) => {
      while (dir && p.indexOf(dir) !== 0) dir = dir.length > 1 ? up(dir.slice(0, -1)) + '/' : '';
    });
    return dir;
  }

  // sources are the files that define the agent: their folder once, cut in
  // the middle when it does not fit, then a chip for each file below it,
  // .toml dropped, the first SHOWN and a +N more chip for the rest. Files
  // that share no folder draw no folder line.
  function sources(d: Design, files: string[]): Child {
    if (!files.length) return null;
    const dir = shared(files);
    const cut = Math.max(0, dir.length - 28);
    const chips = files.map((f, i) => {
      const own = f === d.path;
      const rest = f.slice(dir.length).replace(/\.toml$/, '');
      return el('li', { hidden: i >= SHOWN }, el('code', { class: ['schip', own && 'own'], title: own ? f + ': this looprail' : f }, rest));
    });
    return [
      el(
        'div',
        { class: 'ssrc' },
        NL,
        dir ? [el('p', { class: 'sdir', title: dir }, el('span', { class: 'sdir-a' }, dir.slice(0, cut)), el('span', { class: 'sdir-b' }, dir.slice(cut))), NL] : null,
        el('ul', { class: 'schips' }, chips, files.length > SHOWN ? el('li', null, el('button', { class: 'schip more', type: 'button' }, '+' + (files.length - SHOWN) + ' more')) : null),
        NL,
      ),
      NL,
    ];
  }

  // models are the agent's llm rows on one line, in the order a session
  // tries them.
  function models(llm: Llm[]): Child {
    if (!llm.length) return null;
    return [
      el(
        'p',
        { class: 'sllm' },
        joined(
          llm.map((l) => [l.command ? [code(l.command.join(' ')), ' / '] : (l.provider || '') + ' / ', l.model ? code(l.model) : note("the harness's default")]),
          () => el('span', { class: 'sarrow', attrs: { 'aria-hidden': 'true' } }, '\u2192'),
        ),
      ),
      NL,
    ];
  }

  // The buttons of the agents' cards: +N more shows the rest of the files,
  // and a steps badge the links to the steps.
  document.addEventListener('click', (e) => {
    const t = e.target;
    const b = t instanceof Element ? t.closest('.setup .schip.more, .setup .sbadge.on') : null;
    if (!b) return;
    const item = b.closest('.sitem');
    if (!item) return;
    if (b.classList.contains('more')) {
      item.querySelectorAll('.schips > li[hidden]').forEach((li) => li.removeAttribute('hidden'));
      const li = b.closest('li');
      if (li) li.remove();
      return;
    }
    const used = item.querySelector('.used');
    const open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(open));
    if (used) used.toggleAttribute('hidden', !open);
  });

  function setup(m: Drawn): HTMLElement {
    const d = m.d;
    const agents = d.agents || [];
    const limits = d.limits || {};
    const th = (words: string) => el('th', null, words);
    const td = (cls: string, ...kids: Child[]) => el('td', { class: cls }, kids);
    return el(
      'section',
      { class: 'setup', dataset: { el: 'setup' }, attrs: { 'aria-label': 'How the looprail is set up to run' } },
      NL,
      el('h2', null, 'Setup'),
      NL,
      el('p', { class: 'desc' }, 'Agents and concurrency limits this run is designed with.'),
      NL,
      el(
        'div',
        { class: 'group sagents' },
        NL,
        el('h3', null, 'Named agents'),
        NL,
        agents.length
          ? [
              el(
                'ul',
                { class: 'list' },
                NL,
                joined(
                  agents.map((a) => {
                    const u = badge(m, a.name);
                    return el(
                      'li',
                      { class: 'sitem', dataset: { agent: a.name } },
                      NL,
                      el('div', { class: 'inhead' }, el('code', { class: 'inname' }, a.name), el('span', { class: 'stag' }, 'lifetime ' + a.lifetime), u.head),
                      NL,
                      sources(d, a.files || []),
                      models(a.llm || []),
                      u.list,
                    );
                  }),
                  () => NL,
                ),
                NL,
              ),
              NL,
            ]
          : [el('p', { class: 'empty' }, 'Defines no named agent.'), NL],
      ),
      NL,
      el(
        'div',
        { class: 'group slimits' },
        NL,
        el('h3', null, 'Limits'),
        NL,
        el(
          'div',
          { class: 'stable' },
          el(
            'table',
            { class: 'limits' },
            NL,
            el('thead', null, el('tr', null, th('Key'), th('max_parallel'), th('Where it comes from'), th('In use'), th('Waiting'))),
            NL,
            el(
              'tbody',
              null,
              Object.keys(limits)
                .sort()
                .map((k) => {
                  const n = limits[k];
                  return [
                    NL,
                    el(
                      'tr',
                      { dataset: { limit: k, max: n } },
                      el('td', null, code(k)),
                      td('lmax', n),
                      td('lsrc', "from the looprail's files"),
                      td('luse', '0'),
                      td('lwait', '0'),
                    ),
                  ];
                }),
              NL,
            ),
            NL,
          ),
        ),
        NL,
        el('p', { class: 'from' }, 'A key with no cap lets every step that counts against it run at once.'),
        NL,
      ),
      NL,
    );
  }

  function kindCounts(m: Drawn): Child[] {
    const counts: { kind: string; n: number }[] = [];
    const at = new Map<string, number>();
    m.order.forEach((s) => {
      let i = at.get(s.kind);
      if (i === undefined) {
        i = counts.length;
        at.set(s.kind, i);
        counts.push({ kind: s.kind, n: 0 });
      }
      counts[i].n++;
    });
    return counts.map((c) => [' ', el('span', { class: 'pill k-' + c.kind }, K.iconEl(c.kind), c.kind + ' ', el('b', null, c.n))]);
  }

  // chip is a path chip of the header: a button live-where.js copies the
  // path of, and live.js fills and shows once the path is known.
  function chip(name: string, what: string): HTMLElement {
    return el('button', { type: 'button', class: 'pathchip', dataset: { chip: name, what }, hidden: true }, name);
  }

  // head is the header of the looprail, in its two places: the title, the
  // run's title once it has one, else the looprail's name, which live.js
  // fills, with the path chips of the looprail file, the run folder and
  // the checkpoint, for the title row; and the looprail's name with the
  // short run id, then the description on one line, which a click opens
  // in full, under the title row. The selector of the views, in the title
  // row's right, is the server's, as on the Simple page.
  function head(d: Design): { title: HTMLElement; under: Child[] } {
    const title = el(
      'div',
      { class: 'title vtitle', dataset: { view: VIEW } },
      NL,
      el(
        'div',
        { class: 'idline' },
        el('span', { class: 'titlewrap' }, el('h1', null, el('span', { class: 'runtitle untitled' }, d.looprail))),
        el(
          'span',
          { class: 'runchips', attrs: { role: 'group', 'aria-label': 'Where the run is' }, hidden: true },
          chip('toml', 'the looprail file'),
          chip('run', 'the run folder'),
          chip('checkpoint', 'the checkpoint'),
          el('span', { class: 'chiptip', attrs: { role: 'tooltip' }, hidden: true }),
          el('span', { class: 'chipsaid', attrs: { role: 'status' } }),
        ),
      ),
      NL,
    );
    const under: Child[] = [
      el(
        'p',
        { class: 'lrline', dataset: { view: VIEW } },
        el('a', { class: 'lrname', href: '#' + VIEW + '~line', title: 'Show the line' }, d.looprail),
        el('span', { class: 'runid', hidden: true }, el('span', { class: 'runsep', attrs: { 'aria-hidden': 'true' } }, ' /'), ' ', el('code')),
      ),
    ];
    if (d.description)
      under.push(NL, el('p', { class: 'lead', dataset: { view: VIEW }, title: d.description, attrs: { tabindex: '0', role: 'button', 'aria-expanded': 'false' } }, d.description));
    return { title, under };
  }

  function view(m: Drawn, briefs: Map<string, Brief>): HTMLElement {
    const d = m.d;
    const name = d.looprail;
    const n = m.order.length;
    const kbd = (k: string) => el('kbd', null, k);
    const btn = (cls: string) => ({ class: cls, type: 'button' as const });
    return el(
      'div',
      { class: 'view', dataset: { view: VIEW, name } },
      NL,
      el(
        'section',
        { class: 'overview', id: VIEW, attrs: { 'aria-label': 'Overview of ' + name } },
        NL,
        el('h2', null, 'Overview'),
        NL,
        d.description ? [el('p', { class: 'desc' }, d.description), NL] : null,
        d.path ? [el('p', { class: 'path' }, d.path), NL] : null,
        el('p', { class: 'counts' }, el('span', { class: 'total' }, count(n, 'step')), kindCounts(m)),
        NL,
        n ? [el('p', { class: 'start js-only' }, el('a', { class: 'btn primary', href: '#' + m.order[0].id }, 'Start stepping \u2192')), NL] : null,
        el('div', { class: 'inputs' }),
        NL,
      ),
      NL,
      el(
        'div',
        { class: 'app' },
        NL,
        el(
          'nav',
          { class: 'outline js-only', dataset: { el: 'outline' }, attrs: { 'aria-label': 'Outline of the steps of ' + name } },
          NL,
          el(
            'button',
            { ...btn('btn panebtn js-only'), dataset: { pane: 'left' }, attrs: { 'aria-pressed': 'true', 'aria-label': 'Hide Steps' }, title: 'Hide Steps' },
            looprail.dom.svg(
              'svg',
              { class: 'paneic', viewBox: '0 0 16 16', 'aria-hidden': 'true' },
              looprail.dom.svg('rect', { x: '2', y: '3', width: '12', height: '10', rx: '1.5' }),
              looprail.dom.svg('path', { d: 'M6 3v10' }),
            ),
          ),
          NL,
          el(
            'div',
            { class: 'filterbar' },
            el('input', { type: 'search', class: 'filter', placeholder: 'Filter steps', attrs: { 'aria-label': 'Filter the steps by name, description or brief', autocomplete: 'off' } }),
          ),
          NL,
          el('ul', { class: 'tree' }, NL, outline(m.top), NL),
          NL,
          el('p', { class: 'empty nomatch', hidden: true }, 'No step matches.'),
          NL,
        ),
        NL,
        el(
          'aside',
          { class: 'detail js-only', dataset: { el: 'detail' }, attrs: { 'aria-label': 'Selected step' } },
          NL,
          el(
            'div',
            { class: 'detail-tools' },
            el('button', btn('btn detail-back'), '\u2039 Back'),
            el('button', { ...btn('btn'), dataset: { panel: true }, attrs: { 'aria-expanded': 'false' } }, 'Show steps'),
          ),
          el('div', { class: 'panel' }),
          NL,
          el(
            'p',
            { class: 'keys' },
            kbd('\u2190'),
            ' ',
            kbd('\u2192'),
            ' or ',
            kbd('k'),
            ' ',
            kbd('j'),
            ' step through, ',
            kbd('Esc'),
            ' goes back to the list, ',
            kbd('/'),
            ' filters the steps.',
          ),
          NL,
        ),
        NL,
      ),
      NL,
      setup(m),
      NL,
      el(
        'section',
        { class: 'cards', attrs: { 'aria-label': 'Every step of ' + name } },
        NL,
        el('h2', { class: 'cardshead' }, 'Steps'),
        NL,
        joined(
          m.order.map((s) => card(m, s, briefs)),
          () => NL,
        ),
        NL,
      ),
      NL,
      el('ol', { class: 'stepdata', hidden: true }, NL, stepdata(m, m.top), NL),
      NL,
    );
  }

  // line is the looprail as the Line view draws it.
  function line(m: Drawn, briefs: Map<string, Brief>): LooprailDesignLooprail {
    let at = 0;
    const steps: LooprailDesignStep[] = [];
    m.order.forEach((s) => {
      const d = s.d;
      const b = d.brief ? briefs.get(d.brief) : undefined;
      const fail = d.on_fail ? m.byPath.get(d.on_fail) : undefined;
      const t: LooprailDesignStep = {
        id: s.id,
        name: s.name,
        kind: s.kind,
        parent: s.parent ? s.parent.id : null,
        layer: s.layer,
        at: at++,
        desc: d.description || '',
        path: s.path,
        needs: known(m, d.needs || []).map((n) => n.id),
        note: d.runs ? 'runs ' + d.runs.looprail : '',
        forEach: !!d.for_each,
      };
      if (fail) t.onFail = { to: fail.id, loops: d.max_loops ?? null };
      if (d.runs) t.runs = d.runs.looprail;
      if (d.brief) t.brief = { path: d.brief, text: b && !b.error ? b.text || '' : '' };
      steps.push(t);
    });
    steps.sort((a, b) => a.layer - b.layer || a.at - b.at);
    return { id: VIEW, name: m.d.looprail, summary: m.d.description || '', steps };
  }

  // briefsOf reads every brief the design names.
  function briefsOf(d: Design): Promise<Map<string, Brief>> {
    const paths = Array.from(new Set((d.steps || []).map((s) => s.brief).filter((p): p is string => !!p)));
    const out = new Map<string, Brief>();
    return Promise.all(
      paths.map((p) =>
        L.brief(p).then((res) => {
          const text = res.body && typeof res.body.brief === 'string' ? res.body.brief : null;
          out.set(p, text === null ? { error: (res.body && res.body.error) || 'status ' + res.status } : { text });
        }),
      ),
    ).then(() => out);
  }

  function draw(d: Design, briefs: Map<string, Brief>): void {
    const m = model(d);
    looprail.page.tabName(d.looprail);
    const h = head(d);
    const row = document.querySelector('header.top .toprow');
    if (row) row.prepend(h.title);
    const wrap = document.querySelector('header.top .lrwrap');
    if (wrap) wrap.append(frag(h.under));
    const at = document.querySelector('.railhost');
    if (at) at.before(view(m, briefs));
    const foot = document.querySelector('.foot');
    if (foot && d.path) foot.textContent = 'Served by looprail run --web from ' + d.path + '.';
    looprail.design.put(VIEW, line(m, briefs));
  }

  L.onDesign((d: Design) => briefsOf(d).then((briefs) => draw(d, briefs)));
}
