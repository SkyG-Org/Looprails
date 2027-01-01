// The State page: one card per [state.*] key of the looprail shown, the
// child's once dived in, with its schema in words, its description, the
// steps that write and read it, the outputs taken from it and its own
// lines of the file, folded. A step is a link to the Line map with that
// step in the spotlight; "Steps on the map" goes to the Line map with
// every step that touches the key marked and the rest dimmed. The key the
// address names, #state=<key>, is ringed, and comes into view in the
// middle of the window (app.ts: settle()).
namespace looprail.linemap.statePage {
  type FileDef = looprail.linemap.data.FileDef;
  type StateDef = looprail.linemap.data.StateDef;
  type Here = looprail.linemap.address.Here;
  const esc = looprail.escape.esc;
  const marks = looprail.linemap.marks;
  const card = looprail.linemap.card;
  const app = () => looprail.linemap.app;

  const note = marks.note;
  const link = marks.stepLink;
  const links = marks.stepLinks;

  // SP1: head is the page's heading and the sentence that names the
  // looprail shown, or says it keeps no state.
  function head(f: FileDef): string {
    const name = '<b>' + esc(f.name) + '</b>';
    return (
      '<div class="lmap-phead" data-head="state"><h2>State</h2><p>' +
      (f.state?.length ? 'The <code>[state.*]</code> keys ' + name + ' keeps across its steps, and the steps that touch each.' : name + ' keeps no state.') +
      '</p></div>'
    );
  }

  // SP5-SP7: rows are who writes the key, who reads it, in a template or
  // as the whole state file, and the outputs taken from it, each a link of
  // h.
  function rows(h: Here, f: FileDef, at: string[], k: StateDef): string {
    const writers = [...k.set_by.map((n) => [n, 'set']), ...k.appended_by.map((n) => [n, 'append'])];
    const written = writers.length ? writers.map(([n, how]) => links(h, f, at, [n]) + note(how)).join(', ') : note('no step');
    const parts: string[] = [];
    if (k.read_by.length) parts.push(links(h, f, at, k.read_by) + note('in a template'));
    if (k.file_read_by.length) parts.push(links(h, f, at, k.file_read_by) + note('read the whole state file'));
    const read = parts.length ? parts.join('; ') : note('no step');
    const out = k.outputs.map((o) => link(h, at, 'outputs', 'outputs.' + o)).join(', ');
    return (
      '<dl class="rw"><div data-row="written"><dt>written by</dt><dd>' +
      written +
      '</dd></div><div data-row="read"><dt>read by</dt><dd>' +
      read +
      '</dd></div>' +
      (out ? '<div data-row="output"><dt>output</dt><dd>' + out + '</dd></div>' : '') +
      '</dl>'
    );
  }

  // SP2-SP8: key is the card of the state key k: state.<key> and its
  // schema in words, "Steps on the map", its description, who writes and
  // reads it, its outputs, and its lines of the file, folded; its links
  // are those of h.
  export function key(h: Here, f: FileDef, at: string[], k: StateDef, on: boolean): string {
    return (
      '<li class="skey' +
      (on ? ' on' : '') +
      '" data-state="' +
      esc(k.name) +
      '"><div class="inhead"><code class="inname">state.' +
      esc(k.name) +
      '</code>' +
      card.typeOf(k.schema) +
      (k.default !== undefined ? ' <span class="type">default ' + card.valueOf(f, k.default) + '</span>' : '') +
      '<button type="button" class="lmap-btn chip" data-touch="' +
      esc(k.name) +
      '" title="Go to the Line map, with the steps that set, append or read state.' +
      esc(k.name) +
      ' marked">Steps on the map</button></div>' +
      (k.description ? '<p class="idesc">' + esc(k.description) + '</p>' : '') +
      rows(h, f, at, k) +
      '<details class="sch"><summary>' +
      looprail.linemap.source.label(f) +
      '</summary>' +
      looprail.linemap.source.block(f, [k.source_span], 'The key') +
      '</details></li>'
    );
  }

  // SP1, SP9: page is the State page of f, the looprail of h at the end
  // of its place's dive, the key its place is at ringed.
  export function page(h: Here, f: FileDef): string {
    const { at, state: on } = h.place;
    const list = (f.state || []).map((k) => key(h, f, at, k, k.name === on)).join('');
    return '<div class="lmap-pg lmap-state">' + head(f) + (list ? '<ul class="list keys">' + list + '</ul>' : '') + '</div>';
  }

  // draw writes the State page of the looprail shown into host, the key
  // the address names ringed.
  export function draw(host: HTMLElement): void {
    listen();
    const f = app().shown();
    looprail.markup.put(host, f ? page(app().here(), f) : '');
  }

  let listening = false;

  // listen answers the page's links and buttons: a step goes to the Line
  // map with it in the spotlight, and "Steps on the map" with the key's
  // steps marked.
  function listen(): void {
    if (listening) return;
    listening = true;
    document.addEventListener('click', (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || !(e.target instanceof Element)) return;
      const t = e.target;
      if (!t.closest('#lmap-page-state')) return;
      const el = t.closest<HTMLElement>('button[data-touch]');
      if (el) app().setTouch(el.dataset.touch!);
      else marks.followStep(e, t);
    });
  }
}
