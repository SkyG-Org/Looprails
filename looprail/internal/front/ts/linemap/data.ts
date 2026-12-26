// The definition document: the one JSON value Go writes into the page, in
// the block #looprail-definition, which every other script of the page
// reads through here. It holds every looprail file the page shows, each
// once, keyed by its path, with every fact the page draws already worked
// out, so the page parses no TOML and fetches nothing. The types follow
// Definition and its parts in linemap/definition.go.
namespace looprail.linemap.data {
  export interface Span {
    start: number;
    end: number;
  }

  export interface Definition {
    version: string;
    // root is the key of the file render was asked to draw, and '' for a
    // folder.
    root: string;
    files: Record<string, FileDef>;
    folder?: FolderDef;
    // hidden is what a masked value reads as; the page never writes it of
    // its own.
    hidden: string;
  }

  export interface FolderDef {
    path: string;
    entries: EntryDef[];
  }

  export interface EntryDef {
    key?: string;
    path: string;
    errors?: string;
  }

  export interface FileDef {
    path: string;
    name: string;
    description?: string;
    spec_version: string;
    format: string;
    source: string;
    env?: EnvDef[];
    env_below?: { step: string; file: string; names: number }[];
    config?: { key: string; value: unknown }[];
    tmpdirs?: string[];
    inputs?: InputDef[];
    state?: StateDef[];
    outputs?: { name: string; description?: string; from: string; source_span?: Span }[];
    limits?: { key: string; max_parallel: number; steps: string[] }[];
    agents?: AgentDef[];
    operator?: { agent: string; brief?: { path: string; text: string }; source_span?: Span };
    tables?: { name: string; source_span: Span }[];
    steps: StepDef[];
  }

  export interface EnvDef {
    group: string;
    name: string;
    value?: string;
    takes?: string[];
    at: { step?: string; table?: string; key: string; file?: string }[];
    used_by: string[];
  }

  export interface InputDef {
    name: string;
    group: string;
    description?: string;
    schema?: unknown;
    source_span?: Span;
    default?: unknown;
    value?: string;
    read_by: string[];
  }

  export interface StateDef {
    name: string;
    description?: string;
    schema?: unknown;
    default?: unknown;
    source_span?: Span;
    set_by: string[];
    appended_by: string[];
    read_by: string[];
    file_read_by: string[];
    outputs: string[];
  }

  export interface AgentDef {
    name: string;
    lifetime: string;
    llm: { provider?: string; model?: string; command?: string[]; config?: Record<string, unknown> }[];
    steps: string[];
    operator: boolean;
    defined_in?: string;
  }

  export interface StepDef {
    name: string;
    kind: string;
    description?: string;
    number: number;
    needs: string[];
    gate: boolean;
    when?: string;
    one_of?: string[];
    for_each?: { text: string; max_items?: number };
    on_fail?: { step: string; max_loops?: number; ahead: boolean };
    limit_keys: string[];
    agent?: string;
    brief?: { path: string; text: string };
    // runs is the looprail a looprail step runs: its key in files.
    runs?: { file: string; path: string };
    until?: { condition: string; text: string };
    timeout?: string;
    keys: { key: string; role: string; text: string; content?: string }[];
    reads: { scope: string; name: string; step?: string; field?: string; in: string[] }[];
    reads_state_file: boolean;
    outputs: { name: string; description?: string; schema?: unknown; own: boolean; read_by: string[] }[];
    state_update: { name: string; how: string }[];
    source_span?: Span;
  }

  // The two stops of the line that are no step.
  export const termini = ['inputs', 'outputs'];

  // parse reads the text of the block as the document.
  export function parse(text: string): Definition {
    return JSON.parse(text) as Definition;
  }

  let cached: Definition | null = null;

  // doc is the page's document, read from its block on first use.
  export function doc(): Definition {
    if (!cached) {
      const block = document.getElementById('looprail-definition');
      cached = parse(block?.textContent || '{}');
    }
    return cached;
  }

  // keys are the files a page can start from: the root, or each file of
  // the folder that loaded, in the folder's order.
  export function keys(d: Definition): string[] {
    if (!d.folder) return d.files[d.root] ? [d.root] : [];
    const out: string[] = [];
    for (const e of d.folder.entries) if (e.key && d.files[e.key] && !out.includes(e.key)) out.push(e.key);
    return out;
  }

  // step is the step of f named name.
  export function step(f: FileDef | null | undefined, name: string): StepDef | undefined {
    return f?.steps.find((s) => s.name === name);
  }

  // at is the file reached from the file keyed from by diving through the
  // looprail steps of path, one after another, and null when one of them
  // is no looprail step of the file before it.
  export function at(d: Definition, from: string, path: string[]): FileDef | null {
    let f: FileDef | null = d.files[from] || null;
    for (const name of path) {
      const runs: StepDef['runs'] = step(f, name)?.runs;
      f = runs ? d.files[runs.file] || null : null;
      if (!f) return null;
    }
    return f;
  }

  // isStop says name is a stop of f: one of its steps, or a terminus.
  export function isStop(f: FileDef, name: string): boolean {
    return termini.includes(name) || !!step(f, name);
  }

  // shownAsFields are the tables of tables[] the Setup page shows by
  // fields of their own, not as their lines: the header and the overview
  // show [metadata], and the Config and Temp folders blocks [config].
  const shownAsFields = ['metadata', 'config'];

  // otherTables are the tables of f the Setup page shows as their own
  // lines, one block each, in file order.
  export function otherTables(f: FileDef): { name: string; source_span: Span }[] {
    return (f.tables || []).filter((t) => !shownAsFields.includes(t.name));
  }

  // blocks are the names of the blocks of f's Setup page a link can go
  // to, the block= of the address: its tables, and env for "Environment
  // and secrets", which every Setup page has.
  export function blocks(f: FileDef): string[] {
    const out: string[] = [];
    if (f.tmpdirs?.length) out.push('config.tmpdirs');
    if (f.config?.length) out.push('config');
    out.push('env');
    if (f.inputs?.length) out.push('inputs');
    if (f.limits?.length) out.push('limits');
    if (f.agents?.length) out.push('agents');
    if (f.operator) out.push('operator');
    if (f.outputs?.length) out.push('outputs');
    for (const t of otherTables(f)) out.push(t.name);
    return out;
  }

  // keyOf is the key of files that holds f, or ''.
  export function keyOf(d: Definition, f: FileDef): string {
    return Object.keys(d.files).find((k) => d.files[k] === f) || '';
  }

  // isState says name is a [state] key of f.
  export function isState(f: FileDef, name: string): boolean {
    return !!f.state?.some((s) => s.name === name);
  }
}
