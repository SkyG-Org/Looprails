// live-retitle.js lets a person set the run's title from the header of the
// live page, while the server offers it, as the run's retitle says: a
// click on the title, or on the pencil beside it, opens a one-line field.
// The title row shows the looprail's name while the run has no title. Enter posts the title through
// looprail.live.title, an empty one handing the title back to the operator;
// Escape cancels; a refusal shows beside the field, which stays open.
// Once looprail stopped serving the page, the title no longer opens, and
// the pencil is greyed out with a tooltip that says why. What the field
// does is looprail.retitleModel's (live-retitle-model.ts): this script
// keeps the elements, hears the clicks and keys, and carries out the
// model's effects.
namespace looprail.retitle {
  // Parts are a header's field, its note and its pencil.
  interface Parts {
    form: HTMLFormElement;
    field: HTMLInputElement;
    note: HTMLElement;
    pen: HTMLButtonElement;
  }

  const live = looprail.live;
  const M = looprail.retitleModel;
  // editing is the header whose field is open, the one element the state
  // points to; the model holds whether one is.
  let editing: Element | null = null;
  let state = M.start();

  // held is the field's state now, which the page's tests read to hold the
  // page to what looprail.retitleModel.view makes of it.
  export function held(): looprail.retitleModel.State {
    return state;
  }

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, words?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (words !== undefined) e.textContent = words;
    return e;
  }

  // parts gives a header its pencil and its field, made the first time it
  // is painted, as each view draws its own header, and kept in made.
  const made = new WeakMap<Element, Parts>();

  function parts(head: Element, shown: HTMLElement): Parts {
    const had = made.get(head);
    if (had) return had;
    const h1 = head.querySelector('h1');
    const form = el('form', 'titleedit');
    form.hidden = true;
    const field = el('input', 'titlefield');
    field.type = 'text';
    field.maxLength = 80;
    field.placeholder = 'A few words on what this run is doing';
    field.setAttribute('aria-label', "The run's title");
    field.autocomplete = 'off';
    const note = el('span', 'titlenote');
    note.hidden = true;
    form.append(field, note);
    (head.querySelector('.titlewrap') || shown).after(form);
    const pen = el('button', 'btn retitle');
    // The pencil's icon, drawn with no text, so the header's name reads as
    // it did.
    pen.innerHTML =
      '<svg class="retitleic" viewBox="0 0 16 16" aria-hidden="true"><path d="M11 2.5l2.5 2.5L6 12.5 3 13l.5-3z"/><path d="M9.5 4l2.5 2.5"/></svg>';
    pen.type = 'button';
    pen.title = M.SET;
    pen.setAttribute('aria-label', pen.title);
    pen.hidden = true;
    const wrap = head.querySelector('.titlewrap');
    const name = h1 && h1.querySelector('a');
    if (wrap) wrap.append(pen);
    else if (name) name.after(pen);
    else if (h1) h1.append(pen);
    shown.addEventListener('click', () => {
      open(head);
    });
    shown.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open(head);
      }
    });
    pen.addEventListener('click', () => {
      open(head);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      save(field.value);
    });
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });
    const p = { form, field, note, pen };
    made.set(head, p);
    return p;
  }

  // gone says looprail stopped serving the page.
  function gone(): boolean {
    return !!(live.gone && live.gone());
  }

  // act takes a to the next state and carries out its effects: the paint,
  // then the field's value and focus, then the post, whose reply is the
  // next action.
  function act(a: looprail.retitleModel.Action, head?: Element): void {
    const { state: next, effects } = M.step(state, a);
    state = next;
    if (head && effects.fill !== null) editing = head;
    if (!state.editing) editing = null;
    paint();
    const p = editing && made.get(editing);
    if (p && effects.fill !== null) {
      p.field.value = effects.fill;
      p.field.focus();
      p.field.select();
    }
    const title = effects.post;
    if (title !== null) void live.title(title).then((r) => act({ type: 'reply', title, status: r.status, gone: !!(r.body && r.body.gone), error: r.body && r.body.error }));
  }

  function open(head: Element): void {
    const run = live.run();
    act({ type: 'open', title: run.title || '', offered: !!run.retitle, gone: gone() }, head);
  }

  function close(): void {
    act({ type: 'cancel' });
  }

  function save(value: string): void {
    act({ type: 'submit', value, title: live.run().title || '' });
  }

  function paint(): void {
    const offered = !!live.run().retitle;
    const off = gone();
    state = M.step(state, { type: 'shown', offered, gone: off }).state;
    if (!state.editing) editing = null;
    document.querySelectorAll('.vtitle').forEach((head) => {
      const shown = head.querySelector<HTMLElement>('.runtitle');
      if (!shown) return;
      const p = parts(head, shown);
      const v = M.view(state, offered, off, editing === head);
      p.form.hidden = !v.open;
      p.field.disabled = v.disabled;
      p.note.textContent = v.note.text;
      p.note.hidden = v.note.hidden;
      p.pen.hidden = v.pen.hidden;
      p.pen.disabled = v.pen.disabled;
      p.pen.title = v.pen.title;
      p.pen.setAttribute('aria-label', p.pen.title);
      shown.hidden = v.title.hidden;
      shown.classList.toggle('editable', v.title.editable);
      if (v.title.editable) {
        shown.tabIndex = 0;
        shown.setAttribute('role', 'button');
      } else {
        shown.removeAttribute('tabindex');
        shown.removeAttribute('role');
      }
      if (v.title.tip) shown.title = v.title.tip;
      else shown.removeAttribute('title');
    });
  }

  looprail.kit.ready(() => {
    if (!live) return;
    live.onPaint(paint);
  });
}
