// Typed DOM query and interaction helpers for browser integration checks.
namespace looprailTest {
  function attrValue(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  // Scope a leading #id selector under getElementById so jsdom does not walk
  // the full document tree on every query.
  function under(selector: string, root: ParentNode): [HTMLElement, string] | null {
    const m = root === document && !selector.includes(',') ? /^#([\w-]+)(\s.*)?$/.exec(selector) : null;
    const el = m && document.getElementById(m[1]);
    return m && el ? [el, m[2] ? ':scope' + m[2] : ''] : null;
  }

  export function maybe(selector: string, root: ParentNode = document): HTMLElement | null {
    const at = under(selector, root);
    if (!at) return root.querySelector<HTMLElement>(selector);
    return at[1] ? at[0].querySelector<HTMLElement>(at[1]) : at[0];
  }

  export function $(selector: string, root: ParentNode = document): HTMLElement {
    const el = maybe(selector, root);
    if (!el) throw new Error(`missing element: ${selector}`);
    return el;
  }

  export function $$(selector: string, root: ParentNode = document): HTMLElement[] {
    const at = under(selector, root);
    if (!at) return Array.from(root.querySelectorAll<HTMLElement>(selector));
    return at[1] ? Array.from(at[0].querySelectorAll<HTMLElement>(at[1])) : [at[0]];
  }

  export function byTest(name: string, root: ParentNode = document): HTMLElement {
    const v = attrValue(name);
    const el = root.querySelector<HTMLElement>(`[data-el="${v}"], [data-testid="${v}"]`);
    if (!el) throw new Error(`missing test element: ${name}`);
    return el;
  }

  export function click(target: HTMLElement | string, root: ParentNode = document): void {
    const el = typeof target === 'string' ? $(target, root) : target;
    const init: MouseEventInit = { bubbles: true, cancelable: true };
    if (typeof window !== 'undefined') init.view = window;
    el.dispatchEvent(new MouseEvent('click', init));
  }

  export function text(target: Element | string, root: ParentNode = document): string {
    const el = typeof target === 'string' ? $(target, root) : target;
    return (el.textContent ?? '').trim();
  }
}

void looprailTest;
