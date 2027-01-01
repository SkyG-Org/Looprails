// live-answer.js holds what the scripts that answer the run's requests
// share: live-requests.js, live-ask.js, live-confirm.js, live-failure.js
// and live-migrate.js. It loads right after live.js, before each of them,
// so they may read it as they load. It is looprail.answer:
//
//   el(tag, cls, words)   An element of the tag, with the classes cls and
//                         the text words, made by looprail.dom.
//   buttons(key, base)    A maker of buttons, button(words, cls, how,
//                         value), whose data-<key> says how it answers, with
//                         data-value, and whose classes are base and cls.
//   nameOf(r)             The step r asks about, with its item.
//   closer(cls, key, words, title)
//                         The close button of a modal, which answers
//                         nothing: its data-<key> says dismiss, words
//                         shows beside its cross, and title tells what it
//                         does.
//   later(key, ro)        The close button of the request modal, Later, or
//                         Close for a request ro, answered elsewhere.
//   setBusy(c, on)        Marks c busy, or not, while its answer is in
//                         flight: the modal too while it shows c, and c's
//                         row.
//   post(id, body, on)    Posts body to answer the request id, and calls
//                         on.taken or on.refused with the reply, or
//                         neither once on.alive() is false.
//   send(c, body, what, p)
//                         Posts body to answer c, what as the toast says
//                         it, with p doing the drawer's part, through post.
//   taken(res)            Whether the run took the answer res replies.
//   refusal(res)          The error of a reply that refused the answer.
//   refocus(sheet, first) Puts focus back on first after a refusal, unless
//                         it is elsewhere in sheet than on its close button.
//   signIn(form)          Which server of the sign-in form the page shows,
//                         one at a time: the one open, failed or waiting,
//                         else the next not signed in; its index, and how
//                         many servers the form has.
//   signInHarness(form)   The same for a form of harnesses: the harness
//                         whose sign-in runs, whose method is to be picked,
//                         or that failed or waits, else the next not
//                         settled.
//   harnessActions(h)     The actions a person may take on the harness h,
//                         as HarnessActions says in protocol/events.
namespace looprail.answer {
  // Answering is the request c a drawer answers: what live-requests.js
  // gives it, as its header says.
  export interface Answering {
    r: LooprailRequestView;
    busy?: boolean;
    posting?: boolean;
    modal: LooprailModalPart | null;
    alive(): boolean;
    shows(): boolean;
    busyChanged?: () => void;
    sent(what: string): void;
  }

  // Poster is the drawer's part of send.
  export interface Poster {
    // start clears what the foot says as the answer goes.
    start(): void;
    // done forgets what was kept for the request once the run took it.
    done(): void;
    // refused shows the refusal: b is its body, words its error.
    refused(b: LooprailReplyBody, words: string): void;
    // first is where focus goes back after a refusal.
    first(): HTMLElement | null;
  }

  // Button makes a button of words, with the classes cls, how it answers
  // and with what.
  export type Button = (words: string, cls: string, how?: string, value?: string | boolean) => HTMLButtonElement;

  export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, words?: string | null): HTMLElementTagNameMap[K] {
    const e = looprail.dom.el(tag, null, words);
    if (cls) e.className = cls;
    return e;
  }

  export function buttons(key: string, base?: string): Button {
    return (words, cls, how, value) => {
      const b = el('button', [base, cls].filter(Boolean).join(' '), words);
      b.type = 'button';
      if (how) b.dataset[key] = how;
      if (value !== undefined) b.dataset.value = String(value);
      return b;
    };
  }

  export function nameOf(r: LooprailRequestView): string {
    return (r.step || '') + (r.item !== undefined && r.item !== null ? '[' + r.item + ']' : '');
  }

  export function closer(cls: string, key: string, words: string, title: string): HTMLButtonElement {
    const x = buttons(key)('', cls, 'dismiss');
    x.title = title;
    x.append(el('span', 'lrq-xt', words));
    x.append(cross());
    return x;
  }

  // cross is the close button's mark, an SVG of two strokes. looprail.dom
  // builds HTML elements only, by their tag names, so the SVG is made in its
  // namespace here, as the state view's marks are, until common/dom.ts
  // builds SVG too; like el, it parses no markup.
  function cross(): SVGSVGElement {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const path = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 18 18');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', 'M4 4l10 10M14 4L4 14');
    svg.append(path);
    return svg;
  }

  export function later(key: string, ro: boolean): HTMLButtonElement {
    const x = closer('btn lrq-x lrc-x', key, ro ? 'Close' : 'Later', ro ? 'Close' : 'Close without answering: the run keeps waiting for you');
    x.setAttribute('aria-label', ro ? 'Close' : 'Close without answering');
    return x;
  }

  export function setBusy(c: Answering, on: boolean): void {
    c.busy = on;
    if (c.shows() && c.modal) c.modal.busy(on);
    if (c.busyChanged) c.busyChanged();
  }

  export function taken(res: LooprailReply): boolean {
    return res.status >= 200 && res.status < 300;
  }

  export function refusal(res: LooprailReply): string {
    return (res.body && res.body.error) || 'The run refused the answer (' + res.status + ').';
  }

  export function refocus(sheet: HTMLElement, first: HTMLElement | null): void {
    const a = document.activeElement;
    if (first && (!a || !sheet.contains(a) || a.closest('.lrq-x'))) first.focus({ preventScroll: true });
  }

  // Outcome is what post does with the run's reply: taken when the run
  // took the answer, refused, with its error, when not. Neither runs once
  // alive says the drawer no longer waits for the reply.
  export interface Outcome {
    alive?(): boolean;
    taken?(res: LooprailReply): void;
    refused(res: LooprailReply, words: string): void;
  }

  // post posts body to answer the request id, through looprail.live.answer,
  // and hands the reply to on. send goes through it for live-ask.js and
  // live-confirm.js. live-requests.js's own answers, the failure modal and
  // the offer to update the files post through looprail.live.answer
  // themselves, as the desks of their models say, which keep the tokens
  // that tell a stale reply.
  export function post(id: string, body: object, on: Outcome): void {
    void looprail.live.answer(id, body).then((res) => {
      if (on.alive && !on.alive()) return;
      if (taken(res)) {
        if (on.taken) on.taken(res);
        return;
      }
      on.refused(res, refusal(res));
    });
  }

  // send posts body to answer c. The modal is busy until the run takes it;
  // a refusal gives the buttons back and shows its error, and focus goes
  // back to p.first() when it was on nothing else in the modal.
  export function send(c: Answering, body: object, what: string, p: Poster): void {
    if (c.busy) return;
    setBusy(c, true);
    c.posting = true;
    p.start();
    post(c.r.id, body, {
      taken: () => {
        p.done();
        c.sent(what);
      },
      refused: (res, words) => {
        c.posting = false;
        if (!c.alive()) return;
        setBusy(c, false);
        p.refused(res.body || {}, words);
        if (c.shows() && c.modal) refocus(c.modal.sheet, p.first());
      },
    });
  }
  // SignIn is the server of the sign-in form the page shows, its index,
  // and how many servers the form has.
  export interface SignIn {
    server: LooprailAuthorizeServer | null;
    index: number;
    total: number;
  }

  // signIn picks the server of form the page shows, as Acting does in
  // protocol/events: the one a person acts on now, open, failed or
  // waiting, else the first not signed in.
  export function signIn(form: LooprailAuthorize | undefined): SignIn {
    return looprail.authorize.signIn(form);
  }

  // HarnessSignIn is the harness of a form of harnesses the page shows, its
  // index, and how many harnesses the form has.
  export interface HarnessSignIn {
    harness: LooprailAuthorizeHarness | null;
    index: number;
    total: number;
  }

  // signInHarness picks the harness of form the page shows, as
  // ActingHarness does in protocol/events: the one whose sign-in runs,
  // whose method is to be picked, or that failed or waits, else the first
  // not signed in or skipped.
  export function signInHarness(form: LooprailAuthorize | undefined): HarnessSignIn {
    return looprail.authorize.signInHarness(form);
  }

  // harnessActions are the actions a person may take on h, the acting
  // harness of a form, as HarnessActions says in protocol/events.
  export function harnessActions(h: LooprailAuthorizeHarness): string[] {
    return looprail.authorize.harnessActions(h);
  }
}
