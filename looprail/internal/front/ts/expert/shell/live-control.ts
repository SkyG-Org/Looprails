// live-control.js puts the run's controls in the status bar of the live
// page, which stays pinned so a run can always be stopped, or in the run
// bar of a page with no status bar: Pause, which reads Resume while the
// run is paused, and Stop…, which asks first. They show only while the run goes and the server offers them,
// and post the action through looprail.live.control. A refused action shows
// the server's reason beside them, and the server's note shows otherwise.
//
// Stop… asks in a small modal of the shell looprail.modal, named
// controls: Stop the run closes it and posts kill, while Keep running,
// which has focus, Esc and the scrim post nothing. Focus goes back to Stop…
// in every case, and while the kill is sent Stop… stays enabled and focused,
// marked aria-disabled, and takes no click. The modal closes itself when
// the controls leave, as when the run ends. This script may load before
// live-modal.js, so it makes the modal at ready time, never as it loads.
namespace looprail.control {
  const ASK = 'Stop the run?';
  const KILL = 'Its running steps end at once, with no grace. The run keeps its checkpoint, so you can continue it later.';

  // Parts are the controls, made at ready time.
  interface Parts {
    box: HTMLElement;
    toggle: HTMLButtonElement;
    kill: HTMLButtonElement;
    note: HTMLElement;
  }

  const live = looprail.live;
  const M = looprail.controlModel;
  let ui: Parts | null = null;
  let modal: LooprailModalPart | null = null;
  let keep: HTMLButtonElement | null = null;
  let state = M.start();

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, words?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (words !== undefined) e.textContent = words;
    return e;
  }

  // act takes a to the next state and carries out its effects: the modal
  // first, which gives the focus back to Stop… as it closes, then the
  // paint, then the post, whose reply is the next action.
  function act(a: looprail.controlModel.Action): void {
    const { state: next, effects } = M.step(state, a);
    state = next;
    // Another modal may hold the page, and then Stop… asks nothing.
    if (effects.modal === 'open' && modal && ui) {
      if (!modal.open(ui.kill)) return act({ type: 'cancel' });
    } else if (effects.modal && modal && modal.isOpen()) modal.close(effects.modal === 'quiet');
    paint();
    if (effects.focus === 'kill' && ui && !ui.box.hidden && document.activeElement !== ui.kill) ui.kill.focus({ preventScroll: true });
    const action = effects.post;
    if (action) void live.control(action).then((r) => act({ type: 'reply', action, status: r.status, error: r.body && r.body.error }));
  }

  function paint(): void {
    if (!ui) return;
    const { box, toggle, kill, note } = ui;
    const run = live.run();
    const v = M.view(state, run, live.over());
    box.hidden = v.hidden;
    toggle.textContent = v.toggle.text;
    toggle.title = v.toggle.title;
    toggle.disabled = v.toggle.disabled;
    // A disabled button drops focus to body: Kill stays enabled while busy.
    if (v.busy) kill.setAttribute('aria-disabled', 'true');
    else kill.removeAttribute('aria-disabled');
    note.textContent = v.note.text;
    note.classList.toggle('refused', v.note.refused);
    note.hidden = !note.textContent;
    if (v.hidden && state.asking) act({ type: 'shown', shown: false });
  }

  // makeModal makes the modal Kill asks in, with its words in the head and
  // the body and its two answers in the foot.
  function makeModal(): void {
    const m = looprail.modal.make({
      el: 'controls',
      label: 'runkill-title',
      describe: 'runkill-words',
      cls: { sheet: 'runkillsheet', head: 'runkillhead', body: 'runkillbody', foot: 'runkillfoot' },
      first: () => keep,
      // Esc and the scrim close it themselves.
      onClose: () => act({ type: 'cancel' }),
    });
    if (!m) return;
    modal = m;
    const title = el('h2', '', ASK);
    const words = el('p', '', KILL);
    title.id = 'runkill-title';
    words.id = 'runkill-words';
    const yes = el('button', 'btn runkill', 'Stop the run');
    const no = el('button', 'btn', 'Keep running');
    keep = no;
    yes.type = no.type = 'button';
    m.head.append(title);
    m.body.append(words);
    m.foot.append(no, yes);
    no.addEventListener('click', () => act({ type: 'cancel' }));
    yes.addEventListener('click', () => act({ type: 'confirm' }));
  }

  looprail.kit.ready(() => {
    const bar = document.getElementById('runbar');
    if (!live || !bar) return;
    const host = document.querySelector('header.top .nowbox') || bar.querySelector('.runend') || bar;
    const box = el('span', 'runcontrols');
    box.dataset.el = 'controls';
    box.hidden = true;
    const toggle = el('button', 'btn runpause', 'Pause');
    const kill = el('button', 'btn runkill', 'Stop…');
    kill.title = 'End the run now, its running steps with it';
    toggle.type = kill.type = 'button';
    const note = el('span', 'runcontrolnote');
    note.hidden = true;
    box.append(toggle, kill, note);
    host.append(box);
    ui = { box, toggle, kill, note };
    if (looprail.modal) makeModal();
    toggle.addEventListener('click', () => act({ type: 'toggle', paused: !!live.run().pause }));
    kill.addEventListener('click', () => {
      if (modal) act({ type: 'stop' });
    });
    live.onPaint(paint);
  });
}
