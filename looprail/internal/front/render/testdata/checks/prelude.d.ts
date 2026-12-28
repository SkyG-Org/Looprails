// What ../live-prelude.js, which runs first on a live page in place of the
// server, gives the strict checks of this folder that run after it: its
// helpers and what it keeps of what the page asked. Each is a top-level
// binding of the prelude, which the checks share as classic scripts of one
// page.

// Route is what the page asked of the server, as the prelude's route
// names it: a reply it posted, by its kind, with the body that names no
// reply, or what it read from content, by its of, with the params.
interface PreludeRoute {
  is: string | null;
  // biome-ignore lint/suspicious/noExplicitAny: a reply's body is any JSON the page posts
  body: any;
  params: URLSearchParams;
}

// check throws message unless ok holds.
declare function check(ok: unknown, message: string): asserts ok;
// until waits, on the page's clock, until ok holds, and fails naming what
// after three seconds.
declare function until(ok: () => unknown, what: string): Promise<void>;
declare function $(selector: string, root?: ParentNode | null): HTMLElement | null;
declare function $$(selector: string, root?: ParentNode | null): HTMLElement[];
// click dispatches a click on e, and fails when there is none.
declare function click(e: Element | null | undefined): void;
// send delivers one message from the server and waits until the page
// painted it; push delivers one that paints nothing and waits a frame.
declare function send(message: unknown): Promise<void>;
declare function push(message: unknown): Promise<void>;
// sendParts delivers one change of the Simple page, the HTML of each part
// by its name, and waits until the header drew each.
declare function sendParts(parts: Record<string, string>): Promise<void>;
// pass marks the body passed unless a check failed.
declare function pass(): void;
// posted are the answers the page posted to reply, oldest first.
// biome-ignore lint/suspicious/noExplicitAny: an answer is any JSON the page posts
declare function posted(): any[];
declare function route(url: string, init?: { body: string }): PreludeRoute;
declare function respond(status: number, body: unknown): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
// updates counts the page's looprail-update events.
declare let updates: number;
// searches are the queries the page made of the records search.
declare const searches: URLSearchParams[];
// controls are the controls the page posted, oldest first.
// biome-ignore lint/suspicious/noExplicitAny: a control is any JSON the page posts
declare const controls: any[];
// MARKDOWN is agent text with each block the page renders, and
// markdownShows checks that box shows it as elements.
declare const MARKDOWN: string;
declare function markdownShows(box: Element | null, what: string): void;
