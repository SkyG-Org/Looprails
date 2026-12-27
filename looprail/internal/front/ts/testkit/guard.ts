// Uncaught page error and unhandled rejection collector for browser checks.
namespace looprailTest {
  export interface GuardTarget {
    addEventListener(type: string, listener: EventListener): void;
    removeEventListener(type: string, listener: EventListener): void;
  }

  export interface PageGuard {
    errors(): string[];
    fail(message: string): void;
    pass(): void;
    uninstall(): void;
  }

  export function formatError(err: unknown): string {
    if (err instanceof Error) return err.message;
    if (err && typeof err === 'object' && 'message' in err) {
      const msg = (err as { message: unknown }).message;
      if (typeof msg === 'string' && msg.length > 0) return msg;
    }
    return String(err);
  }

  function formatErrorEvent(ev: Event): string | null {
    const errEv = ev as ErrorEvent;
    const message = typeof errEv.message === 'string' ? errEv.message : '';
    if (/^ResizeObserver loop/.test(message)) return null;
    if (message) {
      return typeof errEv.lineno === 'number' && errEv.lineno > 0
        ? `${message} at ${errEv.lineno}`
        : message;
    }
    return formatError(errEv.error ?? ev.type);
  }

  function formatRejectionEvent(ev: Event): string {
    const rejEv = ev as PromiseRejectionEvent;
    return formatError(rejEv.reason);
  }

  function markFailure(message: string): void {
    if (typeof document !== 'undefined' && document.body && !document.body.dataset.failure) {
      document.body.dataset.failure = message;
    }
  }

  export function installGuard(target: GuardTarget = window): PageGuard {
    const collected: string[] = [];

    const fail = (message: string): void => {
      collected.push(message);
      markFailure(message);
    };

    const onError: EventListener = (ev: Event): void => {
      const msg = formatErrorEvent(ev);
      if (msg !== null) fail(msg);
    };

    const onRejection: EventListener = (ev: Event): void => {
      fail(formatRejectionEvent(ev));
    };

    const flush = (): void => {
      if (collected.length > 0) markFailure(collected[0]);
    };

    target.addEventListener('error', onError);
    target.addEventListener('unhandledrejection', onRejection);
    if (typeof document !== 'undefined' && !document.body) {
      document.addEventListener('DOMContentLoaded', flush, { once: true });
    }

    return {
      errors(): string[] {
        return collected.slice();
      },
      fail,
      pass(): void {
        flush();
        if (typeof document === 'undefined' || !document.body) return;
        if (collected.length === 0 && !document.body.dataset.failure) {
          document.body.dataset.test = 'passed';
        }
      },
      uninstall(): void {
        target.removeEventListener('error', onError);
        target.removeEventListener('unhandledrejection', onRejection);
        if (typeof document !== 'undefined') {
          document.removeEventListener('DOMContentLoaded', flush);
        }
      },
    };
  }

  export function runCheck(fn: () => Promise<void> | void): PageGuard {
    const guard = installGuard();
    const start = (): void => {
      void Promise.resolve()
        .then(() => fn())
        .then(
          () => {
            guard.pass();
          },
          (err: unknown) => {
            guard.fail(formatError(err));
          },
        );
    };
    if (typeof document !== 'undefined' && document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start, { once: true });
    } else {
      start();
    }
    return guard;
  }
}

void looprailTest;
