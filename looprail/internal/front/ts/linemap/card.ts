// What the cards say of a step. remarks is shared by the spotlight card
// and the full card: one short row for each key the file sets beyond the
// step's kind, its needs and its description, the value as written.
namespace looprail.linemap.card {
  type StepDef = looprail.linemap.data.StepDef;
  const esc = looprail.escape.esc;
  const syntax = looprail.linemap.syntax;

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
    const hid = '<span class="t-hid" title="looprail render does not write this value into the page">' + esc(hidden) + '</span>';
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
}
