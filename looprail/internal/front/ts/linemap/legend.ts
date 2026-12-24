// The key to the map, folded under it: the shape of inputs and of each
// kind the looprail uses, the tracks, the marks and the state marks.
namespace looprail.linemap.legend {
  type FileDef = looprail.linemap.data.FileDef;
  const esc = looprail.escape.esc;
  const kit = looprail.kit;

  const eye =
    '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/></svg>';
  const line = (cls: string): string => '<svg class="ln" viewBox="0 0 30 12" aria-hidden="true"><path class="' + cls + '" d="M1 6H29"/></svg>';
  const dot = (cls: string): string => '<svg class="ln dot" viewBox="0 0 12 12" aria-hidden="true"><circle class="' + cls + '" cx="6" cy="6" r="4.5"/></svg>';
  const group = (name: string, items: string[]): string =>
    '<div class="lg" data-group="' + name + '"><span class="cap">' + name + '</span>' + items.map((x) => '<span class="lgi">' + x + '</span>').join('') + '</div>';

  // G1-G5: draw writes the key of f into el, folded unless it was open.
  export function draw(el: HTMLElement, f: FileDef): void {
    const open = !!el.querySelector('details[open]');
    const kinds = [...new Set(['inputs', ...f.steps.map((s) => s.kind)])];
    looprail.markup.put(
      el,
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
        '</details>',
    );
  }
}
