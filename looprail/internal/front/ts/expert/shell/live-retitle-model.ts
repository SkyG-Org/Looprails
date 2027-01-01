// live-retitle-model.js decides the run's title field of live-retitle.js
// with no page: it is looprail.retitleModel, and live-retitle.js loads
// right after it. A State is what the field holds between events, with no
// element in it, and step takes one Action, a person's, the server's or a
// paint's, to the next State and the Effects live-retitle.js carries out:
// the title to post through looprail.live.title and the value to put in
// the field, which takes the focus. view is what a header shows for a
// State, the run and whether looprail still serves the page.
// live-retitle-model.test.ts holds them with replies it gives itself.
//
//   open     A click on the title or its pencil, or Enter or Space on the
//            title: opens the field with the run's title, while the
//            server offers it, looprail serves the page and no title is
//            being sent.
//   cancel   Escape: the field closes, posting nothing.
//   submit   Enter in the field: the value, trimmed, posts, unless it is
//            the run's title now, which closes the field and posts
//            nothing, or a title is still being sent. An empty title
//            posts as empty, which hands the title back to the operator.
//   reply    The server's reply to the title sent: taken, or gone, closes
//            the field; a refusal keeps it open with the reason. A reply
//            when none is awaited, or to another title, is stale and
//            changes nothing.
//   shown    A paint: while the server offers no title, or looprail left,
//            the field closes.
namespace looprail.retitleModel {
  // State is what the field holds: editing whether it is open, sending
  // the title posted and not yet answered, null for none, and refused the
  // reason of the last refusal.
  export interface State {
    editing: boolean;
    sending: string | null;
    refused: string;
  }

  export type Action =
    | { type: 'open'; title: string; offered: boolean; gone: boolean }
    | { type: 'cancel' }
    | { type: 'submit'; value: string; title: string }
    | { type: 'reply'; title: string; status: number; gone?: boolean; error?: string }
    | { type: 'shown'; offered: boolean; gone: boolean };

  // Effects are what live-retitle.js does after a step: post the title,
  // and put fill in the field, selected, with the focus on it.
  export interface Effects {
    post: string | null;
    fill: string | null;
  }

  export interface Step {
    state: State;
    effects: Effects;
  }

  // View is what a header shows. open is whether its field shows, for the
  // header that opened it.
  export interface View {
    open: boolean;
    disabled: boolean;
    note: { text: string; hidden: boolean };
    pen: { hidden: boolean; disabled: boolean; title: string };
    title: { hidden: boolean; editable: boolean; tip: string | null };
  }

  export const GONE = "looprail stopped serving this page: the run's title can no longer be set here";
  export const SET = "Set the run's title";
  export const CHANGE = "Change the run's title";
  export const REFUSED = 'The run did not take the title.';

  export function start(): State {
    return { editing: false, sending: null, refused: '' };
  }

  const none: Effects = { post: null, fill: null };
  const stay = (s: State): Step => ({ state: s, effects: none });
  const closed = (s: State): State => ({ ...s, editing: false, refused: '' });

  export function step(s: State, a: Action): Step {
    switch (a.type) {
      case 'open':
        if (!a.offered || a.gone || s.sending !== null) return stay(s);
        return { state: { ...s, editing: true, refused: '' }, effects: { ...none, fill: a.title } };
      case 'cancel':
        if (!s.editing) return stay(s);
        return stay(closed(s));
      case 'submit': {
        if (!s.editing || s.sending !== null) return stay(s);
        const title = a.value.trim();
        if (title === a.title) return stay(closed(s));
        return { state: { ...s, sending: title, refused: '' }, effects: { ...none, post: title } };
      }
      case 'reply':
        if (s.sending === null || a.title !== s.sending) return stay(s);
        if (a.status === 200 || a.gone) return stay(closed({ ...s, sending: null }));
        return stay({ ...s, sending: null, refused: a.error || REFUSED });
      case 'shown':
        if (!s.editing || (a.offered && !a.gone)) return stay(s);
        return stay({ ...s, editing: false });
    }
  }

  // view is what a header shows: open says the field shows in it.
  export function view(s: State, offered: boolean, gone: boolean, open: boolean): View {
    const off = offered && gone;
    const may = offered && !off;
    const shows = open && s.editing && may;
    return {
      open: shows,
      disabled: s.sending !== null,
      note: { text: s.refused, hidden: !shows || !s.refused },
      pen: { hidden: !(may || off) || shows, disabled: off, title: off ? GONE : SET },
      title: { hidden: shows, editable: may, tip: may ? CHANGE : off ? GONE : null },
    };
  }
}
