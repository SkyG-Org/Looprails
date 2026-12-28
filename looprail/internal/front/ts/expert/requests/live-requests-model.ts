// live-requests-model.js is what live-requests.js decides with no page
// under it, so Node tests it (live-requests-model.test.ts): which drawer a
// request is for, what its row and the failure bar say, the tab's title,
// which open request comes next, which request a path names, and the body
// each button of a request posts. It reads no document. It is
// looprail.requestsModel:
//
//   isFailure(r)          Whether r is a failed step the run waits on: a
//                         question that carries its failure, about no
//                         operator matter.
//   isOperatorQueue(r), isOperatorCommand(r)
//                         Whether r is the operator's queue at the end of a
//                         run, or a command it asks a person to run.
//   isMigrate(r)          Whether r is the offer to update the files,
//                         which live-migrate.js draws.
//   answerable(r)         Whether r is answered on this page: not marked
//                         elsewhere.
//   queueKey(id), failureKey(id)
//                         The keys of the shell's queue a request and a
//                         failure wait under.
//   choicesOf(r)          A question's usable choices.
//   capital(s), firstLine(s)
//                         s with its first letter capital; the first line
//                         of s that holds a word.
//   harnessForm(form)     Whether a sign-in form signs in to harnesses.
//   sigOf(r)              What the parts of a request this script draws
//                         show, to draw them again only when it changed.
//   choiceWords(x)        The words of a button of the operator's queue.
//   lead(fs)              What the failure bar says of the failures fs.
//   titled(title, n)      The tab's title with n failures open.
//   asks(r)               Who or what asks in r, and one line of the ask,
//                         for its row: code names the step shown as code.
//   checkpointWords(r)    When a checkpoint was saved and what finished.
//   next(open, id, ready) The first of open, in arrival order, to move on
//                         to once the answer to id was taken: one ready
//                         says is not closed and waits for no answer.
//   at(open, path, item, which)
//                         The request at path that which holds, the one
//                         for item first.
//   answer(press)         The body a button of a request posts, and what
//                         the toast says of it, or null when it posts
//                         nothing.
namespace looprail.requestsModel {
  // Answer is what live-requests.js posts: a continue for a checkpoint or
  // a mismatch, the text of a question with no choices, a choice with a
  // note, or a step of a sign-in.
  export type Answer =
    | { continue: boolean }
    | { text: string }
    | { action: string; text?: string }
    | { authorize: { action: string; url?: string; method?: string; text?: string } };

  // Press is a button of a request pressed: how it answers and with what
  // (its data-lrq and data-value), its words, the method it names, and what
  // the request's text box holds and its password field.
  export interface Press {
    r: LooprailRequestView;
    how: string;
    value?: string;
    words: string;
    method?: string;
    box?: string | null;
    secret?: string | null;
  }

  // Asks is who or what asks in a request, as parts of its row: words, or
  // a step's name, shown as code; and one line of the ask.
  export interface Asks {
    who: ({ code: string } | string)[];
    ask: string | undefined;
  }

  const TITLED = /^\(\d+\) failed · /;

  // A failure is a question that carries its failure, as the TUI has it;
  // its choices and the wording of ask never decide it. A question about no
  // step, such as the operator's once the run ended with turns queued, is
  // none.
  export function isFailure(r: LooprailRequestView): boolean {
    return r.kind === 'question' && !r.about && !!r.failure;
  }
  export function isOperatorQueue(r: LooprailRequestView): boolean {
    return r.kind === 'question' && r.about === 'operator_queue';
  }
  export function isOperatorCommand(r: LooprailRequestView): boolean {
    return r.kind === 'question' && r.about === 'operator_command';
  }
  export function isMigrate(r: LooprailRequestView): boolean {
    return r.kind === 'migrate';
  }
  export function answerable(r: LooprailRequestView): boolean {
    return !r.elsewhere;
  }
  export function queueKey(id: string): string {
    return 'request:' + id;
  }
  export function failureKey(id: string): string {
    return 'failure:' + id;
  }
  export function choicesOf(r: LooprailRequestView): string[] {
    return (Array.isArray(r.choices) ? r.choices : []).filter((c) => typeof c === 'string' && c !== '');
  }
  export function capital(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  export function firstLine(s: unknown): string {
    return (
      (typeof s === 'string' ? s : '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)[0] || ''
    );
  }

  export function harnessForm(form: LooprailAuthorize | undefined): form is LooprailAuthorize & { harnesses: LooprailAuthorizeHarness[] } {
    return !!form && !!form.harnesses && form.harnesses.length > 0;
  }

  function nameOf(r: LooprailRequestView): string {
    return (r.step || '') + (r.item !== undefined && r.item !== null ? '[' + r.item + ']' : '');
  }

  export function sigOf(r: LooprailRequestView): string {
    return JSON.stringify([r.kind, r.about, r.command, nameOf(r), r.ask, r.prompt, r.choices, r.dir, r.saved, r.finished, r.why, r.authorize, !!r.elsewhere]);
  }

  export function choiceWords(x: string): string {
    return x === 'finish' ? 'Finish the turns' : x === 'close' ? 'Close the run' : capital(x);
  }

  export function lead(fs: readonly LooprailRequestView[]): string {
    const elsewhere = fs.length > 0 && fs.every((r) => r.elsewhere);
    if (elsewhere) return fs.length === 1 ? 'A step failed: it is answered where the run was started' : fs.length + ' steps failed: they are answered where the run was started';
    return fs.length === 1 ? 'A step failed and the run waits for you' : fs.length + ' steps failed and the run waits for you';
  }

  export function titled(title: string, n: number): string {
    const plain = title.replace(TITLED, '');
    return n ? '(' + n + ') failed · ' + plain : plain;
  }

  export function asks(r: LooprailRequestView): Asks {
    const ro = !answerable(r);
    if (isOperatorQueue(r)) return { who: ['The operator asks'], ask: r.ask };
    if (isOperatorCommand(r)) return { who: ['The operator asks you to run'], ask: r.command ? r.command.run : r.ask };
    if (r.kind === 'question') return { who: [{ code: nameOf(r) }, ' asks'], ask: r.prompt || r.ask };
    if (r.kind === 'confirm') return { who: [ro ? 'The run waits to be started' : 'The run waits for you to start it'], ask: r.confirm?.file };
    if (r.kind === 'inputs') return { who: ['The run needs its inputs'], ask: (r.fields || []).map((f) => f.name).join(', ') };
    if (r.kind === 'checkpoint') return { who: ['A checkpoint to continue from'], ask: r.dir };
    if (r.kind === 'proceed') return { who: ['The checkpoint does not match the looprail'], ask: r.why };
    if (r.kind === 'authorize' && harnessForm(r.authorize)) {
      const h = looprail.authorize.signInHarness(r.authorize).harness;
      const word = h && h.command && h.command.length ? h.command[0] : '';
      return { who: ['The run waits for a sign-in'], ask: h ? h.name + (word && word !== h.name ? ' (' + word + ')' : '') : '' };
    }
    if (r.kind === 'authorize') {
      const s = looprail.authorize.signIn(r.authorize).server;
      return { who: ['The run waits for a sign-in'], ask: s ? s.name + ' (' + s.url + ')' : '' };
    }
    return { who: ['The run asks'], ask: '' };
  }

  export function checkpointWords(r: LooprailRequestView): string {
    const saved = r.saved ? new Date(r.saved) : null;
    const when = saved && !isNaN(saved.getTime()) ? saved.toLocaleString() : r.saved || 'at an unknown time';
    const done = r.finished && r.finished.length ? 'Finished: ' + r.finished.join(', ') + '.' : 'No step had finished.';
    return 'It was saved ' + when + '. ' + done;
  }

  export function next(open: readonly LooprailRequestView[], id: string, ready: (r: LooprailRequestView) => boolean): LooprailRequestView | null {
    return open.find((r) => r.id !== id && !r.elsewhere && ready(r)) || null;
  }

  export function at(open: readonly LooprailRequestView[], path: unknown, item: unknown, which: (r: LooprailRequestView) => boolean): LooprailRequestView | null {
    const found = open.filter((r) => r.path === path && which(r));
    if (item !== undefined && item !== null) {
      const same = found.find((r) => r.item === item);
      if (same) return same;
    }
    return found[0] || null;
  }

  export function answer(p: Press): { body: Answer; what: string } | null {
    const v = p.value;
    const box = p.box ?? null;
    switch (p.how) {
      case 'continue':
        return { body: { continue: v === 'true' }, what: p.words };
      case 'send':
        return { body: { text: box ?? '' }, what: 'your answer' };
      case 'action': {
        const note = box !== null && (!isOperatorCommand(p.r) || v === 'run_edited') ? box.trim() : '';
        return { body: note ? { action: v ?? '', text: note } : { action: v ?? '' }, what: p.words };
      }
      case 'authorize':
        if (v === 'paste') return { body: { authorize: { action: 'paste', url: (box ?? '').trim() } }, what: 'the address the browser ended on' };
        if (v === 'input') return { body: { authorize: { action: 'input', text: p.secret ?? '' } }, what: 'your input' };
        if (v === 'method') return { body: { authorize: { action: 'method', method: p.method ?? '' } }, what: p.words };
        return { body: { authorize: { action: v ?? '' } }, what: p.words };
    }
    return null;
  }
}
