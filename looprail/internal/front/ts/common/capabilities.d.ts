// The hooks of the root a shared module reads only when the page carries
// them. Every page compiles common/, but not every page carries every
// script: the MCP app carries json.js with no kit.js, and only the live
// page carries live.js. So a module reads such a hook at run time, through
// the root as Hooks, which each property may be missing from:
//
//   const page: looprail.Hooks = looprail;
//   if (page.live) …
//
// expert/capabilities.d.ts adds the Expert page's own.
declare namespace looprail {
  interface Hooks {
    // live is the live page's, live.js: refs gives the values the run has
    // for the step at path.
    live?: { refs?(path: string): ((ref: string) => string | undefined | null) | null };
    // kit is kit.js: copy puts text on the clipboard, or offers it to
    // select.
    kit?: { copy?(text: string): Promise<boolean> };
    // modal is the shell of the live page's modals, live-modal.js, which
    // the line map looprail render writes does not carry.
    modal?: typeof looprail.modal;
  }
}
