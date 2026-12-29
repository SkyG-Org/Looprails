// Where the reader is, once dived into a looprail a looprail step runs:
// the bar over every page with Back and the trail of the looprails dived
// through, and the head of the child's Line map, which says which step
// runs it and how often. Each level is one step's name, then the base name
// of the file it runs; the page starts from the root, or the folder's
// file shown, and Back goes up one level.
namespace looprail.linemap.trail {
  type Definition = looprail.linemap.data.Definition;
  type Place = looprail.linemap.address.Place;
  const esc = looprail.escape.esc;
  const data = looprail.linemap.data;
  const address = looprail.linemap.address;
  const syntax = looprail.linemap.syntax;
  const words = looprail.linemap.words;

  // back is the chevron of Back.
  const back = '<svg class="ic chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8 10 12.5"/></svg>';

  // to is the address of p's page at the looprail at the end of at, with
  // nothing picked, as a dive leaves it.
  function to(d: Definition, p: Place, at: string[]): string {
    return address.write({ ...p, at, sel: null, touch: null, state: null, card: false, view: 'card', block: null }, d);
  }

  // file is the base name of the file the last step of at runs, or the
  // root's name for none.
  function file(d: Definition, p: Place, at: string[]): string {
    if (!at.length) return d.files[p.file]?.name || '';
    const s = data.step(data.at(d, p.file, at.slice(0, -1)), at[at.length - 1]);
    return words.base(s?.runs?.path || '');
  }

  // T2: trail is the root's name, then "step · file" for each level of
  // p.at, each a link to its level, but the last, which is bold and marked
  // aria-current="location".
  export function trail(d: Definition, p: Place): string {
    let h = '<a class="crumb root" href="' + esc(to(d, p, [])) + '" data-at="">' + esc(file(d, p, [])) + '</a>';
    p.at.forEach((name, i) => {
      const at = p.at.slice(0, i + 1);
      const inner = '<span class="tr-s">' + esc(name) + '</span><span class="tr-f">' + esc(file(d, p, at)) + '</span>';
      h +=
        '<span class="crumb"><span class="sep" aria-hidden="true">›</span>' +
        (i === p.at.length - 1 ? '<b aria-current="location">' + inner + '</b>' : '<a href="' + esc(to(d, p, at)) + '" data-at="' + esc(at.join('/')) + '">' + inner + '</a>') +
        '</span>';
    });
    return '<nav class="trail" aria-label="The looprails you dived through">' + h + '</nav>';
  }

  // T1: bar is the bar over every page: Back, to the level above, and the
  // trail, while the page is dived in; else ''.
  export function bar(d: Definition, p: Place): string {
    const up = p.at.slice(0, -1);
    return p.at.length
      ? '<button class="lmap-btn lmap-back" type="button" data-at="' + esc(up.join('/')) + '" aria-label="Back to ' + esc(file(d, p, up)) + '">' + back + 'Back</button>' + trail(d, p)
      : '';
  }

  // drawBar writes the bar into el, which hides while the page is not
  // dived in.
  export function drawBar(el: HTMLElement, d: Definition, p: Place): void {
    if (!p.at.length) {
      el.hidden = true;
      if (!el.firstChild) return;
    } else {
      el.hidden = false;
    }
    looprail.markup.put(el, bar(d, p));
  }

  // T3: childHead is the head of the Line map of the looprail at the end of
  // at: "<step> runs <name> once", or "once for each item of <for_each>
  // (at most N), all at once", then the child's path, its step count and
  // its input count. It is '' at the root.
  export function childHead(d: Definition, from: string, at: string[]): string {
    if (!at.length) return '';
    const s = data.step(data.at(d, from, at.slice(0, -1)), at[at.length - 1]);
    const c = data.at(d, from, at);
    if (!s || !c) return '';
    const each = s.for_each;
    const often = each
      ? 'once for each item of <code class="hl">' + syntax.text(each.text) + '</code>' + (each.max_items !== undefined ? ' (at most ' + each.max_items + ')' : '') + ', all at once'
      : 'once';
    const inputs = (c.inputs || []).filter((i) => i.group === 'static').length;
    return (
      '<div class="lmap-child"><p class="lmap-child-t">' +
      looprail.kit.mini('looprail', 22) +
      '<span><b>' +
      esc(s.name) +
      '</b> runs <b>' +
      esc(c.name) +
      '</b> ' +
      often +
      '</span></p><p class="lmap-child-p"><code class="hl">' +
      syntax.path(c.path) +
      '</code> · ' +
      words.many(c.steps.length, 'step', 'steps') +
      ' · ' +
      words.many(inputs, 'input', 'inputs') +
      '</p></div>'
    );
  }
}
