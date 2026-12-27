// Shared fixture and browser-environment helpers for Simple page checks.
namespace looprailSimpleTest {
  export function readData<T>(): T {
    const el = document.getElementById('simple-check-data');
    if (!el || !el.textContent) throw new Error('missing #simple-check-data');
    return JSON.parse(el.textContent) as T;
  }

  export function installClipboard(copied: string[]): void {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText(text: string): Promise<void> {
          copied.push(text);
          return Promise.resolve();
        },
      },
    });
  }
}

void looprailSimpleTest;
