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
