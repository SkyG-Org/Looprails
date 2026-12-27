// Deterministic mock EventSource for SSE browser integration checks.
namespace looprailTest {
  type EventSourceHandler<E extends Event> = ((this: EventSource, ev: E) => unknown) | null;

  export class MockEventSource {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSED = 2;

    readonly CONNECTING = 0;
    readonly OPEN = 1;
    readonly CLOSED = 2;

    readonly url: string;
    readonly withCredentials: boolean;
    readyState: number = MockEventSource.OPEN;

    onopen: EventSourceHandler<Event> = null;
    onmessage: EventSourceHandler<MessageEvent<string>> = null;
    onerror: EventSourceHandler<Event> = null;

    private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

    constructor(url: string | URL, init?: EventSourceInit) {
      this.url = String(url);
      this.withCredentials = Boolean(init?.withCredentials);
    }

    addEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
      if (!listener) return;
      let set = this.listeners.get(type);
      if (!set) {
        set = new Set<EventListenerOrEventListenerObject>();
        this.listeners.set(type, set);
      }
      set.add(listener);
    }

    removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
      if (!listener) return;
      this.listeners.get(type)?.delete(listener);
    }

    dispatchEvent(event: Event): boolean {
      const self = this as unknown as EventSource;
      if (event.type === 'message' && this.onmessage) {
        this.onmessage.call(self, event as MessageEvent<string>);
      } else if (event.type === 'error' && this.onerror) {
        this.onerror.call(self, event);
      } else if (event.type === 'open' && this.onopen) {
        this.onopen.call(self, event);
      }
      const set = this.listeners.get(event.type);
      if (set) {
        for (const listener of Array.from(set)) {
          if (typeof listener === 'function') {
            listener.call(self, event);
          } else {
            listener.handleEvent(event);
          }
        }
      }
      return !event.defaultPrevented;
    }

    push(event: string, data: unknown): void {
      const payload = typeof data === 'string' ? data : JSON.stringify(data);
      const ev = new MessageEvent<string>(event, { data: payload });
      this.dispatchEvent(ev);
    }

    close(): void {
      this.readyState = MockEventSource.CLOSED;
    }
  }

  export interface MockEventSourceController {
    readonly sources: MockEventSource[];
    latest(match?: string | RegExp): MockEventSource | undefined;
    push(event: string, data: unknown, match?: string | RegExp): void;
    close(match?: string | RegExp): void;
    restore(): void;
  }

  function matchesUrl(url: string, match?: string | RegExp): boolean {
    if (match === undefined) return true;
    if (typeof match === 'string') return url.includes(match);
    return match.test(url);
  }

  export function installMockEventSource(
    onCreate?: (source: MockEventSource) => void,
  ): MockEventSourceController {
    const sources: MockEventSource[] = [];
    const previous = globalThis.EventSource;

    class InstalledMockEventSource extends MockEventSource {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        sources.push(this);
        if (onCreate) onCreate(this);
      }
    }

    globalThis.EventSource = InstalledMockEventSource as unknown as typeof EventSource;

    const latest = (match?: string | RegExp): MockEventSource | undefined => {
      for (let i = sources.length - 1; i >= 0; i--) {
        if (matchesUrl(sources[i].url, match)) return sources[i];
      }
      return undefined;
    };

    return {
      sources,
      latest,
      push(event: string, data: unknown, match?: string | RegExp): void {
        const target = latest(match);
        if (!target) {
          throw new Error(
            match === undefined
              ? 'no MockEventSource instance created'
              : `no MockEventSource matching ${String(match)}`,
          );
        }
        target.push(event, data);
      },
      close(match?: string | RegExp): void {
        for (const source of sources) {
          if (matchesUrl(source.url, match)) source.close();
        }
      },
      restore(): void {
        globalThis.EventSource = previous;
      },
    };
  }
}

void looprailTest;
