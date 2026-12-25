// The Setup page: what the looprail shown, the child's once dived in, sets
// up around its steps, one block per table, each left out when the file
// has none: Temp folders, Config, Environment and secrets, which is always
// drawn, Inputs, Values that travel, Limits, Named agents, Operator,
// Outputs, and one block of its own lines for every other table, so the
// page leaves out no part of a file. On a folder's page a chooser of its
// looprails comes first.
//
// A step is a link to the Line map with that step in the spotlight. A
// table is a link to its block on this page, block= in the address, which
// comes into view with the focus on its heading (app.ts: setBlock()). A
// value the masking hid reads as the document's hidden, and nothing on the
// page decides what is a secret: Go has.
namespace looprail.linemap.setupPage {
  type Definition = looprail.linemap.data.Definition;
  type FileDef = looprail.linemap.data.FileDef;
  type EnvDef = looprail.linemap.data.EnvDef;
  type Place = looprail.linemap.address.Place;
  const esc = looprail.escape.esc;
  const data = looprail.linemap.data;
  const marks = looprail.linemap.marks;
  const syntax = looprail.linemap.syntax;
  const card = looprail.linemap.card;
  const words = looprail.linemap.words;
  const layout = looprail.linemap.layout;
  const address = looprail.linemap.address;
  const app = () => looprail.linemap.app;

  const note = (html: string): string => ' <span class="note">' + html + '</span>';
  const code = (html: string): string => '<code class="hl">' + html + '</code>';

  // link is the stop id of the looprail at the end of at, as a link that
  // puts it in the spotlight on the Line map.
  function link(at: string[], id: string): string {
    const key = marks.key(at, id);
    return '<a class="sl" href="' + esc(app().addressOf(key)) + '" data-key="' + esc(key) + '"><code>' + esc(id) + '</code></a>';
  }

  const links = (f: FileDef, at: string[], names: string[]): string => names.map((n) => (data.isStop(f, n) ? link(at, n) : '<code>' + esc(n) + '</code>')).join(', ');

  // U1: group is one block: its heading, which a table link puts the focus
  // on, and its body, or nothing when it has none. block is the name the
  // address gives it.
  function group(title: string, body: string, block = '', wide = false): string {
    if (!body) return '';
    return (
      '<div class="group' +
      (wide ? ' wide' : '') +
      '"' +
      (block ? ' data-block="' + esc(block) + '"' : '') +
      '><h3 tabindex="-1">' +
      title +
      '</h3>' +
      body +
      '</div>'
    );
  }

  const titled = (what: string, table: string): string => esc(what) + ' · <code>' + esc(table) + '</code>';

  // U1: head is the page's heading and what it is about.
  function head(f: FileDef): string {
    return (
      '<div class="lm-phead" data-head="setup"><h2>Setup</h2><p>What <b>' +
      esc(f.name) +
      '</b>, <code>' +
      esc(words.base(f.path)) +
      '</code>, sets up around its steps.</p></div>'
    );
  }

  // chooser is the folder's looprails, each a link to its Setup page, and
  // those that do not load with their errors; nothing for one file.
  function chooser(d: Definition, place: Place): string {
    if (!d.folder) return '';
    const items = d.folder.entries.map((e) => {
      const f = e.key ? d.files[e.key] : undefined;
      if (!f) return '<li class="sitem bad"><div class="inhead"><code class="inname">' + esc(e.path) + '</code><span class="type">does not load</span></div>' + (e.errors ? '<pre class="cb">' + esc(e.errors) + '</pre>' : '') + '</li>';
      const href = address.write({ ...address.start(d), page: 'setup', file: e.key! }, d);
      return (
        '<li class="sitem"><a class="fl" href="' +
        esc(href) +
        '" data-file="' +
        esc(e.key!) +
        '"' +
        (e.key === place.file ? ' aria-current="page"' : '') +
        '><code>' +
        esc(e.path) +
        '</code><span>' +
        esc(f.name) +
        '</span></a></li>'
      );
    });
    return '<div class="group wide chooser"><h3>The looprails of <code>' + esc(d.folder.path) + '</code></h3><ul class="list">' + items.join('') + '</ul></div>';
  }

  // U2: tmpdirs are the file's temp folders, each named by the variable
  // every step gets.
  export function tmpdirs(f: FileDef): string {
    if (!f.tmpdirs?.length) return '';
    return group(
      titled('Temp folders', '[config.tmpdirs]'),
      '<ul class="list">' +
        f.tmpdirs.map((t) => '<li class="sitem"><div class="inhead"><code class="inname">' + esc(t) + '</code><span class="type">environment variable of every step</span></div></li>').join('') +
        "</ul><p class=\"from\">Each name is a temp folder of the run's own, made before the first step and removed when the run ends.</p>",
      'config.tmpdirs',
    );
  }

  // dl is rows of a name and a value.
  const dl = (rows: [string, string][]): string => (rows.length ? '<dl class="kv">' + rows.map((r) => '<div><dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd></div>').join('') + '</dl>' : '');

  // U3: config is every key of [config] but its tmpdirs, as written.
  export function config(f: FileDef): string {
    return group(titled('Config', '[config]'), dl((f.config || []).map((c) => [c.key, card.valueOf(f, c.value)])), 'config');
  }

  // U4: inputs are the file's inputs: each name, its schema in words, or
  // what a derived input is derived from, its default, its description
  // and the steps whose templates read it.
  export function inputs(f: FileDef, at: string[]): string {
    if (!f.inputs?.length) return '';
    const items = f.inputs.map((i) => {
      const what = i.group === 'derived' ? (i.value !== undefined ? ' <span class="type">derived from ' + code(syntax.text(i.value)) + '</span>' : '') : card.typeOf(i.schema);
      return (
        '<li class="sitem" data-input="' +
        esc(i.name) +
        '"><div class="inhead"><code class="inname">' +
        esc(i.name) +
        '</code>' +
        what +
        (i.default !== undefined ? ' <span class="type">default ' + card.valueOf(f, i.default) + '</span>' : '') +
        '</div>' +
        (i.description ? '<p class="idesc">' + esc(i.description) + '</p>' : '') +
        '<p class="used">' +
        (i.read_by.length ? 'Read by ' + links(f, at, i.read_by) : "Read by no step's template.") +
        '</p></li>'
      );
    });
    return group(titled('Inputs', '[inputs.*]'), '<ul class="list">' + items.join('') + '</ul>', 'inputs');
  }

  // U5: travel is each output that steps of two or more later stages
  // read: the step that makes it, and each step that reads it, with the
  // keys it is read in.
  export function travel(f: FileDef, at: string[]): string {
    const lives = layout.lives(f);
    if (!lives.length) return '';
    const items = lives.map((l) => {
      const o = data.step(f, l.step)?.outputs.find((x) => x.name === l.output);
      const parts = [link(at, l.step) + ' makes it', ...l.readers.map((r) => link(at, r.step) + ' reads it' + (r.in.length ? ' in ' + r.in.map((k) => '<code>' + esc(k) + '</code>').join(', ') : ''))];
      return (
        '<li data-life="' +
        esc(l.step + '.' + l.output) +
        '"><b><code>steps.' +
        esc(l.step) +
        '.outputs.' +
        esc(l.output) +
        '</code></b><span>' +
        parts.join('; ') +
        '.' +
        (o?.description ? note(esc(o.description)) : '') +
        '</span></li>'
      );
    });
    return group('Values that travel', '<ol class="life">' + items.join('') + '</ol><p class="from">Each output that steps at two or more later stages read.</p>');
  }

  // slots is the most that draws of a limit's row of slots.
  export const slots = 16;

  // filled is how many slots of the limit l the steps of f that count
  // against it can take at once: a for_each step as many as the file
  // lets it run at once, any other step one.
  export function filled(f: FileDef, l: { max_parallel: number; steps: string[] }): number {
    const most = Math.max(
      0,
      ...l.steps.map((n) => {
        const s = data.step(f, n);
        if (!s) return 0;
        if (!s.for_each || s.runs || s.kind === 'looprail') return 1;
        return layout.eachAtOnce(f, s) ?? l.max_parallel;
      }),
    );
    return Math.min(l.max_parallel, most);
  }

  // U6: limits are the file's limits: each key, its max_parallel as a row
  // of slots, at most 16 drawn, the number beside them, the slots this
  // file can take at once filled, and the steps that count against it.
  // The row takes the fill of the kind of its first step.
  export function limits(f: FileDef, at: string[]): string {
    if (!f.limits?.length) return '';
    const rows = f.limits.map((l) => {
      const kind = data.step(f, l.steps[0] || '')?.kind || '';
      const paint = /^[\w-]+$/.test(kind) ? 'var(--f-' + kind + ', var(--edge))' : 'var(--edge)';
      const n = filled(f, l);
      const cell =
        l.max_parallel > 0
          ? '<span class="slots" aria-hidden="true" style="--kf: ' +
            esc(paint) +
            '">' +
            Array.from({ length: Math.min(l.max_parallel, slots) }, (_, i) => '<i' + (i < n ? ' class="on"' : '') + '></i>').join('') +
            '</span><span class="lnum">' +
            l.max_parallel +
            '</span>'
          : note('nothing caps it');
      return '<tr data-limit="' + esc(l.key) + '"><td><code>' + esc(l.key) + '</code></td><td class="lmax">' + cell + '</td><td>' + (l.steps.length ? links(f, at, l.steps) : note('none')) + '</td></tr>';
    });
    return group(
      titled('Limits', '[limits.*]'),
      '<div class="stable"><table class="limits"><thead><tr><th>Key</th><th>max_parallel</th><th>Steps of this file</th></tr></thead><tbody>' +
        rows.join('') +
        '</tbody></table></div><p class="from">A filled slot is one this file can take at once: a for_each step as many as the file lets it run at once, any other step one.</p>',
      'limits',
      true,
    );
  }

  // U7: agents are the named agents the file's steps can use: each name
  // and lifetime, the file it is defined in when another, each llm row's
  // keys as written, the steps that use it and whether it is the run's
  // operator.
  export function agents(d: Definition, f: FileDef, at: string[]): string {
    if (!f.agents?.length) return '';
    const items = f.agents.map((a) => {
      const llm = a.llm.map((l, i) => '<li><h4>llm ' + i + '</h4>' + dl(Object.entries(l).map(([k, v]) => [k, card.valueOf(f, v)])) + '</li>').join('');
      const from = a.defined_in && d.files[a.defined_in] ? ' <span class="type">of ' + syntax.path(d.files[a.defined_in].path) + '</span>' : '';
      return (
        '<li class="sitem agent" data-agent="' +
        esc(a.name) +
        '"><div class="inhead"><code class="inname">' +
        esc(a.name) +
        '</code><span class="type">lifetime ' +
        esc(a.lifetime) +
        '</span>' +
        from +
        '</div>' +
        (llm ? '<ol class="llm">' + llm + '</ol>' : '') +
        '<p class="used">' +
        (a.operator ? "The run's operator, by <code>[operator]</code>. " : '') +
        (a.steps.length ? 'Used by ' + links(f, at, a.steps) : 'Used by no step.') +
        '</p></li>'
      );
    });
    return group(titled('Named agents', '[agents.*]'), '<ul class="list">' + items.join('') + '</ul>', 'agents');
  }

  // U8: operator is the file's [operator]: the agent it names, then its
  // own lines, which hold every key the file sets, and its brief.
  export function operator(f: FileDef): string {
    const op = f.operator;
    if (!op) return '';
    const source = looprail.linemap.source;
    return group(
      titled('Operator', '[operator]'),
      '<ul class="list"><li class="sitem">' +
        (op.agent ? '<div class="inhead"><code class="inname">' + syntax.toml('agent = ' + JSON.stringify(op.agent)) + '</code></div>' : '') +
        (op.source_span ? source.block(f, [op.source_span], 'The operator') : '') +
        (op.brief ? '<h4>Brief</h4>' + (op.brief.path ? '<p class="path">' + syntax.path(op.brief.path) + '</p>' : '') + (op.brief.text ? '<pre class="cb brieftext">' + syntax.markdown(op.brief.text) + '</pre>' : '') : '') +
        '</li></ul>',
      'operator',
    );
  }

  // U9: outputs are what a run gives back: each name, where it is taken
  // from and its description.
  export function outputs(f: FileDef): string {
    if (!f.outputs?.length) return '';
    const items = f.outputs.map(
      (o) =>
        '<li class="sitem" data-output="' +
        esc(o.name) +
        '"><div class="inhead"><code class="inname">' +
        esc(o.name) +
        '</code><span class="type">from ' +
        code(syntax.text(o.from)) +
        '</span></div>' +
        (o.description ? '<p class="idesc">' + esc(o.description) + '</p>' : '') +
        '</li>',
    );
    return group(titled('Outputs', '[outputs.*]'), '<ul class="list">' + items.join('') + '</ul>', 'outputs');
  }

  // U10: otherTables is one block for each table no other block shows,
  // titled with its name, holding its own lines of the masked source.
  export function otherTables(f: FileDef): string {
    return data
      .otherTables(f)
      .map((t) => group('<code>[' + esc(t.name) + ']</code>', looprail.linemap.source.block(f, [t.source_span], t.name), t.name))
      .join('');
  }

  // The groups of "Environment and secrets", in the page's order, each
  // with its heading.
  export const envGroups: [string, string][] = [
    ['set', 'Set for a step'],
    ['request', 'Sent with a request'],
    ['environment', "Taken from looprail's environment"],
    ['provided', 'Provided by looprail'],
    ['command', 'Read in a command (a reading of the text, not a declaration)'],
  ];

  // found says the row e comes from the reading of a command's text, not
  // from a key: a command's row, or a variable looprail provides that a
  // command reads.
  export const found = (e: EnvDef): boolean => e.group === 'command' || (e.group === 'provided' && e.at.some((a) => !!a.step));

  // noteOf is what the row e's group says of it.
  function noteOf(e: EnvDef): string {
    if (e.group === 'set') return "set for the step's process";
    if (e.group === 'request') return 'sent with the request';
    if (e.group === 'environment') return 'set outside the file';
    if (e.group === 'provided') return 'looprail sets it when the run starts' + (found(e) ? " · found in the command's text" : '');
    return "found in the command's text";
  }

  // above is the dive from the root to the looprail of the file keyed
  // file, among the looprails the reader dived through, nearest first, or
  // null when it is none of them.
  function above(d: Definition, place: Place, file: string): string[] | null {
    for (let i = place.at.length; i >= 0; i--) {
      const at = place.at.slice(0, i);
      const f = data.at(d, place.file, at);
      if (f && data.keyOf(d, f) === file) return at;
    }
    return null;
  }

  // tableLink is the table name of the looprail at the end of at as a
  // link to its block of the Setup page, or as code when it has none.
  function tableLink(d: Definition, place: Place, at: string[], name: string): string {
    const f = data.at(d, place.file, at);
    const label = name === 'config.tmpdirs' ? 'Temp folders' : '[' + name + ']';
    if (!f || !data.blocks(f).includes(name)) return '<code>' + esc(label) + '</code>';
    const href = address.write({ ...place, page: 'setup', at, sel: null, touch: null, state: null, card: false, view: 'card', block: name }, d);
    const of = at.length !== place.at.length || at.some((s, i) => s !== place.at[i]) ? ' of ' + esc(words.base(f.path)) : '';
    return '<a class="bl" href="' + esc(href) + '" data-block="' + esc(name) + '" data-to="' + esc(at.join('/')) + '"><code>' + esc(label) + '</code>' + of + '</a>';
  }

  // U12-U16: envRow is one row of "Environment and secrets": the name,
  // what its group says of it, its value for a set or a request row (the
  // placeholder with what it takes, or the template when it is only
  // placeholders), where it is set or named, and the steps that use it.
  // A row found in a command's text has a dashed outline.
  export function envRow(d: Definition, f: FileDef, place: Place, e: EnvDef): string {
    const rows: [string, string][] = [];
    if (e.group === 'set' || e.group === 'request') {
      const v = e.value ?? '';
      const hidden = !!d.hidden && v.includes(d.hidden);
      rows.push(['value', hidden ? syntax.hidden(d.hidden) + (e.takes?.length ? ' · takes ' + e.takes.map((n) => '<code>' + esc(n) + '</code>').join(', ') : '') : code(syntax.text(v))]);
    }
    const where = e.at.map((a) => {
      if (a.step) return (data.isStop(f, a.step) ? link(place.at, a.step) : '<code>' + esc(a.step) + '</code>') + note(esc(a.key));
      const at = a.file ? above(d, place, a.file) : place.at;
      const t = a.table || '';
      const tl = at ? tableLink(d, place, at, t) : '<code>[' + esc(t) + ']</code>' + note('of ' + esc(d.files[a.file || '']?.path || a.file || ''));
      return tl + (t === 'config.tmpdirs' ? '' : note(esc(a.key)));
    });
    rows.push(['where', where.join(', ')]);
    if (e.used_by.length) rows.push(['used by', links(f, place.at, e.used_by)]);
    return (
      '<li class="sitem env' +
      (found(e) ? ' found' : '') +
      '" data-group="' +
      esc(e.group) +
      '" data-name="' +
      esc(e.name) +
      '"><div class="inhead"><code class="inname">' +
      esc(e.name) +
      '</code><span class="type">' +
      noteOf(e) +
      '</span></div><dl class="rw">' +
      rows.map((r) => '<div data-row="' + esc(r[0]) + '"><dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd></div>').join('') +
      '</dl></li>'
    );
  }

  // U11, U17: environment is the block "Environment and secrets", always
  // drawn: one sentence, the rows of each group in order, then one line
  // for each looprail step whose looprail has rows, which dives in and
  // opens its Setup page at this block. With no row it says the looprail
  // sets and reads none.
  export function environment(d: Definition, f: FileDef, place: Place): string {
    const rows = f.env || [];
    const intro = rows.length
      ? 'The variables and request secrets <code>' +
        esc(words.base(f.path)) +
        '</code> sets, sends and reads. Values are hidden; a value that is only <code>{{ … }}</code> is shown, because it names where the value comes from. Anything written elsewhere in the file is shown as written.'
      : '<b>' + esc(f.name) + '</b> sets no environment variable, sends no request header and reads none from the environment.';
    const groups = envGroups
      .map(([g, title]) => {
        const list = rows.filter((e) => e.group === g);
        return list.length ? '<div class="eg" data-group="' + g + '"><h4>' + esc(title) + '</h4><ul class="list">' + list.map((e) => envRow(d, f, place, e)).join('') + '</ul></div>' : '';
      })
      .join('');
    const below = (f.env_below || [])
      .filter((b) => b.names > 0 && data.step(f, b.step)?.runs)
      .map((b) => {
        const at = [...place.at, b.step];
        const href = address.write({ ...place, page: 'setup', at, sel: null, touch: null, state: null, card: false, view: 'card', block: 'env' }, d);
        const path = data.step(f, b.step)!.runs!.path;
        return (
          '<p class="below"><a class="dive" href="' +
          esc(href) +
          '" data-below="' +
          esc(b.step) +
          '"><code>' +
          esc(b.step) +
          '</code> runs <code>' +
          esc(words.base(path)) +
          '</code>: ' +
          words.many(b.names, 'name', 'names') +
          '</a></p>'
        );
      })
      .join('');
    return group('Environment and secrets', '<p class="from">' + intro + '</p>' + groups + below, 'env', true);
  }

  // U1: draw writes the Setup page of the looprail shown into host: the
  // folder's chooser, the heading, and the blocks.
  export function draw(host: HTMLElement): void {
    listen();
    const d = data.doc();
    const place = app().current();
    const f = app().shown();
    const body = f
      ? head(f) +
        '<div class="groups">' +
        tmpdirs(f) +
        config(f) +
        environment(d, f, place) +
        inputs(f, place.at) +
        travel(f, place.at) +
        limits(f, place.at) +
        agents(d, f, place.at) +
        operator(f) +
        outputs(f) +
        otherTables(f) +
        '</div>'
      : '';
    looprail.markup.put(host, '<div class="lm-pg lm-setup">' + chooser(d, place) + body + '</div>');
  }

  let listening = false;

  // listen answers the page's links: a step goes to the Line map with it
  // in the spotlight, a table to its block, and a line of a nested
  // looprail dives into it at this block.
  function listen(): void {
    if (listening) return;
    listening = true;
    document.addEventListener('click', (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !(e.target instanceof Element)) return;
      const t = e.target;
      if (!t.closest('#lm-page-setup')) return;
      let el: HTMLElement | null;
      if ((el = t.closest<HTMLElement>('a.sl[data-key]'))) {
        e.preventDefault();
        app().select(el.dataset.key!);
      } else if ((el = t.closest<HTMLElement>('a.bl[data-block]'))) {
        e.preventDefault();
        const to = el.dataset.to || '';
        app().setBlock(el.dataset.block!, to ? to.split('/') : []);
      } else if ((el = t.closest<HTMLElement>('a.dive[data-below]'))) {
        e.preventDefault();
        app().dive([...app().current().at, el.dataset.below!], 'env');
      }
    });
  }
}
