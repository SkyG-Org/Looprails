// live-failure.js draws the failure modal of the live page: the one
// place a person reads a failed step and answers it. A failure is a
// question that carries its failure. The modal holds a
// header with the step, its kind and how long it ran, and a tab per open
// failure when there are several; on a desktop two columns, What went
// wrong (the whole error, then tabs for the output with numbered lines and
// the failing ones marked, the session error, the agent's last reply and
// the explanation, and the log's path) and the operator, which
// live-opstatus.js fills; on a phone the operator above the evidence; and
// one decision bar, always in view, whose first button is the choice the
// operator recommends. Feedback and Ask open a text box above the bar, and
// only that box's text is sent. R, S, F, B and A press Retry, Skip, Run
// fix, Feedback and Ask when no text box has focus, and Esc closes the box
// or the modal. A failure answered elsewhere, as status --web shows one,
// shows with no decision bar. Every answer posts through looprail.live.answer;
// while it is in flight the modal is busy, its choices disabled and focus
// on its close button, so Esc still closes it; once sent the shell's toast
// says what was sent, and looprail.requests moves on to the next open
// request of any kind, else closes the modal, at once when the failure
// closes before the reply comes. A failure opens by itself
// through the shell's queue, under the key failure:<id>, which
// live-requests.js fills; open takes it out of the queue, and closing the
// modal without an answer (Esc, the scrim, the close button) tells
// looprail.requests that the person closed the failure it shows. The modal
// is a wide, red one of the shell looprail.modal, made at ready time
// with the data-el failure: the shell
// gives the overlay, the scrim, the dialog, the inert page, the focus trap,
// Esc, the scrim's click and the toast, and this script draws inside its
// head, body and foot. It is looprail.failure:
//
//   isFailure(r)      Whether the request r is a failure.
//   label(c, r)       The words of the choice c of failure r, as its button
//                     says them, without an ellipsis.
//   open(id, from)    Opens the modal on the failure id, giving focus back
//                     to from once it closes; false when id is no failure.
//   openId()          The failure the modal shows, null while it is shut.
//   sending(id)       Whether an answer to id was sent and its request has
//                     not closed.
//   onChange(fn)      Registers fn(), called when what sending says changes.
//
// What it decides with no page under it, the choices, their words and
// keys, the tabs of What went wrong, the output's marked lines, the next
// failure and what each answer posts, and the desk, the box's text, the
// box open, the fix as edited and the answers on their way, which it takes
// from one typed action to the next, is live-failure-model.js's, which
// loads before it. It builds its elements with looprail.dom, through
// looprail.answer.el.
namespace looprail.failure {
  // Parts is the modal and what this script draws in it: the evidence and
  // the operator's column in its body.
  interface Parts {
    modal: LooprailModalPart;
    sheet: HTMLElement;
    head: HTMLElement;
    main: HTMLElement;
    ev: HTMLElement;
    opcol: HTMLElement;
    foot: HTMLElement;
  }

  const M = looprail.failureModel;
  const { responseOf, recommended, errorOf, words } = M;

  const live = looprail.live;
  let parts: Parts | null = null;
  // shown is the failure the modal shows. desk is what
  // live-failure-model.js keeps between events, by failure: the box's text,
  // the box open, the fix as edited, and each failure whose answer was sent
  // while its request is open.
  let shown: string | null = null;
  const changed: (() => void)[] = [];
  let desk = M.desk();
  const tabs: Record<string, string> = {};
  const had: Record<string, boolean> = {};
  let sig = { head: '', ev: '', foot: '' };

  const req = looprail.answer;
  const el = req.el;
  const nameOf = req.nameOf;
  const button = req.buttons('lrf');

  export function isFailure(r: LooprailRequestView): boolean {
    return M.isFailure(r);
  }
  function failures(): LooprailRequestView[] {
    return live.requests().filter(isFailure);
  }
  function byId(id: string | null): LooprailRequestView | null {
    return failures().filter((r) => r.id === id)[0] || null;
  }
  function stateOf(r: LooprailRequestView): string {
    return looprail.opStatus.state(r);
  }
  export function label(c: string, r: LooprailRequestView): string {
    return M.label(c, r);
  }
  function str(v: unknown): string {
    return typeof v === 'string' ? v : '';
  }

  // The header.

  // drawHead fills the head h, the shell's, again.
  function drawHead(h: HTMLElement, r: LooprailRequestView, fs: LooprailRequestView[]): void {
    h.replaceChildren();
    if (fs.length > 1) {
      const tl = el('div', 'lrq-tabs');
      tl.setAttribute('role', 'tablist');
      tl.setAttribute('aria-label', 'Failed steps');
      for (const f of fs) {
        const b = button('', 'lrq-tab' + (f.id === r.id ? ' is-on' : ''), 'tab', f.id);
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(f.id === r.id));
        const dot = el('span', 'lrq-dot is-' + (M.sending(desk, f.id) ? 'sent' : stateOf(f)));
        dot.setAttribute('aria-hidden', 'true');
        b.append(dot, el('code', '', nameOf(f)));
        tl.append(b);
      }
      h.append(tl);
    }
    const row = el('div', 'lrq-titlerow');
    const tt = el('div', 'lrq-tt');
    const title = el('h2', '');
    title.id = 'lrq-title';
    title.append(el('code', '', nameOf(r)), ' failed');
    const v = live.step(r.step ?? '');
    const sub: string[] = [];
    if (v && v.kind) sub.push(v.kind + ' step');
    if (v && v.started && v.finished) sub.push('ran ' + looprail.format.elapsed(v.started, v.finished));
    sub.push(r.elsewhere ? 'answered where the run was started' : 'the run waits for your answer');
    tt.append(title, el('p', 'lrq-sub', sub.join(' · ')));
    const shut = req.closer(
      'lrq-x',
      'lrf',
      r.elsewhere ? 'Close' : 'Answer later',
      r.elsewhere ? 'Close' : 'Close without answering: the run keeps waiting, and the failure stays in the bar',
    );
    row.append(el('span', 'lrq-badge', 'Failed'), tt, shut);
    h.append(row);
  }

  // What went wrong.

  function drawEvidence(r: LooprailRequestView): HTMLElement {
    const f: LooprailFailure = r.failure || {};
    const s = el('section', 'lrq-ev');
    s.setAttribute('aria-label', 'What went wrong');
    const err = el('pre', 'lrq-err', errorOf(r) || 'The step left no error.');
    err.id = 'lrq-error';
    s.append(el('h3', 'lrq-h', 'What went wrong'), err);
    const all = M.evidence(r);
    const p = M.tab(all, tabs[r.id]);
    const cur = p ? p.k : '';
    if (p) {
      const tl = el('div', 'lrq-etabs');
      tl.setAttribute('role', 'tablist');
      tl.setAttribute('aria-label', 'What the failure carries');
      for (const x of all) {
        const b = button(x.t, 'lrq-etab' + (x.k === cur ? ' is-on' : ''), 'etab', x.k);
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(x.k === cur));
        b.setAttribute('aria-controls', 'lrq-panel');
        b.tabIndex = x.k === cur ? 0 : -1;
        if (x.n) b.append(el('span', 'lrq-etabn', x.n === 1 ? '1 line' : x.n + ' lines'));
        tl.append(b);
      }
      let box: HTMLElement;
      if (p.k === 'output') {
        box = el('div', 'lrq-term');
        for (const line of M.lines(p.body)) {
          const l = el('div', 'lrq-ln' + (line.hot ? ' is-hot' : ''));
          l.append(el('span', 'lrq-lnn', String(line.n)), el('span', 'lrq-lnt', line.text || ' '));
          box.append(l);
        }
      } else if (p.k === 'session') box = el('pre', 'lrq-term lrq-termerr', p.body);
      else box = looprail.markdown.container(p.body, { cls: 'lrq-prose' });
      box.id = 'lrq-panel';
      box.setAttribute('role', 'tabpanel');
      box.setAttribute('aria-label', p.t);
      box.tabIndex = 0;
      s.append(tl, box);
    }
    if (str(f.log)) {
      const lg = el('div', 'lrq-log');
      lg.append(el('span', 'lrq-logk', 'Full log'), el('code', 'lrq-logp', str(f.log)), button('Copy path', 'lrq-mini', 'copy', str(f.log)));
      s.append(lg);
    }
    return s;
  }

  // The decision bar.

  // drawFoot fills the foot f, the shell's, again.
  function drawFoot(f: HTMLElement, r: LooprailRequestView): void {
    f.replaceChildren();
    if (r.elsewhere) {
      f.append(el('p', 'lrq-where', 'Answer it where the run was started: this page only follows the run.'));
      return;
    }
    const busy = M.sending(desk, r.id);
    const mode = desk.composer[r.id] || '';
    const best = recommended(r);
    if (mode) {
      const box = el('div', 'lrq-compose');
      const lab = el(
        'label',
        'lrq-label',
        mode === 'feedback' ? 'Feedback to the agent that did the work: it runs ' + nameOf(r) + ' again with it.' : 'Ask the agent that did the work: its reply shows here.',
      );
      const ta = el('textarea', 'lrq-box lrq-text');
      ta.id = lab.htmlFor = 'lrq-text';
      ta.rows = 3;
      ta.value = desk.drafts[r.id] || '';
      const row = el('div', 'lrq-composerow');
      const send = button(mode === 'feedback' ? 'Send feedback' : 'Ask', 'btn primary', 'send', mode);
      send.disabled = busy;
      row.append(el('span', 'lrq-kbdhint', 'Ctrl+Enter sends · Esc closes the box'), button('Cancel', 'btn', 'compose', ''), send);
      box.append(lab, ta, row);
      f.append(box);
    }
    const cs = M.ordered(r);
    const acts = el('div', 'lrq-acts');
    const lead = el('div', 'lrq-actsmain');
    const side = el('div', 'lrq-actsside');
    let primary = false;
    for (const x of cs) {
      const danger = x.c === 'stop';
      const first = !danger && !primary;
      const b = button('', 'btn lrq-btn' + (first ? ' primary' : '') + (danger ? ' lrq-danger' : '') + (x.how === 'action' && x.c === best ? ' is-rec' : ''));
      if (first) primary = true;
      b.disabled = busy;
      if (x.how === 'say') {
        b.dataset.lrf = 'say';
        b.dataset.value = x.c;
      } else if (x.c === 'feedback' || x.c === 'ask') {
        b.dataset.lrf = 'compose';
        b.dataset.value = x.c;
        b.setAttribute('aria-expanded', String(mode === x.c));
      } else {
        b.dataset.lrf = 'act';
        b.dataset.value = x.c;
      }
      if (x.how === 'action' && x.c === best) {
        b.append(el('span', 'lrq-star', '★'));
        b.title = 'The operator recommends this answer';
      }
      b.append(el('span', '', words(x.c, r)));
      const k = M.keyOf(x);
      if (k) {
        const kbd = el('kbd', 'lrq-kbd', k.toUpperCase());
        kbd.setAttribute('aria-hidden', 'true');
        b.append(kbd);
        b.setAttribute('aria-keyshortcuts', k);
      }
      (danger ? side : lead).append(b);
    }
    acts.append(lead, side);
    if (best && cs.some((x) => x.how === 'action' && x.c === best)) {
      const note = el('p', 'lrq-recnote');
      note.append(el('span', 'lrq-star', '★'), " the operator's recommendation");
      f.append(note);
    }
    const msg = el('p', 'lrq-msg', busy ? 'Sending your answer.' : '');
    msg.setAttribute('role', 'alert');
    f.append(acts, msg);
  }

  // paint draws the open failure: each part again only when what it shows
  // changed, the operator's column in place.
  function paint(): void {
    const ps = parts;
    if (!shown || !ps) return;
    const fs = failures();
    const answered = M.sending(desk, shown);
    run({ type: 'left', open: fs.map((f) => f.id) });
    let r = byId(shown);
    // A failure that closes while its answer is in flight was answered: the
    // closed event can come before the reply, so the modal moves on now to
    // the next open request of any kind, in arrival order.
    if (!r && answered) {
      looprail.requests.moveOn(shown);
      return;
    }
    if (!r) {
      const next = M.next(fs, new Set(Object.keys(desk.sent).filter((id) => M.sending(desk, id))));
      if (!next) {
        close(true);
        return;
      }
      shown = next.id;
      r = next;
      reset();
    }
    const v: LooprailStepView = live.step(r.step ?? '') || {};
    const hs = [r.id, r.elsewhere, v.kind, v.started, v.finished, fs.map((f) => f.id + ':' + (M.sending(desk, f.id) ? 'sent' : stateOf(f))).join(',')].join('|');
    if (sig.head !== hs) {
      const at = document.activeElement;
      const tabbed = at && at.closest('.lrq-tab');
      const onX = at && at.closest('.lrq-x');
      sig.head = hs;
      drawHead(ps.head, r, fs);
      // Focus stays on the tab or the close button it was on.
      const back = tabbed ? ps.head.querySelector<HTMLElement>('.lrq-tab.is-on') : onX ? ps.head.querySelector<HTMLElement>('.lrq-x') : null;
      if (back) back.focus({ preventScroll: true });
    }
    const f: LooprailFailure = r.failure || {};
    const es = [r.id, errorOf(r), str(f.output), str(f.session_error), str(f.reply), str(f.summary), str(f.log), tabs[r.id] || ''].join('\u0000');
    const drew = sig.ev !== es;
    if (drew) {
      sig.ev = es;
      const e = drawEvidence(r);
      ps.ev.replaceWith(e);
      ps.ev = e;
    }
    const edit = !r.elsewhere && (r.choices || []).indexOf('fix') >= 0;
    const drawn = looprail.opStatus.column(ps.opcol, r, { label: label, fix: desk.fixes[r.id] || null, edit: edit, had: !!had[r.id] });
    had[r.id] = had[r.id] || drawn;
    ps.main.classList.toggle('is-solo', !drawn);
    const o = responseOf(r);
    const ft = [r.id, r.elsewhere, JSON.stringify(r.choices || null), recommended(r), o && o.fix ? o.fix.number : '', M.sending(desk, r.id), desk.composer[r.id] || ''].join('|');
    if (sig.foot !== ft) {
      const typing = !!document.activeElement && document.activeElement.id === 'lrq-text';
      sig.foot = ft;
      drawFoot(ps.foot, r);
      const ta = ps.foot.querySelector<HTMLTextAreaElement>('textarea.lrq-text');
      if (ta && (typing || ps.sheet.dataset.compose === '1')) {
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
      ps.sheet.dataset.compose = '';
    }
    ps.sheet.dataset.lrqId = r.id;
    ps.modal.busy(M.sending(desk, r.id));
    // The output opens at its end, once the parts around it are drawn.
    const term = drew ? ps.ev.querySelector('.lrq-term') : null;
    if (term) term.scrollTop = term.scrollHeight;
  }

  function reset(): void {
    sig = { head: '', ev: '', foot: '' };
  }
  function tell(): void {
    changed.forEach((fn) => fn());
  }

  function first(): HTMLElement | null {
    if (!parts) return null;
    return parts.sheet.querySelector<HTMLElement>('.lrq-acts .btn.primary:not([disabled])') || parts.sheet.querySelector<HTMLElement>('.lrq-x');
  }
  function focusFirst(): void {
    const f = first();
    if (f) f.focus({ preventScroll: true });
  }

  // open shows the failure id, in the modal already open or by opening it;
  // false when id is no failure or another modal of the shell is open.
  export function open(id: string, from?: Element | null): boolean {
    if (!parts || !byId(id)) return false;
    const was = shown;
    shown = id;
    reset();
    if (parts.modal.isOpen()) {
      looprail.modal.queue.remove('failure:' + id);
      paint();
      if (!parts.sheet.contains(document.activeElement)) focusFirst();
      return true;
    }
    if (parts.modal.open(from)) {
      looprail.modal.queue.remove('failure:' + id);
      return true;
    }
    shown = was;
    return false;
  }

  // openId is the failure the modal shows, null while it is shut.
  export function openId(): string | null {
    return shown;
  }

  // sending says whether an answer to id was sent and its request has not
  // closed.
  export function sending(id: string): boolean {
    return M.sending(desk, id);
  }

  // onChange registers fn, called when what sending says changes.
  export function onChange(fn: () => void): void {
    changed.push(fn);
  }

  // close shuts the modal, and the shell gives focus back to what opened
  // it, else to the failure bar; quiet gives it back only when focus was in
  // the modal.
  function close(quiet?: boolean, why?: string): void {
    if (parts) parts.modal.close(quiet, why);
  }

  function say(words: string): void {
    const m = parts && parts.foot.querySelector('.lrq-msg');
    if (m) m.textContent = words;
  }

  // run takes the desk to its next state for a, and carries out its
  // effects: it tells who listens which answers are on their way, draws
  // the failure shown again, says the error, toasts what the run took and
  // moves on, puts the focus back, then posts, whose reply is the next
  // action. What it says and where the focus goes are for the failure
  // shown only.
  function run(a: looprail.failureModel.Action): void {
    const { state, effects: e } = M.step(desk, a);
    desk = state;
    const id = a.type === 'reply' ? a.id : e.post ? e.post.id : shown;
    if (e.changed) {
      tell();
      if (a.type !== 'left' && id !== null && shown === id && parts) {
        parts.modal.busy(M.sending(desk, id));
        paint();
      }
    }
    if (e.toast) looprail.modal.toast(e.toast);
    if (e.moveOn && id !== null && shown === id) looprail.requests.moveOn(id);
    if (e.say !== null && shown === id) say(e.say);
    if (e.focus && shown === id && parts) {
      const ta = parts.sheet.querySelector<HTMLTextAreaElement>('textarea.lrq-text');
      if (e.focus === 'text' && ta) ta.focus();
      else if (e.focus === 'first') req.refocus(parts.sheet, first());
    }
    const p = e.post;
    if (p) void live.answer(p.id, p.body).then((res) => run({ type: 'reply', id: p.id, token: p.token, status: res.status, error: res.body && res.body.error }));
  }

  function act(c: string): void {
    const r = byId(shown);
    if (!r || !parts) return;
    const ta = parts.sheet.querySelector<HTMLTextAreaElement>('textarea.lrq-fix');
    run({ type: 'choose', r, c, fix: c === 'fix' && ta ? { orig: ta.dataset.orig ?? '', value: ta.value } : null });
  }

  function compose(mode: string): void {
    const r = byId(shown);
    if (!r || !parts) return;
    run({ type: 'compose', id: r.id, mode });
    const open = desk.composer[r.id] || '';
    parts.sheet.dataset.compose = open ? '1' : '';
    paint();
    if (!open) {
      const b = parts.foot.querySelector<HTMLElement>('[data-lrf="compose"][data-value="' + mode + '"]') || parts.foot.querySelector<HTMLElement>('.lrq-acts .btn.primary');
      if (b) b.focus();
    }
  }

  function send(mode: string): void {
    const r = byId(shown);
    const ta = parts && parts.sheet.querySelector<HTMLTextAreaElement>('textarea.lrq-text');
    if (!r || !ta) return;
    run({ type: 'send', r, mode, text: ta.value });
  }

  function copy(b: HTMLElement): void {
    const done = (): void => {
      b.textContent = 'Copied';
      setTimeout(() => {
        b.textContent = 'Copy path';
      }, 1400);
    };
    const pick = (): void => {
      const p = parts && parts.sheet.querySelector('.lrq-logp');
      const range = document.createRange();
      const s = getSelection();
      if (!p || !s) return;
      range.selectNodeContents(p);
      s.removeAllRanges();
      s.addRange(range);
    };
    void looprail.kit.copy(b.dataset.value || '').then((ok) => {
      if (ok) done();
      else pick();
    });
  }

  // keyInModal hears each key pressed in the modal before the shell, which
  // then closes it on Esc and keeps Tab inside: Esc in the text box closes
  // only the box, Ctrl+Enter sends it, and a letter presses its choice.
  function keyInModal(e: KeyboardEvent): boolean {
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (!t || !parts) return false;
    const typing = t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement || t instanceof HTMLSelectElement;
    if (e.key === 'Escape' && t.id === 'lrq-text') {
      e.preventDefault();
      compose('');
      return true;
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && t.id === 'lrq-text') {
      e.preventDefault();
      send(desk.composer[shown ?? ''] || '');
      return true;
    }
    if (typing || e.ctrlKey || e.metaKey || e.altKey || !e.key || e.key.length !== 1) return false;
    const hit = parts.foot.querySelector<HTMLElement>('.lrq-acts [aria-keyshortcuts="' + e.key.toLowerCase() + '"]:not([disabled])');
    if (hit) {
      e.preventDefault();
      hit.click();
      return true;
    }
    return false;
  }

  function clicked(e: MouseEvent): void {
    const t = e.target instanceof Element ? e.target : null;
    const ps = parts;
    if (!t || !shown || !ps || !ps.modal.ov.contains(t)) return;
    const b = t.closest<HTMLButtonElement>('[data-lrf]');
    if (t.closest('[data-lrq-watch]')) {
      close(true);
      return;
    }
    const undo = t.closest<HTMLElement>('[data-lrq-undo]');
    if (undo) {
      const ta = ps.sheet.querySelector<HTMLTextAreaElement>('textarea.lrq-fix');
      run({ type: 'undo', id: shown });
      if (ta) {
        ta.value = ta.dataset.orig ?? '';
        ta.focus();
      }
      undo.hidden = true;
      return;
    }
    if (!b || b.disabled) return;
    e.preventDefault();
    const v = b.dataset.value || '';
    switch (b.dataset.lrf) {
      case 'dismiss':
        close(false, 'dismiss');
        return;
      case 'tab': {
        open(v);
        const on = ps.head.querySelector<HTMLElement>('.lrq-tab.is-on');
        if (on) on.focus();
        return;
      }
      case 'etab': {
        tabs[shown] = v;
        paint();
        const nt = ps.ev.querySelector<HTMLElement>('[data-lrf="etab"][data-value="' + v + '"]');
        if (nt) nt.focus();
        return;
      }
      case 'act':
        act(v);
        return;
      case 'say': {
        const r = byId(shown);
        if (r) run({ type: 'say', r, c: v });
        return;
      }
      case 'compose':
        compose(v);
        return;
      case 'send':
        send(v);
        return;
      case 'copy':
        copy(b);
        return;
    }
  }

  function typed(e: Event): void {
    const t = e.target;
    if (!shown || !parts || !(t instanceof HTMLTextAreaElement) || !parts.sheet.contains(t)) return;
    if (t.id === 'lrq-text') run({ type: 'typed', id: shown, text: t.value });
    if (t.id === 'lrq-fix') {
      run({ type: 'fixed', id: shown, fix: { orig: t.dataset.orig ?? '', value: t.value } });
      const undo = parts.sheet.querySelector<HTMLElement>('[data-lrq-undo]');
      if (undo) undo.hidden = t.value === t.dataset.orig;
    }
  }

  // The arrow keys move between the evidence tabs.
  function arrowed(e: KeyboardEvent): void {
    const t = e.target instanceof Element ? e.target.closest('.lrq-etab') : null;
    if (!t || !t.parentElement || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const all = Array.from(t.parentElement.children);
    const i = all.indexOf(t) + (e.key === 'ArrowRight' ? 1 : -1);
    const to = all[(i + all.length) % all.length];
    if (to instanceof HTMLElement) {
      e.preventDefault();
      to.click();
    }
  }

  // ready makes the modal. This script loads before live-modal.js, so it
  // makes its modal at ready time, never as it loads.
  function ready(): void {
    if (!document.getElementById('requests')) return;
    const modal = looprail.modal.make({
      el: 'failure',
      size: 'wide',
      tint: 'fail',
      label: 'lrq-title',
      describe: 'lrq-error',
      cls: { ov: 'lrq-ov', scrim: 'lrq-scrim', sheet: 'lrq-sheet', head: 'lrq-mhead', body: 'lrq-main', foot: 'lrq-foot' },
      close: '.lrq-x',
      answers: '.lrq-acts .btn, .lrq-compose [data-lrf="send"]',
      first: first,
      fallback: () => document.querySelector('#requests .lrq-row'),
      onKey: keyInModal,
      onOpen: paint,
      // A person who closes it without an answer closed the failure it
      // shows: it opens again only from its row.
      onClose: (why) => {
        if (why !== 'call' && shown) looprail.requests.closed(shown);
        shown = null;
      },
    });
    if (!modal) return;
    const ev = el('section', 'lrq-ev');
    const opcol = el('section', 'lrq-opcol');
    opcol.setAttribute('aria-label', 'The operator');
    opcol.dataset.el = 'operator-status';
    modal.body.append(ev, opcol);
    parts = { modal, sheet: modal.sheet, head: modal.head, main: modal.body, ev, opcol, foot: modal.foot };
    live.onPaint(paint);
    live.onOperator(paint);
  }

  document.addEventListener('click', clicked);
  document.addEventListener('input', typed);
  document.addEventListener('keydown', arrowed, true);
  looprail.kit.ready(ready);
}
