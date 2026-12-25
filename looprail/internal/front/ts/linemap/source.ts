// The lines of the file as it is written: the TOML view of the full card,
// or the JSON view of a looprail written as JSON. Go cuts nothing for it:
// each table names its lines of the file's masked source, a span, and the
// page shows those lines, coloured, with their numbers in a gutter that
// stays in place while a long line scrolls inside its block.
namespace looprail.linemap.source {
  type FileDef = looprail.linemap.data.FileDef;
  type Span = looprail.linemap.data.Span;
  const syntax = looprail.linemap.syntax;

  // label is what the view of the file's lines is called: TOML, or JSON for
  // a looprail written as JSON.
  export const label = (f: FileDef): string => (f.format === 'json' ? 'JSON' : 'TOML');

  // lines are the lines of f's source that span names.
  export function lines(f: FileDef, span: Span): string[] {
    return f.source.split('\n').slice(span.start - 1, span.end);
  }

  // V1-V3, V5: block is the lines each span of spans names, in file order,
  // one figure each: the caption "<path> · lines a to b", the gutter of
  // their numbers and the coloured lines, which take the keyboard's focus
  // so a long line can scroll. what says what has no lines, when no span
  // is given.
  export function block(f: FileDef, spans: (Span | undefined)[], what: string): string {
    const got = spans.filter((s): s is Span => !!s && s.start > 0 && s.end >= s.start).sort((a, b) => a.start - b.start);
    if (!got.length) return '<p class="empty">' + looprail.escape.esc(what) + ' has no table of its own in the file.</p>';
    return got
      .map((span) => {
        const text = lines(f, span);
        const numbers = text.map((_, i) => span.start + i).join('\n');
        return (
          '<figure class="srcf"><figcaption>' +
          syntax.path(f.path) +
          ' · lines ' +
          span.start +
          ' to ' +
          span.end +
          '</figcaption><div class="src"><pre class="gut" aria-hidden="true">' +
          numbers +
          '</pre><pre class="code" tabindex="0" aria-label="' +
          label(f) +
          ', lines ' +
          span.start +
          ' to ' +
          span.end +
          '">' +
          syntax.source(text.join('\n'), f.format) +
          '</pre></div></figure>'
        );
      })
      .join('');
  }
}
