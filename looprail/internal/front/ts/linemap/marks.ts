// The pieces both maps draw: a stop and its words, a track with its
// corners rounded, the fork and join dots, the gate bar, the thin tracks of
// a fan, the way back of an on_fail and the chip under a looprail step,
// and the marks of the layers: the skip track, the way back's label and
// the state marks and chips. Each returns markup as a string; every name
// it writes goes through looprail.escape.esc, and the rest is numbers, the
// markup looprail.kit draws for a kind, and its own words.
namespace looprail.linemap.marks {
  type FileDef = looprail.linemap.data.FileDef;
  type StepDef = looprail.linemap.data.StepDef;
  type Definition = looprail.linemap.data.Definition;
  type Here = looprail.linemap.address.Here;
  const esc = looprail.escape.esc;
  const kit = looprail.kit;
  const data = looprail.linemap.data;

  // end is the outputs terminus's bullseye, the page's own picture.
  const end = (px: number): string =>
    '<svg class="end" width="' + px + '" height="' + px + '" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="10"/><circle cx="16" cy="16" r="4.5"/></svg>';

  // eye is the mark of a template that reads a state key.
  export const eye =
    '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/></svg>';

  // f1 is n to one decimal, as a path writes it.
  export const f1 = (n: number): string => String(Math.round(n * 10) / 10);

  // key is how the address names the stop id of the looprail at the end of
  // at: the steps dived through, then its name, joined by /.
  export const key = (at: string[], id: string): string => [...at, id].join('/');

  // note is a few words beside a value, muted.
  export const note = (html: string): string => ' <span class="note">' + html + '</span>';

  // stepLink is the stop id of the looprail at the end of at, as a link
  // that puts it in the spotlight on the Line map of h; text is what it
  // reads, and role, when given, its data-role.
  export function stepLink(h: Here, at: string[], id: string, text = id, role = ''): string {
    const k = key(at, id);
    return (
      '<a class="sl" href="' +
      esc(looprail.linemap.address.link(h, k)) +
      '" data-key="' +
      esc(k) +
      '"' +
      (role ? ' data-role="' + esc(role) + '"' : '') +
      '><code>' +
      esc(text) +
      '</code></a>'
    );
  }

  // stepLinks are the names that f has as stops as links, and the rest as
  // code, joined by commas.
  export const stepLinks = (h: Here, f: FileDef, at: string[], names: string[], role = ''): string =>
    names.map((n) => (data.isStop(f, n) ? stepLink(h, at, n, n, role) : '<code>' + esc(n) + '</code>')).join(', ');

  // followStep follows a plain click on a step link inside t: the Line map
  // with that step in the spotlight. It says whether it did.
  export function followStep(e: MouseEvent, t: Element): boolean {
    const el = t.closest<HTMLElement>('a.sl[data-key]');
    if (!el || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
    e.preventDefault();
    looprail.linemap.app.select(el.dataset.key!);
    return true;
  }

  // kindOf is the kind a stop draws as: its step's kind, or the terminus.
  export function kindOf(f: FileDef, id: string): string {
    if (data.termini.includes(id)) return id;
    return data.step(f, id)?.kind || '';
  }

  const fills = new Map<string, boolean>();

  // painted says the theme gives the kind a fill, --f-<kind>.
  function painted(kind: string): boolean {
    let known = fills.get(kind);
    if (known === undefined) {
      known = !/^[\w-]+$/.test(kind) || getComputedStyle(document.documentElement).getPropertyValue('--f-' + kind).trim() !== '';
      fills.set(kind, known);
    }
    return known;
  }

  // fallback is the style that fills a kind the theme has no colour for
  // with --edge, so a kind the page does not know still draws.
  function fallback(kind: string): string {
    return painted(kind) ? '' : '--f-' + kind + ': var(--edge)';
  }

  // tint is the style attribute that fills the stop id with --edge when
  // the theme has no colour for its kind, or ''.
  export function tint(f: FileDef, id: string): string {
    const paint = data.step(f, id) ? fallback(kindOf(f, id)) : '';
    return paint ? ' style="' + esc(paint) + '"' : '';
  }

  // picture is what sits in a stop's disc, px wide.
  export function picture(f: FileDef, id: string, px: number): string {
    return id === 'outputs' ? end(px) : kit.mini(kindOf(f, id), px);
  }

  // pill is the kind's line icon and word, tinted with its colour, as the
  // narrow map writes it.
  export function pill(kind: string): string {
    if (kind === 'outputs') return '<span class="pill k-outputs">[outputs.*]</span>';
    return '<span class="pill k-' + esc(kind) + '">' + kit.icon(kind) + '<span>' + esc(kind) + '</span></span>';
  }

  // Shown says which layers the line shows.
  export interface Shown {
    cond: boolean;
    state: boolean;
    life: boolean;
    facts: boolean;
  }

  // shownOf is which of the layers ids names the line shows.
  export const shownOf = (ids: string[]): Shown => ({ cond: ids.includes('cond'), state: ids.includes('state'), life: ids.includes('life'), facts: ids.includes('facts') });

  // C3, X2, X3, C5, S8: label is the words of a stop: its name, then on the
  // wide map the kind word under it, on the narrow map the kind's pill
  // beside it. With Facts on, the narrow map adds the description,
  // clamped to two lines, and both maps the short facts of words.ts. With
  // Conditions on, a step alone in its stage adds its when in words, and
  // on the narrow map a step with an on_fail its way back in words. With
  // State on, the narrow map adds the step's state chips.
  export function label(f: FileDef, id: string, narrow: boolean, shown: Shown): string {
    const words = looprail.linemap.words;
    const k = kindOf(f, id);
    const s = data.step(f, id);
    const name = '<b class="nm">' + esc(id) + '</b>';
    const facts = shown.facts ? words.facts(f, id) : [];
    const tags = facts.length ? '<span class="tg">' + facts.map(esc).join(' · ') + '</span>' : '';
    const alone = !!s && !looprail.linemap.layout.groups(f).some((g) => !g.fan && g.steps.includes(id));
    const when = shown.cond && s?.when !== undefined && alone ? '<span class="wn" title="when = ' + esc(s.when) + '">when ' + esc(words.whenWords(s.when)) + '</span>' : '';
    if (!narrow) return name + '<span class="kd">' + (id === 'outputs' ? '[outputs.*]' : esc(k)) + '</span>' + when + tags;
    const desc = shown.facts && words.describe(f, id) ? '<span class="vd">' + esc(words.describe(f, id)) + '</span>' : '';
    const back = shown.cond && s?.on_fail ? wayBackLabel(s, null) : '';
    const chips = shown.state && s ? stateChips(s, 'span') : '';
    return '<span class="vh">' + name + pill(k) + '</span>' + desc + tags + when + back + (chips ? '<span class="chips">' + chips + '</span>' : '');
  }

  // classes are a stop's classes: its kind, a terminus, a when (the dashed
  // ring), a for_each (the stacked ring, unless it fans) and a looprail.
  function classes(f: FileDef, id: string): string {
    const s = data.step(f, id);
    let c = 'k-' + esc(kindOf(f, id));
    if (!s) return c + ' term';
    if (s.when !== undefined) c += ' cond';
    if (s.for_each) c += ' each';
    if (nests(s)) c += ' nst';
    return c;
  }

  export interface StopLook {
    narrow: boolean;
    // fan is the number of tracks the stop fans into, or 0.
    fan: number;
    // disc is the style of the disc: its size or its place in the gutter.
    disc: string;
    picked: boolean;
    shown: Shown;
  }

  // L1, L2, L3, L9, L11, X1: stop is one stop as one button, words
  // included: the 42 px disc with the kind's picture, a capsule when it
  // fans, with Facts on the step's place in the file on a badge at its top
  // left, and its words. Pressing it picks it.
  export function stop(f: FileDef, at: string[], id: string, o: StopLook): string {
    const s = data.step(f, id);
    const badge = o.shown.facts && s ? '<span class="no" title="step ' + s.number + ' of the file">' + s.number + '</span>' : '';
    const disc = '<span class="si"' + (o.disc ? ' style="' + o.disc + '"' : '') + '>' + picture(f, id, 28) + badge + '</span>';
    const words = o.narrow ? '<span class="vt">' + label(f, id, true, o.shown) + '</span>' : '<span class="sl-t">' + label(f, id, false, o.shown) + '</span>';
    return (
      '<button class="st stop' +
      (o.narrow ? ' vrow ' : ' ') +
      classes(f, id) +
      (o.fan ? ' fan' : '') +
      '" type="button" data-key="' +
      esc(key(at, id)) +
      '" data-step="' +
      esc(id) +
      '" aria-pressed="' +
      o.picked +
      '"' +
      tint(f, id) +
      '>' +
      (o.narrow ? '<span class="vr">' + disc + '</span>' : disc) +
      words +
      '</button>'
    );
  }

  // nests says s runs a looprail, so its stop carries the nested chip.
  export const nests = (s: StepDef | undefined): boolean => !!s && (!!s.runs || s.kind === 'looprail');

  // chev is the chevron of "Dive in".
  const chev = '<svg class="ic chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';

  // L13: nestChip is the chip under the stop of s, a looprail step of the
  // looprail of d at the end of at: the looprail icon, the base name of the
  // file it runs, its step count, "for each item" for a for_each, and
  // "Dive in", which dives into it. A file the document does not hold,
  // which spec never lets through, draws the same words with "file not
  // found", as no button.
  export function nestChip(d: Definition, at: string[], s: StepDef): string {
    const words = looprail.linemap.words;
    const path = s.runs?.path || '';
    const c = s.runs ? d.files[s.runs.file] : undefined;
    const size = c ? words.many(c.steps.length, 'step', 'steps') : 'file not found';
    const what = '<span class="nf"><code>' + esc(words.base(path)) + '</code><span>' + size + (s.for_each ? ' · for each item' : '') + '</span></span>';
    if (!c) return '<span class="nest static" title="' + esc(path) + '">' + kit.icon('looprail') + what + '</span>';
    return (
      '<button class="nest" type="button" data-nest="' +
      esc(key(at, s.name)) +
      '" title="Dive in: ' +
      esc(c.name) +
      ', ' +
      esc(path) +
      '" aria-label="Dive in: ' +
      esc(c.name) +
      ', ' +
      esc(words.base(path)) +
      ', ' +
      size +
      '">' +
      kit.icon('looprail') +
      what +
      '<span class="nv">Dive in' +
      chev +
      '</span></button>'
    );
  }

  // P7, S8: stateChips are the state keys s touches, one chip each: =
  // it sets the key, + it appends to it, the eye a template of it reads
  // it; then a dashed eye when its command reads the whole state file. As
  // buttons, each chip of a key opens the State page at it; the dashed eye
  // names no key, so it stays a span.
  export function stateChips(s: StepDef, tag: 'span' | 'button'): string {
    const open = (k: string, title: string): string =>
      '<' + tag + (tag === 'button' ? ' type="button"' : '') + ' class="sc" data-state="' + esc(k) + '" title="' + esc(title) + '">';
    let h = '';
    for (const u of s.state_update) {
      const set = u.how === 'set';
      h += open(u.name, 'state_update ' + (set ? 'sets' : 'appends to') + ' state.' + u.name) + '<i>' + (set ? '=' : '+') + '</i>' + esc(u.name) + '</' + tag + '>';
    }
    const read = [...new Set(s.reads.filter((r) => r.scope === 'state').map((r) => r.name))];
    for (const k of read) h += open(k, 'A template of this step reads state.' + k) + eye + esc(k) + '</' + tag + '>';
    if (s.reads_state_file) h += '<span class="sc imp" title="Its command reads the whole state file, $LOOPRAIL_STATE">' + eye + '$LOOPRAIL_STATE</span>';
    return h;
  }

  // roundedPath is a line through pts with its corners rounded by r, as a
  // transit map draws a bend.
  export function roundedPath(pts: [number, number][], r: number): string {
    const p = pts.filter((q, i) => !i || q[0] !== pts[i - 1][0] || q[1] !== pts[i - 1][1]);
    let d = 'M' + f1(p[0][0]) + ' ' + f1(p[0][1]);
    for (let i = 1; i < p.length - 1; i++) {
      const [px, py] = p[i - 1];
      const [cx, cy] = p[i];
      const [nx, ny] = p[i + 1];
      const a = Math.hypot(cx - px, cy - py);
      const b = Math.hypot(nx - cx, ny - cy);
      const q = Math.min(r, a / 2, b / 2);
      d += 'L' + f1(cx - ((cx - px) / a) * q) + ' ' + f1(cy - ((cy - py) / a) * q);
      d += 'Q' + f1(cx) + ' ' + f1(cy) + ' ' + f1(cx + ((nx - cx) / b) * q) + ' ' + f1(cy + ((ny - cy) / b) * q);
    }
    const e = p[p.length - 1];
    return d + (p.length > 1 ? 'L' + f1(e[0]) + ' ' + f1(e[1]) : '');
  }

  // L4, L5: track is one piece of the track between the stops a and b.
  export function track(a: string, b: string, d: string): string {
    return '<path class="e main" data-a="' + esc(a) + '" data-b="' + esc(b) + '" d="' + d + '"/>';
  }

  // L6: forkDot is the hollow dot where two or more tracks leave id.
  export function forkDot(id: string, x: number, y: number): string {
    return '<circle class="jn fork" data-step="' + esc(id) + '" cx="' + f1(x) + '" cy="' + f1(y) + '" r="4.5"/>';
  }

  // L7: joinDot is the filled dot where two or more tracks arrive at id.
  export function joinDot(id: string, x: number, y: number): string {
    return '<circle class="jn join" data-step="' + esc(id) + '" cx="' + f1(x) + '" cy="' + f1(y) + '" r="4.5"/>';
  }

  // L8: gateBar is the 4 px bar, 22 px long, across the line past a
  // gate's disc, from (x1, y1) to (x2, y2).
  export function gateBar(id: string, x1: number, y1: number, x2: number, y2: number): string {
    return '<path class="gate" data-step="' + esc(id) + '" d="M' + f1(x1) + ' ' + f1(y1) + 'L' + f1(x2) + ' ' + f1(y2) + '"/>';
  }

  // L10: fan is the thin tracks of a for_each, one per slot, each through
  // its points.
  export function fan(id: string, slots: [number, number][][]): string {
    let h = '';
    for (const pts of slots) h += '<path class="e thin" data-a="' + esc(id) + '" data-b="' + esc(id) + '" d="' + roundedPath(pts, 7) + '"/>';
    return h;
  }

  // fanDots are the dots where the thin tracks of id part and meet, over
  // the tracks.
  export function fanDots(id: string, part: [number, number], meet: [number, number]): string {
    return (
      '<circle class="jn" data-fan="' + esc(id) + '" cx="' + f1(part[0]) + '" cy="' + f1(part[1]) + '" r="4.5"/>' +
      '<circle class="jn join" data-fan="' + esc(id) + '" cx="' + f1(meet[0]) + '" cy="' + f1(meet[1]) + '" r="4.5"/>'
    );
  }

  // L12: wayBack is the dashed arrow from s to the step its on_fail names,
  // through pts; ahead when it names a step downstream.
  export function wayBack(s: StepDef, pts: [number, number][], r: number): string {
    const to = s.on_fail!.step;
    return (
      '<path class="e fail' +
      (s.on_fail!.ahead ? ' ahead' : '') +
      '" data-a="' +
      esc(s.name) +
      '" data-b="' +
      esc(to) +
      '" marker-end="url(#lmap-arrow-fail)" d="' +
      roundedPath(pts, r) +
      '"/>'
    );
  }

  // C5: wayBackLabel is the words of s's on_fail with Conditions on:
  // "on_fail · max_loops N" on its arrow, centred on the point at, on the
  // wide map; "on_fail: back to <step> · max_loops N", or "on to" when it
  // sends a rejection ahead, under its name for at null, on the narrow
  // map. "max_loops" is left out when the step does not set it.
  export function wayBackLabel(s: StepDef, at: [number, number] | null): string {
    const o = s.on_fail!;
    const loops = o.max_loops === undefined ? '' : ' · max_loops ' + o.max_loops;
    const ends = ' data-a="' + esc(s.name) + '" data-b="' + esc(o.step) + '"';
    if (!at) return '<span class="lpn"' + ends + '>on_fail: ' + (o.ahead ? 'on to ' : 'back to ') + '<code>' + esc(o.step) + '</code>' + loops + '</span>';
    return '<span class="lpl"' + ends + ' style="left:' + f1(at[0]) + 'px;top:' + f1(at[1]) + 'px">on_fail' + loops + '</span>';
  }

  // C4: skipTrack is the thin dashed track past the stage g, through pts,
  // the way the line goes when the when its steps share is false; with a
  // label point, "or skip" at it, as the wide map writes it.
  export function skipTrack(g: number, pts: [number, number][], label: [number, number] | null): string {
    return (
      '<path class="e skip" data-g="' +
      g +
      '" d="' +
      roundedPath(pts, 12) +
      '"/>' +
      (label ? '<text class="sk" data-g="' + g + '" x="' + f1(label[0]) + '" y="' + f1(label[1]) + '">or skip</text>' : '')
    );
  }

  // Mark is one mark of a state key's row of the ledger: how the stop
  // touches it, where, and what it says.
  export interface Mark {
    how: 'set' | 'append' | 'read' | 'file' | 'output';
    x: number;
    title: string;
  }

  // glyphs are the marks of the five relations of a step and a state key:
  // = sets, + appends, the eye a template reads, the dashed eye the
  // command reads the whole state file, → an output is taken from it.
  const glyphs: Record<Mark['how'], [string, string]> = {
    set: ['w', '<i>=</i>'],
    append: ['w', '<i>+</i>'],
    read: ['r', eye],
    file: ['im', eye],
    output: ['o', '<i>→</i>'],
  };

  // S2-S6: stateMark is one mark of a state key's row of the ledger, at
  // m.x.
  export function stateMark(m: Mark): string {
    const [cls, glyph] = glyphs[m.how];
    return '<span class="sm ' + cls + '" data-how="' + m.how + '" style="left:' + f1(m.x) + 'px" title="' + esc(m.title) + '">' + glyph + '</span>';
  }
}
