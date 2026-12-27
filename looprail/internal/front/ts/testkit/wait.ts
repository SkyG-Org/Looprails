// Polling, frame, and assertion helpers for browser integration checks.
namespace looprailTest {
  export function check(cond: unknown, msg: string): asserts cond {
    if (!cond) throw new Error(msg);
  }

  export function tick(ms = 30): Promise<void> {
    return new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  export function frame(): Promise<void> {
    if (typeof requestAnimationFrame === 'function') {
      return new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      });
    }
    return tick(16);
  }

  export async function until<T>(
    pred: () => T,
    label: string,
    timeoutMs = 3000,
  ): Promise<NonNullable<T>> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const value = pred();
      if (value) return value as NonNullable<T>;
      if (Date.now() >= end) throw new Error(`timed out waiting for ${label}`);
      await tick(10);
    }
  }
}

void looprailTest;
