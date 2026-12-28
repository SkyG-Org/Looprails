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
}
