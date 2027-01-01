// live-signal-model.js is what Release… and Fail… of live-signal.js
// decide with no page under them, so Node tests it
// (live-signal-model.test.ts): what the modal asks before a signal, what
// the signal posts, and what the modal says became of it. It reads no
// document. It is looprail.signalModel:
//
//   ask(place, fail)      The modal's title, its words and the words of the
//                         button that sends, for Release… or Fail… of the
//                         wait step at place.
//   message(fail, text)   The message a signal carries: the text typed,
//                         trimmed, for a failure, and none for a release.
//   said(status, body)    What the modal says became of the signal, and
//                         whether the run refused it.
//   start(), step(s, a)   The modal's State, and the next State with the
//                         Effects live-signal.js carries out for one
//                         Action, a person's or the run's.
//   view(s)               What the modal shows for a State.
//
// The Actions, which live-signal-model.test.ts drives with replies it
// gives itself and no timer:
//
//   ask       Release… or Fail… pressed: the modal opens on that signal,
//             with nothing typed and nothing said, unless it is open.
//   send      The button that sends, or Enter in the message: posts the
//             signal once, with its message. A second press while it is
//             on its way, or once the run answered, posts nothing.
//   reply     The run's reply to the signal posted: the modal says what
//             became of it, and the focus goes to Close. A reply to a
//             signal the modal no longer waits for, as after it closed and
//             opened again, is stale and changes nothing.
//   close     Keep waiting, Close, Esc or the scrim: the modal shuts, and a
//             reply still on its way is stale.
namespace looprail.signalModel {
  // Asked is what the modal says before a signal goes.
  export interface Asked {
    title: string;
    words: string;
    yes: string;
  }

  export function ask(place: string, fail: boolean): Asked {
    return {
      title: (fail ? 'Fail' : 'Release') + ' step ' + place + '?',
      words: fail ? 'The step fails, as if its condition failed, and the run goes on as a failure says.' : 'The step passes, as if its condition held, and the run goes on.',
      yes: fail ? 'Fail the step' : 'Release the step',
    };
  }

  export function message(fail: boolean, text: string): string {
    return fail ? text.trim() : '';
  }

  // said is the run's words of the signal, else its error, else words of
  // the page's own; the run took it only on 200.
  export function said(status: number, body: LooprailReplyBody | null | undefined): { words: string; refused: boolean } {
    const b = body || {};
    const ok = status === 200;
    return { words: b.said || b.error || (ok ? 'The run took the signal.' : 'The run did not take the signal.'), refused: !ok };
  }

  // Said is what the modal says became of a signal.
  export interface Said {
    words: string;
    refused: boolean;
  }

  // State is what the modal holds: the signal it asks about, whether it is
  // open, the token of the signal on its way, or 0, the last token given,
  // and what the run said of the signal, once it answered.
  export interface State {
    place: string;
    fail: boolean;
    open: boolean;
    sending: number;
    seq: number;
    said: Said | null;
  }

  export type Action =
    | { type: 'ask'; place: string; fail: boolean }
    | { type: 'send'; text: string }
    | { type: 'reply'; token: number; status: number; body?: LooprailReplyBody | null }
    | { type: 'close' };

  // Post is the signal to send: the step, whether it fails, its message,
  // and the token its reply comes back with.
  export interface Post {
    place: string;
    fail: boolean;
    message: string;
    token: number;
  }

  // Effects are what live-signal.js does after a step: open the modal,
  // filled in from view, or shut it; post the signal; mark the modal busy
  // or not; and put the focus on the message, on the button that sends
  // nothing, or leave it.
  export interface Effects {
    modal: 'open' | 'close' | null;
    post: Post | null;
    busy: boolean | null;
    focus: 'input' | 'no' | null;
  }

  export interface Step {
    state: State;
    effects: Effects;
  }

  // View is what the modal shows: its words, whether the message field and
  // the button that sends show, what the run said, and the words of the
  // button that sends nothing.
  export interface View extends Asked {
    field: boolean;
    send: boolean;
    said: Said | null;
    no: string;
  }

  export function start(): State {
    return { place: '', fail: false, open: false, sending: 0, seq: 0, said: null };
  }

  const none: Effects = { modal: null, post: null, busy: null, focus: null };
  const stay = (s: State): Step => ({ state: s, effects: none });

  export function step(s: State, a: Action): Step {
    switch (a.type) {
      case 'ask':
        if (s.open) return stay(s);
        return {
          state: { ...s, place: a.place, fail: a.fail, open: true, sending: 0, said: null },
          effects: { ...none, modal: 'open', focus: a.fail ? 'input' : 'no' },
        };
      case 'send': {
        if (!s.open || s.sending || s.said) return stay(s);
        const token = s.seq + 1;
        return {
          state: { ...s, sending: token, seq: token },
          effects: { ...none, post: { place: s.place, fail: s.fail, message: message(s.fail, a.text), token }, busy: true },
        };
      }
      case 'reply':
        if (!s.open || !s.sending || a.token !== s.sending) return stay(s);
        return { state: { ...s, sending: 0, said: said(a.status, a.body) }, effects: { ...none, busy: false, focus: 'no' } };
      case 'close':
        if (!s.open) return stay(s);
        return { state: { ...s, open: false, sending: 0 }, effects: { ...none, modal: 'close', busy: s.sending ? false : null } };
    }
  }

  export function view(s: State): View {
    return { ...ask(s.place, s.fail), field: s.fail && !s.said, send: !s.said, said: s.said, no: s.said ? 'Close' : 'Keep waiting' };
  }
}
