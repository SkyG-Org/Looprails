// live-ask-model.js is what live-ask.js decides with no page under it, so
// Node tests it (live-ask-model.test.ts): which question is a typed one,
// how its head, files and the operator's proposal read, its options under
// their groups and those that start checked, what a form's field holds as
// the answer, and the answer each kind posts, or why it posts nothing. It
// reads no document. It is looprail.askModel:
//
//   is(r)                 Whether r is a typed question, an agent's or a
//                         human step's, to answer on this page.
//   agents(r)             Whether r is a step's agent's question, which
//                         alone takes files and decline.
//   kindOf(r)             The question's kind: text when it names none.
//   given(v)              Whether a value is given: not undefined or null.
//   sub(r)                What the head says under the title.
//   filesLabel(r)         The label of the files the question shows.
//   size(n), about(a)     A file's size in words, and what is said of it
//                         beside its name.
//   attachmentURL(r, i)   Where the page fetches the question's file i.
//   optionWords(o)        An option's words: its label, else its id.
//   valueWords(r, v)      A value of the question's kind in words.
//   proposed(r)           Whether the operator proposes an answer.
//   proposalBody(r)       What Use this answer posts.
//   groupsOf(r)           The options by group: those with none first,
//                         then each group in the order its first option
//                         comes.
//   picks(r)              The ids that start checked: the default's, or
//                         those of the options that start selected.
//   formValue(f, text)    A form field's value as the answer gives it,
//                         from what its control holds, or undefined.
//   formAnswer(fields)    A form's answer, or the errors that keep it from
//                         going.
//   choiceAnswer(r, id)   A choice's answer, or why it posts nothing.
//   textAnswer(r, text)   A text question's answer, or why it posts
//                         nothing.
//   shape(r)              What the parts of r draw, so taking the question
//                         again with the same shape keeps them.
//   sending(n)            What the foot says while n files are sent.
//   kept(), keep(k, a)    What a question keeps across a close, a reopen
//                         and a redraw, its Kept, and the Kept after one
//                         Keep: what was entered, the message or the
//                         errors that show, or the run taking the answer,
//                         which forgets it all. Starting to send clears
//                         the message alone.
//   taking(before, after) What the question taken again draws anew: all of
//                         it, keeping what was entered, when its shape
//                         changed; only the operator's proposal when that
//                         alone changed, as one that comes while a person
//                         answers; else nothing.
namespace looprail.askModel {
  // FormValue is a form field's value as the answer gives it: a grid's
  // list, true or false, or the text typed, which the server reads by the
  // field's type.
  export type FormValue = unknown[] | boolean | string;

  // The answers, in the shape of the question's kind, as serveAnswer in
  // web/ask.go reads them: the text of a text question or the id of a
  // choice, true or false for confirm, the ids picked for multi_choice, the
  // values of a form by field, the operator's proposal with its note, or
  // the action decline, which leaves the question to the agent.
  export type TextAnswer = { values: string };
  export type ConfirmAnswer = { values: boolean };
  export type MultiAnswer = { values: string[] };
  export type FormAnswer = { values: Record<string, FormValue> };
  export type ProposalAnswer = { values: unknown; text?: string };
  export type Decline = { action: 'decline' };
  export type Answer = TextAnswer | ConfirmAnswer | MultiAnswer | FormAnswer | ProposalAnswer | Decline;

  // Option is an option of a choice or a multi_choice.
  export type Option = NonNullable<LooprailRequestView['options']>[number];

  // Filled is a form field as its control holds it: the value it gives,
  // undefined when left empty, and how many problems its grid flags.
  export interface Filled {
    f: LooprailFormField;
    value: FormValue | undefined;
    problems: number;
  }

  export function is(r: LooprailRequestView | null | undefined): boolean {
    return !!r && r.kind === 'question' && !r.failure && (r.source === 'agent' || !!r.question_kind) && !r.elsewhere;
  }
  export function agents(r: LooprailRequestView): boolean {
    return r.source === 'agent';
  }
  export function kindOf(r: LooprailRequestView): string {
    return r.question_kind || 'text';
  }
  export function given(v: unknown): boolean {
    return v !== undefined && v !== null;
  }
  export function sub(r: LooprailRequestView): string {
    return agents(r) ? 'Its agent asks, and the run waits for your answer.' : 'The step asks, and the run waits for your answer.';
  }
  export function filesLabel(r: LooprailRequestView): string {
    return agents(r) ? 'Files the agent shows' : 'Files the question shows';
  }

  export function size(n: number | undefined): string {
    if (!(n !== undefined && n > 0)) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }

  export function about(a: NonNullable<LooprailRequestView['attachments']>[number]): string {
    return [a.label && a.name ? a.name : '', a.type ? a.type.split(';')[0] : '', size(a.size)].filter(Boolean).join(' · ');
  }

  export function attachmentURL(r: LooprailRequestView, i: number): string {
    return 'content?' + new URLSearchParams({ of: 'attachment', id: r.id, index: String(i) }).toString();
  }

  export function optionWords(o: { id: string; label?: string }): string {
    return o.label || o.id;
  }

  export function valueWords(r: LooprailRequestView, v: unknown): string {
    const k = kindOf(r);
    const label = (id: unknown): string => {
      const o = (r.options || []).find((x) => x.id === id);
      return o ? optionWords(o) : String(id);
    };
    if (k === 'confirm') return v === true ? 'Yes' : v === false ? 'No' : String(v);
    if (k === 'choice') return label(v);
    if (k === 'multi_choice') return Array.isArray(v) ? (v.length ? v.map(label).join(', ') : 'None of them') : String(v);
    return typeof v === 'string' ? v : JSON.stringify(v);
  }

  export function proposed(r: LooprailRequestView): boolean {
    const p = r.proposal;
    return !!p && (given(p.value) || !!p.text);
  }

  // proposalBody is what Use this answer posts: the proposal's value, or
  // its text for a text question with none, and its text beside a value.
  export function proposalBody(r: LooprailRequestView): ProposalAnswer {
    const p = r.proposal || {};
    if (given(p.value)) return p.text ? { values: p.value, text: p.text } : { values: p.value };
    return { values: p.text || '' };
  }

  export function groupsOf(r: LooprailRequestView): { name: string; options: Option[] }[] {
    const out: { name: string; options: Option[] }[] = [{ name: '', options: [] }];
    for (const o of r.options || []) {
      const name = o.group || '';
      let g = out.find((x) => x.name === name);
      if (!g) out.push((g = { name: name, options: [] }));
      g.options.push(o);
    }
    return out.filter((g) => g.options.length);
  }

  export function picks(r: LooprailRequestView): unknown[] {
    const def = r.default;
    if (given(def)) return Array.isArray(def) ? def : [def];
    return (r.options || []).filter((o) => o.selected).map((o) => o.id);
  }

  // formValue reads what a field's control holds, text: true or false for
  // a boolean, else the text typed, which the server reads by the field's
  // type; undefined when it is left empty, a text of spaces counting as
  // empty but for a string.
  export function formValue(f: LooprailFormField, text: string): FormValue | undefined {
    if (f.type === 'boolean') return text === 'true' ? true : text === 'false' ? false : undefined;
    if (f.type !== 'string' && !text.trim()) return undefined;
    return text === '' ? undefined : text;
  }

  // formAnswer is a form's answer: each field given by its value; or the
  // errors that keep it from going, a grid with a problem flagged and a
  // required field left empty.
  export function formAnswer(fields: readonly Filled[]): { answer: FormAnswer } | { errors: LooprailFieldError[] } {
    const values: Record<string, FormValue> = {};
    const errors: LooprailFieldError[] = [];
    for (const x of fields) {
      const n = x.problems;
      if (n) errors.push({ field: x.f.name, msg: n === 1 ? 'has a problem to fix, listed under it' : 'has ' + n + ' problems to fix, listed under it' });
      else if (x.value !== undefined) values[x.f.name] = x.value;
      else if (x.f.required) errors.push({ field: x.f.name, msg: 'is required' });
    }
    return errors.length ? { errors } : { answer: { values } };
  }

  // choiceAnswer is the answer of a choice with the id picked, or '' for
  // none, which the question's default answers; with neither it says why
  // it posts nothing.
  export function choiceAnswer(r: LooprailRequestView, id: string | null): { answer: TextAnswer } | { error: string } {
    if (!id && !given(r.default)) return { error: 'Pick an option first.' };
    return { answer: { values: id || '' } };
  }

  // textAnswer is the answer of a text question, or, empty with no
  // default, why it posts nothing.
  export function textAnswer(r: LooprailRequestView, text: string): { answer: TextAnswer } | { error: string } {
    if (!text.trim() && !given(r.default)) return { error: agents(r) ? 'Write an answer first, or let the agent decide.' : 'Write an answer first.' };
    return { answer: { values: text } };
  }

  export function shape(r: LooprailRequestView): string {
    return JSON.stringify([r.prompt, r.ask, r.step, r.item, r.question_kind, r.options, r.form, r.default, r.attachments]);
  }

  export function sending(n: number): string {
    return 'Sending ' + n + (n === 1 ? ' file…' : ' files…');
  }

  // Kept is what a question keeps, by request: what was entered, E, as
  // live-ask.js reads it from its controls, and the errors and the message
  // that show.
  export interface Kept<E> {
    entered: E | null;
    errors: LooprailFieldError[] | null;
    msg: string;
  }

  export type Keep<E> =
    | { type: 'entered'; entered: E | null }
    | { type: 'said'; msg: string }
    | { type: 'errors'; errors: LooprailFieldError[] | null }
    | { type: 'taken' };

  export function kept<E>(): Kept<E> {
    return { entered: null, errors: null, msg: '' };
  }

  export function keep<E>(k: Kept<E>, a: Keep<E>): Kept<E> {
    switch (a.type) {
      case 'entered':
        return { ...k, entered: a.entered };
      case 'said':
        return { ...k, msg: a.msg };
      case 'errors':
        return { ...k, errors: a.errors && a.errors.length ? a.errors.slice() : null };
      case 'taken':
        return kept();
    }
  }

  export function taking(before: LooprailRequestView, after: LooprailRequestView): 'fill' | 'proposal' | null {
    if (shape(before) !== shape(after)) return 'fill';
    if (JSON.stringify(before.proposal || null) !== JSON.stringify(after.proposal || null)) return 'proposal';
    return null;
  }
}
