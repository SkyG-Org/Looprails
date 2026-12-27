// Optional runtime capabilities on the looprail root and shared common DOM
// events. Pages carry subsets of scripts (for example, live.js only on live
// pages, kit.js not on the MCP app), so shared modules probe these namespaces
// at run time through this declaration rather than ad-hoc casts.
declare namespace looprail {
  namespace live {
    export function refs(path: string): ((ref: string) => string | undefined) | null;
  }
}

interface LooprailCommonEvents {
  'looprail-fold': CustomEvent<string>;
  'looprail-header': CustomEvent<string>;
  'looprail-navigation': Event;
}

interface DocumentEventMap extends LooprailCommonEvents {}
interface WindowEventMap extends LooprailCommonEvents {}
interface HTMLElementEventMap extends LooprailCommonEvents {}
