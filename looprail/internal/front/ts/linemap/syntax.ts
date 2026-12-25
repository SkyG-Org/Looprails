// The tokenizers the page colours what a file writes with, one per kind of
// text: a template's text, a string, a path, a shell command, a TOML or a
// JSON text, Markdown, a schema in words, and the inside of a placeholder.
// Each public one returns HTML: the text escaped, inside one element of
// class hl, each token a span.t-<class> the style colours by its --syn-*
// variable. Every character of the text is in the HTML, once and in order,
// so the text of the element is the text given. A masked value, the
// placeholder of hide(), is one span.t-hid wherever it stands, and no
// tokenizer looks into it.
namespace looprail.linemap.syntax {
  const esc = looprail.escape.esc;

  // mask is what a masked value reads as, and seal the character it stands
  // for while a text is tokenized, one no regular expression below names
  // but as itself, so the placeholder is never cut. sealed says the text
  // being tokenized holds it for the mask, and not as itself.
  let mask = '';
  const seal = '\uE000';
  let sealed = false;

  // hide sets what a masked value reads as: the document's hidden.
  export function hide(text: string): void {
    mask = text;
  }

  // hidden is the masked value as one span, which says why it is not
  // shown: text, else what hide() set.
  export function hidden(text: string = mask): string {
    return '<span class="t-hid" title="looprail render does not write this value into the page">' + esc(text) + '</span>';
  }

  // put is t escaped, with the mask in place of each seal.
  const put = (t: string): string => (sealed ? esc(t).split(seal).join(hidden()) : esc(t));

  // sp is t as a span of the class t-<c>, or '' for no text.
  const sp = (c: string, t: string): string => (t ? '<span class="t-' + c + '">' + put(t) + '</span>' : '');

  // run tokenizes s with f inside one element of class hl, the mask
  // sealed first, unless s holds the seal itself.
  function run(s: string, f: (t: string) => string): string {
    const was = sealed;
    sealed = !!mask && s.includes(mask) && !s.includes(seal);
    try {
      return '<span class="hl">' + f(sealed ? s.split(mask).join(seal) : s) + '</span>';
    } finally {
      sealed = was;
    }
  }

  // inside is the inside of a {{ … }}: its scope word, the step a steps
  // path names, each property, strings, numbers, constants and operators.
  function inside(s: string): string {
    let out = '';
    let afterSteps = false;
    const re =
      /(\uE000)|(\s+)|("(?:[^"\\]|\\.)*"|'[^']*')|(\b\d+(?:\.\d+)?\b)|\b(true|false|null)\b|\b(steps|inputs|state|each|outputs|config|env)\b|(\.)([\w-]+)|(==|!=|&&|\|\||<=|>=|[!<>+*/%|-])|([\w-]+)|([\s\S])/g;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      if (m[1]) out += put(m[1]);
      else if (m[2]) out += m[2];
      else if (m[3]) out += sp('str', m[3]);
      else if (m[4]) out += sp('num', m[4]);
      else if (m[5]) out += sp('lit', m[5]);
      else if (m[6]) {
        out += sp('scope', m[6]);
        afterSteps = m[6] === 'steps';
        continue;
      } else if (m[7]) out += sp('pun', m[7]) + sp(afterSteps ? 'ref' : 'prop', m[8]);
      else if (m[9]) out += sp('op', m[9]);
      else if (m[10]) out += sp('prop', m[10]);
      else out += sp('pun', m[11]);
      if (!m[2]) afterSteps = false;
    }
    return out;
  }

  // placeholder is one {{ … }}: its braces and what it reads.
  const placeholder = (t: string): string => '<span class="t-ph">' + sp('brace', '{{') + inside(t.slice(2, -2)) + sp('brace', '}}') + '</span>';

  // withPlaceholders is s with each {{ … }} drawn as a placeholder, and
  // each stretch between them through f.
  function withPlaceholders(s: string, f: (t: string) => string): string {
    let out = '';
    let last = 0;
    for (const m of s.matchAll(/\{\{[\s\S]*?\}\}/g)) {
      out += f(s.slice(last, m.index)) + placeholder(m[0]);
      last = m.index! + m[0].length;
    }
    return out + f(s.slice(last));
  }

  const plainText = (s: string): string => withPlaceholders(s, put);
  const quoted = (s: string): string => '<span class="t-str">' + withPlaceholders(s, put) + '</span>';

  // filePath is a path, its folders apart from its file name.
  function filePath(p: string): string {
    if (p.includes('{{')) return plainText(p);
    const i = p.lastIndexOf('/');
    return '<span class="t-path">' + (i >= 0 ? sp('dir', p.slice(0, i + 1)) : '') + sp('file', p.slice(i + 1)) + '</span>';
  }

  // command is a shell command: the first word of each part is the
  // command, then its flags, numbers, strings, $variables, paths and
  // operators; a bare argument stays plain. A redirect, such as 2>&1,
  // &>, >&2 or <&-, is one operator and starts no command.
  function command(s: string): string {
    let out = '';
    let head = true;
    let joined = false;
    const re =
      /(\uE000)|(\s+)|(\{\{[\s\S]*?\}\})|("(?:[^"\\]|\\.)*"|'[^']*')|(\$\{[^}]*\}|\$[A-Za-z_]\w*|\$[@*#?$!0-9])|(\d*(?:&>>?|[<>]&(?:\d+-?|-)?|>>|[<>])|&&|\|\||[|;&])|(--?[A-Za-z][\w-]*)|(\b\d+\b)|([^\s"'|;<>&$\uE000]+)|([\s\S])/g;
    const variables = (t: string): string => t.replace(/\$\{[^}]*\}|\$[A-Za-z_]\w*|\$[@*#?$!0-9]|[^$]+|\$/g, (x) => (x[0] === '$' && x.length > 1 ? sp('var', x) : put(x)));
    for (let m = re.exec(s); m; m = re.exec(s)) {
      if (m[2]) {
        out += m[2];
        // A new line starts a new command, unless a \ joins it to the last.
        if (m[2].includes('\n') && !joined) head = true;
        continue;
      }
      joined = false;
      if (m[1]) out += put(m[1]);
      else if (m[3]) out += placeholder(m[3]);
      else if (m[4]) out += m[4][0] === '"' ? '<span class="t-str">' + withPlaceholders(m[4], variables) + '</span>' : quoted(m[4]);
      else if (m[5]) out += sp('var', m[5]);
      else if (m[6]) {
        out += sp('op', m[6]);
        head = /^(&&|\|\||[|;&])$/.test(m[6]);
        continue;
      } else if (m[7] && !head) out += sp('flag', m[7]);
      else if (m[8] && !head) out += sp('num', m[8]);
      else {
        const w = m[7] || m[8] || m[9] || m[10];
        joined = w.endsWith('\\');
        out += head ? sp('cmd', w) : w.includes('/') ? filePath(w) : put(w);
      }
      head = false;
    }
    return out;
  }

  // ahead says a key comes next in s from i: the text after it starts
  // with = (TOML) or : (JSON).
  const ahead = (s: string, i: number, mark: string): boolean => new RegExp('^[ \\t]*' + mark).test(s.slice(i));

  // dotted is a dotted TOML key, each part a key.
  const dotted = (t: string): string =>
    t
      .split('.')
      .map((p) => sp('key', p))
      .join(sp('pun', '.'));

  // tomlText is TOML as the file has it: table headers, keys, strings with
  // their placeholders, numbers, constants, comments and punctuation.
  function tomlText(s: string): string {
    let out = '';
    let depth = 0;
    let lineStart = true;
    const re =
      /(\uE000)|(#[^\n]*)|("""[\s\S]*?"""+|'''[\s\S]*?'''+|"(?:[^"\\\n]|\\.)*"|'[^'\n]*')|(\n)|([ \t]+)|(\[\[?)|(\]\]?)|([{}])|(=)|(,)|\b(true|false)\b|([+-]?\b\d[\d_]*(?:\.\d+)?\b)|([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)|([\s\S])/g;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      if (m[1]) out += put(m[1]);
      else if (m[2]) out += sp('com', m[2]);
      else if (m[3]) out += ahead(s, re.lastIndex, '[=.]') ? sp('key', m[3]) : quoted(m[3]);
      else if (m[4]) {
        out += '\n';
        lineStart = true;
        continue;
      } else if (m[5]) {
        out += m[5];
        continue;
      } else if (m[6]) {
        const head = lineStart && depth === 0 ? /^(\[\[?)([ \t]*)([^\]\n]+?)([ \t]*)(\]\]?)/.exec(s.slice(m.index)) : null;
        if (head) {
          out += '<span class="t-tbl">' + sp('pun', head[1]) + head[2] + tableName(head[3]) + head[4] + sp('pun', head[5]) + '</span>';
          re.lastIndex = m.index + head[0].length;
          lineStart = false;
          continue;
        }
        depth += m[6].length;
        out += sp('pun', m[6]);
      } else if (m[7]) {
        depth = Math.max(0, depth - m[7].length);
        out += sp('pun', m[7]);
      } else if (m[8]) {
        depth = Math.max(0, depth + (m[8] === '{' ? 1 : -1));
        out += sp('pun', m[8]);
      } else if (m[9]) out += sp('op', m[9]);
      else if (m[10]) out += sp('pun', m[10]);
      else if (m[11]) out += sp('lit', m[11]);
      else if (m[12]) out += ahead(s, re.lastIndex, '=') ? sp('key', m[12]) : sp('num', m[12]);
      else if (m[13]) out += ahead(s, re.lastIndex, '[=.]') ? dotted(m[13]) : put(m[13]);
      else out += put(m[14]);
      lineStart = false;
    }
    return out;
  }

  // tableName is the name of a table header: its keys, quoted or bare,
  // and the dots between them.
  function tableName(t: string): string {
    let out = '';
    const re = /("(?:[^"\\]|\\.)*"|'[^']*')|(\s+)|(\.)|([^\s."']+)|([\s\S])/g;
    for (let m = re.exec(t); m; m = re.exec(t)) {
      if (m[2]) out += m[2];
      else if (m[3]) out += sp('pun', m[3]);
      else out += sp('key', m[1] || m[4] || m[5]);
    }
    return out;
  }

  // jsonText is JSON as the file has it: keys, strings with their
  // placeholders, numbers, constants and punctuation.
  function jsonText(s: string): string {
    let out = '';
    const re = /(\uE000)|(\s+)|("(?:[^"\\]|\\.)*")|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|\b(true|false|null)\b|([{}[\],:])|([\s\S])/g;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      if (m[1]) out += put(m[1]);
      else if (m[2]) out += m[2];
      else if (m[3]) out += ahead(s, re.lastIndex, ':') ? sp('key', m[3]) : quoted(m[3]);
      else if (m[4]) out += sp('num', m[4]);
      else if (m[5]) out += sp('lit', m[5]);
      else if (m[6]) out += sp('pun', m[6]);
      else out += put(m[7]);
    }
    return out;
  }

  // markdownText is a brief: its headings, fenced lines, code spans, bold,
  // list marks and placeholders; the prose stays plain.
  function markdownText(s: string): string {
    let fence = false;
    return s
      .split('\n')
      .map((line) => {
        if (/^\s*```/.test(line)) {
          fence = !fence;
          return sp('com', line);
        }
        if (fence) return '<span class="t-mdc">' + plainText(line) + '</span>';
        const h = /^(#{1,6}\s)(.*)$/.exec(line);
        if (h) return '<span class="t-mdh">' + sp('pun', h[1]) + plainText(h[2]) + '</span>';
        const li = /^(\s*(?:[-*+]|\d+\.)\s)(.*)$/.exec(line);
        const body = li ? li[2] : line;
        const spans = body
          .split(/(`[^`]+`)/)
          .map((p) =>
            /^`[^`]+`$/.test(p) ? '<span class="t-mdc">' + plainText(p) + '</span>' : withPlaceholders(p, (t) => t.split(/(\*\*[^*]+\*\*)/).map((b) => (/^\*\*[^*]+\*\*$/.test(b) ? sp('mdb', b) : put(b))).join('')),
          )
          .join('');
        return (li ? sp('op', li[1]) : '') + spans;
      })
      .join('\n');
  }

  // schemaWords is a schema in words, as words.schemaWords writes it:
  // property names as keys, type words, numbers, and punctuation.
  function schemaWords(s: string): string {
    let out = '';
    const re = /(\uE000)|([\w-]+)(?=:)|\b(array|object|string|integer|number|boolean|null|any)\b|(-?\d+(?:\.\d+)?)|([{}(),:|])|([\s\S])/g;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      if (m[1]) out += put(m[1]);
      else if (m[2]) out += sp('key', m[2]);
      else if (m[3]) out += sp('type', m[3]);
      else if (m[4]) out += sp('num', m[4]);
      else if (m[5]) out += sp('pun', m[5]);
      else out += put(m[6]);
    }
    return out;
  }

  // text is a templated string: when, for_each, cwd, ask, an output's
  // from, a state update's value.
  export const text = (s: string): string => run(s, plainText);
  // str is a string, quotes and all.
  export const str = (s: string): string => run(s, quoted);
  // path is a path: brief, looprail, a file's path.
  export const path = (s: string): string => run(s, filePath);
  // shell is a shell command: run, until.command.
  export const shell = (s: string): string => run(s, command);
  // toml is a TOML text: a value as written, or lines of the file.
  export const toml = (s: string): string => run(s, tomlText);
  // json is a JSON text: lines of a looprail written as JSON.
  export const json = (s: string): string => run(s, jsonText);
  // markdown is a brief.
  export const markdown = (s: string): string => run(s, markdownText);
  // words is a schema in words.
  export const words = (s: string): string => run(s, schemaWords);
  // expr is the inside of a placeholder, with no braces.
  export const expr = (s: string): string => run(s, inside);
  // source is the lines of a file in the format it is written in.
  export const source = (s: string, format: string): string => (format === 'json' ? json(s) : toml(s));
}
