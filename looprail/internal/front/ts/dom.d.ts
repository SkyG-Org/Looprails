// dom.d.ts declares what dom.js gives a component test written in strict
// TypeScript, *.component.ts: a fresh jsdom window per case, with a fake
// clock, a blocked network and the fixtures the Go test drew.

// Feed is a stand-in EventSource the page follows: the view stream of the
// Simple page's changes, or the run's events render's live-prelude.ts
// fakes.
export interface Feed {
  url: string;
  onmessage: (e: { data: string }) => void;
}

// ComponentWindow is the window a case runs in, with the streams the page
// opened and the root of its scripts.
export type ComponentWindow = Window &
  typeof globalThis & {
    viewFeed: Feed;
    feed: Feed;
    looprail: typeof looprail;
  };

// Case is what a case gets: the window, its document, and tick, which
// moves the fake clock on by ms and fails on a page error.
export interface Case {
  w: ComponentWindow;
  document: Document;
  tick(ms: number): Promise<void>;
}

// page runs html, a generated page, in a fresh window width wide, at
// query in its address, and run against it.
export function page(html: string, run: (c: Case) => unknown, width?: number, definition?: unknown, query?: string): Promise<void>;

// live runs the fixture file name, at query when given, as page does.
export function live(name: string, run: (c: Case) => unknown, width?: number, query?: string): Promise<void>;

// fixtures are what the Go test drew, by name.
export const fixtures: Record<string, unknown>;

// Ship is what ship gives a case on the Expert fixture: replies to reply
// wait in posts until answer gives the server's response.
export interface Ship {
  w: ComponentWindow;
  $(selector: string): HTMLElement | null;
  button(label: string, root?: ParentNode | null): HTMLButtonElement | undefined;
  edit(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void;
  posts: unknown[];
  send(message: unknown): Promise<void>;
  answer(status: number, body: unknown): Promise<void>;
  tick(ms: number): Promise<void>;
}

// ship runs run on the generated Expert fixture, holding its replies.
export function ship(run: (s: Ship) => unknown): Promise<void>;
