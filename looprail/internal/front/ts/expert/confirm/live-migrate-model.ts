// live-migrate-model.js is what live-migrate.js decides with no page under
// it, so Node tests it (live-migrate-model.test.ts): which request is the
// offer, the words of its dialog and of its card, the lines of a diff, the
// notes and places of a file, which diffs a toggle leaves open, what Update
// and Cancel post, and what the note of a run that ended at the offer says.
// It reads no document. It is looprail.migrateModel:
//
//   offerOf(open)         The offer among the open requests, or null.
//   actionOf(m, id)       The action of the offer with the id, or null.
//   label(m, id)          A button's words: the action's label, capital.
//   key(m, id, fallback)  The key that presses an action.
//   placesOf(m)           Each place left by hand, with its file.
//   title(m), sub(m)      The dialog's title, as its file and spec, and
//                         what it says under it.
//   lead(m)               What the dialog says first when a step is left
//                         by hand, or ''.
//   warned(n)             The heading of n files that still will not load.
//   from(m)               What the card says of the offer.
//   diffLines(diff)       Each line of a diff, with its class.
//   at(p)                 Where a place is: its line and its field.
//   by(f)                 Which step runs a file, and its spec.
//   notes(f)              What a file's notes say: changes git has not
//                         committed, a copy, or that it cannot be written.
//   placesHead(n)         The heading of n places left by hand.
//   toggled(open, files, path)
//                         The paths whose diff is open once path is
//                         toggled, or, with no path, every diff.
//   post(update)          What Update or Cancel posts.
//   choseOf(end)          What the run's view says the run chose.
//   ending(mine, end, m)  What the note of a run that ended at the offer
//                         says, and whether it lists the places left by
//                         hand.
//   desk(), step(d, a)    The Desk, what the offer keeps between events,
//                         reading a reply as looprail.requestsModel's taken
//                         and refusal do,
//                         and the next Desk with the Effects
//                         live-migrate.js carries out for one Action.
//
// The Actions of step, which live-migrate-model.test.ts drives with
// replies it gives itself and no timer:
//
//   offer     The offer open now, or null once it closed. A new one starts
//             afresh, with its dialog open; the same one again keeps what
//             it holds; one that closed shuts the dialog, but what the
//             person chose stays for the note of a run that ends there.
//   answer    Update or Cancel: posts it once, and holds the choice from
//             now, as the run may end before the reply. A press while one
//             is on its way posts nothing.
//   reply     The run's reply to the answer: a refusal forgets the choice
//             and gives the buttons back, with its error and the focus on
//             the button pressed. A reply to another offer, or to no answer
//             on its way, is stale and changes nothing.
//   later     Answer later, or Esc: the dialog shuts and leaves the card,
//             and opens no more by itself.
//   review    Review the update, on the card: the dialog opens again.
//   toggle    A diff, or every diff with no path, opens or closes.
namespace looprail.migrateModel {
  // Offer is a request of the kind migrate, with the offer it carries.
  export type Offer = LooprailRequestView & { migrate: LooprailMigrateView };

  // Placed is what placesOf reads of a file: its path and its places.
  export type Placed = { path: string; places?: LooprailMigratePlace[] };

  // Ended is what the note of a run that ended at the offer reads of it:
  // the offer seen, else the run's view of it.
  export type Ended = { file?: string; by_hand?: boolean; files?: Placed[] };

  // MigratePost is what Update or Cancel posts, as migratePost in
  // web/migrate.go reads it.
  export interface MigratePost {
    migrate: { update: boolean };
  }

  export function capital(s: string): string {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  export function offerOf(open: readonly LooprailRequestView[]): Offer | null {
    return open.find((q): q is Offer => q.kind === 'migrate' && !!q.migrate) || null;
  }

  export function actionOf(m: LooprailMigrateView, id: string): LooprailMigrateView['actions'][number] | null {
    return (m.actions || []).find((a) => a.id === id) || null;
  }

  export function label(m: LooprailMigrateView, id: string): string {
    const a = actionOf(m, id);
    return capital(a ? a.label : id);
  }

  export function key(m: LooprailMigrateView, id: string, fallback: string): string {
    return actionOf(m, id)?.key || fallback;
  }

  export function placesOf(m: { files?: Placed[] }): { f: Placed; p: LooprailMigratePlace }[] {
    const out: { f: Placed; p: LooprailMigratePlace }[] = [];
    for (const f of m.files || []) for (const p of f.places || []) out.push({ f, p });
    return out;
  }

  export function title(m: LooprailMigrateView): { file: string; to: string } {
    return { file: m.file || 'the looprail', to: ' to spec ' + (m.to_version || '') };
  }

  export function sub(m: LooprailMigrateView): string {
    const n = (m.files || []).length;
    return 'It loads files as old as spec ' + (m.from_version || '') + '. ' + (n === 1 ? 'One file' : n + ' files') + ' would be updated. Nothing runs until you answer.';
  }

  export function lead(m: LooprailMigrateView): string {
    if (!m.by_hand) return '';
    const n = placesOf(m).length;
    return (n === 1 ? 'A step is' : 'Steps are') + ' left by hand. Update writes what is automatic and stops the run: make the edits listed here, then start the run again.';
  }

  export function warned(n: number): string {
    return (n === 1 ? 'A file' : n + ' files') + ' still will not load once updated';
  }

  export function from(m: LooprailMigrateView): { file: string; versions: string } {
    return { file: m.file || 'its looprail', versions: ' from spec ' + (m.from_version || '') + ' to ' + (m.to_version || '') };
  }

  export function diffLines(diff: string | undefined): { cls: string; text: string }[] {
    return String(diff || '')
      .replace(/\n$/, '')
      .split('\n')
      .map((line) => ({
        cls:
          line.indexOf('+++') === 0 || line.indexOf('---') === 0
            ? 'is-file'
            : line.charAt(0) === '+'
              ? 'is-add'
              : line.charAt(0) === '-'
                ? 'is-del'
                : line.indexOf('@@') === 0
                  ? 'is-hunk'
                  : '',
        text: line || ' ',
      }));
  }

  export function at(p: LooprailMigratePlace): string {
    const out: string[] = [];
    if (p.line) out.push('line ' + p.line);
    if (p.field) out.push(p.field);
    return out.join(' · ');
  }

  // by is which step runs the file f, or '' for the looprail the run was
  // started on, and its spec.
  export function by(f: LooprailMigrateFile): { step: string; spec: string } {
    return { step: f.step || '', spec: f.version ? ' · spec ' + f.version : '' };
  }

  export function notes(f: LooprailMigrateFile): string[] {
    const out: string[] = [];
    if (f.tracked && f.dirty) out.push('Git tracks it and it has changes not committed: commit them first to keep the update apart from them.');
    else if (f.dirty) out.push('It has changes git has not committed.');
    if (f.backup) out.push('It gets a copy at ' + f.backup + ' before it is written.');
    if (f.writable === false) out.push('It cannot be written, so the update fails.');
    return out;
  }

  export function placesHead(n: number): string {
    return (n === 1 ? 'A place' : n + ' places') + ' left by hand';
  }

  export function toggled(open: ReadonlySet<string>, files: readonly LooprailMigrateFile[], path: string): Set<string> {
    const out = new Set(open);
    const all = files.filter((f) => f.diff).map((f) => f.path);
    if (path) {
      if (out.has(path)) out.delete(path);
      else out.add(path);
    } else if (all.every((x) => out.has(x))) out.clear();
    else for (const x of all) out.add(x);
    return out;
  }

  export function post(update: boolean): MigratePost {
    return { migrate: { update } };
  }

  export function choseOf(end: LooprailMigrateEndView | null): boolean | null {
    if (end?.chose === 'update') return true;
    if (end?.chose === 'cancel') return false;
    return null;
  }

  // ending is what the note says of a run that ended at the offer, with no
  // design: what the person chose, mine when this page answered, and the
  // places left by hand. A page that did not see the offer, or saw no
  // answer to it, as one opened after the run ended, says it from end, the
  // run's view of the offer, and never that you cancelled it: the run
  // cannot tell who did. m is the offer seen, else end.
  export function ending(mine: boolean | null, end: LooprailMigrateEndView | null, m: Ended): { why: string; places: boolean } {
    const file = m.file || 'the looprail';
    const how = mine !== null ? mine : choseOf(end);
    const places = how === true && !!m.by_hand;
    let why: string;
    if (how === false && mine !== null) why = 'The run ended at the offer to update ' + file + ': you cancelled it, so no file was written and nothing ran.';
    else if (how === false) why = 'The run ended at the offer to update ' + file + ': the run was cancelled, so no file was written and nothing ran.';
    else if (places) why = 'The run ended after the update: the automatic steps of ' + file + ' were written, and the places below are left by hand. Make those edits, then start the run again.';
    else if (how === true) why = 'The run ended after the update, before its looprail loaded.';
    else why = 'The run ended while it offered to update ' + file + ', with no answer from this page.';
    return { why, places };
  }

  // Desk is what the offer keeps: seen the id of the offer drawn, shut
  // whether the person shut its dialog, busy whether an answer is on its
  // way and token its token, opened the paths whose diff is open, chose
  // what the last answer chose, and seq the last token given.
  export interface Desk {
    seen: string;
    shut: boolean;
    busy: boolean;
    token: number;
    opened: string[];
    chose: boolean | null;
    seq: number;
  }

  export type Action =
    | { type: 'offer'; now: Offer | null }
    | { type: 'answer'; update: boolean }
    | { type: 'reply'; id: string; token: number; status: number; error?: string }
    | { type: 'later' }
    | { type: 'review' }
    | { type: 'toggle'; path: string; files: readonly LooprailMigrateFile[] };

  // Post is the answer to send: the offer, its body and its reply's token.
  export interface Post {
    id: string;
    token: number;
    body: MigratePost;
  }

  // Effects are what live-migrate.js does after a step: draw the dialog and
  // the card again, as fresh when the offer is new; open or shut the
  // dialog; post; say the refusal; and put the focus on the dialog's first
  // button, on the button the refused answer was pressed on, or on the
  // card's.
  export interface Effects {
    draw: 'fresh' | 'again' | null;
    dialog: 'open' | 'shut' | null;
    post: Post | null;
    say: string | null;
    focus: 'first' | 'update' | 'cancel' | 'card' | null;
  }

  export interface Step {
    state: Desk;
    effects: Effects;
  }

  export function desk(): Desk {
    return { seen: '', shut: false, busy: false, token: 0, opened: [], chose: null, seq: 0 };
  }

  const none: Effects = { draw: null, dialog: null, post: null, say: null, focus: null };
  const stay = (d: Desk): Step => ({ state: d, effects: none });

  export function step(d: Desk, a: Action): Step {
    switch (a.type) {
      case 'offer': {
        if (!a.now) {
          if (!d.seen) return stay(d);
          return { state: { ...d, seen: '', busy: false, token: 0 }, effects: { ...none, dialog: 'shut' } };
        }
        if (a.now.id === d.seen) return { state: d, effects: { ...none, dialog: d.shut ? null : 'open' } };
        return {
          state: { ...d, seen: a.now.id, shut: false, busy: false, token: 0, opened: [], chose: null },
          effects: { ...none, draw: 'fresh', dialog: 'open' },
        };
      }
      case 'answer': {
        if (!d.seen || d.busy) return stay(d);
        const token = d.seq + 1;
        return {
          state: { ...d, busy: true, token, seq: token, chose: a.update },
          effects: { ...none, draw: 'again', post: { id: d.seen, token, body: post(a.update) }, focus: 'first' },
        };
      }
      case 'reply': {
        if (!d.busy || a.id !== d.seen || a.token !== d.token) return stay(d);
        if (looprail.requestsModel.taken(a.status)) return stay(d);
        const from = d.chose ? 'update' : 'cancel';
        return {
          state: { ...d, busy: false, token: 0, chose: null },
          effects: { ...none, draw: 'again', say: looprail.requestsModel.refusal(a.status, a.error), focus: from },
        };
      }
      case 'later':
        if (!d.seen) return stay(d);
        return { state: { ...d, shut: true }, effects: { ...none, dialog: 'shut', focus: 'card' } };
      case 'review':
        if (!d.seen) return stay(d);
        return { state: { ...d, shut: false }, effects: { ...none, dialog: 'open' } };
      case 'toggle':
        return stay({ ...d, opened: [...toggled(new Set(d.opened), a.files, a.path)] });
    }
  }
}
