// The hooks of the root the Expert page's scripts read only when the page
// carries them, added to those of common/capabilities.d.ts. A page
// looprail render wrote carries the page's scripts and, when a looprail
// keeps state, the state's, but none of the live page's: so a script reads
// looprail.state or looprail.items through looprail.Hooks, at run time.
declare namespace looprail {
  interface Hooks {
    // state is the State view's, live-state.js, on the live page or a
    // page whose looprail keeps state.
    state?: typeof looprail.state;
    // items is the live page's model, live-model.js.
    items?: typeof looprail.items;
  }
}
