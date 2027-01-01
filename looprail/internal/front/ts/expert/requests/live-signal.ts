// live-signal.js offers Release… and Fail… on a wait step on until.signal
// that takes a signal (LRP-0044), and on no other wait, on both pages.
// buttons(place) makes the two as the Expert page's details draw them; the
// Simple page's server draws the same markup: a button with data-signal,
// the step the signal names, and data-fail on Fail…. A press on either
// asks first, in a small modal of the shell looprail.modal named signal:
// Release asks to confirm, and Fail asks too, with an optional one-line
// message. Keep waiting, which has focus, Esc and the scrim send nothing.
// A confirm posts the signal through looprail.live.signal, and the modal
// then says what became of it, as the command line words it: taken, or
// refused with the run's reason, which changed nothing. Focus goes back
// to the button pressed. This script may load before live-modal.js, so it
// makes the modal at ready time, never as it loads. What the modal asks
// and says, the message a signal carries, which press sends it, once, and
// which reply the modal takes, are live-signal-model.js's, which loads
// before it: this script carries out the effects of its steps.
namespace looprail.signal {
  // Parts are the modal's own parts, made at ready time.
  interface Parts {
    title: HTMLElement;
    words: HTMLElement;
    field: HTMLElement;
    input: HTMLInputElement;
    said: HTMLElement;
    no: HTMLButtonElement;
    yes: HTMLButtonElement;
  }

  const live = looprail.live;
  const M = looprail.signalModel;
  let modal: LooprailModalPart | null = null;
  let ui: Parts | null = null;
  // state is the signal the modal asks about, and what became of it.
  let state = M.start();

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, words?: string): HTMLElementTagNameMap[K] {
    const e = looprail.dom.el(tag, null, words);
    if (cls) e.className = cls;
    return e;
  }

  export function buttons(at: string): HTMLElement {
    const p = el('p', 'lv-signal');
    const release = el('button', 'btn lv-release', 'Release…');
    const failure = el('button', 'btn lv-fail', 'Fail…');
    release.type = failure.type = 'button';
    release.dataset.signal = failure.dataset.signal = at;
    failure.dataset.fail = '';
    release.dataset.k = 'release|' + at;
    failure.dataset.k = 'fail|' + at;
    release.title = 'Release the step: it passes as if its condition held';
    failure.title = 'Fail the step: it fails, with your message as its error';
    p.append(release, ' ', failure);
    return p;
  }

  // paint draws the modal from the state, as live-signal-model.js views it.
  function paint(p: Parts): void {
    const v = M.view(state);
    p.title.textContent = v.title;
    p.words.textContent = v.words;
    p.field.hidden = !v.field;
    p.said.hidden = !v.said;
    p.said.textContent = v.said ? v.said.words : '';
    p.said.classList.toggle('refused', !!v.said && v.said.refused);
    p.no.textContent = v.no;
    p.yes.hidden = !v.send;
    p.yes.textContent = v.yes;
    p.yes.classList.toggle('signalfail', state.fail);
  }

  // act takes a to the next state and carries out its effects: the modal,
  // opened from from, the paint, the busy mark, the focus, then the post,
  // whose reply is the next action.
  function act(a: looprail.signalModel.Action, from?: Element | null): void {
    const p = ui;
    const m = modal;
    if (!p || !m) return;
    const { state: next, effects } = M.step(state, a);
    state = next;
    if (effects.modal === 'open') {
      p.input.value = '';
      paint(p);
      if (!m.open(from)) return act({ type: 'close' });
    } else if (effects.modal === 'close' && m.isOpen()) m.close();
    if (effects.busy !== null) m.busy(effects.busy);
    if (effects.modal !== 'close') paint(p);
    if (effects.focus === 'no' && m.isOpen()) p.no.focus();
    const post = effects.post;
    if (post) void live.signal(post.place, post.fail, post.message).then((r) => act({ type: 'reply', token: post.token, status: r.status, body: r.body }));
  }

  function make(): void {
    const m = looprail.modal.make({
      el: 'signal',
      label: 'signal-title',
      describe: 'signal-words',
      cls: { sheet: 'signalsheet', head: 'signalhead', body: 'signalbody', foot: 'signalfoot' },
      first: () => (ui && state.fail && !ui.field.hidden ? ui.input : ui && ui.no),
      // Esc and the scrim close it themselves.
      onClose: () => act({ type: 'close' }),
    });
    if (!m) return;
    modal = m;
    const title = el('h2', '');
    const words = el('p', '');
    title.id = 'signal-title';
    words.id = 'signal-words';
    const field = el('label', 'signalmsg', 'Message, if you give one: one line');
    const input = el('input', '');
    input.type = 'text';
    input.maxLength = 500;
    input.autocomplete = 'off';
    field.append(input);
    const said = el('p', 'signalsaid');
    said.setAttribute('role', 'status');
    const no = el('button', 'btn', 'Keep waiting');
    const yes = el('button', 'btn primary', 'Release the step');
    no.type = yes.type = 'button';
    yes.dataset.answer = '';
    m.head.append(title);
    m.body.append(words, field, said);
    m.foot.append(no, yes);
    ui = { title, words, field, input, said, no, yes };
    no.addEventListener('click', () => act({ type: 'close' }));
    yes.addEventListener('click', () => act({ type: 'send', text: input.value }));
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !M.view(state).send) return;
      e.preventDefault();
      act({ type: 'send', text: input.value });
    });
  }

  looprail.kit.ready(() => {
    if (!live) return;
    if (looprail.modal) make();
    document.addEventListener('click', (e) => {
      const b = looprail.dom.closest(e.target, 'button[data-signal]');
      if (!b || !modal || !ui) return;
      e.preventDefault();
      act({ type: 'ask', place: b.dataset.signal || '', fail: b.dataset.fail !== undefined }, b);
    });
  });
}
