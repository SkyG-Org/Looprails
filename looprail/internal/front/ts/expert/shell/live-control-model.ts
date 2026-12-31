// live-control-model.js decides the run's controls of live-control.js with
// no page: it is looprail.controlModel, and live-control.js loads right
// after it. A State is what the controls hold between events, with no
// element in it, and step takes one Action, a person's or the server's,
// to the next State and the Effects live-control.js carries out: the
// action to post through looprail.live.control, what to do with the Stop…
// modal, and where the focus goes. view is what the controls show for a
// State and the run. live-control-model.test.ts holds them with replies
// it gives itself and no timer.
//
//   toggle    Pause, or Resume while the run is paused: posts pause or
//             resume, unless an action is still being sent.
//   stop      Stop…: opens the modal, with the focus on Keep running,
//             unless an action is being sent or it is open.
//   confirm   Stop the run: closes the modal and posts kill, once.
//   cancel    Keep running, Esc or the scrim: the modal closed, and posts
//             nothing.
//   reply     The server's reply to the action sent: a refusal keeps its
//             reason, or says the run did not take it. A reply when none
//             is awaited, or to another action, is stale and changes
//             nothing.
//   shown     The run changed: with its controls gone, as when it ends, an
//             open modal closes quietly.
//
// The focus goes back to Stop… whenever the modal closes, and stays there
// while the kill is sent: Stop… stays enabled, marked aria-disabled, since
// a disabled button drops the focus to the body.
namespace looprail.controlModel {
  // State is what the controls hold: sending the action posted and not yet
  // answered, or '' for none, refused the reason of the last refusal, and
  // asking whether the Stop… modal is open.
  export interface State {
    sending: string;
    refused: string;
    asking: boolean;
  }

  export type Action =
    | { type: 'toggle'; paused: boolean }
    | { type: 'stop' }
    | { type: 'confirm' }
    | { type: 'cancel' }
    | { type: 'reply'; action: string; status: number; error?: string }
    | { type: 'shown'; shown: boolean };

  // Effects are what live-control.js does after a step: post the action,
  // open or close the modal, quietly when the controls left, and put the
  // focus on Keep running or Stop…, or leave it.
  export interface Effects {
    post: string | null;
    modal: 'open' | 'close' | 'quiet' | null;
    focus: 'keep' | 'kill' | null;
  }

  export interface Step {
    state: State;
    effects: Effects;
  }

  // Run is the part of the run the controls show from.
  export interface Run {
    pause?: string;
    controls?: boolean;
    control_note?: string;
  }

  // View is what the controls show.
  export interface View {
    hidden: boolean;
    toggle: { text: string; title: string; disabled: boolean };
    // busy marks Stop… aria-disabled.
    busy: boolean;
    note: { text: string; refused: boolean };
  }

  export function start(): State {
    return { sending: '', refused: '', asking: false };
  }

  const none: Effects = { post: null, modal: null, focus: null };
  const stay = (s: State): Step => ({ state: s, effects: none });

  export function step(s: State, a: Action): Step {
    switch (a.type) {
      case 'toggle': {
        if (s.sending) return stay(s);
        const action = a.paused ? 'resume' : 'pause';
        return { state: { ...s, sending: action, refused: '' }, effects: { ...none, post: action } };
      }
      case 'stop':
        if (s.sending || s.asking) return stay(s);
        return { state: { ...s, asking: true }, effects: { ...none, modal: 'open', focus: 'keep' } };
      case 'confirm':
        if (!s.asking || s.sending) return stay(s);
        return { state: { sending: 'kill', refused: '', asking: false }, effects: { post: 'kill', modal: 'close', focus: 'kill' } };
      case 'cancel':
        if (!s.asking) return stay(s);
        return { state: { ...s, asking: false }, effects: { ...none, modal: 'close', focus: 'kill' } };
      case 'reply':
        if (!s.sending || a.action !== s.sending) return stay(s);
        return { state: { ...s, sending: '', refused: a.status === 200 ? '' : a.error || 'The run did not take the ' + a.action + '.' }, effects: none };
      case 'shown':
        if (a.shown || !s.asking) return stay(s);
        return { state: { ...s, asking: false }, effects: { ...none, modal: 'quiet' } };
    }
  }

  // shown says the run's controls show: while it goes and the server
  // offers them.
  export function shown(run: Run, over: boolean): boolean {
    return !over && !!run.controls;
  }

  export function view(s: State, run: Run, over: boolean): View {
    const text = s.refused || run.control_note || '';
    return {
      hidden: !shown(run, over),
      toggle: {
        text: run.pause ? 'Resume' : 'Pause',
        title: run.pause ? 'Start new steps again' : 'Let the running steps finish, and start no new one',
        disabled: !!s.sending,
      },
      busy: !!s.sending,
      note: { text, refused: !!s.refused },
    };
  }
}
