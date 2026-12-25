// What the file says, in a few words: the line at a glance, and a schema.
namespace looprail.linemap.words {
  type FileDef = looprail.linemap.data.FileDef;
  const layout = looprail.linemap.layout;

  // count is n and the noun, as one word or many, or '' for none.
  const count = (n: number, one: string, many: string): string => (n ? n + ' ' + (n === 1 ? one : many) : '');

  // many is n and the noun, as one word or many, "0 steps" for none.
  export const many = (n: number, one: string, more: string): string => n + ' ' + (n === 1 ? one : more);

  // base is the file name a path ends in.
  export const base = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() || path;

  // glance is the line at a glance, one part per fact, the counts of zero
  // left out: "12 steps in 11 stages", "up to 8 at once", "2 gates",
  // "1 way back", "1 way on", "1 ask of a person", "1 nested looprail".
  // "up to" counts the steps of the largest stage and what a for_each
  // runs at once only when the file gives that number, so it never states
  // the three tracks drawn for a for_each the file says nothing of.
  export function glance(f: FileDef): string[] {
    const L = layout.of(f);
    const n = f.steps.length;
    const most = Math.max(
      1,
      ...L.cols.slice(1, -1).map((col) => col.filter((nd) => nd.real).length),
      ...f.steps.map((s) => layout.eachAtOnce(f, s) || 0),
    );
    const kind = (k: string): number => f.steps.filter((s) => s.kind === k).length;
    return [
      n ? count(n, 'step', 'steps') + ' in ' + count(L.stages, 'stage', 'stages') : 'no steps',
      most > 1 ? 'up to ' + most + ' at once' : '',
      count(f.steps.filter((s) => s.gate).length, 'gate', 'gates'),
      count(f.steps.filter((s) => s.on_fail && !s.on_fail.ahead).length, 'way back', 'ways back'),
      count(f.steps.filter((s) => s.on_fail?.ahead).length, 'way on', 'ways on'),
      count(kind('human'), 'ask of a person', 'asks of a person'),
      count(kind('looprail'), 'nested looprail', 'nested looprails'),
    ].filter(Boolean);
  }

  // whenWords is a when in a few words: the expression without its {{ }},
  // without the steps.<x>.outputs., inputs. and state. before a name, ==
  // as =, != as ≠, && as "and" and || as "or".
  export function whenWords(w: string): string {
    return w
      .replace(/^\s*\{\{\s*|\s*\}\}\s*$/g, '')
      .replace(/\bsteps\.[\w-]+\.outputs\./g, '')
      .replace(/\b(inputs|state)\./g, '')
      .replace(/!=/g, '≠')
      .replace(/==/g, '=')
      .replace(/&&/g, 'and')
      .replace(/\|\|/g, 'or');
  }

  // few is the first three names, then ", …" when there are more.
  const few = (names: string[]): string => names.slice(0, 3).join(', ') + (names.length > 3 ? ', …' : '');

  // field is the string the inline table of a key the step sets as TOML
  // gives field, as `input = { kind = "confirm" }` gives kind, or ''.
  function field(text: string, name: string): string {
    const m = new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"').exec(text);
    return m ? m[1] : '';
  }

  // X2: facts are the short facts of the stop id of f, as the Facts layer
  // writes them under its name: until, timeout, accept_exit, a person's
  // input.kind, the agent, the decision model, the method, the MCP tool,
  // the runtime, cwd, the brief and for_each with its most items, each as
  // the step sets it; with none of them, the outputs it gives. For
  // inputs, the first three inputs, or "takes no input"; for outputs, the
  // first three outputs, or "gives nothing back".
  export function facts(f: FileDef, id: string): string[] {
    if (id === 'inputs') return f.inputs?.length ? [few(f.inputs.map((x) => x.name))] : ['takes no input'];
    if (id === 'outputs') return f.outputs?.length ? [few(f.outputs.map((x) => x.name))] : ['gives nothing back'];
    const s = looprail.linemap.data.step(f, id);
    if (!s) return [];
    const key = (k: string): string => s.keys.find((x) => x.key === k)?.text || '';
    const out: string[] = [];
    if (s.until) out.push('until ' + s.until.condition);
    if (s.timeout) out.push('timeout ' + s.timeout);
    const exit = key('accept_exit').replace(/^accept_exit\s*=\s*/, '');
    if (exit) out.push('accept_exit ' + exit.replace(/^\[\s*|\s*\]$/g, ''));
    const kind = field(key('input'), 'kind');
    if (kind) out.push(kind);
    if (s.agent) out.push(s.agent);
    const model = field(key('decision-model'), 'name');
    if (model) out.push(model);
    for (const k of ['method', 'tool', 'runtime']) if (key(k)) out.push(key(k));
    if (key('cwd')) out.push('cwd ' + key('cwd'));
    if (s.brief) out.push('brief ' + base(s.brief.path));
    if (s.for_each) {
      const most = s.for_each.max_items;
      out.push('for_each' + (most === undefined ? '' : ' · at most ' + most + (most === 1 ? ' item' : ' items')));
    }
    if (!out.length && s.outputs.length) out.push('gives ' + few(s.outputs.map((o) => o.name)));
    return out;
  }

  // describe is what a stop says of itself: a step's description, or what
  // a terminus is.
  export function describe(f: FileDef, id: string): string {
    const s = looprail.linemap.data.step(f, id);
    if (s) return s.description || '';
    return id === 'inputs' ? 'What ' + f.name + ' takes in.' : 'What a run gives back.';
  }

  // value is a constant of a schema as JSON writes it, a string bare.
  const value = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v));

  // schemaWords is a schema as written, in a few words: "string minLength
  // 1", "integer ≥ 1", "a | b | c" for an enum, "array (at least 1, at
  // most 8) of { issue: integer, title: string }", "object", "any", and
  // "pattern" where one is set. A schema of true takes anything, and one
  // that is no object says nothing.
  export function schemaWords(s: unknown): string {
    if (s === true) return 'any';
    if (!s || typeof s !== 'object' || Array.isArray(s)) return '';
    const o = s as Record<string, unknown>;
    if (Array.isArray(o.enum)) return o.enum.map(value).join(' | ');
    if ('const' in o) return value(o.const);
    const t = Array.isArray(o.type) ? o.type.join(' | ') : typeof o.type === 'string' ? o.type : '';
    const n = (k: string): number | undefined => (typeof o[k] === 'number' ? (o[k] as number) : undefined);
    const parts = (list: (string | false)[]): string => list.filter(Boolean).join(', ');
    if (t === 'array') {
      const min = n('minItems');
      const max = n('maxItems');
      const lim = parts([min !== undefined && min > 0 && 'at least ' + min, max !== undefined && 'at most ' + max]);
      const items = o.items && typeof o.items === 'object' ? schemaWords(o.items) : '';
      return 'array' + (lim ? ' (' + lim + ')' : '') + (items ? ' of ' + items : '');
    }
    if (t === 'object' || (!t && o.properties)) {
      const props = o.properties && typeof o.properties === 'object' ? Object.entries(o.properties as Record<string, unknown>) : [];
      return props.length ? '{ ' + props.map(([k, v]) => k + ': ' + (schemaWords(v) || 'any')).join(', ') + ' }' : 'object';
    }
    const lim = parts([
      n('minimum') !== undefined && '≥ ' + n('minimum'),
      n('maximum') !== undefined && '≤ ' + n('maximum'),
      n('minLength') !== undefined && 'minLength ' + n('minLength'),
      n('maxLength') !== undefined && 'maxLength ' + n('maxLength'),
      typeof o.pattern === 'string' && 'pattern',
    ]);
    return (t || 'any') + (lim ? ' ' + lim : '');
  }
}
