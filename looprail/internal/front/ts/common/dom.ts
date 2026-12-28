// dom builds the pages' elements as nodes, never as HTML: el makes an
// element with its properties, attributes, data, classes, style and
// listeners, and appends its children, each text as a text node; frag
// makes a fragment of children, so a caller draws a part in one repaint,
// container.replaceChildren(frag(...)). No value it is given is parsed as
// markup, so it needs no escape: a script builds with it, and reserves
// markup.ts for HTML a server or markdown-it rendered, or an SVG it still
// writes as a string. svg makes an element of SVG the same way.
//
// It also narrows what the DOM gives as a wider type, so a caller asks
// rather than casts: asElement and asInput give an element of a type, or
// null; isRecord says a value is a plain object; data reads a data-
// attribute as a string; one and all find under a root.
//
//   el(tag, attrs?, ...children)  The element tag, typed by its name.
//     attrs              Each a property of the element, such as id, type,
//                        title, value, hidden or disabled, set as it is,
//                        and:
//       class            A class name, or a list of them; a false, null or
//                        undefined in the list is left out.
//       dataset          The data- attributes, by their dataset name.
//       attrs            Attributes set with setAttribute, such as aria-
//                        and role: true sets one empty.
//       style            CSS properties, custom ones too, by their CSS name.
//       on               Listeners, by event name, typed by the event.
//     In attrs, dataset and style, a value null, undefined or false sets
//     nothing.
//   frag(...children)    A DocumentFragment of children.
//   svg(tag, attrs?, ...children)  The SVG element tag, in the SVG
//                        namespace, each of attrs an attribute set with
//                        setAttribute in the order given, as viewBox or
//                        aria-hidden: null, undefined or false sets
//                        nothing, true sets it empty.
//   A child is a Node, a string or a number, each as a text node, a list
//   of children, or null, undefined or false, which add nothing.
//
// And it sends and hears the events the scripts send each other with a
// detail, typed by LooprailEventDetails:
//
//   emit(name, detail, opts?)  Sends name with detail on opts.at, the
//                              document by default; cancelable when
//                              opts.cancelable. Answers false when a
//                              listener cancelled it.
//   on(name, fn, at?)          Calls fn(detail, e) for each name sent on
//                              at, the document by default; answers a
//                              function that stops it.

// LooprailEventDetails is the detail each event carries, by its name. Here
// are the events of common/; expert/events.d.ts adds the Expert page's.
interface LooprailEventDetails {
  // A section of the header folded or unfolded: its name.
  'looprail-fold': string;
  // A part of the header was drawn again: its name.
  'looprail-header': string;
}

namespace looprail.dom {
  // Child is what el and frag append.
  export type Child = Node | string | number | null | undefined | false | readonly Child[];

  // A value of dataset, attrs or style: null, undefined and false set
  // nothing.
  export type Value = string | number | boolean | null | undefined;

  type Primitive = string | number | boolean;

  // Sinks are the properties el never sets: they parse markup.
  type Sinks = 'innerHTML' | 'outerHTML' | 'innerText' | 'outerText';

  // Props are the properties of the element E that hold a string, a
  // number or a boolean, which el sets as they are.
  type Props<E> = {
    [P in keyof E as P extends Sinks ? never : E[P] extends Primitive ? (P extends string ? P : never) : never]?: E[P];
  };

  export type Listeners<E extends HTMLElement> = {
    [N in keyof HTMLElementEventMap]?: (this: E, ev: HTMLElementEventMap[N]) => void;
  };

  // Attrs are what el sets on an element E.
  export type Attrs<E extends HTMLElement> = Props<E> & {
    class?: string | readonly (string | null | undefined | false)[];
    dataset?: Readonly<Record<string, Value>>;
    attrs?: Readonly<Record<string, Value>>;
    style?: Readonly<Record<string, Value>>;
    on?: Listeners<E>;
  };

  const SINKS: ReadonlySet<string> = new Set(['innerHTML', 'outerHTML', 'innerText', 'outerText']);

  // el is the element tag with attrs set and children appended.
  export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs<HTMLElementTagNameMap[K]> | null, ...children: Child[]): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (attrs) set(e, attrs);
    add(e, children);
    return e;
  }

  const SVG = 'http://www.w3.org/2000/svg';

  // svg is the SVG element tag with attrs set, in their order, and
  // children appended.
  export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs?: Readonly<Record<string, Value>> | null, ...children: Child[]): SVGElementTagNameMap[K] {
    const e = document.createElementNS(SVG, tag);
    if (attrs) {
      for (const [n, v] of Object.entries(attrs)) {
        const s = shown(v);
        if (s !== null) e.setAttribute(n, s);
      }
    }
    add(e, children);
    return e;
  }

  // frag is a fragment of children.
  export function frag(...children: Child[]): DocumentFragment {
    const f = document.createDocumentFragment();
    add(f, children);
    return f;
  }

  // add appends each of kids to into, a string or a number as text.
  function add(into: Node, kids: readonly Child[]): void {
    for (const k of kids) {
      if (k === null || k === undefined || k === false) continue;
      if (typeof k === 'string' || typeof k === 'number') into.appendChild(document.createTextNode(String(k)));
      else if (k instanceof Node) into.appendChild(k);
      else add(into, k);
    }
  }

  // shown says a value of dataset, attrs or style sets something, and is
  // its text.
  function shown(v: unknown): string | null {
    if (v === null || v === undefined || v === false) return null;
    if (v === true) return '';
    return String(v);
  }

  // classes is the class names of c, a name or a list of them.
  function classes(c: unknown): string {
    if (typeof c === 'string') return c;
    if (!Array.isArray(c)) return '';
    return c.filter((x): x is string => typeof x === 'string' && x !== '').join(' ');
  }

  function set(e: HTMLElement, attrs: object): void {
    const all: [string, unknown][] = Object.entries(attrs);
    for (const [k, v] of all) {
      if (v === undefined) continue;
      if (k === 'class') {
        const c = classes(v);
        if (c) e.className = c;
      } else if (k === 'dataset' || k === 'attrs' || k === 'style') {
        if (!isRecord(v)) continue;
        for (const [n, x] of Object.entries(v)) {
          const s = shown(x);
          if (s === null) continue;
          if (k === 'dataset') e.dataset[n] = s;
          else if (k === 'attrs') e.setAttribute(n, s);
          else e.style.setProperty(n, s);
        }
      } else if (k === 'on') {
        if (!isRecord(v)) continue;
        for (const [n, fn] of Object.entries(v)) {
          if (typeof fn === 'function') e.addEventListener(n, (ev) => Reflect.apply(fn, e, [ev]));
        }
      } else if (SINKS.has(k)) {
        throw new Error('looprail.dom: el sets no ' + k);
      } else Reflect.set(e, k, v);
    }
  }

  // isRecord says v is a plain object, not null and not a list.
  export function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
  }

  // Kind is the class of an element: HTMLElement, HTMLButtonElement, ….
  export type Kind<T extends Element> = abstract new (...args: never[]) => T;

  // asElement is x when it is an element of kind, an HTMLElement by
  // default, else null: for an event's target, or what a query found.
  export function asElement(x: unknown): HTMLElement | null;
  export function asElement<T extends Element>(x: unknown, kind: Kind<T>): T | null;
  export function asElement(x: unknown, kind?: Kind<Element>): Element | null {
    return x instanceof (kind || HTMLElement) ? x : null;
  }

  // asInput is x when it is an <input>, else null.
  export function asInput(x: unknown): HTMLInputElement | null {
    return x instanceof HTMLInputElement ? x : null;
  }

  // target is the element an event happened on, or null.
  export function target(e: Event): HTMLElement | null {
    return asElement(e.target);
  }

  // closest is the nearest element of x, itself or an ancestor, that sel
  // matches, of kind, an HTMLElement by default; else null.
  export function closest(x: unknown, sel: string): HTMLElement | null;
  export function closest<T extends Element>(x: unknown, sel: string, kind: Kind<T>): T | null;
  export function closest(x: unknown, sel: string, kind?: Kind<Element>): Element | null {
    const at = x instanceof Element ? x.closest(sel) : null;
    return at instanceof (kind || HTMLElement) ? at : null;
  }

  // one is the first element under root that sel matches, of kind, an
  // HTMLElement by default; else null.
  export function one(root: ParentNode, sel: string): HTMLElement | null;
  export function one<T extends Element>(root: ParentNode, sel: string, kind: Kind<T>): T | null;
  export function one(root: ParentNode, sel: string, kind?: Kind<Element>): Element | null {
    const at = root.querySelector(sel);
    return at instanceof (kind || HTMLElement) ? at : null;
  }

  // all are the elements under root that sel matches, in document order,
  // of kind, HTMLElement by default: any other is left out.
  export function all(root: ParentNode, sel: string): HTMLElement[];
  export function all<T extends Element>(root: ParentNode, sel: string, kind: Kind<T>): T[];
  export function all(root: ParentNode, sel: string, kind?: Kind<Element>): Element[] {
    const k = kind || HTMLElement;
    return Array.from(root.querySelectorAll(sel)).filter((e) => e instanceof k);
  }

  // data is the data- attribute key of e, by its dataset name, or '' when
  // e has none.
  export function data(e: HTMLElement, key: string): string {
    return e.dataset[key] ?? '';
  }

  // ---- events ----

  export type EventName = keyof LooprailEventDetails;

  export interface EmitOpts {
    at?: EventTarget;
    cancelable?: boolean;
    bubbles?: boolean;
  }

  // emit sends the event name with detail, and answers false when a
  // listener cancelled it.
  export function emit<K extends EventName>(name: K, detail: LooprailEventDetails[K], opts?: EmitOpts): boolean {
    const o = opts || {};
    return (o.at || document).dispatchEvent(new CustomEvent(name, { detail, cancelable: !!o.cancelable, bubbles: !!o.bubbles }));
  }

  // on calls fn with the detail of each event name sent on at, the
  // document by default, and answers what stops it.
  export function on<K extends EventName>(name: K, fn: (detail: LooprailEventDetails[K], e: CustomEvent<LooprailEventDetails[K]>) => void, at?: EventTarget): () => void {
    const to = at || document;
    const hear = (e: Event): void => {
      if (e instanceof CustomEvent) fn(e.detail, e);
    };
    to.addEventListener(name, hear);
    return () => to.removeEventListener(name, hear);
  }
}
