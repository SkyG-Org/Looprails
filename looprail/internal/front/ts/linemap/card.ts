// What the cards say of a stop. remarks is shared by the spotlight card
// and the full card: one short row for each key the file sets beyond the
// step's kind, its needs and its description, the value as written.
//
// The full card is everything the file says about the stop in the
// spotlight, in two views: the Card view, in sections, and the TOML view,
// the stop's own lines of the file (JSON for a looprail written as JSON).
// At 900 px and wider it is a panel under the map, which shows the
// looprail's overview while nothing is picked; below, it is a bottom sheet
// over a scrim, open only with card=1 in the address, with a sticky Close.
namespace looprail.linemap.card {
  type StepDef = looprail.linemap.data.StepDef;
  type FileDef = looprail.linemap.data.FileDef;
  type Here = looprail.linemap.address.Here;
  const esc = looprail.escape.esc;
  const syntax = looprail.linemap.syntax;
  const data = looprail.linemap.data;
  const layout = looprail.linemap.layout;
  const marks = looprail.linemap.marks;
  const words = looprail.linemap.words;
  const source = looprail.linemap.source;
  const app = () => looprail.linemap.app;

  // A row is the key's name and its value, as HTML.
  export type Row = [string, string];

  const code = (html: string): string => '<code class="hl">' + html + '</code>';

  // bare is the value of a key written on one line as key = value, or the
  // lines as they are.
  function bare(key: string, text: string): string {
    const m = new RegExp('^\\s*' + key.replace(/[^\w-]/g, '') + '\\s*=\\s*').exec(text);
    return m && !text.includes('\n') ? text.slice(m[0].length) : text;
  }

  // takes is what the templates of s read in key, named as a template
  // writes it.
  function takes(s: StepDef, key: string): string[] {
    return s.reads.filter((r) => r.in.includes(key)).map((r) => [r.scope, r.step, r.field, r.name].filter(Boolean).join('.'));
  }

  // value is text drawn by draw, each masked part of it as the placeholder,
  // with what the key takes beside it. A value with nothing but a mask in
  // it, as a table masked whole, is the placeholder alone.
  function value(s: StepDef, key: string, text: string, draw: (t: string) => string, hidden: string): string {
    if (!hidden || !text.includes(hidden)) return code(draw(text));
    const hid = syntax.hidden(hidden);
    const rest = text.split(hidden);
    const only = rest.every((t) => /^[\s#"']*$/.test(t));
    const shown = only ? hid : code(rest.map((t) => (t ? draw(t) : '')).join(hid));
    const names = takes(s, key);
    return shown + (names.length ? ' · takes ' + names.map((n) => '<code>' + esc(n) + '</code>').join(', ') : '');
  }

  // P6, K4: remarks are the rows of when, until, timeout, accept_exit,
  // on_fail with its max_loops, for_each, cwd, agent, brief and looprail,
  // in that order, for each one s sets. A template is drawn by
  // syntax.text, a path by syntax.path, and the rest by syntax.toml.
  // hidden is what a masked value reads as.
  export function remarks(s: StepDef, hidden: string): Row[] {
    const out: Row[] = [];
    const keyed = (key: string) => s.keys.find((k) => k.key === key);
    if (s.when !== undefined) out.push(['when', value(s, 'when', s.when, syntax.text, hidden)]);
    if (s.until) out.push(['until', value(s, 'until', bare('until', s.until.text), syntax.toml, hidden)]);
    if (s.timeout) out.push(['timeout', value(s, 'timeout', JSON.stringify(s.timeout), syntax.toml, hidden)]);
    const exit = keyed('accept_exit');
    if (exit) out.push(['accept_exit', value(s, 'accept_exit', bare('accept_exit', exit.text), syntax.toml, hidden)]);
    if (s.on_fail) out.push(['on_fail', '<code>' + esc(s.on_fail.step) + '</code>' + (s.on_fail.max_loops ? ' · max_loops ' + s.on_fail.max_loops : '')]);
    if (s.for_each) out.push(['for_each', value(s, 'for_each', s.for_each.text, syntax.text, hidden)]);
    const cwd = keyed('cwd');
    if (cwd) out.push(['cwd', value(s, 'cwd', cwd.role === 'toml' ? bare('cwd', cwd.text) : cwd.text, cwd.role === 'toml' ? syntax.toml : syntax.text, hidden)]);
    if (s.agent) out.push(['agent', '<code>' + esc(s.agent) + '</code>']);
    if (s.brief) out.push(['brief', value(s, 'brief', s.brief.path, syntax.path, hidden)]);
    if (s.runs) out.push(['looprail', value(s, 'looprail', s.runs.path, syntax.path, hidden)]);
    return out;
  }

  // tomlOf is a value of the document as TOML writes it.
  export function tomlOf(v: unknown): string {
    if (Array.isArray(v)) return '[' + v.map(tomlOf).join(', ') + ']';
    if (v && typeof v === 'object') {
      const kv = Object.entries(v as Record<string, unknown>).map(([k, x]) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k)) + ' = ' + tomlOf(x));
      return kv.length ? '{ ' + kv.join(', ') + ' }' : '{}';
    }
    return v === null || v === undefined ? '""' : JSON.stringify(v);
  }

  // valueOf is a value of the document, coloured as the file's format
  // writes it.
  export const valueOf = (f: FileDef, v: unknown): string => code(f.format === 'json' ? syntax.json(JSON.stringify(v)) : syntax.toml(tomlOf(v)));

  const note = marks.note;

  // sec is a section of the card, or nothing when it has no body.
  const sec = (title: string, body: string, cls = ''): string =>
    body ? '<section class="sec' + (cls ? ' ' + cls : '') + '"><h3>' + esc(title) + '</h3>' + body + '</section>' : '';

  // dl is rows of a name and a value, those with a value only.
  function dl(rows: (Row | false | undefined)[]): string {
    const got = rows.filter((r): r is Row => !!r && !!r[1]);
    return got.length ? '<dl class="kv">' + got.map((r) => '<div><dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd></div>').join('') + '</dl>' : '';
  }

  // typeOf is a schema in words, coloured, or nothing.
  export function typeOf(schema: unknown): string {
    const w = schema === undefined ? '' : words.schemaWords(schema);
    return w ? ' <span class="type">' + syntax.words(w) + '</span>' : '';
  }

  // link and links are step links of h as marks.ts draws them, which the
  // sheet follows by their role, go.
  const link = (h: Here, at: string[], id: string): string => marks.stepLink(h, at, id, id, 'go');
  const links = (h: Here, f: FileDef, at: string[], names: string[]): string => marks.stepLinks(h, f, at, names, 'go');

  // ref is a reference a template reads as a link to the stop of key,
  // which the sheet follows as a step link.
  const ref = (h: Here, key: string, name: string): string =>
    '<a class="ref sl" href="' + esc(looprail.linemap.address.link(h, key)) + '" data-key="' + esc(key) + '" data-role="go">' + name + '</a>';

  // skey is a state key as a button that opens the State page at it.
  const skey = (k: string): string =>
    '<button type="button" class="sk" data-state="' + esc(k) + '" data-role="state" title="Open the State page at state.' + esc(k) + '"><code>state.' + esc(k) + '</code></button>';

  // K1: close is the sheet's sticky Close bar, which the panel hides.
  const close = '<button class="lmap-btn sheet-x" type="button" data-close aria-label="Close"><span aria-hidden="true">Close</span><span aria-hidden="true">✕</span></button>';

  // K2: crumbs are the looprails the stop sits in: the name of the file
  // the page of h starts from, each step dived through, then the stop,
  // which is the current place.
  function crumbs(h: Here, at: string[], id: string | null): string {
    const root = h.d.files[h.place.file];
    if (!root || (!at.length && !id)) return '';
    const parts = [esc(root.name), ...at.map((s) => esc(s))];
    if (id) parts.push('<span aria-current="location">' + esc(id) + '</span>');
    return '<nav class="crumbs" aria-label="The looprails this stop sits in">' + parts.map((p) => '<span class="cr">' + p + '</span>').join('<span class="sep" aria-hidden="true">›</span>') + '</nav>';
  }

  // K3: views is the Card / TOML switch, each button pressed or not.
  function views(f: FileDef, view: string): string {
    const b = (v: string, word: string): string =>
      '<button type="button" data-role="view" data-view="' + v + '" aria-pressed="' + (view === v) + '">' + word + '</button>';
    return '<div class="seg vseg" role="group" aria-label="How the card shows the stop">' + b('card', 'Card') + b('toml', source.label(f)) + '</div>';
  }

  // loop is the for_each icon of the shared sprite.
  const loop = '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="#icon-foreach"/></svg>';

  // K3: head is the name, its kind's pill, a for_each pill, and the
  // switch.
  function head(f: FileDef, id: string, kind: string, view: string, each?: string): string {
    const fe = each ? '<span class="pill foreach" title="' + esc('for_each ' + each) + '">' + loop + '<span>for_each</span></span>' : '';
    return '<div class="chead"><h2 class="name">' + esc(id) + '</h2>' + (kind ? marks.pill(kind) : '') + fe + views(f, view) + '</div>';
  }

  // K4: order is where the step sits and what it waits for, what waits
  // for it, what starts with it, how it fans out and the limits it counts
  // against.
  function order(h: Here, f: FileDef, at: string[], s: StepDef): string {
    const deps = layout.dependents(f, s.name);
    const peers = layout.atOnce(f, s.name);
    const stage = layout.stages(f).get(s.name) || 0;
    const lim = layout.limit(f, s);
    const caps = (f.limits || []).filter((l) => s.limit_keys.includes(l.key) && l.max_parallel > 0);
    const many = (n: number, one: string, more: string): string => n + ' ' + (n === 1 ? one : more);
    let fan = '';
    if (s.for_each) {
      if (s.runs || s.kind === 'looprail') {
        const most = s.for_each.max_items;
        fan = 'one child run for each item, all at the same time' + (most !== undefined ? note('at most ' + many(most, 'item', 'items')) : '');
      } else fan = 'one ' + (s.agent ? '<code>' + esc(s.agent) + '</code>' : 'run') + ' for each item' + (lim !== null ? ', up to ' + lim + ' at once' : '');
    }
    return dl([
      ['step', s.number + ' of ' + f.steps.length + ', stage ' + stage + ' of ' + layout.of(f).stages],
      ['needs', s.needs.length ? links(h, f, at, s.needs) + (s.needs.length > 1 ? note('all of them come first') : '') : note('nothing: it starts the looprail')],
      ['unlocks', deps.length ? links(h, f, at, deps) + (deps.length > 1 ? note(many(deps.length, 'step', 'steps')) : '') : note('nothing: a last step')],
      peers.length > 0 && ['at once with', links(h, f, at, peers)],
      !!fan && ['fan-out', fan],
      ['limit', caps.length ? caps.map((l) => '<code>limits.' + esc(l.key) + '</code>' + note('max_parallel ' + l.max_parallel)).join(', ') : note('takes no limit slot')],
    ]);
  }

  // first are the keys the Configuration section shows before the rest,
  // in its order, and apiFirst those of an api step: method and url, then
  // headers and body, then the attempt keys. remarks shows those of known.
  const first = ['method', 'url', 'run', 'input', 'ask'];
  const apiFirst = ['method', 'url', 'headers', 'body', 'timeout', 'retries', 'retry_delay'];
  const known = ['accept_exit', 'cwd'];

  // masked says text holds the placeholder of a masked value.
  const masked = (text: string, hidden: string): boolean => !!hidden && text.includes(hidden);

  // pre is text drawn by draw as a block of its own, with what the key
  // takes after it when a value of it is masked.
  function pre(s: StepDef, key: string, text: string, draw: (t: string) => string, hidden: string, cls = ''): string {
    const names = masked(text, hidden) ? takes(s, key) : [];
    return '<pre class="cb' + (cls ? ' ' + cls : '') + '">' + draw(text) + '</pre>' + (names.length ? '<p class="note">takes ' + names.map((n) => '<code>' + esc(n) + '</code>').join(', ') + '</p>' : '');
  }

  // pairs are the env or headers rows of s for key: each name as written,
  // and its value as Go left it, a masked one with what it takes.
  function pairs(f: FileDef, s: StepDef, key: string, hidden: string): string {
    const rows = (f.env || []).filter((e) => (e.group === 'set' || e.group === 'request') && e.at.some((a) => a.step === s.name && a.key === key && !a.file));
    if (!rows.length) return '';
    return (
      '<dl class="pairs">' +
      rows
        .map((e) => {
          let v = '';
          if (e.value === undefined) v = '';
          else if (e.value === hidden || masked(e.value, hidden)) {
            v = syntax.hidden(hidden) + (e.takes?.length ? ' · takes ' + e.takes.map((n) => '<code>' + esc(n) + '</code>').join(', ') : '');
          } else v = code(syntax.text(e.value));
          return '<div><dt><code>' + esc(e.name) + '</code></dt><dd>' + v + '</dd></div>';
        })
        .join('') +
      '</dl>'
    );
  }

  // K5: configuration is the keys the step sets: the remarks, the agent
  // with its lifetime and llm rows in the file's format, then run, input,
  // ask (an api step's keys, its timeout too, in apiFirst's order) and
  // every other key, each by the role Go gave it: a command as shell, a
  // template with its placeholders, a path, and the rest as TOML (or JSON)
  // as written. env and headers are rows of name and value.
  function configuration(f: FileDef, s: StepDef, hidden: string): string {
    const rows: Row[] = [];
    // An api step's timeout row sits with the other attempt keys.
    const api = s.kind === 'api';
    let timeout: Row | undefined;
    for (const r of remarks(s, hidden)) {
      if (api && r[0] === 'timeout') {
        timeout = r;
        continue;
      }
      rows.push(r);
      const a = r[0] === 'agent' ? f.agents?.find((x) => x.name === s.agent) : undefined;
      if (a) {
        rows.push(['lifetime', valueOf(f, a.lifetime)]);
        if (a.llm.length) rows.push(['llm', a.llm.map((l) => valueOf(f, l)).join(note('then') + ' ')]);
      }
    }
    const names: string[] = [];
    for (const k of s.keys) if (!names.includes(k.key) && !known.includes(k.key)) names.push(k.key);
    if (timeout && !names.includes('timeout')) names.push('timeout');
    const order = api ? apiFirst : first;
    const at = (k: string): number => (order.includes(k) ? order.indexOf(k) : order.length);
    names.sort((a, b) => at(a) - at(b));
    const asSource = (t: string): string => syntax.source(t, f.format);
    for (const name of names) {
      const ks = s.keys.filter((k) => k.key === name);
      const k = ks[0];
      if (!k) {
        if (name === 'timeout' && timeout) rows.push(timeout);
        continue;
      }
      if ((name === 'env' || name === 'headers') && k.role === 'toml') {
        const p = pairs(f, s, name, hidden);
        if (p) {
          rows.push([name, p]);
          continue;
        }
      }
      let v = '';
      if (k.role === 'shell') v = ks.map((c) => pre(s, name, c.text, syntax.shell, hidden)).join('');
      else if (k.role === 'template') v = name === 'ask' ? pre(s, name, k.text, syntax.text, hidden, 'prose') : value(s, name, k.text, syntax.text, hidden);
      else if (k.role === 'path') v = value(s, name, k.text, syntax.path, hidden) + (k.content ? pre(s, name, k.content, syntax.text, hidden) : '');
      else {
        const one = bare(name, k.text);
        v = one !== k.text ? value(s, name, one, asSource, hidden) : pre(s, name, k.text, asSource, hidden);
      }
      rows.push([name, v]);
    }
    return dl(rows);
  }

  // refName is a reference of a template as the template writes it.
  const refName = (r: StepDef['reads'][number]): string =>
    r.scope === 'steps' ? ['steps', r.step, r.field || 'outputs', r.name].filter(Boolean).join('.') : r.name ? r.scope + '.' + r.name : r.scope;

  // K6: reads are what the step's templates reference, each with its
  // schema in words, the keys it is read in and its description; then the
  // whole state file, when its command reads it.
  function reads(h: Here, f: FileDef, at: string[], s: StepDef): string {
    const where = (r: StepDef['reads'][number]): string => (r.in.length ? note('in ' + r.in.map(esc).join(', ')) : '');
    const desc = (t?: string): string => (t ? '<p class="idesc">' + esc(t) + '</p>' : '');
    const out: string[] = [];
    for (const r of s.reads) {
      const name = '<code>' + esc(refName(r)) + '</code>';
      if (r.scope === 'inputs') {
        const i = f.inputs?.find((x) => x.name === r.name);
        const what = i?.group === 'derived' && i.value !== undefined ? ' <span class="type">derived from ' + code(syntax.text(i.value)) + '</span>' : typeOf(i?.schema);
        out.push('<li>' + ref(h, marks.key(at, 'inputs'), name) + what + where(r) + desc(i?.description) + '</li>');
      } else if (r.scope === 'steps' && r.step) {
        const from = data.step(f, r.step);
        const o = (r.field || 'outputs') === 'outputs' ? from?.outputs.find((x) => x.name === r.name) : undefined;
        const to = from ? ref(h, marks.key(at, r.step), name) : '<span class="ref">' + name + '</span>';
        out.push('<li>' + to + typeOf(o?.schema) + where(r) + desc(o?.description) + '</li>');
      } else if (r.scope === 'state') {
        const k = f.state?.find((x) => x.name === r.name);
        out.push('<li>' + skey(r.name) + typeOf(k?.schema) + where(r) + desc(k?.description) + '</li>');
      } else if (r.scope === 'each') out.push('<li><span class="ref">' + name + '</span> <span class="type">the for_each item</span>' + where(r) + '</li>');
      else if (r.scope === 'env') out.push('<li><span class="ref">' + name + '</span> <span class="type">an environment variable</span>' + where(r) + '</li>');
      else out.push('<li><span class="ref">' + name + '</span>' + where(r) + '</li>');
    }
    if (s.reads_state_file) out.push('<li><span class="ref"><code>$LOOPRAIL_STATE</code></span> <span class="type">the whole state file</span>' + note('in run') + '</li>');
    return out.length ? '<ul class="refs">' + out.join('') + '</ul>' : '<p class="empty">Reads no input and no other step\'s output.</p>';
  }

  // K7: writes are the step's outputs, each with its schema in words,
  // those its kind or its looprail gives marked so, and what uses it.
  function writes(h: Here, f: FileDef, at: string[], s: StepDef): string {
    if (!s.outputs.length) return '<p class="empty">Has no outputs.</p>';
    const given = s.runs || s.kind === 'looprail' ? 'given by its looprail' : 'given by its kind';
    return (
      '<ul class="refs">' +
      s.outputs
        .map((o) => {
          const taken = (f.outputs || []).filter((x) => x.from.includes('steps.' + s.name + '.outputs.' + o.name)).map((x) => '<code>outputs.' + esc(x.name) + '</code>');
          const used = [...(o.read_by.length ? [links(h, f, at, o.read_by)] : []), ...taken];
          return (
            '<li><code class="ref">' +
            esc(o.name) +
            '</code>' +
            typeOf(o.schema) +
            (o.own ? '' : ' <span class="type own">' + given + '</span>') +
            (o.description ? '<p class="idesc">' + esc(o.description) + '</p>' : '') +
            '<p class="used">' +
            (used.length ? 'Used by ' + used.join(', ') : 'Used by no step.') +
            '</p></li>'
          );
        })
        .join('') +
      '</ul>'
    );
  }

  // K8: state is what the step does to the state: each key it sets or
  // appends to and each one a template reads, as buttons to the State
  // page, and the whole state file its command reads.
  function state(s: StepDef): string {
    const rows: Row[] = [];
    for (const u of s.state_update) {
      if (u.how === 'set') rows.push(['set', skey(u.name) + note('replaces the value')]);
      else rows.push(['append', skey(u.name) + note(s.for_each ? 'one entry for each item' : 'adds one entry')]);
    }
    for (const k of new Set(s.reads.filter((r) => r.scope === 'state').map((r) => r.name))) rows.push(['reads', skey(k) + note('in a template')]);
    if (s.reads_state_file) rows.push(['reads', '<code>$LOOPRAIL_STATE</code>' + note('its command reads the whole state file')]);
    return dl(rows);
  }

  // K9: runs is the looprail a looprail step runs: its name, path, step
  // count and description, how often, its inputs and its steps, each a
  // link that dives into it, from the place of h.
  function runs(h: Here, at: string[], s: StepDef): string {
    if (!s.runs) return '';
    const c = h.d.files[s.runs.file];
    if (!c) return '<p class="empty">' + syntax.path(s.runs.path) + ' is not among the files drawn here.</p>';
    const inner = [...at, s.name];
    const go = (id: string): string => {
      const href = looprail.linemap.address.write({ ...h.place, page: 'map', at: inner, sel: marks.key(inner, id), touch: null, card: false, view: 'card' }, h.d);
      return '<a class="sl" href="' + esc(href) + '"><code>' + esc(id) + '</code></a>';
    };
    const ins = c.inputs || [];
    return (
      '<p class="runhead"><code class="inname">' +
      esc(c.name) +
      '</code> <span class="path">' +
      syntax.path(c.path) +
      '</span> <span class="type">' +
      c.steps.length +
      (c.steps.length === 1 ? ' step' : ' steps') +
      '</span></p>' +
      (c.description ? '<p class="idesc">' + esc(c.description) + '</p>' : '') +
      '<p class="idesc">' +
      (s.for_each ? 'Once for each item of ' + code(syntax.text(s.for_each.text)) + ', all at the same time. The item\'s fields are its inputs.' : 'Once.') +
      '</p>' +
      '<h4>Its inputs</h4>' +
      (ins.length
        ? '<ul class="list">' +
          ins.map((i) => '<li><code class="inname">' + esc(i.name) + '</code>' + typeOf(i.schema) + (i.default !== undefined ? ' <span class="type">default ' + valueOf(c, i.default) + '</span>' : '') + '</li>').join('') +
          '</ul>'
        : '<p class="empty">It takes no input.</p>') +
      '<h4>Its steps</h4><ul class="substeps">' +
      c.steps.map((x) => '<li>' + looprail.kit.mini(x.kind, 20) + go(x.name) + '<span class="note">' + esc(x.kind) + '</span></li>').join('') +
      '</ul>'
    );
  }

  // K10, V4: brief is the brief file's path and its text.
  function brief(s: StepDef): string {
    if (!s.brief) return '';
    return sec('Brief', (s.brief.path ? '<p class="path">' + syntax.path(s.brief.path) + '</p>' : '') + (s.brief.text ? '<pre class="cb brieftext">' + syntax.markdown(s.brief.text) + '</pre>' : ''), 'brief');
  }

  // step is the full card of the step s.
  function step(h: Here, f: FileDef, at: string[], s: StepDef, view: string): string {
    const top =
      '<article class="card k-' +
      esc(s.kind) +
      '"' +
      marks.tint(f, s.name) +
      '>' +
      close +
      crumbs(h, at, s.name) +
      head(f, s.name, s.kind, view, s.for_each?.text) +
      (s.description ? '<p class="desc">' + esc(s.description) + '</p>' : '');
    if (view === 'toml') return top + source.block(f, [s.source_span], 'The step') + brief(s) + '</article>';
    return (
      top +
      '<div class="secs">' +
      sec('Order', order(h, f, at, s)) +
      sec('Configuration', configuration(f, s, h.d.hidden)) +
      sec('Reads', reads(h, f, at, s)) +
      sec('Writes', writes(h, f, at, s)) +
      sec('State', state(s)) +
      sec('Runs a looprail', runs(h, at, s), 'run') +
      '</div>' +
      brief(s) +
      '</article>'
    );
  }

  // K11: terminus is the full card of inputs, each input with its schema
  // or what it is derived from, its default, its description and the
  // steps that read it, then [config]; or of outputs, each with where it
  // is taken from and its description.
  export function terminus(h: Here, f: FileDef, at: string[], id: string, view: string): string {
    const ins = id === 'inputs';
    const top =
      '<article class="card k-' +
      id +
      '">' +
      close +
      crumbs(h, at, id) +
      head(f, id, id, view) +
      '<p class="desc">' +
      (ins ? 'What ' + esc(f.name) + ' takes in.' : 'What a run gives back.') +
      '</p>';
    if (view === 'toml') {
      const spans = ins ? (f.inputs || []).map((i) => i.source_span) : (f.outputs || []).map((o) => o.source_span);
      return top + source.block(f, spans, ins ? 'The inputs' : 'The outputs') + '</article>';
    }
    let body: string;
    if (ins) {
      const list = (f.inputs || []).map((i) => {
        const what = i.group === 'derived' ? (i.value !== undefined ? ' <span class="type">derived from ' + code(syntax.text(i.value)) + '</span>' : '') : typeOf(i.schema);
        const by = i.read_by.length ? 'Read by ' + links(h, f, at, i.read_by) : "Read by no step's template.";
        return (
          '<li><code class="ref">inputs.' +
          esc(i.name) +
          '</code>' +
          what +
          (i.default !== undefined ? ' <span class="type">default ' + valueOf(f, i.default) + '</span>' : '') +
          (i.description ? '<p class="idesc">' + esc(i.description) + '</p>' : '') +
          '<p class="used">' +
          by +
          '</p></li>'
        );
      });
      const config: (Row | false)[] = (f.config || []).map((c) => [c.key, valueOf(f, c.value)]);
      if (f.tmpdirs?.length) config.push(['tmpdirs', f.tmpdirs.map((t) => '<code>' + esc(t) + '</code>').join(', ')]);
      body = sec('Inputs', list.length ? '<ul class="refs">' + list.join('') + '</ul>' : '<p class="empty">The file takes no input.</p>') + sec('[config]', dl(config));
    } else {
      const list = (f.outputs || []).map(
        (o) =>
          '<li><code class="ref">outputs.' +
          esc(o.name) +
          '</code> <span class="type">from ' +
          code(syntax.text(o.from)) +
          '</span>' +
          (o.description ? '<p class="idesc">' + esc(o.description) + '</p>' : '') +
          '</li>',
      );
      body = sec('Outputs', list.length ? '<ul class="refs">' + list.join('') + '</ul>' : '<p class="empty">A run gives nothing back.</p>');
    }
    return top + '<div class="secs">' + body + '</div></article>';
  }

  // K12: overview is the card of the looprail while nothing is picked: its
  // description, path and spec_version, a pill per kind with its count,
  // its steps in order, and how to read the page. Its TOML view is
  // [metadata] and [config].
  export function overview(h: Here, f: FileDef, at: string[], view: string): string {
    const kinds = new Map<string, number>();
    for (const s of f.steps) kinds.set(s.kind, (kinds.get(s.kind) || 0) + 1);
    const top = '<article class="card k-overview">' + crumbs(h, at, null) + '<div class="chead"><h2 class="name">' + esc(f.name) + '</h2>' + views(f, view) + '</div>';
    if (view === 'toml') {
      const spans = (f.tables || []).filter((t) => t.name === 'metadata' || t.name === 'config').map((t) => t.source_span);
      return top + source.block(f, spans, 'The looprail') + '</article>';
    }
    const stage = layout.stages(f);
    return (
      top +
      (f.description ? '<p class="desc">' + esc(f.description) + '</p>' : '') +
      '<p class="path">' +
      syntax.path(f.path) +
      ' · spec_version ' +
      esc(f.spec_version) +
      '</p><p class="counts"><span class="total">' +
      f.steps.length +
      (f.steps.length === 1 ? ' step' : ' steps') +
      '</span> ' +
      [...kinds].map(([k, n]) => '<span class="pill k-' + esc(k) + '"' + marks.tint(f, f.steps.find((s) => s.kind === k)!.name) + '>' + looprail.kit.icon(k) + '<span>' + esc(k) + '</span> <b>' + n + '</b></span>').join(' ') +
      '</p><div class="secs">' +
      sec(
        'In order',
        f.steps.length
          ? '<ul class="substeps">' + f.steps.map((s) => '<li>' + looprail.kit.mini(s.kind, 20) + link(h, at, s.name) + '<span class="note">stage ' + (stage.get(s.name) || 0) + '</span></li>').join('') + '</ul>'
          : '<p class="empty">The looprail has no steps.</p>',
      ) +
      sec(
        'Reading this page',
        '<p class="idesc">This page reads the file only: it shows what the looprail is set to do, not a run of it. Pick a stop on the line for everything the file says about it, or switch the card to ' +
          source.label(f) +
          ' for the lines themselves.</p>',
      ) +
      '</div></article>'
    );
  }

  // of is the full card of f, the looprail of h at the end of its
  // place's dive, in the place's view: the card of the stop id, or the
  // overview for null.
  export function of(h: Here, f: FileDef, id: string | null): string {
    const { at, view } = h.place;
    const s = id ? data.step(f, id) : undefined;
    return s ? step(h, f, at, s, view) : id ? terminus(h, f, at, id, view) : overview(h, f, at, view);
  }

  // K1: draw writes the full card of f, the looprail h shows, into host,
  // the panel under the map or, under the breakpoint, the sheet over
  // scrim: the card of the stop in the spotlight, or the overview on a
  // wide window with nothing picked. The sheet is open only while card=1;
  // closing it leaves the spotlight.
  export function draw(host: HTMLElement, scrim: HTMLElement, h: Here, f: FileDef): void {
    listen();
    const place = h.place;
    const narrow = matchMedia(app().narrow).matches;
    const id = looprail.linemap.spotlight.idOf(f, place.at, place.sel);
    const open = narrow ? !!id && place.card : true;
    host.hidden = !open;
    scrim.hidden = !(open && narrow);
    host.classList.toggle('sheet', narrow);
    if (narrow) host.setAttribute('aria-label', 'The full card of ' + (id || ''));
    else host.setAttribute('aria-label', id ? 'The full card of ' + id : 'The looprail at a glance');
    const html = open ? of(h, f, id) : '';
    if (!html && !host.firstChild) return;
    looprail.markup.put(host, html);
  }

  // shut closes the sheet, which leaves the spotlight on, and puts the
  // focus on the spotlight card's Full card.
  function shut(): void {
    const sel = app().current().sel;
    if (!sel) return;
    app().select(sel, { still: true });
    document.querySelector<HTMLElement>('#lmap-page-map .spot [data-card]:not([data-view])')?.focus({ preventScroll: true });
  }

  let listening = false;

  // listen answers the card's controls: Close and the scrim close the
  // sheet; the switch changes the view; a stop's link moves the
  // spotlight, keeping the sheet open on it; a state key opens the State
  // page at it.
  function listen(): void {
    if (listening) return;
    listening = true;
    document.addEventListener('click', (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || !(e.target instanceof Element)) return;
      const t = e.target;
      if (t.closest('#lmap-scrim') || t.closest('#lmap-insp [data-close]')) {
        shut();
        return;
      }
      if (!t.closest('#lmap-insp')) return;
      let el: HTMLElement | null;
      if ((el = t.closest<HTMLElement>('[data-role="view"][data-view]'))) {
        app().setView(el.dataset.view === 'toml' ? 'toml' : 'card');
      } else if ((el = t.closest<HTMLElement>('[data-role="state"][data-state]'))) {
        app().setState(el.dataset.state!);
      } else if ((el = t.closest<HTMLElement>('a[data-role="go"][data-key]'))) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        const narrow = matchMedia(app().narrow).matches;
        app().select(el.dataset.key!, { card: narrow && app().current().card, view: app().current().view, still: !narrow });
      }
    });
  }
}
