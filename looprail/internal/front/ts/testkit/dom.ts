// Typed DOM query and interaction helpers for browser integration checks.
namespace looprailTest {
  function attrValue(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  export function maybe(selector: string, root: ParentNode = document): HTMLElement | null {
    return root.querySelector<HTMLElement>(selector);
  }

  export function $(selector: string, root: ParentNode = document): HTMLElement {
    const el = maybe(selector, root);
    if (!el) throw new Error(`missing element: ${selector}`);
    return el;
  }

  export function $$(selector: string, root: ParentNode = document): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(selector));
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
