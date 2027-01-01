// live-confirm.js draws what the request modal of the live page shows for
// the two requests that start a run: the review of a new run, a request of
// the confirm kind, which the run asks first, before any step, with every
// input, the models of each agent and the limits filled in as the run
// resolved them; and the inputs a run asks for when the review was skipped
// and an input is missing or not valid, a request of the inputs kind, drawn
// by the same code with only its Inputs section. live-requests.js makes the
// modal, one of the shell looprail.modal, and mounts in its head, body
// and foot the parts this script draws for a request, c.view, which live as
// long as the request: what was typed and the errors stay when the modal
// closes and opens again. Each section, Inputs, Models and Limits, is a
// short summary with Change, which opens its editors in place; an edited
// field is marked and resets on its own, or with its section. An input with
// no text and a default shows that default in the summary, marked as the
// default, since that is what the run uses. A model is Failover, which uses
// the agent's configured order, or Pin model, which names one of the
// configured models and uses only it; an agent with one model is read-only.
// The foot holds Start, Cancel and Copy as command line. Start sends the
// text of every field when none is wrong, and the run answers what it finds
// wrong beside the field; Cancel sends no start, and nothing runs; Copy as
// command line shows the command that starts the run with these choices,
// with no --set that the command line gave, and copies it; a looprail read
// from stdin is named by a placeholder path, and the note that it was
// copied is not kept once the modal closes. A request marked
// elsewhere, as status --web shows one, is drawn read-only, with no button
// that answers it. What was typed and the errors kept for a request also
// outlive a redraw of its parts, by request id, while the page is open.
// Every answer goes through looprail.requests.submit, and clicks bind by
// delegation on document. live-requests.js gives each request c:
//
//   c.r            The request.
//   c.alive()      Whether c is still the request's.
//   c.shows()      Whether the modal shows c now.
//   c.modal        The shell's modal, or null.
//   c.busyChanged() Called when c.busy changes, to draw its row again.
//   c.sent(what)   Called once the run took the answer, what as the toast
//                  says it, even when the request closed before the reply.
//   c.posting      Set true while an answer is in flight, so a request
//                  that closes meanwhile moves the modal on.
//   c.close()      Closes the modal without an answer.
//
// It is looprail.confirm:
//
//   use(find)      find(id) gives the request c by its id.
//   fill(c)        Draws c.view, { head, body, foot }, for the request c.r.
//   update(c, r)   Takes the request again: what was typed stays, and the
//                  errors r carries show when they changed.
//   opened(c)      Hears that the modal shows c again, and drops a note
//                  such as Copy's, which is never kept.
//   submit(c)      Presses Start.
//   command(c)     The command line of the choices.
//   first(c)       Where focus goes when the modal opens: Start, when it
//                  answers, else null.
//   key(c, e)      Hears a key pressed in the modal while it shows c, before
//                  the shell: Enter in a line, or Ctrl or Cmd with Enter in
//                  a box, presses Start. Answers true when it took the key.
//
// What it decides with no page under it, the text of each field, what is
// wrong with it, what the summary says, the command line and what Start and
// Cancel post, is live-confirm-model.js's, which loads before it. It builds
// its elements with looprail.dom, through looprail.answer.el.
namespace looprail.confirm {
  // Asked is the request c live-requests.js gives, with what this script
  // keeps on it: view, the parts it draws, and cf, what they hold.
  export interface Asked extends looprail.answer.Answering {
    view?: { head: HTMLElement; body: HTMLElement; foot: HTMLElement };
    cf?: Form;
    close(): void;
  }

  // Form is what the parts of a request hold: its inputs, the text of each
  // field now and as the run showed it, the controls drawn, and the errors
  // that show, by field.
  export interface Form {
    inputs: LooprailConfirmInput[];
    values: Record<string, string>;
    initial: Record<string, string>;
    fields: Record<string, Field>;
    rows: Record<string, Row>;
    secs: Record<string, Section>;
    errors: Record<string, string>;
    general: LooprailFieldError[];
    answers: boolean;
    start: HTMLButtonElement | null;
    msg: HTMLElement | null;
    cmd: HTMLElement;
    rErrs: string;
  }

  type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

  interface Field {
    name: string;
    input: Control;
    err: HTMLElement;
    edited: HTMLElement;
    reset: HTMLButtonElement;
  }

  interface Row {
    val: HTMLElement;
    mark: HTMLElement;
    tag: HTMLElement | null;
  }

  interface Section {
    sec: HTMLElement;
    head: HTMLElement;
    body: HTMLElement;
    count: HTMLElement;
    change: HTMLButtonElement | null;
  }

  type Conf = looprail.confirmModel.Conf;
  type Answer = looprail.confirmModel.Answer;
  type SectionKey = looprail.confirmModel.SectionKey;
  const M = looprail.confirmModel;
  const { modelsOf, limitOf, kindOf, sectionOf, limitSource, capped, inputsOf, confOf, initial } = M;

  // Kept is what a request keeps across redraws, as live-confirm-model.js
  // keeps it: the text of each edited field and the errors that show.
  type Kept = looprail.confirmModel.Kept;

  const page: { live?: typeof looprail.live } = looprail;
  const live = page.live;
  let seq = 0;
  let finder: ((id: string) => Asked | null | undefined) | null = null;
  // kept holds, by request id, the text of each edited field and the
  // errors that show.
  const kept: Record<string, Kept> = {};

  const req = looprail.answer;
  const el = req.el;
  const button = req.buttons('lrc', 'btn');

  function keptOf(id: string): Kept {
    return kept[id] || M.kept();
  }

  // keepFor takes what request id keeps to the next Kept for a.
  function keepFor(id: string, a: looprail.confirmModel.Keep): void {
    kept[id] = M.keep(keptOf(id), a);
  }

  // form is the parts' state of c, which fill made before anything reads it.
  function form(c: Asked): Form {
    if (!c.cf) throw new Error('live-confirm: the request ' + c.r.id + ' is not drawn');
    return c.cf;
  }

  // command is the command line that starts the run with the choices of c.
  export function command(c: Asked): string {
    const s = form(c);
    return M.command(c.r, s.inputs, s.values);
  }

  // inputEditor draws the editor of an input from its schema: a menu for a
  // boolean or an enum, the JSON editor of live-jsonedit.js for JSON, a box
  // for a string of several lines, and a line for the rest.
  function inputEditor(s: Form, f: LooprailConfirmInput, wrap: HTMLElement): Control {
    const id = 'lrc-in-' + ++seq;
    const text = s.values[f.name] || '';
    const ctl = looprail.kit.schema.control(f.schema);
    const values = ctl.kind === 'select' ? ctl.values : null;
    let input: Control;
    if (values) {
      const menu = el('select');
      if (!f.required || text === '') {
        const none = el('option', '', f.default ? 'Default: ' + f.default : 'Choose a value');
        none.value = '';
        menu.append(none);
      }
      for (const x of values) {
        const o = el('option', '', x);
        o.value = x;
        menu.append(o);
      }
      if (text && values.indexOf(text) < 0) {
        const odd = el('option', '', text);
        odd.value = text;
        menu.append(odd);
      }
      input = menu;
    } else if (ctl.kind === 'json' || (ctl.kind === 'string' && text.indexOf('\n') >= 0)) {
      const area = el('textarea');
      area.rows = 3;
      if (ctl.kind === 'json') area.spellcheck = false;
      input = area;
    } else {
      const line = el('input');
      line.type = 'text';
      if (ctl.mode) line.inputMode = ctl.mode;
      input = line;
    }
    input.id = id;
    input.className = 'lrq-input';
    input.dataset.field = f.name;
    input.value = text;
    if (f.default && !(input instanceof HTMLSelectElement)) input.placeholder = f.default;
    if (f.required) input.setAttribute('aria-required', 'true');
    input.disabled = !s.answers;
    wrap.append(input);
    // An object or a list is written in the JSON editor of live-jsonedit.js,
    // which keeps the textarea as the control.
    if (ctl.kind === 'json' && input instanceof HTMLTextAreaElement) looprail.jsonedit.wrap(input, f.name);
    return input;
  }

  // field draws one editable field: its label, what it is, its control, the
  // error beside it and its own reset. The control is made by make, which
  // returns it, and may add what goes with it.
  function field(s: Form, name: string, label: string, what: string, required: boolean, make: (wrap: HTMLElement) => Control): HTMLElement {
    const wrap = el('div', 'lrq-field lrc-field');
    const lab = el('label', 'lrq-flabel');
    const err = el('p', 'lrq-ferr');
    lab.append(el('code', 'lrq-name', label));
    if (what) lab.append(' ', el('span', 'lrq-type', what));
    if (required) lab.append(' ', el('span', 'lrq-req', 'required'));
    const edited = el('span', 'lrc-edited', 'edited');
    edited.hidden = true;
    const reset = button('Reset', 'lrc-reset', 'reset', name);
    reset.hidden = true;
    reset.setAttribute('aria-label', 'Reset ' + label);
    const top = el('div', 'lrc-flabel');
    top.append(lab, edited, reset);
    wrap.append(top);
    const input = make(wrap);
    if (input.id) lab.htmlFor = input.id;
    err.id = 'lrc-e-' + ++seq;
    const described = input.getAttribute('aria-describedby');
    input.setAttribute('aria-describedby', (described ? described + ' ' : '') + err.id);
    wrap.append(err);
    s.fields[name] = { name, input, err, edited, reset };
    return wrap;
  }

  // section draws the head of the section s in sec, and keeps its parts.
  // Its body, which holds the editors, starts hidden.
  function section(s: Form, key: SectionKey, title: string, sec: HTMLElement): Section {
    const head = el('header', 'lrc-head');
    const count = el('span', 'lrc-count');
    head.append(el('h3', 'lrc-title', title), count);
    const body = el('div', 'lrc-body');
    body.hidden = true;
    const part: Section = { sec, head, body, count, change: null };
    if (s.answers) {
      const change = button('Change', 'lrc-change', 'toggle', key);
      change.setAttribute('aria-expanded', 'false');
      change.setAttribute('aria-label', 'Change the ' + title.toLowerCase());
      head.append(change);
      part.change = change;
    }
    sec.append(head);
    s.secs[key] = part;
    return part;
  }

  function summaryRow(s: Form, sum: HTMLElement, name: string, label: string, tag?: string): void {
    const row = el('div', 'lrc-row');
    const val = el('span', 'lrc-val');
    const dd = el('dd');
    const t = tag === undefined ? null : el('span', 'lrc-tag', tag);
    const mark = el('span', 'lrc-edited', 'edited');
    mark.hidden = true;
    dd.append(val, ' ');
    if (t) dd.append(t, ' ');
    dd.append(mark);
    row.append(el('dt', '', label), dd);
    sum.append(row);
    s.rows[name] = { val, mark, tag: t };
  }

  function resetSection(key: SectionKey): HTMLButtonElement {
    return button('Reset section', 'lrc-resetsec', 'reset-section', key);
  }

  function inputsSection(s: Form, part: Section): void {
    const sum = el('dl', 'lrc-sum');
    for (const f of s.inputs) {
      summaryRow(s, sum, f.name, f.name, '');
      part.body.append(
        field(s, f.name, f.name, f.describe || '', f.required, (wrap) => {
          if (f.description) wrap.append(el('p', 'lrq-desc', f.description));
          return inputEditor(s, f, wrap);
        }),
      );
    }
    if (!s.inputs.length) part.sec.append(el('p', 'lrc-none', 'This looprail takes no inputs.'));
    part.sec.append(sum, part.body);
    part.body.append(resetSection('inputs'));
  }

  function modelsSection(s: Form, cf: Conf, part: Section): void {
    const sum = el('dl', 'lrc-sum');
    for (const a of cf.agents || []) {
      const name = modelsOf(a.name);
      summaryRow(s, sum, name, a.name);
      if (a.models.length < 2) {
        const one = el('div', 'lrq-field lrc-field');
        one.append(el('code', 'lrq-name', a.name), ' ', el('span', 'lrq-type', a.models[0] + ' · one model, read-only'));
        part.body.append(one);
        continue;
      }
      part.body.append(
        field(s, name, a.name, 'configured models, in order: ' + a.models.join(', '), false, (wrap) => {
          const how = el('select', 'lrq-input lrc-how');
          const pin = el('select', 'lrq-input lrc-pin');
          const fo = el('option', '', 'Failover');
          const po = el('option', '', 'Pin model');
          fo.setAttribute('value', 'failover');
          po.setAttribute('value', 'pin');
          how.append(fo, po);
          how.id = 'lrc-m-' + ++seq;
          how.dataset.field = name;
          how.dataset.part = 'how';
          pin.dataset.field = name;
          pin.dataset.part = 'pin';
          pin.setAttribute('aria-label', 'Model to pin ' + a.name + ' to');
          a.models.forEach((m, i) => {
            const o = el('option', '', m);
            o.value = String(i);
            pin.append(o);
          });
          how.disabled = pin.disabled = !s.answers;
          wrap.append(how, pin);
          return how;
        }),
      );
    }
    if (!(cf.agents || []).length) part.sec.append(el('p', 'lrc-none', 'This looprail names no agent with models of its own.'));
    part.sec.append(sum, part.body);
    part.body.append(resetSection('models'));
  }

  function limitsSection(s: Form, cf: Conf, part: Section): void {
    const sum = el('dl', 'lrc-sum');
    function add(l: LooprailConfirmLimit, name: string, label: string, scope: string): void {
      summaryRow(s, sum, name, label, scope + ', ' + limitSource(l));
      part.body.append(
        field(s, name, label, scope + ', ' + limitSource(l), false, (wrap) => {
          const input = el('input', 'lrq-input');
          input.type = 'text';
          input.inputMode = 'numeric';
          input.id = 'lrc-l-' + ++seq;
          input.dataset.field = name;
          input.value = s.values[name] || '';
          input.placeholder = capped(l) ? '' : 'no cap';
          input.disabled = !s.answers;
          wrap.append(input);
          return input;
        }),
      );
    }
    for (const l of cf.limits || []) add(l, limitOf(l.key), l.key, 'this run');
    for (const l of cf.kinds || []) add(l, kindOf(l.key), l.key + ' (all runs)', 'your home');
    if (!(cf.limits || []).length && !(cf.kinds || []).length) part.sec.append(el('p', 'lrc-none', 'No limit applies.'));
    part.sec.append(sum, part.body);
    part.body.append(resetSection('limits'));
  }

  // drawHead fills the modal's head: the title, what it asks, and the close
  // button, which sends nothing.
  function drawHead(c: Asked, s: Form, h: HTMLElement): void {
    const r = c.r;
    const cf = confOf(r);
    const row = el('div', 'lrc-titlerow');
    const tt = el('div', 'lrc-tt');
    const title = el('h2', '', r.kind === 'inputs' ? 'The run needs its inputs' : 'Review the run before it starts');
    title.id = 'lrc-title';
    const sub = el('p', 'lrc-sub');
    sub.id = 'lrc-sub';
    if (cf.file) sub.append(el('code', '', cf.file === '-' ? 'the looprail on stdin' : cf.file), ' · ');
    if (!s.answers) sub.append('Answer it where the run was started: this page only follows the run.');
    else if (r.kind === 'inputs') sub.append('An input is missing or not valid. Give it to start the run, or cancel it.');
    else sub.append('Nothing runs until you start. Start takes what is shown; Change opens a section to edit it.');
    tt.append(title, sub);
    row.append(tt, req.later('lrc', !s.answers));
    h.append(row);
  }

  // drawFoot fills the modal's foot: the message and the buttons, or, when
  // the request is answered elsewhere, where to answer it.
  function drawFoot(s: Form, f: HTMLElement): void {
    const msg = el('p', 'lrq-msg');
    msg.setAttribute('role', 'alert');
    s.msg = msg;
    if (!s.answers) {
      f.append(el('p', 'lrq-where', 'Answer it where the run was started: this page only follows the run.'));
      return;
    }
    const acts = el('div', 'lrq-acts lrc-acts');
    const start = button('Start the run', 'primary lrc-start', 'start');
    start.dataset.answer = '';
    const cancelB = button('Cancel', 'lrc-cancel', 'cancel');
    cancelB.dataset.answer = '';
    s.start = start;
    acts.append(start, cancelB, button('Copy as command line', 'lrc-copy', 'copy'));
    f.append(msg, acts);
  }

  // fill draws the parts of c, whose request is c.r, as c.view.
  export function fill(c: Asked): void {
    const r = c.r;
    const cf = confOf(r);
    const k = keptOf(r.id);
    const view = { head: el('div', 'lrc-vhead'), body: el('div', 'lrc-vbody'), foot: el('div', 'lrc-vfoot') };
    for (const p of [view.head, view.body, view.foot]) p.dataset.lrcId = r.id;
    c.view = view;
    const inputs = inputsOf(r);
    const answers = !r.elsewhere;
    const shown = initial(r, inputs);
    const cmd = el('pre', 'lrc-cmd');
    cmd.hidden = true;
    cmd.setAttribute('aria-label', 'The command line');
    const s: Form = {
      inputs,
      values: M.draft(shown, k, answers),
      initial: shown,
      fields: {},
      rows: {},
      secs: {},
      errors: {},
      general: [],
      answers,
      start: null,
      msg: null,
      cmd,
      rErrs: '',
    };
    c.cf = s;
    drawHead(c, s, view.head);
    for (const sec of M.sections(r)) {
      const node = el('section', 'lrc-sec');
      node.dataset.sec = sec.key;
      const part = section(s, sec.key, sec.title, node);
      if (sec.key === 'inputs') inputsSection(s, part);
      else if (sec.key === 'models') modelsSection(s, cf, part);
      else limitsSection(s, cf, part);
      view.body.append(node);
    }
    view.body.append(cmd);
    drawFoot(s, view.foot);
    for (const name of Object.keys(s.fields)) show(s, name);
    s.rErrs = JSON.stringify(r.errors || null);
    // The errors kept for the request take over from its own only when
    // there are some: an empty list kept leaves the request's to show.
    errors(c, k.errors && k.errors.length ? k.errors : r.errors, false);
  }

  // show puts the text of a field in its control.
  function show(s: Form, name: string): void {
    const f = s.fields[name];
    if (!f) return;
    const text = s.values[name] || '';
    if (name.indexOf('models.') === 0) {
      const how = f.input;
      const pin = how.parentElement?.querySelector<HTMLSelectElement>('[data-part="pin"]');
      how.value = text === '' ? 'failover' : 'pin';
      if (!pin) return;
      if (text !== '') pin.value = text;
      pin.hidden = text === '';
    } else {
      f.input.value = text;
    }
  }

  // refresh makes the summary, the marks and Start say what the fields hold.
  function refresh(c: Asked): void {
    const s = form(c);
    const counts: Record<string, number> = { inputs: 0, models: 0, limits: 0 };
    for (const name of Object.keys(s.rows)) {
      const row = s.rows[name];
      const f = s.fields[name];
      const now = s.values[name] || '';
      const was = s.initial[name] || '';
      const edited = M.edited(name, now, was);
      row.val.textContent = M.words(c.r, s.inputs, s.values, name);
      if (row.tag && sectionOf(name) === 'inputs') row.tag.textContent = M.tag(s.inputs, s.values, name);
      row.mark.hidden = !edited;
      if (f) {
        f.edited.hidden = !edited;
        f.reset.hidden = !edited || !s.answers;
      }
      if (edited) counts[sectionOf(name)]++;
    }
    for (const key of Object.keys(s.secs)) {
      const n = counts[key];
      s.secs[key].count.textContent = n ? n + ' edited' : '';
    }
    if (s.start) {
      const bad = Object.keys(problems(c)).length > 0 || Object.keys(s.errors).length > 0;
      s.start.setAttribute('aria-disabled', bad ? 'true' : 'false');
      s.start.classList.toggle('is-invalid', bad);
    }
    if (!s.cmd.hidden) s.cmd.textContent = command(c);
  }

  // problems is what is wrong with each field now, by field.
  function problems(c: Asked): Record<string, string> {
    const s = form(c);
    return M.problems(c.r, s.inputs, s.values);
  }

  // say shows words in the foot's message. It keeps nothing for the
  // request: errors puts the errors that name no field there, and keeps
  // them, and a note, such as Copy's, only shows.
  function say(c: Asked, words: string): void {
    const msg = c.cf?.msg;
    if (msg) msg.textContent = words;
  }

  function openSection(s: Form, key: string, on: boolean): void {
    const sec = s.secs[key];
    if (!sec || !sec.change) return;
    sec.body.hidden = !on;
    sec.change.setAttribute('aria-expanded', on ? 'true' : 'false');
    sec.change.textContent = on ? 'Done' : 'Change';
    sec.sec.classList.toggle('is-open', on);
  }

  function errorList(s: Form): LooprailFieldError[] {
    return Object.keys(s.errors).map((n) => ({ field: n, msg: s.errors[n] }));
  }

  // told is the words of the errors that name no field, as the foot's
  // message says them.
  function told(s: Form): string {
    return M.told(s.general);
  }

  // keep saves the errors that show now for the request: those beside a
  // field, and those in the foot's message.
  function keep(c: Asked, s: Form): void {
    keepFor(c.r.id, { type: 'errors', errors: errorList(s).concat(s.general) });
  }

  // errors puts each error beside its field, opening the section that has
  // it, and what names no field in the foot's message, and keeps them all
  // for the request. With focus it moves to the first field in error.
  function errors(c: Asked, errs: readonly (LooprailFieldError | null | undefined)[] | null | undefined, focus: boolean): void {
    const s = form(c);
    let first: Control | null = null;
    s.errors = {};
    s.general = [];
    for (const f of Object.values(s.fields)) {
      f.err.textContent = '';
      f.input.removeAttribute('aria-invalid');
    }
    for (const e of errs || []) {
      if (!e) continue;
      const f = s.fields[e.field];
      if (f) {
        f.err.textContent = f.err.textContent ? f.err.textContent + ' ' + e.msg : e.msg;
        f.input.setAttribute('aria-invalid', 'true');
        s.errors[e.field] = s.errors[e.field] ? s.errors[e.field] + ' ' + e.msg : e.msg;
        openSection(s, sectionOf(e.field), true);
      } else s.general.push({ field: e.field, msg: e.msg });
    }
    for (const f of Object.values(s.fields)) if (!first && f.input.getAttribute('aria-invalid')) first = f.input;
    keep(c, s);
    say(c, told(s));
    refresh(c);
    if (focus && first) first.focus();
  }

  // check shows what is wrong with the fields now, and says whether none is.
  function check(c: Asked, focus: boolean): boolean {
    const s = form(c);
    const p = problems(c);
    const list = errorList(s);
    for (const n of Object.keys(p)) if (!s.errors[n]) list.push({ field: n, msg: p[n] });
    errors(c, list, focus);
    return list.length === 0;
  }

  // send posts the answer, what as the toast says it, through
  // looprail.requests.submit, once, with a token its reply must carry.
  // Start and Cancel stay disabled until the request closes. A refusal's
  // errors stay for the request.
  function send(c: Asked, body: Answer, what: string): void {
    if (!live || !c.cf?.answers) return;
    const s = form(c);
    looprail.requests.submit(c, body, what, {
      start: () => {
        s.general = [];
        keep(c, s);
        say(c, '');
      },
      done: () => keepFor(c.r.id, { type: 'taken' }),
      refused: (b, words) => {
        if (Array.isArray(b.errors) && b.errors.length) errors(c, b.errors, c.shows());
        else errors(c, errorList(s).concat([{ field: '', msg: words }]), false);
      },
      first: () => first(c),
    });
  }

  // submit presses Start: it sends the text of every field when none is
  // wrong, and else puts the keys on the first field in error.
  export function submit(c: Asked): void {
    if (!c.cf?.answers || !check(c, true)) return;
    const s = form(c);
    send(c, M.start(c.r, s.inputs, s.values), 'Start the run');
  }

  function cancel(c: Asked): void {
    send(c, M.cancel(c.r), 'Cancel the run');
  }

  function copy(c: Asked, from: HTMLElement): void {
    const s = form(c);
    const text = command(c);
    s.cmd.hidden = false;
    s.cmd.textContent = text;
    void looprail.kit.copy(text).then((ok) => {
      say(c, ok ? 'Copied the command line.' : 'Select the command line to copy it.');
      if (from.isConnected) from.focus();
    });
  }

  // edit takes what a person typed or picked in a control.
  function edit(c: Asked, input: HTMLElement): void {
    const s = form(c);
    const name = input.dataset.field;
    if (!name || !s.fields[name] || !s.answers) return;
    if (name.indexOf('models.') === 0) {
      const wrap = input.closest('.lrc-field');
      const how = wrap?.querySelector<HTMLSelectElement>('[data-part="how"]');
      const pin = wrap?.querySelector<HTMLSelectElement>('[data-part="pin"]');
      if (!how || !pin) return;
      pin.hidden = how.value !== 'pin';
      if (how.value === 'pin' && !pin.value) pin.value = '0';
      s.values[name] = how.value === 'pin' ? pin.value : '';
    } else if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement || input instanceof HTMLSelectElement) {
      // Each field's own control carries data-field: an input, a text area
      // or a select.
      s.values[name] = input.value;
    }
    remember(c, s, name);
    clearError(c, s, name);
    refresh(c);
  }

  // remember keeps the text of an edited field for the request.
  function remember(c: Asked, s: Form, name: string): void {
    keepFor(c.r.id, { type: 'edit', name, text: s.values[name], was: s.initial[name] });
  }

  function clearError(c: Asked, s: Form, name: string): void {
    delete s.errors[name];
    const f = s.fields[name];
    if (f) {
      f.err.textContent = '';
      f.input.removeAttribute('aria-invalid');
    }
    keep(c, s);
  }

  function resetField(c: Asked, name: string): void {
    const s = form(c);
    s.values[name] = s.initial[name] || '';
    show(s, name);
    remember(c, s, name);
    clearError(c, s, name);
    refresh(c);
  }

  // update takes the request again: the parts keep what was typed, and show
  // the errors the request carries when they changed.
  export function update(c: Asked, r: LooprailRequestView): void {
    c.r = r;
    const s = form(c);
    const now = JSON.stringify(r.errors || null);
    if (now === s.rErrs) return;
    s.rErrs = now;
    errors(c, r.errors, false);
  }

  // opened hears that the modal shows c again: a note, such as Copy's, was
  // for the moment it was said, so the foot's message goes back to the
  // errors that name no field.
  export function opened(c: Asked): void {
    if (c.cf) say(c, told(c.cf));
  }

  // first is where focus goes when the modal opens: Start, when it answers.
  export function first(c: Asked): HTMLButtonElement | null {
    const start = c.cf?.start;
    return start && !start.disabled ? start : null;
  }

  // use takes find, which gives the request c by its id.
  export function use(find: (id: string) => Asked | null | undefined): void {
    finder = find;
  }

  function reqOf(t: Element | null): Asked | null {
    const holder = t?.closest<HTMLElement>('[data-lrc-id]');
    return holder && finder ? finder(holder.dataset.lrcId ?? '') || null : null;
  }

  // key hears a key pressed in the modal while it shows c, before the
  // shell: Enter in a line, or Ctrl or Cmd with Enter in a box, presses
  // Start, and answers true. One with an error does not send, and puts the
  // keys on the first field in error.
  export function key(c: Asked | null | undefined, e: KeyboardEvent): boolean {
    if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof Element) || !c || !c.cf || !c.cf.answers) return false;
    const t = e.target;
    const line = t.tagName === 'INPUT';
    const box = t.tagName === 'TEXTAREA' && (e.ctrlKey || e.metaKey);
    if (!line && !box) return false;
    e.preventDefault();
    if (!c.busy) submit(c);
    return true;
  }

  function clicked(e: MouseEvent): void {
    const t = e.target instanceof Element ? e.target : null;
    const b = t?.closest<HTMLButtonElement>('[data-lrc]');
    const c = b ? reqOf(b) : null;
    if (!b || !c || !c.cf || b.disabled) return;
    const s = c.cf;
    e.preventDefault();
    const how = b.dataset.lrc;
    const value = b.dataset.value ?? '';
    if (how === 'dismiss') c.close();
    else if (how === 'toggle') openSection(s, value, b.getAttribute('aria-expanded') !== 'true');
    else if (how === 'reset') resetField(c, value);
    else if (how === 'reset-section') {
      for (const n of Object.keys(s.fields).filter((n) => sectionOf(n) === value)) resetField(c, n);
    } else if (how === 'start') submit(c);
    else if (how === 'cancel') cancel(c);
    else if (how === 'copy') copy(c, b);
  }

  function edited(e: Event): void {
    const t = e.target instanceof HTMLElement ? e.target : null;
    const c = reqOf(t);
    if (t && c?.cf) edit(c, t);
  }

  // start binds the clicks and the edits, when the page is live.
  export function start(): void {
    if (!live) return;
    document.addEventListener('click', clicked);
    document.addEventListener('input', edited);
    document.addEventListener('change', edited);
  }

  start();
}
