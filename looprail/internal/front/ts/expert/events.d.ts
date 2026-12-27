// The events the Expert page's scripts send each other, typed by detail
// payload so listeners and looprail.dom.emit/on require no detail casts.

interface LooprailEventDetail {
  'looprail-answer': { path: string; item?: number | null };
  'looprail-card-shown': { el: HTMLElement };
  'looprail-moved': { from: string; to: string };
  'looprail-note': { key: string; loop: number | null; record: string; note: HTMLElement | null; line: HTMLElement };
  'looprail-notes': { mode: string };
  'looprail-panel': looprail.panel.Detail;
  'looprail-state-open': looprail.state.Target;
  'looprail-state-trace': looprail.state.Trace | null;
  'looprail-trail': looprail.trail.Detail;
}

type LooprailEvents = {
  [K in keyof LooprailEventDetail]: CustomEvent<LooprailEventDetail[K]>;
} & {
  'looprail-line-drawn': Event;
  'looprail-nodes': Event;
  'looprail-rows': Event;
  'looprail-rows-drawn': Event;
  'looprail-update': Event;
};

interface DocumentEventMap extends LooprailEvents {}
interface WindowEventMap extends LooprailEvents {}
interface HTMLElementEventMap extends LooprailEvents {}
