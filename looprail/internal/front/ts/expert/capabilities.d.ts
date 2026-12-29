// The hooks of the root the Expert page's scripts read only when the page
// carries them, added to those of common/capabilities.d.ts: a script reads
// looprail.state or looprail.items through looprail.Hooks, at run time.
declare namespace looprail {
  interface Hooks {
    // state is the State view's, live-state.js, on the live page.
    state?: typeof looprail.state;
    // items is the live page's model, live-model.js.
    items?: typeof looprail.items;
  }
}
