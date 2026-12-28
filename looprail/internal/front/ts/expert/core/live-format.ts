// live-format.js holds what live.js says of the run in words, numbers and
// names, with no page under it: what a status and an end are called, how
// a wait step waits, the run bar's meters, stat groups and folded line,
// how long the run went, and which icon the tab shows and which of its
// frames. Each answers from what it is given, so the unit tests read it
// alone. It is looprail.runFormat. The live page carries it after live.js,
// which reads it only once a message or a paint comes, never as it loads.
//
//   label, order, ends    The words of each status, the order of the
//                         statuses a path shows the first of, and each end.
//   endOf(run, over)      How the run ended: its end, else passed for exit 0
//                         and failed otherwise, '' while it goes.
//   says(status, ended, on)  A status in words.
//   again, waiting, waitWords, until, waitFacts, waitLine, waitEnd
//                         A step view's runs and waits in words, as
//                         looprail.live answers them.
//   pathOf, refParts, joinLine, idOf
//                         A name's page path, a reference's names, a live
//                         line joined to the lines before it, a record's id.
//   meters, part, tokens, code, groups, summed, changes
//                         The run bar's meters, stat groups and line.
//   took(steps, over)     How long the run has gone.
//   tally(steps, end)     The steps by state, and their tokens added up.
//   waits(steps), named(steps, status)  The waits and the steps in words.
//   endWords(end, run, failed, stopped)  What the run bar says of an end.
//   runIcon(s), play(name, frames, open, hidden), frame(p, from, now)
//                         The tab's icon, how it steps and its frame now.
namespace looprail.runFormat {
  export const label: Record<string, string> = {
    asking: 'needs input',
    waiting: 'waiting for its condition',
    pending: 'waiting',
    running: 'running',
    passed: 'passed',
    failed: 'failed',
    skipped: 'skipped',
  };
  export const order = ['running', 'failed', 'pending', 'passed', 'skipped'];

  // An End is a way a run ends: the mark that leads the tab's text, the
  // words that start the run bar's, and the shape inside its icon's ring,
  // one of its own for each, so no end rests on its colour. A shape is an
  // SVG element and its attributes.
  export interface End {
    mark: string;
    head: string;
    shape: [string, Record<string, string>];
  }

  export const ends: Record<string, End> = {
    passed: { mark: '✓', head: 'The run passed', shape: ['path', { d: 'M7 12.5l3.2 3.2L17 9' }] },
    failed: { mark: '✗', head: 'The run failed', shape: ['path', { d: 'M8 8l8 8M16 8l-8 8' }] },
    cancelled: {
      mark: '■',
      head: 'The run was cancelled',
      shape: ['rect', { x: '8.5', y: '8.5', width: '7', height: '7', rx: '1', fill: 'currentColor', stroke: 'none' }],
    },
    interrupted: { mark: '!', head: 'The run was interrupted', shape: ['path', { d: 'M12 6.5v6.5M12 16.9v.2' }] },
  };

  // endOf is how the run ended, once it is over with an exit: the run
  // view's end, else, from a server that sends none, passed for exit 0 and
  // failed otherwise. It is '' while the run goes, and once looprail
  // stopped following it with no exit.
  export function endOf(run: LooprailRunView, over: boolean): string {
    if (!over || run.exit == null) return '';
    if (run.end && Object.prototype.hasOwnProperty.call(ends, run.end)) return run.end;
    return run.exit === 0 ? 'passed' : 'failed';
  }

  // says is a status in words, ended once the run ended, on what a wait
  // waits on.
  export function says(status: string, ended: boolean, on?: string): string {
    if (ended) {
      if (status === 'pending') return 'not run';
      if (status === 'running') return 'stopped';
    }
    if (status === 'waiting' && on) return 'waits on ' + on;
    return label[status] || status;
  }

  // again says whether the step view v ran before the run it is on.
  export function again(v: { attempts?: unknown[]; dropped?: number; cut?: number[] } | null | undefined): boolean {
    return !!v && ((v.attempts || []).length > 0 || !!v.dropped || (v.cut || []).length > 0);
  }

  export function waiting(v: LooprailStepView | null | undefined): boolean {
    if (!v || v.status !== 'running') return false;
    const items = v.items || [];
    if (!items.length) return !!v.wait;
    const running = items.filter((it) => it.status === 'running');
    return running.length > 0 && running.every((it) => !!it.wait);
  }

  export function waitWords(w: LooprailWaitView): string {
    const since = w.since ? looprail.format.dayTime(w.since) : '';
    return 'waiting for: ' + w.description + (since ? ', since ' + since : '');
  }

  export function until(v: LooprailStepView | null | undefined): string {
    if (!v || !waiting(v)) return '';
    if (v.wait) return v.wait.until || '';
    const it = (v.items || []).filter((x) => x.status === 'running' && x.wait)[0];
    return (it && it.wait && it.wait.until) || '';
  }

  export function waitFacts(w: LooprailWaitView): string[] {
    return (w.until ? ['until.' + w.until] : []).concat(w.waited ? ['waited ' + w.waited] : [], w.facts || []);
  }

  export function waitLine(w: LooprailWaitView): string {
    return [waitWords(w)].concat(w.waited ? ['waited ' + w.waited] : [], w.facts || []).join(' · ');
  }

  export function waitEnd(kind: string | undefined, status: string | undefined, outcome: string | undefined, error: string | undefined): string {
    if (kind !== 'wait') return '';
    if (status === 'passed') return 'its condition held';
    if (status !== 'failed') return '';
    if (outcome === 'timed_out') return 'it timed out';
    if (outcome) return '';
    const first = (error || '').trim().split('\n')[0];
    return 'its condition failed' + (first ? ': ' + first : '');
  }

  // pathOf is the page path of a step or prefix, as ticket/checks for
  // ticket@1[1]/checks@2/.
  export function pathOf(name: string | null | undefined): string {
    return String(name || '')
      .replace(/@\d+/g, '')
      .replace(/\[\d+\]/g, '')
      .replace(/\/$/, '');
  }

  // refParts are the names of a reference, as steps."a b".outputs.x.
  export function refParts(ref: string): string[] {
    const out: string[] = [],
      re = /"((?:[^"\\]|\\.)*)"|[^."\s]+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(ref))) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[0]);
    return out;
  }

  // joinLine adds a line to lines, keeping the last most: a thought or
  // message arrives in chunks, which join the line before them, to its
  // last 4000 characters.
  export function joinLine(r: LooprailLiveLine[], line: LooprailLiveLine, most: number): void {
    const last = r[r.length - 1];
    const chunk = line.kind === 'thought' || line.kind === 'message';
    if (chunk && last && last.kind === line.kind && last.item === line.item) last.text = (last.text + line.text).slice(-4000);
    else r.push({ item: line.item, kind: line.kind, text: line.text });
    if (r.length > most) r.splice(0, r.length - most);
  }

  // idOf is a record's identity: its id, else, from a server that sends
  // none, its prefixed step and seq.
  export function idOf(r: LooprailRecord): string {
    return r.id ? String(r.id) : r.step + '#' + r.seq;
  }

  // A Meter is a limit that caps, as the run bar shows it: its key, its
  // name without the agent. prefix, its slots in use and waiting, and
  // whether it is saturated (full, or with a step waiting) or idle.
  export interface Meter {
    key: string;
    name: string;
    used: number;
    max: number;
    waiting: number;
    full: boolean;
    idle: boolean;
  }

  // meters are the limits that cap, as the run bar's meters: the saturated
  // first, then by name, so the order holds still while nothing fills or
  // empties.
  export function meters(ls: Record<string, LooprailLimitView>): Meter[] {
    return Object.keys(ls || {})
      .filter((k) => ls[k] && (ls[k].max || 0) > 0)
      .map((k) => {
        const l = ls[k],
          max = l.max || 0,
          used = l.in_use || 0,
          waiting = l.waiting || 0;
        return { key: k, name: k.indexOf('agent.') === 0 ? k.slice(6) : k, used, max, waiting, full: used >= max || waiting > 0, idle: used === 0 && waiting === 0 };
      })
      .sort((a, b) => (b.full ? 1 : 0) - (a.full ? 1 : 0) || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  // A stat group of the run bar is { label, parts }: parts each a list of
  // [text, class] pieces. part is one value and its word.
  export type Piece = [string, string];
  export interface Group {
    label: string;
    parts: Piece[][];
  }

  export function part(n: string, word: string): Piece[] {
    return [
      [n, 'sn'],
      [' ' + word, 'sw'],
    ];
  }

  export function tokens(t: LooprailTokens | null): Piece[][] {
    if (!t) return [];
    const count = looprail.kit.count;
    const parts: Piece[][] = [];
    if (t.in || t.out) parts.push(part(count(t.in), 'in'), part(count(t.out), 'out'));
    // A cut-off turn's harness reported no spend, which the counts leave out.
    if (t.unknown) parts.push(t.in || t.out ? part('+', 'unknown') : part('unknown', '(cut off)'));
    if (t.context) parts.push(part(count(t.context), 'ctx'));
    return parts;
  }

  // code is what the agents changed and read, as the CODE group shows it.
  export function code(c: LooprailChanges | undefined): Piece[][] {
    if (!c) return [];
    const parts: Piece[][] = [
      [
        ['+' + (c.added || 0), 'add'],
        [' −' + (c.removed || 0), 'del'],
      ],
    ];
    if (c.files_edited) parts.push(part(String(c.files_edited), 'edited'));
    parts.push(part(String(c.files_read || 0), 'read'));
    return parts;
  }

  // groups are the stat groups of the run bar's Slots & totals: the tokens
  // and what the agents changed, each left out when it has nothing. The
  // status bar's progress bar shows the steps.
  export function groups(t: LooprailTokens | null, c: LooprailChanges | undefined): Group[] {
    const out: Group[] = [];
    const tk = tokens(t),
      cd = code(c);
    if (tk.length) out.push({ label: 'tokens', parts: tk });
    if (cd.length) out.push({ label: 'code', parts: cd });
    return out;
  }

  // summed is what Slots & totals says on one line while it is folded:
  // the slots in use of those there are, the context, or else the tokens
  // in and out, and the code added and removed.
  export function summed(ms: Meter[], t: LooprailTokens | null, c: LooprailChanges | undefined): Piece[] {
    const out: Piece[] = [];
    const used = ms.reduce((n, m) => n + m.used, 0),
      max = ms.reduce((n, m) => n + m.max, 0);
    if (max) out.push([String(used), 'sn'], ['/' + max + ' busy', 'sw']);
    const count = looprail.kit.count;
    if (t && (t.context || t.in || t.out)) {
      if (out.length) out.push([' · ', 'sw']);
      out.push(t.context ? [count(t.context), 'sn'] : [count(t.in + t.out), 'sn'], [t.context ? ' ctx' : ' tok', 'sw']);
    }
    if (c) {
      if (out.length) out.push([' · ', 'sw']);
      out.push(['+' + (c.added || 0), 'add'], [' −' + (c.removed || 0), 'del']);
    }
    return out;
  }

  // changes is what the agents changed in words.
  export function changes(c: LooprailChanges | undefined): string {
    if (!c) return '';
    const edited = c.files_edited ? c.files_edited + (c.files_edited === 1 ? ' file edited, ' : ' files edited, ') : '';
    return '+' + c.added + ' -' + c.removed + ', ' + edited + c.files_read + (c.files_read === 1 ? ' file read' : ' files read');
  }

  // took is how long the run has gone: from its first step's start to now,
  // or to its last step's end once it is over.
  export function took(steps: Iterable<LooprailStepView>, over: boolean): string {
    let from = Infinity,
      to = -Infinity;
    for (const v of steps) {
      if (v.started) from = Math.min(from, new Date(v.started).getTime());
      if (v.finished) to = Math.max(to, new Date(v.finished).getTime());
    }
    if (from === Infinity) return '';
    return looprail.format.elapsed(from, over ? Math.max(from, to) : null);
  }

  // tally counts the steps by state, and adds up their tokens. Once the
  // run ended, a step still running counts as stopped and one still
  // pending as notrun.
  export function tally(steps: Iterable<LooprailStepView>, end: boolean): { n: Record<string, number>; t: LooprailTokens | null } {
    const n: Record<string, number> = {};
    let t: LooprailTokens | null = null;
    for (const v of steps) {
      const st = (end && v.status === 'running' ? 'stopped' : end && v.status === 'pending' ? 'notrun' : v.status) ?? 'undefined';
      n[st] = (n[st] || 0) + 1;
      if (v.tokens)
        t = {
          in: (t ? t.in : 0) + (v.tokens.in || 0),
          out: (t ? t.out : 0) + (v.tokens.out || 0),
          context: (t ? t.context || 0 : 0) + (v.tokens.context || 0),
          unknown: (t ? !!t.unknown : false) || !!v.tokens.unknown,
        };
    }
    return { n, t };
  }

  // waits are the wait steps, and items, of the latest loops that wait on
  // their condition, each in words with the time left of its timeout,
  // apart from the answers the run waits for: no person answers them.
  export function waits(steps: Iterable<LooprailStepView>): string[] {
    const out: string[] = [];
    const said = (w: LooprailWaitView) => waitWords(w) + (w.left ? ', ' + w.left + ' left' : '');
    for (const v of steps) {
      if (v.earlier) continue;
      if (v.wait) out.push((v.shown || v.name) + ' ' + said(v.wait));
      for (const it of v.items || []) if (it.wait) out.push((v.shown || v.name) + ' item ' + (it.index + 1) + ' ' + said(it.wait));
    }
    return out;
  }

  // named are the steps of the latest loops in status, by name, as a
  // phrase: step a, steps a and b, or the first three and how many more.
  export function named(steps: Iterable<LooprailStepView>, status: string): string {
    const ns: string[] = [];
    for (const v of steps) if (!v.earlier && v.status === status) ns.push(v.shown || v.name || '');
    if (!ns.length) return '';
    if (ns.length === 1) return 'step ' + ns[0];
    const shown = ns.length > 3 ? ns.slice(0, 3).concat([ns.length - 3 + ' more']) : ns;
    return 'steps ' + shown.slice(0, -1).join(', ') + ' and ' + shown[shown.length - 1];
  }

  // endWords is what the run bar says first of a run that ended: how, its
  // exit, and why, the steps that failed, or those stopped while they ran.
  export function endWords(end: string, run: LooprailRunView, failed: string, stopped: string): string {
    let why = run.verdict || '';
    if (end === 'failed' && failed) why = failed + ' failed';
    else if (end !== 'passed' && stopped) why += (why ? ' ' : '') + 'while ' + stopped + ' ran';
    return ends[end].head + ', exit ' + run.exit + (why ? ': ' + why : '') + '.';
  }

  // IconState is what the tab's icon follows of the run: how it ended, if
  // it did, whether it is over, the page connected and a run event came,
  // how many requests are open, and whether a person has it pausing or
  // paused or it waits only on wait steps.
  export interface IconState {
    end: string;
    over: boolean;
    connected: boolean;
    ran: boolean;
    open: number;
    pause?: string;
    idle?: boolean;
  }

  // runIcon names the tab's icon for the run: its end, passed, failed,
  // cancelled or interrupted, once it ended with an exit, '' for the bot
  // while the page is not connected, looprail stopped following it or no
  // run event came, waiting while a request is open, a person has it
  // pausing or paused or it waits only on wait steps, else running.
  export function runIcon(s: IconState): string {
    if (s.end) return s.end;
    if (s.over || !s.connected || !s.ran) return '';
    return s.open || s.pause || s.idle ? 'waiting' : 'running';
  }

  // plays is how the animated icons step while the tab shows, in frames a
  // second, and the frames a hidden tab steps through at 1 a second, made
  // to read at that rate: the pupil a quarter turn at a time, the bot
  // shrinking every other second.
  export const plays: Record<string, { fps: number; hidden: number[] }> = { running: { fps: 4, hidden: [0, 2, 4, 6] }, waiting: { fps: 4, hidden: [0, 1] } };

  // Play is how an icon steps: its key, which changes when it starts anew,
  // its frames, the order it shows them in and how many a second.
  export interface Play {
    key: string;
    frames: string[];
    seq: number[];
    fps: number;
  }

  // play is how the tab's icon named name, of frames, steps, or null when
  // it holds still: running steps while the run goes, waiting only while a
  // request is open (open of them), not while a person has the run paused.
  // Both step also when the system asks for reduced motion: the icon sits
  // outside the page, is 16 px and moves at most 4 times a second. A hidden
  // tab steps through its own frames at 1 a second.
  export function play(name: string, frames: string[] | undefined, open: number, hidden: boolean): Play | null {
    const p = plays[name];
    if (!p || !frames || !frames.length || (name === 'waiting' && !open)) return null;
    if (hidden) return { key: name + ' hidden', frames, seq: p.hidden, fps: 1 };
    return { key: name, frames, seq: frames.map((_f, i) => i), fps: p.fps };
  }

  // frame is the frame of p to show at now, of a play that started at
  // from, picked from the clock so a late timer skips frames and never
  // falls behind, and when the next one is due.
  export function frame(p: Play, from: number, now: number): { href: string; due: number } {
    const k = Math.floor(((now - from) * p.fps) / 1000);
    return { href: p.frames[p.seq[k % p.seq.length]], due: from + ((k + 1) * 1000) / p.fps };
  }
}
