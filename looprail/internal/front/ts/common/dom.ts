// dom is the shared typed DOM builder and narrowing helper for the pages.
// It constructs elements with document.createElement, textContent and
// setAttribute (never innerHTML), builds DocumentFragments for single-repaint
// swaps, emits and listens to typed document events, and narrows DOM/JSON
// values without unsafe type assertions.
namespace looprail.dom {
  // Child is anything el and frag accept as a child node: a DOM node, text,
  // a number, a falsy placeholder to skip, or a nested list of children.
  export type Child = Node | string | number | null | false | undefined | readonly Child[];

  // Listeners maps DOM event names to typed handlers for el.
  export type Listeners = {
    [K in keyof HTMLElementEventMap]?: (ev: HTMLElementEventMap[K]) => void;
  };

  // AttrValue is a scalar attribute value; false, null and undefined omit
  // the attribute, and true writes an empty boolean attribute.
  export type AttrValue = string | number | boolean | null | undefined;

  // Attrs are the attributes, properties, dataset entries and event
  // listeners el accepts on the element it creates.
  export interface Attrs {
    id?: string;
    class?: string | readonly (string | null | false | undefined)[];
    className?: string;
    style?: string | Readonly<Record<string, string>>;
    title?: string;
    role?: string;
    type?: string;
    name?: string;
    value?: string;
    href?: string;
    for?: string;
    placeholder?: string;
    autocomplete?: string;
    tabIndex?: number;
    hidden?: boolean;
    disabled?: boolean;
    open?: boolean;
    checked?: boolean;
    selected?: boolean;
    readonly?: boolean;
    dataset?: Readonly<Record<string, AttrValue>>;
    attrs?: Readonly<Record<string, AttrValue>>;
    on?: Listeners;
    [attr: `aria-${string}`]: AttrValue;
    [attr: `data-${string}`]: AttrValue;
  }

  function appendChild(parent: Node, child: Child): void {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      for (const item of child) appendChild(parent, item);
      return;
    }
    if (child instanceof Node) {
      parent.appendChild(child);
      return;
    }
    parent.appendChild(document.createTextNode(String(child)));
  }

  function setAttr(el: HTMLElement, name: string, val: AttrValue): void {
    if (val === null || val === undefined || val === false) return;
    el.setAttribute(name, val === true ? '' : String(val));
  }

  // el creates a typed HTML element with optional attributes, dataset,
  // classes, styles, event listeners and children. Never uses innerHTML.
  export function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs?: Attrs | null,
    ...children: Child[]
  ): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (attrs) {
      if (attrs.id !== undefined) node.id = attrs.id;
      if (attrs.className !== undefined) node.className = attrs.className;
      if (attrs.class !== undefined) {
        const cls = typeof attrs.class === 'string' ? attrs.class : attrs.class.filter(Boolean).join(' ');
        if (cls) node.className = node.className ? node.className + ' ' + cls : cls;
      }
      if (attrs.style !== undefined) {
        if (typeof attrs.style === 'string') node.setAttribute('style', attrs.style);
        else {
          for (const [k, v] of Object.entries(attrs.style)) {
            if (k.startsWith('--')) node.style.setProperty(k, v);
            else node.style.setProperty(k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), v);
          }
        }
      }
      if (attrs.title !== undefined) node.title = attrs.title;
      if (attrs.role !== undefined) node.setAttribute('role', attrs.role);
      if (attrs.type !== undefined) node.setAttribute('type', attrs.type);
      if (attrs.name !== undefined) node.setAttribute('name', attrs.name);
      if (attrs.value !== undefined) {
        if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement || node instanceof HTMLOptionElement || node instanceof HTMLButtonElement) {
          node.value = attrs.value;
        } else {
          node.setAttribute('value', attrs.value);
        }
      }
      if (attrs.href !== undefined) node.setAttribute('href', attrs.href);
      if (attrs.for !== undefined) node.setAttribute('for', attrs.for);
      if (attrs.placeholder !== undefined) node.setAttribute('placeholder', attrs.placeholder);
      if (attrs.autocomplete !== undefined) node.setAttribute('autocomplete', attrs.autocomplete);
      if (attrs.tabIndex !== undefined) node.tabIndex = attrs.tabIndex;
      if (attrs.hidden !== undefined) node.hidden = attrs.hidden;
      if (attrs.disabled) node.setAttribute('disabled', '');
      if (attrs.open) {
        if (node instanceof HTMLDetailsElement) node.open = true;
        else node.setAttribute('open', '');
      }
      if (attrs.checked && node instanceof HTMLInputElement) node.checked = true;
      if (attrs.selected && node instanceof HTMLOptionElement) node.selected = true;
      if (attrs.readonly) node.setAttribute('readonly', '');
      if (attrs.dataset) {
        for (const [k, v] of Object.entries(attrs.dataset)) {
          if (v !== null && v !== undefined && v !== false) node.dataset[k] = v === true ? '' : String(v);
        }
      }
      if (attrs.attrs) {
        for (const [k, v] of Object.entries(attrs.attrs)) setAttr(node, k, v);
      }
      for (const [k, v] of Object.entries(attrs)) {
        if (k.startsWith('aria-') || k.startsWith('data-')) setAttr(node, k, v);
      }
      if (attrs.on) {
        for (const [event, handler] of Object.entries(attrs.on)) {
          if (handler) node.addEventListener(event, handler as EventListener);
        }
      }
    }
    for (const child of children) appendChild(node, child);
    return node;
  }

  // frag packs children into a DocumentFragment for a single-repaint DOM
  // update, such as container.replaceChildren(frag(...)).
  export function frag(...children: Child[]): DocumentFragment {
    const f = document.createDocumentFragment();
    for (const child of children) appendChild(f, child);
    return f;
  }

  // ---- Typed narrowing helpers ----

  export function asElement(value: unknown): HTMLElement | null {
    return value instanceof HTMLElement ? value : null;
  }

  export function asNode(value: unknown): Node | null {
    return value instanceof Node ? value : null;
  }

  export function asInput(value: unknown): HTMLInputElement | null {
    return value instanceof HTMLInputElement ? value : null;
  }

  export function asButton(value: unknown): HTMLButtonElement | null {
    return value instanceof HTMLButtonElement ? value : null;
  }

  export function asSelect(value: unknown): HTMLSelectElement | null {
    return value instanceof HTMLSelectElement ? value : null;
  }

  export function asTextArea(value: unknown): HTMLTextAreaElement | null {
    return value instanceof HTMLTextAreaElement ? value : null;
  }

  export function asDetails(value: unknown): HTMLDetailsElement | null {
    return value instanceof HTMLDetailsElement ? value : null;
  }

  export function asDialog(value: unknown): HTMLDialogElement | null {
    return value instanceof HTMLDialogElement ? value : null;
  }

  export function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  // closestEl finds the nearest ancestor matching sel from an EventTarget.
  export function closestEl(target: EventTarget | null, sel: string): HTMLElement | null {
    return target instanceof Element ? target.closest<HTMLElement>(sel) : null;
  }

  // closestButton finds the nearest ancestor HTMLButtonElement matching sel.
  export function closestButton(target: EventTarget | null, sel: string): HTMLButtonElement | null {
    const found = target instanceof Element ? target.closest(sel) : null;
    return found instanceof HTMLButtonElement ? found : null;
  }

  // childrenOf returns the direct HTMLElement children of parent.
  export function childrenOf(parent: Element): HTMLElement[] {
    const out: HTMLElement[] = [];
    for (let i = 0; i < parent.children.length; i++) {
      const c = parent.children[i];
      if (c instanceof HTMLElement) out.push(c);
    }
    return out;
  }

  // must queries a required HTMLElement inside root, throwing if missing.
  export function must(sel: string, root: ParentNode = document): HTMLElement {
    const found = root.querySelector<HTMLElement>(sel);
    if (!found) throw new Error('missing element: ' + sel);
    return found;
  }

  // mustInput queries a required HTMLInputElement inside root.
  export function mustInput(sel: string, root: ParentNode = document): HTMLInputElement {
    const found = root.querySelector(sel);
    if (!(found instanceof HTMLInputElement)) throw new Error('missing input: ' + sel);
    return found;
  }

  // mustById looks up a required element by id, throwing if missing.
  export function mustById(id: string): HTMLElement {
    const found = document.getElementById(id);
    if (!found) throw new Error('missing element #' + id);
    return found;
  }

  // ---- Typed document events ----

  // emit dispatches a typed Event or CustomEvent on document.
  export function emit<K extends keyof DocumentEventMap>(
    name: K,
    ...args: DocumentEventMap[K] extends CustomEvent<infer D> ? [detail: D, init?: Omit<CustomEventInit<D>, 'detail'>] : []
  ): boolean {
    if (args.length > 0) {
      const [detail, init] = args;
      return document.dispatchEvent(new CustomEvent(name, { ...init, detail }));
    }
    return document.dispatchEvent(new Event(name));
  }

  // on subscribes to a typed document event and returns an unsubscribe
  // function.
  export function on<K extends keyof DocumentEventMap>(
    name: K,
    fn: (ev: DocumentEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): () => void {
    document.addEventListener(name, fn, options);
    return () => document.removeEventListener(name, fn, options);
  }
}
