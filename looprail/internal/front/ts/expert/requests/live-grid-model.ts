// live-grid-model.js is what the grid of live-grid.js decides with no page
// under it, so Node tests it (live-grid-model.test.ts): how a cell's text
// is read as its column's type, the list rows of cells give and its
// problems, the problems of a list given as JSON, the columns and rows that
// show a list, a block pasted from a spreadsheet and where a server's error
// is.
//
// A value of the wrong type, a value outside the enum or the schema's
// bounds (minimum, maximum, minLength, maxLength, pattern), an item
// repeated under uniqueItems, a key an item requires left blank, a column
// with no key or a repeated one, and too few or too many items are
// problems. A pattern is checked in the page only when it is cheap to run:
// one with a repeat that holds a repeat or a |, a value it would take too
// many tries on, and the cells past the tries a check of the whole list may
// spend are left to the server. It reads no document. It adds to
// looprail.grid, which live-grid.js draws with:
//
//   specOf(f)          The grid's spec of a form field.
//   columns(spec)      The grid's columns as it starts, before the person
//                      adds any.
//   typeOf(col)        A column's type in words.
//   kinds, kindOf(col) The types a column of open keys may take, and the
//                      one it has.
//   choices(col)       The values a Choice or Yes/No column offers.
//   freeColumn(spec, name, values)
//                      A column of a key the person adds.
//   quoted(v)          v as the problems quote it.
//   cell(text, col)    What a cell's text is as its column's type.
//   read(spec, rows, cols)  The list rows of cells give, and its problems.
//   blankRow(row)      Whether a row is left blank, and so no item.
//   checkList(spec, v) The problems of a list given as JSON.
//   layout(spec, v, cols)   The columns and the rows of cells that show a
//                      list, keeping the person's columns of cols, or null
//                      when the grid cannot show it.
//   pasted(text)       The rows of cells a pasted block holds.
//   placed(path)       The item and the key a server's error names.
//   edit(spec, sheet, action)
//                      The Sheet, the grid's columns and rows of cells,
//                      after one Edit a person makes, with the cell or the
//                      key the focus goes to and what the grid's note says:
//                      a cell typed or picked, an item added after a row
//                      or removed, a column added or removed, a block
//                      pasted at a cell, or the values ticked in Add from
//                      list. It changes no sheet it is given.
namespace looprail.grid {
  // Value is what a value of a column, or of an item, may be: its type,
  // the values of its enum and its bounds, as the schema says. A column the
  // person adds may also be auto or json, and the type of an object item's
  // other keys is '' when they may hold any value.
  export interface Value {
    type: string;
    enum?: string[];
    minimum?: number;
    maximum?: number;
    exclusive_minimum?: number;
    exclusive_maximum?: number;
    min_length?: number;
    max_length?: number;
    pattern?: string;
  }

  // Column is a column of the grid: a property of an object item, a key
  // the person added when free is set, or, with no name, the item itself.
  export interface Column extends Value {
    name: string;
    title?: string;
    required?: boolean;
    free?: boolean;
  }

  // Spec is what the grid edits: its items' type, enum and bounds, the
  // columns of an object item and what its other keys hold, when it allows
  // them, and the bounds of the list.
  export interface Spec extends Value {
    columns?: Column[];
    extra?: Value;
    unique?: boolean;
    min?: number;
    max?: number;
  }

  // Problem is something wrong with the list: at a row and a column of the
  // grid, or for the whole row when col is -1; at a column's key when row
  // is -1, or for the whole list when col is -1 too. key names the column
  // by its key instead, as the server does.
  export interface Problem {
    row: number;
    col: number;
    msg: string;
    key?: string;
  }

  // Result is the list as it stands and what is wrong with it. value is
  // undefined when the list holds nothing.
  export interface Result {
    value: unknown[] | undefined;
    problems: Problem[];
  }

  // Layout is the columns and the rows of cells that show a list.
  export interface Layout {
    cols: Column[];
    rows: string[][];
  }

  // State is what a grid holds, to draw it again as it was: its columns,
  // its rows of cells, and the text of its JSON while it edits as JSON.
  export interface State {
    cols: Column[];
    rows: string[][];
    json: string | null;
  }

  // Grid is a grid drawn: its root, the list it gives, what it holds, and
  // mark, which flags the problems the server found.
  export interface Grid {
    root: HTMLElement;
    result(): Result;
    state(): State;
    restore(s: State): void;
    mark(problems: Problem[]): void;
    first(): HTMLElement | null;
  }

  type Cell = { v: unknown; err?: undefined } | { v?: undefined; err: string } | { v?: undefined; err?: undefined; blank: true };

  const typeWords: Record<string, string> = { string: 'Text', number: 'Number', integer: 'Whole number', boolean: 'Yes/No', auto: 'Auto', json: 'JSON', '': 'Any' };
  // kinds are the types a person may give a column the schema leaves open.
  export const kinds: [string, string][] = [
    ['auto', 'Auto'],
    ['string', 'Text'],
    ['number', 'Number'],
    ['boolean', 'Yes/No'],
    ['json', 'JSON'],
    ['choice', 'Choice'],
  ];
  const numberRe = /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
  const yes = ['true', 'yes'];
  const no = ['false', 'no'];

  function bounds(from: Value, to: Value): void {
    if (from.minimum !== undefined) to.minimum = from.minimum;
    if (from.maximum !== undefined) to.maximum = from.maximum;
    if (from.exclusive_minimum !== undefined) to.exclusive_minimum = from.exclusive_minimum;
    if (from.exclusive_maximum !== undefined) to.exclusive_maximum = from.exclusive_maximum;
    if (from.min_length !== undefined) to.min_length = from.min_length;
    if (from.max_length !== undefined) to.max_length = from.max_length;
    if (from.pattern) to.pattern = from.pattern;
  }

  export function specOf(f: LooprailFormField): Spec {
    const it: LooprailFormItems = f.items || { type: 'string', enum: f.enum };
    const s: Spec = { type: it.type || 'string' };
    if (it.enum && it.enum.length) s.enum = it.enum;
    bounds(it, s);
    if (it.columns && it.columns.length) s.columns = it.columns;
    if (it.extra) s.extra = it.extra;
    if (f.unique_items) s.unique = true;
    if (typeof f.min_items === 'number') s.min = f.min_items;
    if (typeof f.max_items === 'number') s.max = f.max_items;
    return s;
  }

  // freeColumn is a column of a key the person adds: of the type the schema
  // gives an object item's other keys, else of the type its values have, or
  // Auto when it has none.
  export function freeColumn(spec: Spec, name: string, values?: unknown[]): Column {
    if (spec.extra && spec.extra.type) return { ...spec.extra, name, free: true };
    let type = 'auto';
    if (values && values.length) type = ['number', 'boolean', 'string'].find((t) => values.every((x) => typeof x === t && fits(x, { type: t }))) || 'json';
    return { name, type, free: true };
  }

  export function columns(spec: Spec): Column[] {
    if (spec.type === 'object') {
      const cols = (spec.columns || []).map((c) => ({ ...c }));
      if (!cols.length && spec.extra) cols.push(freeColumn(spec, ''));
      return cols;
    }
    const col: Column = { name: '', type: spec.type };
    if (spec.enum) col.enum = spec.enum;
    bounds(spec, col);
    return [col];
  }

  export function typeOf(col: Column): string {
    return col.enum && (col.enum.length || col.free) ? 'Choice' : (typeWords[col.type] ?? col.type);
  }

  // kindOf is the type a person sees a column they may type as.
  export function kindOf(col: Column): string {
    return col.enum ? 'choice' : col.type;
  }

  // choices are the values a cell offers in its list.
  export function choices(col: Column): string[] {
    if (col.enum && col.enum.length) return col.enum;
    return col.type === 'boolean' ? ['true', 'false'] : [];
  }

  export function quoted(v: string): string {
    return JSON.stringify(v);
  }

  function enumWords(values: string[]): string {
    return values.map(quoted).join(', ');
  }

  // Pattern is a schema's pattern compiled for the page, with the choices
  // a backtracking engine makes on it, which shape counts.
  interface Pattern extends Shape {
    re: RegExp;
  }

  // patterns holds each pattern compiled, and null for one only the
  // server checks, with Go's RE2.
  const patterns = new Map<string, Pattern | null>();

  function pattern(p: string): Pattern | null {
    let pt = patterns.get(p);
    if (pt === undefined) {
      const js = asJS(p);
      const s = js === null ? null : shape(js);
      try {
        pt = js === null || s === null ? null : { ...s, re: new RegExp(js, 'u') };
      } catch {
        pt = null;
      }
      patterns.set(p, pt);
    }
    return pt;
  }

  // Shape is what a backtracking engine may try on a pattern: its repeats
  // that leave a choice of count, such as *, + and {2,}, and its |.
  export interface Shape {
    repeats: number;
    bars: number;
  }

  // shape counts the choices of a pattern given as JavaScript, or gives
  // null when a repeat holds a repeat or a |, as ^(a+)+$ and (a|a)*$ do:
  // the browser's engine backtracks through such a pattern in time that
  // grows exponentially with the value, and the page must not hang on an
  // agent's pattern, so only the server, whose RE2 runs in linear time,
  // checks it. Patterns that reach the page compile in RE2, so they hold
  // no backreference and no lookaround.
  export function shape(js: string): Shape | null {
    const open: boolean[] = []; // whether each open group holds a choice
    const s: Shape = { repeats: 0, bars: 0 };
    const mark = (): void => {
      if (open.length) open[open.length - 1] = true;
    };
    for (let i = 0; i < js.length; i++) {
      const ch = js[i];
      let held = false;
      if (ch === '\\') i++;
      else if (ch === '[') {
        if (js[i + 1] === '^') i++;
        for (i++; i < js.length && js[i] !== ']'; i++) if (js[i] === '\\') i++;
      } else if (ch === '(') {
        open.push(false);
        continue;
      } else if (ch === ')') held = open.pop() ?? false;
      else if (ch === '|') {
        s.bars++;
        mark();
        continue;
      }
      const q = quantifier(js, i + 1);
      if (q) {
        if (held) return null;
        if (q.choice) {
          s.repeats++;
          mark();
        }
        i += q.len;
      }
      if (held) mark();
    }
    return s;
  }

  // quantifier reads the quantifier at js[i], if there is one: its length,
  // with a lazy ?, and whether it leaves a choice of count, as {3} does not.
  function quantifier(js: string, i: number): { len: number; choice: boolean } | null {
    let q: { len: number; choice: boolean } | null = null;
    if ('*+?'.indexOf(js[i]) >= 0) q = { len: 1, choice: true };
    else if (js[i] === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(js.slice(i));
      if (m) q = { len: m[0].length, choice: m[2] !== undefined && m[3] !== m[1] };
    }
    if (q && js[i + q.len] === '?') q.len++;
    return q;
  }

  // valueTries is the most tries the page lets a pattern make on one
  // value, and checkTries the most it lets the patterns make on all the
  // values of one check of the list, which runs on every keystroke. V8
  // spends about 0.5 to 1 ns a try on a laptop, and the 5.4 s that
  // ^(a+)+$ takes on 30 characters is about 5 ns a step: at that slower
  // rate a value costs at most 0.5 ms and a whole check at most 5 ms, however
  // many rows the grid has.
  const valueTries = 1e5;
  const checkTries = 1e6;

  // Budget is the tries the patterns of one check have left.
  export interface Budget {
    tries: number;
  }

  // tries is the most tries the engine makes testing a pattern on a value
  // of n characters, or Infinity above valueTries. With no repeat holding
  // a choice, it tries at most every start, every split of the value among
  // the repeats and every side of each |: (n+1) · C(n+repeats, repeats) ·
  // 2^bars. A value it cannot afford only the server checks, so a long
  // value, a pattern of many repeats or a grid of many rows cannot stall
  // the page either.
  export function tries(s: Shape, n: number): number {
    let t = (n + 1) * Math.pow(2, s.bars);
    for (let k = 1; k <= s.repeats && t <= valueTries; k++) t = (t * (n + k)) / k;
    return t <= valueTries ? t : Infinity;
  }

  // asJS gives an RE2 pattern as a JavaScript one of the same meaning, or
  // null when it holds what the two read differently, so the page never
  // blocks a value the server takes. RE2's . skips only \n, while
  // JavaScript's also skips \r, U+2028 and U+2029; \s and \S differ in the
  // spaces they cover, and \p and \P in the names they know. What else
  // JavaScript reads differently it rejects with the 'u' flag, such as
  // POSIX classes, \A, \z and \Q, so the compile leaves it out.
  export function asJS(p: string): string | null {
    let out = '';
    let inClass = false;
    for (let i = 0; i < p.length; i++) {
      const ch = p[i];
      if (ch === '\\') {
        const next = p[i + 1];
        if (next === undefined || 'sSpP'.indexOf(next) >= 0) return null;
        out += ch + next;
        i++;
      } else if (inClass) {
        if (ch === ']') inClass = false;
        out += ch;
      } else if (ch === '[') {
        inClass = true;
        out += ch;
        if (p[i + 1] === '^') out += p[++i];
      } else out += ch === '.' ? '[^\\n]' : ch;
    }
    return out;
  }

  // parse reads a cell's text as its column's type, and nothing more.
  function parse(text: string, col: Value): Cell {
    const t = text.trim();
    if (!t) return { blank: true };
    switch (col.type) {
      case 'number':
      case 'integer': {
        if (!numberRe.test(t)) return { err: quoted(t) + ' is not a number' };
        const n = Number(t);
        if (!isFinite(n)) return { err: quoted(t) + ' is not a number' };
        if (col.type === 'integer' && !Number.isInteger(n)) return { err: t + ' is not a whole number' };
        return { v: n };
      }
      case 'boolean': {
        const w = t.toLowerCase();
        if (yes.indexOf(w) >= 0) return { v: true };
        if (no.indexOf(w) >= 0) return { v: false };
        return { err: quoted(t) + ' is not yes or no' };
      }
      case 'json': {
        const p = looprail.jsonedit.check(t);
        if (p) return { err: 'is not valid JSON: line ' + p.line + ', column ' + p.col + ': ' + p.msg };
        const v: unknown = JSON.parse(t);
        return { v };
      }
      case 'auto':
        if (numberRe.test(t) && isFinite(Number(t))) return { v: Number(t) };
        if (t === 'true' || t === 'false') return { v: t === 'true' };
    }
    return { v: text };
  }

  // rule is what a value breaks of its column's enum and bounds, worded as
  // the server words it, or '' when it keeps them. Its pattern is tested
  // only while the tries it needs fit in what budget has left.
  function rule(v: unknown, col: Value, budget: Budget): string {
    if (typeof v === 'number') {
      if (col.minimum !== undefined && v < col.minimum) return v + ' is below minimum ' + col.minimum;
      if (col.maximum !== undefined && v > col.maximum) return v + ' is above maximum ' + col.maximum;
      if (col.exclusive_minimum !== undefined && v <= col.exclusive_minimum) return v + ' is not above ' + col.exclusive_minimum;
      if (col.exclusive_maximum !== undefined && v >= col.exclusive_maximum) return v + ' is not below ' + col.exclusive_maximum;
    }
    if (typeof v === 'string') {
      if (col.enum && col.enum.length && col.enum.indexOf(v) < 0) return quoted(v) + ' is not one of ' + enumWords(col.enum);
      const n = Array.from(v).length;
      if (col.min_length !== undefined && n < col.min_length) return quoted(v) + ' is ' + n + ' characters, below minLength ' + col.min_length;
      if (col.max_length !== undefined && n > col.max_length) return quoted(v) + ' is ' + n + ' characters, above maxLength ' + col.max_length;
      const pt = col.pattern ? pattern(col.pattern) : null;
      const t = pt ? tries(pt, n) : Infinity;
      if (pt && col.pattern && t <= budget.tries) {
        budget.tries -= t;
        if (!pt.re.test(v)) return quoted(v) + ' does not match pattern ' + quoted(col.pattern);
      }
    }
    return '';
  }

  export function cell(text: string, col: Value, budget: Budget = { tries: valueTries }): Cell {
    const c = parse(text, col);
    if (c.err !== undefined || 'blank' in c) return c;
    const msg = rule(c.v, col, budget);
    return msg ? { err: msg } : c;
  }

  // typeProblem is what is wrong with the type of a value of a column,
  // given as JSON, or '' when it is of it.
  function typeProblem(v: unknown, col: Value): string {
    const shown = JSON.stringify(v);
    switch (col.type) {
      case 'number':
        return typeof v === 'number' ? '' : shown + ' is not a number';
      case 'integer':
        return typeof v === 'number' && Number.isInteger(v) ? '' : shown + ' is not a whole number';
      case 'boolean':
        return typeof v === 'boolean' ? '' : shown + ' is not true or false';
      case 'string':
        return typeof v === 'string' ? '' : shown + ' is not text';
      case 'auto':
        return primitive(v) ? '' : shown + ' is not text, a number or true or false';
    }
    return '';
  }

  function valueProblem(v: unknown, col: Value, budget: Budget): string {
    return typeProblem(v, col) || rule(v, col, budget);
  }

  function isObject(v: unknown): v is Record<string, unknown> {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  // canon is a value as JSON with its keys sorted, so equal items compare
  // equal.
  function canon(v: unknown): string {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (isObject(v))
      return (
        '{' +
        Object.keys(v)
          .sort()
          .map((k) => JSON.stringify(k) + ':' + canon(v[k]))
          .join(',') +
        '}'
      );
    return JSON.stringify(v);
  }

  // listProblems adds what is wrong with the list as a whole, its items at
  // the rows rowOf names: an item repeated under uniqueItems, and too few
  // or too many items.
  function listProblems(spec: Spec, items: unknown[], rowOf: number[], problems: Problem[]): void {
    if (spec.unique) {
      const seen = new Map<string, number>();
      items.forEach((v, i) => {
        const k = canon(v);
        const at = seen.get(k);
        if (at === undefined) seen.set(k, i);
        else problems.push({ row: rowOf[i], col: -1, msg: 'repeats item ' + (rowOf[at] + 1) + ': the items must be unique' });
      });
    }
    const n = items.length;
    if (n > 0 && spec.min !== undefined && n < spec.min) problems.push({ row: -1, col: -1, msg: 'needs at least ' + spec.min + (spec.min === 1 ? ' item' : ' items') + ', and has ' + n });
    if (spec.max !== undefined && n > spec.max) problems.push({ row: -1, col: -1, msg: 'takes at most ' + spec.max + (spec.max === 1 ? ' item' : ' items') + ', and has ' + n });
  }

  // keyProblems adds what is wrong with the keys of the columns the person
  // added: one left blank while its column holds a value, and one repeated.
  function keyProblems(cols: Column[], rows: string[][], problems: Problem[]): void {
    cols.forEach((col, c) => {
      if (!col.free) return;
      if (!col.name.trim()) {
        if (rows.some((r) => (r[c] || '').trim())) problems.push({ row: -1, col: c, msg: 'needs a key' });
        return;
      }
      const at = cols.findIndex((k) => k.name === col.name);
      if (at !== c) problems.push({ row: -1, col: c, msg: 'repeats the key ' + quoted(col.name) + ' of column ' + (at + 1) });
    });
  }

  export function blankRow(row: string[]): boolean {
    return row.every((t) => !t.trim());
  }

  export function read(spec: Spec, rows: string[][], cols: Column[] = columns(spec)): Result {
    const problems: Problem[] = [];
    const items: unknown[] = [];
    const rowOf: number[] = [];
    const budget: Budget = { tries: checkTries };
    if (spec.type === 'object') keyProblems(cols, rows, problems);
    rows.forEach((row, r) => {
      if (blankRow(row)) return;
      if (spec.type !== 'object') {
        const c = cell(row[0] || '', cols[0], budget);
        if (c.err !== undefined) problems.push({ row: r, col: 0, msg: c.err });
        items.push(c.err !== undefined ? row[0] : c.v);
        rowOf.push(r);
        return;
      }
      const item: Record<string, unknown> = {};
      cols.forEach((col, i) => {
        if (col.free && !col.name.trim()) return;
        const c = cell(row[i] || '', col, budget);
        if (c.err !== undefined) problems.push({ row: r, col: i, msg: c.err });
        else if (c.v !== undefined) item[col.name] = c.v;
        else if (col.required) problems.push({ row: r, col: i, msg: 'needs ' + (col.title || col.name) });
      });
      items.push(item);
      rowOf.push(r);
    });
    listProblems(spec, items, rowOf, problems);
    return { value: items.length ? items : undefined, problems };
  }

  export function checkList(spec: Spec, v: unknown): Problem[] {
    if (!Array.isArray(v)) return [{ row: -1, col: -1, msg: 'must be a list, in [ ]' }];
    const cols = spec.type === 'object' ? spec.columns || [] : columns(spec);
    const problems: Problem[] = [];
    const budget: Budget = { tries: checkTries };
    v.forEach((item, r) => {
      if (spec.type !== 'object') {
        const msg = valueProblem(item, cols[0], budget);
        if (msg) problems.push({ row: r, col: 0, msg });
        return;
      }
      if (!isObject(item)) {
        problems.push({ row: r, col: -1, msg: JSON.stringify(item) + ' is not an object' });
        return;
      }
      for (const k of Object.keys(item)) {
        if (cols.some((c) => c.name === k)) continue;
        if (!spec.extra) {
          problems.push({ row: r, col: -1, msg: 'has ' + quoted(k) + ', which is not one of its properties' });
          continue;
        }
        const msg = valueProblem(item[k], spec.extra, budget);
        if (msg) problems.push({ row: r, col: -1, msg: quoted(k) + ': ' + msg });
      }
      cols.forEach((col, i) => {
        if (!(col.name in item)) {
          if (col.required) problems.push({ row: r, col: i, msg: 'needs ' + (col.title || col.name) });
          return;
        }
        const msg = valueProblem(item[col.name], col, budget);
        if (msg) problems.push({ row: r, col: i, msg });
      });
    });
    listProblems(
      spec,
      v,
      v.map((_, i) => i),
      problems,
    );
    return problems;
  }

  // text is a value as a cell of its column shows it, '' for none.
  function text(v: unknown, col: Value): string {
    if (v === undefined) return '';
    if (col.type === 'json') return JSON.stringify(v);
    if (v === null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    return JSON.stringify(v);
  }

  function primitive(v: unknown): boolean {
    return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
  }

  // fits reports a value a cell of the column shows and reads back as it
  // is, whether it keeps the column's enum and bounds or not.
  function fits(v: unknown, col: Value): boolean {
    const c = parse(text(v, col), col);
    return c.err === undefined && !('blank' in c) && canon(c.v) === canon(v);
  }

  export function layout(spec: Spec, v: unknown, prev?: Column[]): Layout | null {
    const kept = (prev || []).filter((c) => c.free).map((c) => ({ ...c }));
    if (v === undefined || v === null) {
      const cols = columns(spec);
      if (kept.length) return { cols: cols.filter((c) => !c.free).concat(kept), rows: [] };
      return { cols, rows: [] };
    }
    if (!Array.isArray(v)) return null;
    if (spec.type !== 'object') {
      const col = columns(spec)[0];
      if (!v.every((item) => fits(item, col))) return null;
      return { cols: [col], rows: v.map((item) => [text(item, col)]) };
    }
    const items: unknown[] = v;
    if (!items.every(isObject)) return null;
    const cols = (spec.columns || []).map((c) => ({ ...c }));
    // The keys no property names, in the order they first appear.
    const keys: string[] = [];
    for (const item of items) for (const k of Object.keys(item)) if (!cols.some((c) => c.name === k) && keys.indexOf(k) < 0) keys.push(k);
    if (keys.length && !spec.extra) return null;
    for (const k of keys) {
      const values = items.filter((item) => k in item).map((item) => item[k]);
      const was = kept.find((c) => c.name === k);
      cols.push(was && values.every((x) => fits(x, was)) ? was : freeColumn(spec, k, values));
    }
    // The columns the person added and left empty stay.
    for (const c of kept) if (!cols.some((k) => k.name === c.name)) cols.push(c);
    if (!cols.length) cols.push(freeColumn(spec, ''));
    const rows: string[][] = [];
    for (const item of items) {
      if (cols.some((c) => c.name in item && !fits(item[c.name], c))) return null;
      rows.push(cols.map((c) => (c.name in item ? text(item[c.name], c) : '')));
    }
    return { cols, rows };
  }

  export function pasted(t: string): string[][] {
    const lines = t.replace(/\r\n?/g, '\n').split('\n');
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return lines.map((l) => l.split('\t'));
  }

  // placed reads where a message of the server's says the problem is: an
  // item, from 0, and a key of it, as in [2].port: …, with the rest of the
  // message.
  export function placed(msg: string): { item: number; prop: string; msg: string } | null {
    const m = /^\[(\d+)\](?:\.([^:\s]+))?: (.*)$/s.exec(msg);
    return m ? { item: Number(m[1]), prop: m[2] || '', msg: m[3] } : null;
  }

  // Sheet is what the grid shows: its columns and its rows of cells, each
  // row a cell a column.
  export interface Sheet {
    cols: Column[];
    rows: string[][];
  }

  export type Edit =
    | { type: 'cell'; row: number; col: number; text: string }
    | { type: 'addRow'; after: number; col: number }
    | { type: 'removeRow'; row: number; col: number }
    | { type: 'addColumn' }
    | { type: 'removeColumn'; col: number }
    | { type: 'paste'; row: number; col: number; text: string }
    | { type: 'pick'; values: readonly string[] };

  // Edited is the sheet after an edit, where the focus goes, a cell, or a
  // column's key when row is -1, or null to leave it, and the note, or null
  // to leave it.
  export interface Edited {
    sheet: Sheet;
    focus: { row: number; col: number } | null;
    note: string | null;
  }

  function copy(sh: Sheet): Sheet {
    return { cols: sh.cols.slice(), rows: sh.rows.map((r) => r.slice()) };
  }

  export function edit(spec: Spec, sheet: Sheet, a: Edit): Edited {
    const sh = copy(sheet);
    const blank = (): string[] => sh.cols.map(() => '');
    switch (a.type) {
      case 'cell':
        if (sh.rows[a.row] && a.col < sh.cols.length) sh.rows[a.row][a.col] = a.text;
        return { sheet: sh, focus: null, note: null };
      case 'addRow':
        sh.rows.splice(a.after + 1, 0, blank());
        return { sheet: sh, focus: { row: a.after + 1, col: a.col }, note: null };
      case 'removeRow':
        // The only row is emptied, never removed: the grid keeps a row to
        // type in.
        if (sh.rows.length <= 1) {
          sh.rows = [blank()];
          return { sheet: sh, focus: { row: 0, col: a.col }, note: null };
        }
        sh.rows.splice(a.row, 1);
        return { sheet: sh, focus: { row: Math.min(a.row, sh.rows.length - 1), col: a.col }, note: null };
      case 'addColumn':
        sh.cols.push(freeColumn(spec, ''));
        for (const r of sh.rows) r.push('');
        return { sheet: sh, focus: { row: -1, col: sh.cols.length - 1 }, note: 'Added column ' + sh.cols.length + ': name its key.' };
      case 'removeColumn': {
        const name = sh.cols[a.col] ? sh.cols[a.col].name : '';
        sh.cols.splice(a.col, 1);
        for (const r of sh.rows) r.splice(a.col, 1);
        if (!sh.cols.length) {
          sh.cols.push(freeColumn(spec, ''));
          sh.rows = sh.rows.map(() => ['']);
        }
        return { sheet: sh, focus: { row: -1, col: Math.min(a.col, sh.cols.length - 1) }, note: 'Removed column ' + (a.col + 1) + (name ? ' (' + name + ').' : '.') };
      }
      case 'paste': {
        let block = pasted(a.text);
        if (spec.type !== 'object') block = block.flatMap((row) => row.map((x) => [x]));
        block.forEach((cells, i) => {
          const at = a.row + i;
          while (sh.rows.length <= at) sh.rows.push(blank());
          cells.forEach((x, j) => {
            if (a.col + j < sh.cols.length) sh.rows[at][a.col + j] = x.trim();
          });
        });
        return {
          sheet: sh,
          focus: { row: Math.min(a.row + block.length - 1, sh.rows.length - 1), col: a.col },
          note: 'Pasted ' + block.length + (block.length === 1 ? ' row.' : ' rows.'),
        };
      }
      case 'pick':
        sh.rows = sh.rows.filter((row) => !blankRow(row)).concat(a.values.map((v) => [v]));
        return {
          sheet: sh,
          focus: { row: sh.rows.length - 1, col: 0 },
          note: a.values.length ? 'Added ' + a.values.length + (a.values.length === 1 ? ' item.' : ' items.') : 'Added nothing.',
        };
    }
  }
}
