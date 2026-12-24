// The tokenizers the page colours what a file writes with, one per kind of
// text: a template's text, a string, a path, a shell command, a TOML
// value, Markdown and a few words. Each returns HTML: the text escaped,
// inside one element of class hl. For now each one only escapes, and
// colours nothing; the colours come later, behind these same functions,
// so no caller changes.
namespace looprail.linemap.syntax {
  const plain = (s: string): string => '<span class="hl">' + looprail.escape.esc(s) + '</span>';

  export const text = plain;
  export const str = plain;
  export const path = plain;
  export const shell = plain;
  export const toml = plain;
  export const markdown = plain;
  export const words = plain;
}
