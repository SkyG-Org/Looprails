// live-outputs.js shows what the run produced on the live page, once the run
// is over: the looprail's own outputs, by name, as the run's done event
// carries them. A run that did not pass shows the outputs its passed steps set.
// While the run goes, and when the looprail declares none or none has a
// value, it shows nothing. Otherwise the run bar gets an Outputs (n)
// button, beside the words that say the run is over, which stays for as
// long as the page is open, also once looprail stopped serving it, on the
// Simple page at the start of the run bar's end. The button opens the
// Outputs modal: a row per output, its name, a Copy button and its value,
// prose that is mostly text agent steps gave as Markdown, and anything
// else as looprail.json.value draws it, its line or a chip that opens it
// whole in the value viewer, above the modal, a secret's masked; Copy all,
// which copies every output as one pretty JSON object keyed by name; and
// Close, where focus lands. Copy and Copy all copy a secret, whole or at
// any depth, as the mask: the viewer's own Copy copies what a reader
// revealed in it.
// Focus goes back to the button once it closes. When the page sees the run
// end with outputs, the modal goes into the shell's queue, and opens by
// itself at most once per page: at once when no modal or dialog is open,
// else once the page is free and its turn comes. A page opened on a run
// that was already over shows the button only. The modal is a small,
// green one of the shell looprail.modal, made at ready time with the
// data-el run-outputs: the shell gives the overlay, the dialog, the focus
// trap, Esc and the scrim's click, and this script draws inside its head,
// body and foot. Which outputs show, when they draw again, when the modal
// queues and which render as Markdown are looprail.outputsModel's
// (live-outputs-model.ts).
namespace looprail.outputs {
  const live = looprail.live;
  const KEY = 'run-outputs';

  // Parts are the button in the run bar and the modal it opens, made at
  // ready time.
  interface Parts {
    open: HTMLButtonElement;
    modal: LooprailModalPart;
  }

  const M = looprail.outputsModel;
  let ui: Parts | null = null;
  let state = M.start();

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, words?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (words !== undefined) e.textContent = words;
    return e;
  }

  function button(words: string, cls: string): HTMLButtonElement {
    const b = el('button', cls, words);
    b.type = 'button';
    return b;
  }

  // text is a value whole: a string as it is, anything else as JSON.
  function text(v: unknown): string {
    if (typeof v === 'string') return v;
    try {
      return JSON.stringify(v, null, 2);
    } catch {
      return String(v);
    }
  }

  // copyOf is the output name as Copy copies it: masked, a secret's whole
  // and each secret at any depth.
  function copyOf(name: string): unknown {
    return looprail.json.copiedAs('out:' + name, state.outputs[name], name);
  }

  // all is every output as one pretty JSON object keyed by name, each
  // masked as copyOf says.
  function all(): string {
    const o: Record<string, unknown> = {};
    state.names.forEach((n) => {
      o[n] = copyOf(n);
    });
    try {
      return JSON.stringify(o, null, 2);
    } catch {
      return String(o);
    }
  }

  // copier makes b copy what() on a click, and say whether it did.
  function copier(b: HTMLButtonElement, what: () => string): HTMLButtonElement {
    const words = b.textContent;
    b.addEventListener('click', () => {
      void looprail.kit.copy(what()).then((ok) => {
        b.textContent = ok ? 'Copied' : 'Select and copy';
        setTimeout(() => {
          b.textContent = words;
        }, 1500);
      });
    });
    return b;
  }

  // value is the element that shows the output name: an agent's prose as
  // Markdown, and anything else as looprail.json.value draws it, its line
  // or a chip that opens it whole in the viewer, a secret's masked. The
  // row's Copy copies it as copyOf says.
  function value(name: string, texts: string[]): HTMLElement {
    const v = state.outputs[name];
    if (!looprail.values.secret(name) && typeof v === 'string' && M.agentSaid(v, texts, looprail.markdown.prose)) return looprail.markdown.container(v, { cls: 'rout-value' });
    const box = el('div', 'rout-json');
    box.append(looprail.json.valueEl(v, { name }));
    return box;
  }

  function row(name: string, texts: string[]): HTMLElement {
    const r = el('div', 'rout');
    r.dataset.output = name;
    const copy = copier(button('Copy', 'btn rout-copy'), () => text(copyOf(name)));
    copy.title = 'Copy the value of ' + name;
    copy.setAttribute('aria-label', copy.title);
    const shown = value(name, texts);
    shown.tabIndex = 0;
    shown.setAttribute('aria-label', 'The value of ' + name);
    r.append(el('code', 'rout-name', name), copy, shown);
    return r;
  }

  function draw(modal: LooprailModalPart): void {
    const names = state.names;
    const title = el('h2', 'rout-title', 'Outputs');
    title.id = 'rout-title';
    modal.head.replaceChildren(title, el('p', 'rout-sub', M.sub(names.length, live.end())));
    const texts = names.length ? M.agentTexts(live.all(), looprail.markdown.prose) : [];
    modal.body.replaceChildren(...names.map((name) => row(name, texts)));
  }

  // paint carries out what the model makes of the run now: the button and
  // the modal drawn again when the outputs changed, the modal closed when
  // they went, and queued to open by itself once the page saw the run end
  // with outputs. The store latches that it saw the run go as each
  // message arrives, so a run that starts and ends within one frame, or in
  // a background tab that paints no frame while it goes, still queues it.
  function paint(): void {
    if (!ui) return;
    const { open, modal } = ui;
    const { state: next, effects } = M.step(state, { run: live.run(), over: live.over(), end: live.end(), watched: live.watched() });
    state = next;
    if (effects.draw) {
      open.hidden = !state.names.length;
      open.textContent = 'Outputs (' + state.names.length + ')';
      draw(modal);
    }
    if (effects.close) {
      looprail.modal.queue.remove(KEY);
      modal.close(true);
    }
    if (effects.queue) {
      looprail.modal.queue.add(KEY, () => {
        if (state.names.length) modal.open(null);
      });
    }
  }

  // This script may load before live-modal.js, so it makes its modal at
  // ready time, never as it loads.
  looprail.kit.ready(() => {
    // The Simple page's run bar, which its server draws, has no words of
    // the run's state: the button leads its end there.
    const bar = document.getElementById('runbar');
    const words = bar && (bar.querySelector('.runtext') || bar.querySelector('.runend'));
    if (!live || !words || !looprail.modal) return;
    const open = button('Outputs (0)', 'btn runouts-open');
    const modal = looprail.modal.make({
      el: 'run-outputs',
      tint: 'out',
      label: 'rout-title',
      close: '.rout-close',
      cls: { head: 'rout-head', body: 'rout-body', foot: 'rout-foot' },
      fallback: () => open,
    });
    if (!modal) return;
    // rout-close and rout-all have no CSS rule of their own: btn and btn
    // primary style them. They are hooks, rout-close for the shell's close
    // selector above, and both for the tests, outputs.component.ts and
    // render's testdata/checks/live-outputs.ts and live-end.ts.
    const close = button('Close', 'btn primary rout-close');
    close.addEventListener('click', () => {
      modal.close();
    });
    const copyAll = copier(button('Copy all', 'btn rout-all'), all);
    copyAll.title = 'Copy every output as one JSON object keyed by name';
    modal.foot.append(copyAll, close);
    open.title = 'Show what the run produced';
    open.setAttribute('aria-haspopup', 'dialog');
    open.hidden = true;
    open.addEventListener('click', () => {
      modal.open(open);
    });
    if (words.classList.contains('runtext')) words.after(open);
    else words.prepend(open);
    ui = { open, modal };
    live.onPaint(paint);
  });
}
