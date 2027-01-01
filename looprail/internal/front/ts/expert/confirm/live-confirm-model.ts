// live-confirm-model.js is what live-confirm.js decides with no page under
// it, so Node tests it (live-confirm-model.test.ts): the fields of the
// review of a new run and of the inputs a run asks for, the text each
// starts with, what the summary says of each, what is wrong with each, the
// command line of the choices, and what Start and Cancel post. It reads no
// document. A draft is the text of every field, by field name: an input by
// its name, an agent's model as models.<agent>, a limit as limits.<key>
// and a kind's as kinds.<key>, the names the run's bad input errors give.
// It is looprail.confirmModel:
//
//   modelsOf(agent), limitOf(key), kindOf(key)
//                         The field names of an agent's model and of a
//                         limit, of this run or of every run in your home.
//   isLimit(name), sectionOf(name)
//                         Whether a field is a limit; the section it is
//                         in: inputs, models or limits.
//   sections(r)           The sections the request r shows.
//   inputsOf(r), confOf(r)
//                         The inputs of r, each as the review gives it,
//                         and the rest of the review, which an inputs
//                         request has none of.
//   initial(r, inputs)    The text of every field as the run showed it.
//   sourceWords(source), limitSource(l)
//                         Where an input's value, or a limit's cap, comes
//                         from, in words.
//   limitWords(n), capped(l)
//                         A cap's text; whether a limit has a cap.
//   problem(f, text)      What is wrong with an input's text, or ''.
//   limitProblem(text, capped)
//                         What is wrong with a limit's text, or ''.
//   problems(r, inputs, values)
//                         What is wrong with each field now, by field.
//   edited(name, now, was) Whether a field differs from the run's text.
//   words(r, inputs, values, name), tag(inputs, values, name)
//                         What the summary says a field holds, and where
//                         an input's text comes from.
//   quote(s)              s as one word of a POSIX shell.
//   command(r, inputs, values)
//                         The command line that starts the run with the
//                         choices.
//   start(r, inputs, values), cancel(r)
//                         What Start and Cancel post.
//   told(errs)            The errors that name no field, as the foot says
//                         them.
//   kept(), keep(k, a)    What a request keeps across a close, a reopen
//                         and a redraw, its Kept, and the Kept after one
//                         Keep: an edit, which keeps the field's text
//                         unless it is the run's again; the errors that
//                         show, those the run refused the answer with
//                         too; or the run taking the answer, which forgets
//                         it all.
//   draft(shown, k, answers)
//                         The text of every field as the review draws it:
//                         the run's, with the edits kept over it when the
//                         page answers the request.
namespace looprail.confirmModel {
  // ConfirmPost is what Start or Cancel posts to answer a confirm request,
  // as confirmPost in web/confirm.go reads it. A model is its row, or null
  // for the agent's models in order; Cancel sends start alone.
  export interface ConfirmPost {
    start: boolean;
    inputs?: Record<string, string>;
    models?: Record<string, number | null>;
    limits?: Record<string, string>;
    kinds?: Record<string, string>;
  }

  // InputsPost is what Start or Cancel posts to answer an inputs request.
  export type InputsPost = { values: Record<string, string> } | { cancel: true };

  export type Answer = { confirm: ConfirmPost } | InputsPost;

  // Conf is the rest of the review, which an inputs request has none of.
  export type Conf = Partial<Omit<LooprailConfirmView, 'inputs'>>;

  export type SectionKey = 'inputs' | 'models' | 'limits';

  export const SECTIONS: readonly { key: SectionKey; title: string }[] = [
    { key: 'inputs', title: 'Inputs' },
    { key: 'models', title: 'Models' },
    { key: 'limits', title: 'Limits' },
  ];

  export function modelsOf(agent: string): string {
    return 'models.' + agent;
  }
  export function limitOf(key: string): string {
    return 'limits.' + key;
  }
  export function kindOf(key: string): string {
    return 'kinds.' + key;
  }
  export function isLimit(name: string): boolean {
    return name.indexOf('limits.') === 0 || name.indexOf('kinds.') === 0;
  }
  export function sectionOf(field: string): SectionKey {
    if (field.indexOf('models.') === 0) return 'models';
    if (isLimit(field)) return 'limits';
    return 'inputs';
  }
  export function sections(r: LooprailRequestView): readonly { key: SectionKey; title: string }[] {
    return r.kind === 'inputs' ? SECTIONS.slice(0, 1) : SECTIONS;
  }

  export function limitWords(n: number | undefined): string {
    return n ? String(n) : '';
  }
  export function capped(l: LooprailConfirmLimit): boolean {
    return (l.max ?? 0) > 0;
  }

  function str(v: unknown): string {
    return v === undefined || v === null ? '' : String(v);
  }

  // inputsOf gives an inputs request's fields as the review gives its
  // inputs: what was given is the value.
  export function inputsOf(r: LooprailRequestView): LooprailConfirmInput[] {
    if (r.kind !== 'inputs') return r.confirm?.inputs || [];
    return (r.fields || []).map((f) => {
      const given = str(f.given);
      const def = str(f.default);
      return {
        name: f.name,
        schema: f.schema,
        describe: f.describe,
        description: f.description,
        required: !!f.required,
        default: def,
        value: given,
        source: given ? 'given' : def ? 'default' : f.required ? 'required' : '',
      };
    });
  }

  export function confOf(r: LooprailRequestView): Conf {
    return r.kind === 'inputs' ? {} : r.confirm || {};
  }

  export function initial(r: LooprailRequestView, inputs: readonly LooprailConfirmInput[]): Record<string, string> {
    const v: Record<string, string> = {};
    const cf = confOf(r);
    for (const i of inputs) v[i.name] = i.value || '';
    for (const a of cf.agents || []) v[modelsOf(a.name)] = a.pinned === undefined || a.pinned === null ? '' : String(a.pinned);
    for (const l of cf.limits || []) v[limitOf(l.key)] = limitWords(l.max);
    for (const l of cf.kinds || []) v[kindOf(l.key)] = limitWords(l.max);
    return v;
  }

  export function sourceWords(source: string): string {
    switch (source) {
      case 'given':
        return 'given';
      case 'default':
        return 'default';
      case 'required':
        return 'required';
      case 'file':
        return 'from the looprail';
      case 'nested':
        return 'from a looprail it runs';
      case 'flag':
        return 'from the command line';
      case 'none':
        return 'not capped';
    }
    return '';
  }

  export function limitSource(l: LooprailConfirmLimit): string {
    return l.source === 'default' ? 'built in' : sourceWords(l.source);
  }

  // problem is what is wrong with a field's text, or ''. Only an empty text of
  // a required input is the page's to say: what the schema makes of the rest,
  // minimum, maximum, minLength, maxLength and every other rule, is the
  // server's, which answers it beside the field before the run starts.
  export function problem(f: LooprailConfirmInput, text: string): string {
    const t = looprail.kit.schema.only(f.schema, 'string') ? text : text.trim();
    return !t.trim() && f.required ? 'is required' : '';
  }

  // MAX_INT is the largest int of the run, Go's int on a 64-bit machine.
  const MAX_INT = BigInt('9223372036854775807');

  // limitProblem is what is wrong with a limit's text, or '', as the
  // confirmation's Draft.Check says it: front/confirm/testdata/limits.json
  // holds both to the same cases. A limit is digits only, with no sign, of at
  // least 1 and at most the run's largest int, compared as a BigInt.
  export function limitProblem(text: string, isCapped: boolean): string {
    const t = text.trim();
    if (!t) return isCapped ? 'needs a whole number of at least 1' : '';
    if (!/^\d+$/.test(t) || BigInt(t) < BigInt(1) || BigInt(t) > MAX_INT) return JSON.stringify(t) + ' is not a whole number of at least 1';
    return '';
  }

  export function problems(r: LooprailRequestView, inputs: readonly LooprailConfirmInput[], values: Readonly<Record<string, string>>): Record<string, string> {
    const cf = confOf(r);
    const out: Record<string, string> = {};
    for (const f of inputs) {
      const p = problem(f, values[f.name] || '');
      if (p) out[f.name] = p;
    }
    for (const l of cf.limits || []) {
      const p = limitProblem(values[limitOf(l.key)] || '', capped(l));
      if (p) out[limitOf(l.key)] = p;
    }
    for (const l of cf.kinds || []) {
      const p = limitProblem(values[kindOf(l.key)] || '', capped(l));
      if (p) out[kindOf(l.key)] = p;
    }
    return out;
  }

  // edited says whether a field's text now differs from the run's: a
  // limit's spaces around it do not count.
  export function edited(name: string, now: string, was: string): boolean {
    return isLimit(name) ? now.trim() !== was : now !== was;
  }

  // words is how the summary says what the field name now holds: an input
  // with no text says its default, which the run uses.
  export function words(r: LooprailRequestView, inputs: readonly LooprailConfirmInput[], values: Readonly<Record<string, string>>, name: string): string {
    const cf = confOf(r);
    const text = values[name] || '';
    if (name.indexOf('models.') === 0) {
      const a = (cf.agents || []).find((x) => modelsOf(x.name) === name);
      if (!a) return '';
      if (a.models.length < 2) return a.models[0] + ' (one model)';
      return text === '' ? 'Failover: ' + a.models.join(' → ') : 'Pin model: ' + a.models[Number(text)];
    }
    if (isLimit(name)) return text.trim() || 'no cap';
    const f = inputs.find((x) => x.name === name);
    if (text === '') return f?.default ? f.default : '—';
    return text;
  }

  // tag says where an input's text comes from: the default when it has
  // none, else what the run said.
  export function tag(inputs: readonly LooprailConfirmInput[], values: Readonly<Record<string, string>>, name: string): string {
    const f = inputs.find((x) => x.name === name);
    if (!f) return '';
    return (values[name] || '') === '' && f.default ? 'default' : sourceWords(f.source);
  }

  export function quote(s: string): string {
    if (s !== '' && /^[A-Za-z0-9_\-./=:@]+$/.test(s)) return s;
    return "'" + s.replace(/'/g, "'\\''") + "'";
  }

  // command is the command line that starts the run with the choices: the
  // inputs as one JSON object, written by hand, not through JSON.stringify
  // of the values, which would rewrite a number past 2^53 or a 1.0, each
  // limit changed or given on the command line, and each pinned model.
  export function command(r: LooprailRequestView, inputs: readonly LooprailConfirmInput[], values: Readonly<Record<string, string>>): string {
    const cf = confOf(r);
    const v = values;
    const want: string[] = ['looprail', 'run'];
    const given: string[] = [];
    for (const f of inputs) {
      const text = v[f.name] || '';
      if (text.trim() || (looprail.kit.schema.only(f.schema, 'string') && text)) given.push(JSON.stringify(f.name) + ':' + looprail.kit.schema.json(f.schema, text));
    }
    // An inputs request names no file, and a looprail read from stdin has
    // none to name: '-' would read stdin again, which the copied command
    // has nothing on. A placeholder path says what to put there.
    want.push(r.kind === 'inputs' || !cf.file || cf.file === '-' ? 'path/to/looprail.toml' : quote(cf.file));
    if (given.length) want.push(quote('{' + given.join(',') + '}'));
    for (const l of cf.limits || []) {
      const now = (v[limitOf(l.key)] || '').trim();
      if (now && (now !== limitWords(l.max) || l.source === 'flag')) want.push('--limit', quote(l.key + '=' + now));
    }
    for (const l of cf.kinds || []) {
      const now = (v[kindOf(l.key)] || '').trim();
      if (now && (now !== limitWords(l.max) || l.source === 'flag')) want.push('--kind-limit', quote(l.key + '=' + now));
    }
    for (const a of cf.agents || []) {
      const row = v[modelsOf(a.name)];
      if (a.models.length > 1 && row !== '' && row !== undefined) want.push('--set', quote('@' + a.name), quote('llm=' + row));
    }
    return want.join(' ');
  }

  // start is what Start posts: the text of every input, a pinned model's
  // row or null for each agent of several models, and the text of every
  // limit; an inputs request posts its inputs alone.
  export function start(r: LooprailRequestView, inputs: readonly LooprailConfirmInput[], values: Readonly<Record<string, string>>): Answer {
    if (r.kind === 'inputs') {
      const out: Record<string, string> = {};
      for (const f of inputs) out[f.name] = values[f.name] || '';
      return { values: out };
    }
    const cf = confOf(r);
    const body: Required<ConfirmPost> = { start: true, inputs: {}, models: {}, limits: {}, kinds: {} };
    for (const f of inputs) body.inputs[f.name] = values[f.name] || '';
    for (const a of cf.agents || []) {
      if (a.models.length < 2) continue;
      const row = values[modelsOf(a.name)];
      body.models[a.name] = row === '' || row === undefined ? null : Number(row);
    }
    for (const l of cf.limits || []) body.limits[l.key] = values[limitOf(l.key)] || '';
    for (const l of cf.kinds || []) body.kinds[l.key] = values[kindOf(l.key)] || '';
    return { confirm: body };
  }

  export function cancel(r: LooprailRequestView): Answer {
    return r.kind === 'inputs' ? { cancel: true } : { confirm: { start: false } };
  }

  export function told(errs: readonly LooprailFieldError[]): string {
    return errs.map((e) => (e.field ? e.field + ': ' : '') + e.msg).join('\n');
  }

  // Kept is what a request keeps across redraws: the text of each edited
  // field and the errors that show, those beside a field and those in the
  // foot's message alike. A note, such as Copy's, is not kept.
  export interface Kept {
    values: Record<string, string>;
    errors: LooprailFieldError[] | null;
  }

  export type Keep = { type: 'edit'; name: string; text: string; was: string } | { type: 'errors'; errors: LooprailFieldError[] } | { type: 'taken' };

  export function kept(): Kept {
    return { values: {}, errors: null };
  }

  export function keep(k: Kept, a: Keep): Kept {
    switch (a.type) {
      case 'edit': {
        const values = { ...k.values };
        if (a.text !== a.was) values[a.name] = a.text;
        else delete values[a.name];
        return { ...k, values };
      }
      case 'errors':
        return { ...k, errors: a.errors.slice() };
      case 'taken':
        return kept();
    }
  }

  export function draft(shown: Readonly<Record<string, string>>, k: Kept, answers: boolean): Record<string, string> {
    return { ...shown, ...(answers ? k.values : {}) };
  }
}
