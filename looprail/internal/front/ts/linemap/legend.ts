// The key to the map, folded under it: the shape of inputs and of each
// kind the looprail uses, the tracks, the marks and the state marks.
namespace looprail.linemap.legend {
  type FileDef = looprail.linemap.data.FileDef;
  const esc = looprail.escape.esc;
  const kit = looprail.kit;

  const eye = looprail.linemap.marks.eye;
  const line = (cls: string): string => '<svg class="ln" viewBox="0 0 30 12" aria-hidden="true"><path class="' + cls + '" d="M1 6H29"/></svg>';
  const dot = (cls: string): string => '<svg class="ln dot" viewBox="0 0 12 12" aria-hidden="true"><circle class="' + cls + '" cx="6" cy="6" r="4.5"/></svg>';
  const group = (name: string, items: string[]): string =>
    '<div class="lg" data-group="' + name + '"><span class="cap">' + name + '</span>' + items.map((x) => '<span class="lgi">' + x + '</span>').join('') + '</div>';

  // G1-G5: html is the key of f, folded unless open.
  export function html(f: FileDef, open: boolean): string {
    const kinds = [...new Set(['inputs', ...f.steps.map((s) => s.kind)])];
    return (
      '<details' +
      (open ? ' open' : '') +
      '><summary>Key to the map</summary>' +
      group(
        'Kinds',
        kinds.map((k) => '<span class="k-' + esc(k) + '">' + kit.mini(k, 20) + '</span>' + esc(k)),
      ) +
      group('Tracks', [
        line('e main') + 'needs',
        line('e thin') + 'one slot of a for_each',
        line('e skip') + 'the way past, when <code>when</code> is false',
        line('e fail') + 'on_fail, the way back',
      ]) +
      group('Marks', [
        dot('jn') + 'fork: start together',
        dot('jn join') + 'join: needs all',
        '<svg class="ln dot" viewBox="0 0 12 12" aria-hidden="true"><path class="gate" d="M6 1V11"/></svg>gate: passes on what it accepts',
        '<span class="lgc"><span class="si"></span></span>dashed ring: has a <code>when</code>',
        '<span class="no">1</span>the step\'s place in the file',
      ]) +
      group('State', [
        '<span class="sm w"><i>=</i></span>sets',
        '<span class="sm w"><i>+</i></span>appends',
        '<span class="sm r">' + eye + '</span>a template reads',
        '<span class="sm im">' + eye + '</span>reads the whole state file',
        '<span class="sm o"><i>→</i></span>becomes an output',
      ]) +
      '</details>'
    );
  }

  // drawn is the key draw last wrote into each element.
  const drawn = new WeakMap<HTMLElement, string>();

  // draw writes the key of f into el, folded unless it was open. Each
  // render of the page draws it, so it leaves alone a key el holds
  // already, which a pick or a layer does not change.
  export function draw(el: HTMLElement, f: FileDef): void {
    const key = html(f, !!el.querySelector('details[open]'));
    if (drawn.get(el) === key && el.firstElementChild) return;
    drawn.set(el, key);
    looprail.markup.put(el, key);
  }
}
