// live-opfeed.js lends the scripts that show the run's operator at work on
// the live page what they share, as looprail.op, from the turns
// looprail.live.work() and turns() hold, with the words of
// looprail.opModel (live-op-model.ts):
//
//   doing(t)          What the turn t does now, as looprail.opModel says,
//                     for the failure bar's tip in live-requests.js.
//   trail(lines, key, done)
//                     Its lines drawn as an agent step's feed is, done
//                     when the turn ended.
//   status(t, how)    A one-line status of the turn t: a spinner, operator,
//                     what it does, how long it has gone, and stop when
//                     how.stop is set, with a popover of its last 5 lines.
//                     paint(e, t) updates one.
//   stopping(b, id)   Posts the stop of turn id from the button b, or,
//                     for a turn the page asked for itself, calls what
//                     onStop gave for it.
//   onStop(id, fn)    Makes stopping turn id call fn instead of posting,
//                     for a turn whose id the server never gave the page;
//                     fn null forgets it.
//   how(n, into)      Reads the transcript of turn n into into, once.
//   howFold(n)        A closed fold, How the operator got there, that
//                     reads the transcript of turn n when it opens.
//   mark()            The mark on what the operator wrote.
//
// A stop button carries data-op-stop with the turn's id, and binds by
// delegation on document.
namespace looprail.op {
  const live = looprail.live;
  const M = looprail.opModel;

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, words?: string | null): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (words !== undefined && words !== null) e.textContent = words;
    return e;
  }

  export function mark(): HTMLElement {
    return el('span', 'op-mark', 'operator');
  }

  export const doing = M.doing;

  export function trail(lines: LooprailOpLine[] | null | undefined, key: string, done: boolean): HTMLElement {
    return looprail.detail.feed(M.feed(lines), key, done);
  }

  export function status(t: LooprailOpTurn, how?: { stop?: boolean }): HTMLElement {
    const e = el('div', 'lop-status');
    e.tabIndex = 0;
    e.setAttribute('role', 'status');
    const spin = el('span', 'lop-spin');
    spin.setAttribute('aria-hidden', 'true');
    const words = el('span', 'lop-doing');
    words.append(el('span', 'lop-now'));
    const clock = el('span', 'lop-clock');
    e.append(spin, mark(), el('span', 'lop-dot', '·'), words, clock);
    if (how && how.stop) {
      const b = el('button', 'btn lop-stop', '✕ stop');
      b.type = 'button';
      b.title = "Stop the operator's turn: it stops without an answer";
      e.append(b);
    }
    e.append(el('div', 'lop-pop'));
    paint(e, t);
    return e;
  }

  // paint updates the status e, which status made, to the turn t.
  export function paint(e: HTMLElement, t: LooprailOpTurn): void {
    e.dataset.turn = t.id;
    e.classList.toggle('is-queued', !t.started);
    const now = e.querySelector<HTMLElement>('.lop-now');
    const words = t.started ? M.doing(t) : 'queued';
    if (now && now.textContent !== words) {
      const next = el('span', 'lop-now', words);
      now.replaceWith(next);
    }
    const clock = e.querySelector<HTMLElement>('.lop-clock');
    if (clock) {
      clock.dataset.since = M.since(t);
      clock.textContent = looprail.format.elapsed(M.since(t));
    }
    const b = e.querySelector<HTMLElement>('.lop-stop');
    if (b) b.dataset.opStop = t.id;
    const pop = e.querySelector<HTMLElement>('.lop-pop');
    if (!pop) return;
    const last = M.popLines(t);
    const sig = M.popSig(t);
    if (pop.dataset.sig === sig) return;
    pop.dataset.sig = sig;
    pop.replaceChildren(last.length ? trail(last, 'pop|' + t.id, !!t.ended) : el('p', 'lv-more', M.popEmpty(t)));
  }

  const local = new Map<string, () => void>();
  export function onStop(id: string, fn: (() => void) | null): void {
    if (fn) local.set(id, fn);
    else local.delete(id);
  }

  export function stopping(b: HTMLButtonElement, id: string): void {
    if (b.disabled) return;
    b.disabled = true;
    const fn = local.get(id);
    if (fn) {
      local.delete(id);
      fn();
      return;
    }
    void live.stop(id).then((res) => {
      if (res.status === 200) return;
      b.disabled = false;
      b.title = (res.body && res.body.error) || 'The operator did not stop (' + res.status + ').';
    });
  }

  // A transcript read, or why it could not be.
  interface Read {
    text?: string;
    error?: string;
  }

  const read = new Map<number, Read>();
  export function how(n: number, into: HTMLElement): void {
    const had = read.get(n);
    if (had) {
      fillHow(into, had);
      return;
    }
    into.replaceChildren(el('p', 'lv-more', 'Reading the transcript.'));
    void live.transcript(n).then((res) => {
      const b = res.body || {};
      const got: Read = res.status === 200 ? { text: b.transcript || '' } : { error: b.error || 'The transcript could not be read (' + res.status + ').' };
      if (res.status === 200) read.set(n, got);
      if (into.isConnected) fillHow(into, got);
    });
  }

  function fillHow(into: HTMLElement, got: Read): void {
    if (got.error) {
      into.replaceChildren(el('p', 'lv-more', got.error));
      return;
    }
    into.replaceChildren(looprail.markdown.container(got.text || 'The transcript is empty.'));
  }

  export function howFold(n: number): HTMLDetailsElement {
    const d = el('details', 'lop-how');
    const body = el('div', 'lop-howbody');
    d.append(el('summary', '', 'How the operator got there'), body);
    d.addEventListener('toggle', () => {
      if (d.open) how(n, body);
    });
    return d;
  }

  function start(): void {
    if (!live) return;

    document.addEventListener('click', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      const b = t && t.closest<HTMLButtonElement>('[data-op-stop]');
      if (b) {
        e.preventDefault();
        stopping(b, b.dataset.opStop ?? '');
        return;
      }
      const s = t && t.closest<HTMLElement>('.lop-status');
      if (s && t && !t.closest('a, button')) s.classList.toggle('is-open');
    });

    setInterval(() => {
      document.querySelectorAll<HTMLElement>('.lop-clock[data-since]').forEach((c) => {
        c.textContent = looprail.format.elapsed(c.dataset.since);
      });
    }, 1000);
  }

  start();
}
