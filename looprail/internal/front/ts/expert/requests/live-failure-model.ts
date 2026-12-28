// live-failure-model.js is what the failure modal of live-failure.js
// decides with no page under it, so Node tests it
// (live-failure-model.test.ts): which request is a failure, what the
// operator recommends, the error shown, the words, keys and order of the
// choices, the tabs of What went wrong, the lines of the output that tell
// of the failure, which failure to show next, and what each answer posts.
// It reads no document. It is looprail.failureModel:
//
//   isFailure(r)          Whether r is a question that carries its failure,
//                         about no operator matter.
//   responseOf(r), recommended(r)
//                         The operator's response to r, and the choice it
//                         recommends, or ''.
//   errorOf(r)            The error shown: the failure's, else the ask.
//   words(c, r), label(c, r)
//                         The words of the choice c as its button says
//                         them, and without an ellipsis.
//   keyOf(choice)         The letter that presses a choice, or ''.
//   choicesOf(r)          Each usable choice, posted as its action, or
//                         Continue and Stop the run, posted as text.
//   ordered(r)            choicesOf(r), the one recommended first.
//   evidence(r)           The tabs of What went wrong: the output, the
//                         session error, the agent's last reply and the
//                         explanation, those the failure carries.
//   tab(all, picked)      The tab shown: the one picked, else the first.
//   lines(output)         The output's lines, numbered from 1, each marked
//                         hot when it tells of the failure.
//   next(open, sent)      The failure to show when the one shown closed.
//   act(c, fix), say(c), compose(mode, text)
//                         What a choice posts, with an edited fix; what
//                         Continue or Stop the run posts; and what Feedback
//                         or Ask posts, or the words that say why not.
namespace looprail.failureModel {
  // Choice is what a failure offers: a choice posted as its action, or
  // Continue or Stop the run, posted as the text the question takes.
  export interface Choice {
    c: string;
    how: 'action' | 'say';
  }

  // Evidence is a tab of What went wrong: its kind, its title, the lines
  // of an output, and what it shows.
  export interface Evidence {
    k: 'output' | 'session' | 'reply' | 'summary';
    t: string;
    n?: number;
    body: string;
  }

  // Answer is what the modal posts: a choice as its action, with the text
  // of Feedback, Ask or an edited fix, or Continue or Stop the run as the
  // text the question takes.
  export type Answer = { action: string; text?: string } | { text: string };

  // Line is a line of the output: its number, from 1, its text, and
  // whether it tells of the failure.
  export interface Line {
    n: number;
    text: string;
    hot: boolean;
  }

  const LABELS: Record<string, string> = { skip: 'Skip', stop: 'Stop the run', feedback: 'Feedback…', ask: 'Ask the agent…', continue: 'Continue' };
  const KEYS: Record<string, string> = { retry: 'r', skip: 's', fix: 'f', feedback: 'b', ask: 'a' };

  // HOT marks a line of output that tells of the failure.
  const HOT = /\b(error|errors|fail|failed|failure|panic|fatal|conflict|exception|timed out|no such file)\b|exit (status|code) [1-9]/i;

  function str(v: unknown): string {
    return typeof v === 'string' ? v : '';
  }

  function nameOf(r: LooprailRequestView): string {
    return (r.step || '') + (r.item !== undefined && r.item !== null ? '[' + r.item + ']' : '');
  }

  export function isFailure(r: LooprailRequestView): boolean {
    return r.kind === 'question' && !r.about && !!r.failure;
  }

  export function responseOf(r: LooprailRequestView): LooprailOperatorResponse | null {
    const o = r.failure && r.failure.operator;
    return o && typeof o === 'object' ? o : null;
  }

  export function recommended(r: LooprailRequestView): string {
    const o = responseOf(r);
    return (o && o.recommended && o.recommended.choice) || '';
  }

  export function errorOf(r: LooprailRequestView): string {
    return r.failure && typeof r.failure.error === 'string' && r.failure.error ? r.failure.error : r.ask || '';
  }

  export function words(c: string, r: LooprailRequestView): string {
    if (c === 'retry') return 'Retry ' + nameOf(r);
    if (c === 'fix') {
      const o = responseOf(r);
      return 'Run fix-' + (o && o.fix ? o.fix.number : 1);
    }
    return LABELS[c] || c.charAt(0).toUpperCase() + c.slice(1);
  }

  export function label(c: string, r: LooprailRequestView): string {
    return words(c, r).replace(/…$/, '');
  }

  export function keyOf(x: Choice): string {
    return (x.how === 'action' && KEYS[x.c]) || '';
  }

  // A choice that is not a non-empty string is left out.
  export function choicesOf(r: LooprailRequestView): Choice[] {
    const offered = Array.isArray(r.choices) ? r.choices.filter((c) => typeof c === 'string' && c !== '') : [];
    if (!offered.length)
      return [
        { c: 'continue', how: 'say' },
        { c: 'stop', how: 'say' },
      ];
    return offered.map((c) => ({ c: c, how: 'action' }));
  }

  export function ordered(r: LooprailRequestView): Choice[] {
    const cs = choicesOf(r);
    const best = recommended(r);
    const at = cs.findIndex((x) => x.how === 'action' && x.c === best);
    if (at > 0) cs.unshift(cs.splice(at, 1)[0]);
    return cs;
  }

  export function evidence(r: LooprailRequestView): Evidence[] {
    const f: LooprailFailure = r.failure || {};
    const all: Evidence[] = [];
    if (str(f.output)) all.push({ k: 'output', t: 'Output', n: str(f.output).replace(/\n$/, '').split('\n').length, body: str(f.output) });
    if (str(f.session_error)) all.push({ k: 'session', t: 'Session error', body: str(f.session_error) });
    if (str(f.reply)) all.push({ k: 'reply', t: "Agent's last reply", body: str(f.reply) });
    if (str(f.summary)) all.push({ k: 'summary', t: 'Explanation', body: str(f.summary) });
    return all;
  }

  export function tab(all: readonly Evidence[], picked: string | undefined): Evidence | null {
    return all.find((p) => p.k === picked) || all[0] || null;
  }

  export function lines(output: string): Line[] {
    return output
      .replace(/\n$/, '')
      .split('\n')
      .map((text, i) => ({ n: i + 1, text, hot: HOT.test(text) }));
  }

  // next is the failure to show once the one shown closed with no answer
  // on its way: the first answered here whose answer was not sent, else,
  // when every one is answered elsewhere, the first, else none.
  export function next(open: readonly LooprailRequestView[], sent: ReadonlySet<string>): LooprailRequestView | null {
    return open.find((f) => !f.elsewhere && !sent.has(f.id)) || (open.length && open.every((f) => f.elsewhere) ? open[0] : null);
  }

  // act is what the choice c posts, with the text of the operator's fix
  // when the person edited it and it holds something, and what the toast
  // says of it.
  export function act(c: string, r: LooprailRequestView, fix?: { orig: string; value: string } | null): { body: Answer; what: string } {
    const body: { action: string; text?: string } = { action: c };
    if (c === 'fix' && fix && fix.value !== fix.orig && fix.value.trim()) body.text = fix.value;
    return { body, what: label(c, r) + (body.text ? ', with your edit' : '') };
  }

  // say is what Continue or Stop the run posts, on a failure that offers
  // no usable choice.
  export function say(c: string, r: LooprailRequestView): { body: Answer; what: string } {
    return { body: { text: c }, what: label(c, r) };
  }

  // compose is what Feedback or Ask posts: the box's text exactly; or, when
  // it holds nothing, the words that say why it posts nothing.
  export function compose(mode: string, text: string): { body: Answer; what: string } | { error: string } {
    if (!text.trim()) return { error: 'Write something first: the agent gets exactly this text.' };
    return { body: { action: mode, text }, what: mode === 'feedback' ? 'Feedback' : 'Ask the agent' };
  }
}
