// The events the Expert page's scripts send each other with a detail, by
// name, with the type of the detail each carries. looprail.dom.emit sends
// one and looprail.dom.on hears one, both typed by this map, and
// addEventListener types each as a CustomEvent of its detail, so no
// listener casts it. common/dom.ts declares the map, with the events of
// common/.

interface LooprailEventDetails {
  // A person asked to answer the request of the step at path, of the
  // item; a listener that takes it cancels the event.
  'looprail-answer': { path: string; item?: number | null };
  // page.js showed the card el.
  'looprail-card-shown': { el: HTMLElement };
  // The run's record moved from one key to another.
  'looprail-moved': { from: string; to: string };
  // A person picked the line of a note: its row's key and loop, the
  // record it says, the note it is in and the line itself.
  'looprail-note': { key: string; loop: number | null; record: string; note: HTMLElement | null; line: HTMLElement };
  // The notes moved to mode.
  'looprail-notes': { mode: string };
  // The trail's panel changed its width, its fold or its sheet.
  'looprail-panel': looprail.panel.Detail;
  // The State view asked to open the entry of key.
  'looprail-state-open': looprail.state.Target;
  // The State view traces an entry, or no longer does: null.
  'looprail-state-trace': looprail.state.Trace | null;
  // The trail shows the view.
  'looprail-trail': looprail.trail.Detail;
}

type LooprailEvents = { [K in keyof LooprailEventDetails]: CustomEvent<LooprailEventDetails[K]> };

interface DocumentEventMap extends LooprailEvents {}
interface WindowEventMap extends LooprailEvents {}
interface HTMLElementEventMap extends LooprailEvents {}
