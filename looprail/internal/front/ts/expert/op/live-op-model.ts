// live-op-model is what the scripts that show the run's operator decide
// with no page under them, so Node tests it (live-op-model.test.ts):
// live-opfeed.ts, live-opstatus.ts and live-opview.ts draw what it says.
// It reads no document.
//
// Of a turn of the operator:
//
//   nameOf(t)          The step a turn is about, with its item, or the
//                      steps of a note turn that writes a note on several.
//   purpose(t)         What the turn t is for, in a few words.
//   doing(t)           What it does now: its latest tool call as plain
//                      words, else the first clause of its latest thought
//                      or message, else what it is for.
//   outcome(t)         How a turn that ended ended, in a word or two.
//   title(t)           What a finished turn was, as History names it.
//   since(t)           When its clock counts from.
//   feed(lines)        Its lines as an agent step's feed reads them.
//   popLines(t), popSig(t), popEmpty(t)
//                      The last lines its status line's popover shows, what
//                      they are drawn again on, and what it says with none.
//
// Of a failure r and the operator's investigation of it, with w the
// operator's work and turns the turns it took:
//
//   working(r, w)      The investigation of r it takes, starts or has
//                      queued, as { t, ahead }, ahead the running turn a
//                      queued one waits behind; null with none.
//   state(r, w)        working, starting, queued, answer, gaveup, stopped
//                      or none.
//   chip(r, w, label)  What the failure bar's chip says of it, or null.
//   investigated(r, turns)
//                      The newest investigation of r that ended with a
//                      transcript.
//   nowText, stepWords, stepMark, workingHead, took
//                      The words of the modal's operator column.
//   fixText, fixWhat, fixRows, fixEdited
//                      A proposed fix step's text, what it is, how many
//                      rows its field takes, and whether a person's edit
//                      of it holds.
//   answerMore(o), moreCounts(more), gaveUpMore(o)
//                      The lists of what the operator checked.
//   columnSig(...)     What the column is drawn again on.
//
// Of the Ask Operator view, with o the operator's view:
//
//   stateWords(o), idleWords(o)
//                      The operator's state, and what Now says with no
//                      turn running.
//   turnSig(t), nowSig(o, running), foldSig(t)
//                      What a running turn, Now and a finished turn's
//                      fold are drawn again on.
//   at(t)              When a turn ended, else started, else was queued.
//   folder(run), goneTip(cmd, dir)
//                      The run folder, and the tooltip of a control once
//                      looprail stopped serving the page.
//   replyTurn(kind, asked, res, text, over, now)
//                      The turn a reply to a question or a Self-reflect
//                      names, or the one it stands for once the run's
//                      events ended.
//   failWords(res, verb)
//                      What a question or a Self-reflect that failed says.
//   eta(s, latest, ended, now?)
//                      The estimate of a status update, as its line shows.
//
// The page has it as looprail.opModel.
namespace looprail.opModel {
  // A turn as these read it: a line of a turn is read with no more of the
  // turn than its step and its item.
  export type TurnLike = Partial<LooprailOpTurn>;

  // LAST is how many of a turn's lines its status line's popover shows.
  export const LAST = 5;

  export function nameOf(t: TurnLike): string {
    if (t.steps && t.steps.length > 1) return t.steps.join(', ');
    return (t.step || '') + (t.item !== undefined && t.item !== null ? '[' + t.item + ']' : '');
  }

  export function purpose(t: TurnLike): string {
    const on = nameOf(t);
    switch (t.kind) {
      case 'investigation':
        return 'investigating ' + (on || 'a failure');
      case 'note':
        return on ? 'writing a note on ' + on : 'writing a note on the run';
      case 'stuck_check':
        return 'checking on ' + (on || 'a step');
      case 'answer':
        return 'answering a question';
      case 'reflection':
        return 'reflecting on the run';
      case 'status':
        return 'writing a status update';
      case 'report':
        return 'writing a progress report';
    }
    return 'taking a turn';
  }

  // The operator's tools, as its tool server names them, in plain words.
  const TOOLS: Record<string, string> = {
    run_status: "reading the run's state",
    run_events: "reading the run's events",
    run_question: 'reading the question',
    run_capacity: "checking the run's capacity",
    run_inputs: 'reading the inputs',
    run_outputs: 'reading the outputs',
    run_file: 'reading the looprail',
    run_brief: 'reading a brief',
    log_read: 'reading the log',
    log_search: 'searching the logs',
    log_summary: 'summing up the log',
    log_fix: "reading a fix step's log",
    fs_glob: 'finding files',
    fs_grep: 'searching files',
    fs_tree: 'listing files',
    fs_stat: 'looking at a file',
    fs_read: 'reading a file',
    os_processes: 'listing processes',
    os_resources: "checking the machine's resources",
    os_which: 'finding a program',
    os_env_names: 'listing environment variables',
    git_status: 'looking at git status',
    git_log: 'reading the git log',
    git_diff: 'reading the git diff',
    git_show: 'reading a commit',
    git_blame: 'reading git blame',
    git_grep: 'searching with git grep',
    git_ls_files: 'listing tracked files',
    git_branches: 'listing branches',
    git_worktrees: 'listing worktrees',
    git_state: "checking the repository's state",
    session_transcript: "reading an agent's transcript",
    notes_read: 'reading its notes',
    notes_write: 'writing a note',
    script_write: 'writing a script',
    script_run: 'running a script',
    script_list: 'listing its scripts',
    propose_answer: 'proposing an answer',
    propose_fix_step: 'proposing a fix step',
    propose_loop_change: 'proposing a loop change',
    request_access: 'asking for access',
    give_up: 'giving up',
    respond: 'writing its answer',
  };
  const TOOL = new RegExp(
    '(?:^|__|[^a-z_])(' +
      Object.keys(TOOLS)
        .sort((a, b) => b.length - a.length)
        .join('|') +
      ')(?![a-z_])',
  );

  function toolWords(title: string, t: TurnLike): string {
    const m = TOOL.exec(title);
    if (!m) return 'calling ' + title;
    let words = TOOLS[m[1]];
    const on = nameOf(t);
    if (on && /^log_/.test(m[1])) words += ' of ' + on;
    return words;
  }

  // clause is the start of a thought or message, up to its first stop.
  function clause(text: string): string {
    let s = String(text || '')
      .replace(/[*_`#>]/g, '')
      .trim()
      .split(/[.;:!?\n]/)[0]
      .trim();
    if (s.length > 60) s = s.slice(0, 59).replace(/\s+\S*$/, '') + '…';
    return s.charAt(0).toLowerCase() + s.slice(1);
  }

  export function doing(t: TurnLike | null | undefined): string {
    const lines = (t && t.lines) || [];
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i];
      const text = String(l.text || '');
      const m = l.kind === 'tool' ? /^(call|done|failed): ([\s\S]*)$/.exec(text) : null;
      if (m && t) return toolWords(m[2], t);
      if ((l.kind === 'thought' || l.kind === 'message') && clause(text)) return clause(text);
    }
    return t && t.started ? purpose(t) : 'queued';
  }

  // The words of an investigation's verdict.
  const VERDICTS: Record<string, string> = { answer: 'answered', give_up: 'no answer', stopped: 'stopped' };

  export function outcome(t: LooprailTurn): string {
    if (t.kind === 'investigation' && t.verdict) return VERDICTS[t.verdict] || t.verdict;
    switch (t.outcome) {
      case 'done':
        return t.kind === 'answer' ? 'answered' : 'done';
      case 'stopped':
        return 'stopped';
      case 'cancelled':
        return 'cancelled';
      case 'ran_out':
        return 'ran out';
      case 'failed':
        return 'error';
    }
    return t.ended ? 'ended' : 'interrupted';
  }

  export function title(t: LooprailTurn): string {
    const on = nameOf(t);
    switch (t.kind) {
      case 'note':
        return on ? 'note on ' + on : 'note on the run';
      case 'investigation':
        return 'investigation of ' + (on || 'a failure');
      case 'stuck_check':
        return 'stuck check on ' + (on || 'a step');
      case 'reflection':
        return 'reflection on the run';
      case 'status':
        return 'status update';
      case 'report':
        return 'progress report';
    }
    return t.kind;
  }

  export function since(t: LooprailTurn): string {
    return t.started || t.queued || '';
  }

  // FeedLine is a line of an agent step's feed.
  export interface FeedLine {
    kind: string;
    text: string;
  }

  export function feed(lines: LooprailOpLine[] | null | undefined): FeedLine[] {
    return (lines || []).map((l) => ({ kind: l.kind === 'looprail' ? 'log' : l.kind, text: l.text }));
  }

  // lineSig is what a line is drawn again on: its number, the start of its
  // text and its length, so a tool line that ends changes it.
  function lineSig(l: LooprailOpLine): string {
    return l.n + ':' + String(l.text).slice(0, 6) + String(l.text).length;
  }

  export function popLines(t: LooprailOpTurn): LooprailOpLine[] {
    return (t.lines || []).slice(-LAST);
  }

  export function popSig(t: LooprailOpTurn): string {
    return t.id + '|' + (t.ended ? 'ended|' : '') + popLines(t).map(lineSig).join(',');
  }

  export function popEmpty(t: LooprailTurn): string {
    return t.started ? 'Nothing yet.' : 'It waits for the turn before it.';
  }

  // ---- a failure's investigation

  // Working is the investigation of a failure the operator takes, starts or
  // has queued, with the running turn a queued one waits behind.
  export interface Working {
    t: LooprailOpTurn;
    ahead: LooprailOpTurn | null;
  }

  // Label names a choice of the failure r.
  export type Label = (choice: string, r: LooprailRequestView) => string;

  function sameItem(a: number | null | undefined, b: number | null | undefined): boolean {
    return a === undefined || a === null ? b === undefined || b === null : a === b;
  }

  // about says the turn t investigates the failure r.
  export function about(t: LooprailTurn, r: LooprailRequestView): boolean {
    return t.kind === 'investigation' && t.step === r.step && sameItem(t.item, r.item);
  }

  // responseOf is the operator's response on the failure r, or null.
  export function responseOf(r: LooprailRequestView): LooprailOperatorResponse | null {
    const o = r.failure && r.failure.operator;
    return o && typeof o === 'object' ? o : null;
  }

  export function cap(text: string): string {
    const s = String(text || '');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  export function working(r: LooprailRequestView, w: LooprailWork | null | undefined): Working | null {
    if (!w) return null;
    const running = w.running || [];
    const t = running.filter((x) => about(x, r))[0];
    if (t) return { t: t, ahead: null };
    const q = (w.queue || []).filter((x) => about(x, r))[0];
    return q ? { t: q, ahead: aheadOf(running, q) } : null;
  }

  // aheadOf is the running turn the queued turn q waits behind: the newest
  // running turn of its kind, as the operator takes each kind in a lane of
  // its own, else the oldest running turn, null with none.
  export function aheadOf(running: LooprailOpTurn[], q: LooprailTurn): LooprailOpTurn | null {
    for (let i = running.length - 1; i >= 0; i--) if (running[i].kind === q.kind) return running[i];
    return running[0] || null;
  }

  export function investigated(r: LooprailRequestView, turns: LooprailTurn[]): LooprailTurn | null {
    for (let i = turns.length - 1; i >= 0; i--) if (turns[i].n && about(turns[i], r)) return turns[i];
    return null;
  }

  export function state(r: LooprailRequestView, w: LooprailWork | null | undefined): string {
    const o = responseOf(r);
    if (o) return o.verdict === 'stopped' ? 'stopped' : o.verdict === 'give_up' ? 'gaveup' : 'answer';
    const at = working(r, w);
    if (!at) return 'none';
    if (at.ahead) return 'queued';
    return at.t.started ? 'working' : 'starting';
  }

  // Chip is what the failure bar's chip says: the state it is drawn for,
  // its mark (a spinner, a ring or a star), its words, and while the
  // operator works the time its clock counts from.
  export interface Chip {
    state: string;
    mark: 'spin' | 'ring' | 'star' | '';
    words: string;
    since?: string;
  }

  export function chip(r: LooprailRequestView, w: LooprailWork | null | undefined, label: Label): Chip | null {
    const s = state(r, w);
    const at = working(r, w);
    const o = responseOf(r);
    switch (s) {
      case 'working':
        return at ? { state: s, mark: 'spin', words: 'operator · ' + doing(at.t), since: at.t.started } : null;
      case 'starting':
        return { state: s, mark: 'ring', words: 'operator · starting' };
      case 'queued':
        return { state: s, mark: 'ring', words: 'operator · queued' };
      case 'answer': {
        const rec = o && o.recommended && o.recommended.choice;
        return { state: s, mark: 'star', words: rec ? 'operator recommends ' + label(rec, r) : 'operator answered' };
      }
      case 'gaveup':
        return { state: s, mark: '', words: 'operator found no answer' };
      case 'stopped':
        return { state: s, mark: '', words: 'operator stopped' };
    }
    return null;
  }

  // took is how long the investigation t took, as " in 14s", or nothing.
  export function took(t: LooprailTurn | null): string {
    return t && t.started && t.ended ? ' in ' + looprail.format.elapsed(t.started, t.ended) : '';
  }

  export function nonEmpty<T>(a: T[] | undefined): T[] {
    return Array.isArray(a) ? a.filter((x) => x !== null && x !== undefined && String(x) !== '') : [];
  }

  // access is what the operator had no access to, each with why.
  export function access(o: LooprailOperatorResponse): string[] {
    return nonEmpty(o.access_missing).map((a) => a.what + (a.why ? ': ' + a.why : ''));
  }

  // stepWords is a line of the operator's turn on r in plain words: a tool
  // call as what it does, else the line's text.
  export function stepWords(l: LooprailOpLine, r: LooprailRequestView): string {
    if (l.kind === 'tool') return cap(doing({ lines: [l], step: r.step, item: r.item }));
    return String(l.text || '').trim();
  }

  // stepMark is the mark of a line: a quote for what it thought or said, a
  // cross for a tool call that failed, a tick for one that ended or is not
  // the last, and an ellipsis for the call it makes now.
  export function stepMark(l: LooprailOpLine, last: boolean): string {
    if (l.kind !== 'tool') return '“';
    if (/^failed: /.test(String(l.text))) return '✕';
    return /^done: /.test(String(l.text)) || !last ? '✓' : '…';
  }

  // nowText is what the operator does now, as a sentence: its latest
  // thought's first sentence, or its latest tool call in plain words.
  export function nowText(t: LooprailOpTurn, r: LooprailRequestView): string {
    const ls = t.lines || [];
    const l = ls[ls.length - 1];
    if (!l) return 'Starting the investigation';
    if (l.kind === 'tool') return stepWords(l, r);
    const first = String(l.text || '')
      .replace(/[*_`#>]/g, '')
      .trim()
      .split(/(?<=[.!?])\s|\n/)[0];
    return cap(first.length > 160 ? first.slice(0, 159).replace(/\s+\S*$/, '') + '…' : first) || cap(doing(t));
  }

  // workingHead is what the column says on top while the operator works,
  // starts or waits in the queue.
  export function workingHead(s: string, w: Working): string {
    if (s === 'working') return 'Investigating';
    return s === 'queued' ? 'Queued behind ' + (w.ahead ? purpose(w.ahead) : 'another turn') : 'Starting to investigate';
  }

  // Fix is a fix step the operator proposed.
  export type Fix = NonNullable<LooprailOperatorResponse['fix']>;

  // fixText is what the fix runs: its commands, one a line, or its brief.
  export function fixText(fix: Fix): string {
    return Array.isArray(fix.commands) && fix.commands.length ? fix.commands.join('\n') : String(fix.brief || '');
  }

  // fixWhat names what the fix's field holds.
  export function fixWhat(fix: Fix): string {
    return fix.kind === 'agent' ? 'brief' : fix.script ? 'script, run as one command' : 'commands';
  }

  // fixRows is how many rows the field of a fix holding value takes: a row
  // per 60 characters of each line, and one more, at most 9.
  export function fixRows(value: string): number {
    return Math.min(9, value.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 60)), 0) + 1);
  }

  // fixEdited says mine, a person's edit, is an edit of the fix orig: one
  // of the same fix that changed it.
  export function fixEdited(mine: { orig: string; value: string } | null | undefined, orig: string): boolean {
    return !!mine && mine.orig === orig && mine.value !== orig;
  }

  // Section is a list of what the operator checked, with its title.
  export interface Section {
    t: string;
    items: string[];
  }

  // answerMore is what an answer folds under What it checked, the empty
  // lists left out.
  export function answerMore(o: LooprailOperatorResponse): Section[] {
    return [
      { t: 'Looked at', items: nonEmpty(o.looked_at) },
      { t: 'Ruled out', items: nonEmpty(o.ruled_out) },
      { t: 'Access it did not have', items: access(o) },
      { t: 'What else would help', items: nonEmpty(o.would_help) },
    ].filter((m) => m.items.length);
  }

  // moreCounts is what the fold's summary counts.
  export function moreCounts(more: Section[]): string {
    return more.map((m) => m.items.length + ' ' + m.t.toLowerCase()).join(' · ');
  }

  // gaveUpMore is what a response that found no answer lists after what
  // would help, the empty lists left out.
  export function gaveUpMore(o: LooprailOperatorResponse): Section[] {
    return [
      { t: 'Access it did not have', items: access(o) },
      { t: 'Ruled out', items: nonEmpty(o.ruled_out) },
      { t: 'Looked at', items: nonEmpty(o.looked_at) },
    ].filter((m) => m.items.length);
  }

  // columnSig is what the column is drawn anew on: the failure, the state,
  // the turn and the one it waits behind, the response, the turn it came
  // from, whether the fix may be edited and whether the operator stops.
  export function columnSig(r: LooprailRequestView, s: string, w: Working | null, o: LooprailOperatorResponse | null, t: LooprailTurn | null, edit: boolean | undefined, stops: boolean): string {
    return [r.id, s, w ? w.t.id + (w.ahead ? '~' + w.ahead.id : '') : '', JSON.stringify(o), t ? t.n : '', edit, stops].join('|');
  }

  // ---- the Ask Operator view

  const STATES: Record<string, string> = { running: 'watches the run', stopped: 'stopped with the run', failed: 'failed', reflected: 'reflected on the run' };

  export function stateWords(o: LooprailOperatorView): string {
    let words = STATES[o.state || ''] || o.state || '';
    if (o.reflecting) words = 'reflects on the run';
    return words + (o.state === 'failed' && o.error ? ': ' + o.error : '');
  }

  export function idleWords(o: LooprailOperatorView): string {
    return o.state === 'running' ? "The operator is idle: it waits for the run's next event." : 'The operator ' + (STATES[o.state || ''] || o.state) + '.';
  }

  // turnSig is what Now draws a running turn again on: a tool line ends in
  // place, as done: or failed: in place of call:.
  export function turnSig(t: LooprailOpTurn): string {
    const lines = t.lines || [];
    const last = lines.length ? lines[lines.length - 1] : null;
    return t.id + '|' + (t.started ? 's' : '') + '|' + lines.length + '|' + (last ? lineSig(last) : '');
  }

  // nowSig is what Now is drawn again on: each running turn and whether
  // the operator stops, or its state while it is idle.
  export function nowSig(o: LooprailOperatorView, running: LooprailOpTurn[]): string {
    return running.length ? running.map(turnSig).join('/') + '|' + !!o.stop : 'idle|' + o.state;
  }

  // foldSig is what a finished turn's fold is drawn again on.
  export function foldSig(t: LooprailTurn): string {
    return t.outcome + '|' + t.verdict + '|' + (t.result || '').length + '|' + (t.error || '');
  }

  // at is when the turn t ended, else started, else was queued, as the
  // reader's locale writes a time.
  export function at(t: LooprailTurn): string {
    const d = new Date(t.ended || t.started || t.queued);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString();
  }

  // folder is the run folder the commands of the gone note name.
  export function folder(run: LooprailRunView): string {
    return run.dir || '<run folder>';
  }

  export function goneTip(cmd: string, dir: string): string {
    return 'looprail stopped serving this page: run looprail runs ' + cmd + ' ' + dir + ' instead';
  }

  // replyTurn is the turn the reply res to a turn of kind the page asked
  // for names. With none, once the run's events ended, as over says, it is
  // what the reply holds as the turn asked, ending at now, or a stopped
  // turn when a person stopped it; else null.
  export function replyTurn(kind: string, asked: LooprailTurn | null, res: LooprailReply, text: string | undefined, over: boolean, now: string): LooprailTurn | null {
    const b = res.body || {};
    if (b.turn) return b.turn;
    if (!over || !asked || !(res.status === 200 || b.aborted)) return null;
    return {
      kind: kind,
      ask: asked.ask,
      queued: asked.queued,
      started: asked.started,
      ended: now,
      outcome: b.aborted ? 'stopped' : 'done',
      result: b.aborted ? '' : text,
    };
  }

  // failWords is what a question, verb answer, or a Self-reflect, verb
  // reflect, says once its reply came: nothing once it was taken, once
  // looprail stopped serving the page or once a person stopped it.
  export function failWords(res: LooprailReply, verb: 'answer' | 'reflect'): string {
    const b = res.body || {};
    if (res.status === 200 || b.gone || /stopped by you/.test(b.error || '')) return '';
    return b.error || 'The operator did not ' + verb + ' (' + res.status + ').';
  }

  // Eta is the estimate line of a status update: its words; on the latest,
  // the range they count to; its confidence and the class it takes; and,
  // while it says when the work ends, who made it, what it rests on and
  // looprail's check of it.
  export interface Eta {
    words: string;
    from?: string;
    to?: string;
    confidence?: string;
    confCls?: string;
    more: { by: string; basis: string; check: string } | null;
  }

  // eta is the estimate of the status update s. The latest, as latest
  // says, says the time left as of now, none once its latest time passed,
  // and finished once the run ended, as ended says; an earlier one the
  // times it gave.
  export function eta(s: LooprailOperatorStatus, latest: boolean, ended: boolean, now?: number): Eta {
    const end = latest && ended;
    const e = latest && !looprail.format.etaLive(s.eta, end, now) ? null : s.eta;
    const out: Eta = { words: '', more: null };
    if (!e) out.words = end ? looprail.format.etaEnded : 'unknown';
    else if (latest) {
      out.from = e.from;
      out.to = e.to;
      out.words = looprail.format.etaWords(e, false, now);
    } else out.words = 'ends ' + looprail.format.timeOfDay(e.from, false) + ' to ' + looprail.format.timeOfDay(e.to, false);
    if (s.confidence) {
      out.confidence = s.confidence + ' confidence';
      out.confCls = 'is-' + s.confidence.replace(/[^a-z]/g, '');
    }
    if (e) out.more = { by: looprail.format.etaSource(e), basis: e.basis || '', check: e.check ? 'Check: ' + e.check : '' };
    return out;
  }

  // updateSig is what the status update block is drawn again on.
  export function updateSig(o: LooprailOperatorView, ended: boolean): string {
    return o.status ? JSON.stringify([o.status, o.statuses || [], ended]) : '';
  }
}
