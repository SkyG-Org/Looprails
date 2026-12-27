// Ambient declarations for live-prelude.js and page namespaces used by the
// Simple page's browser integration checks.

interface PreludeRoute {
  is: string | null;
  body: unknown;
  params: URLSearchParams;
}

interface PreludeResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

interface PostedAnswer {
  id?: string;
  values?: unknown;
  authorize?: unknown;
}

interface Window {
  testDesign?: unknown;
  testBriefs?: Record<string, string>;
}

declare const controls: unknown[];
declare function send(message: Record<string, unknown>): Promise<void>;
declare function sendParts(parts: Record<string, string>): Promise<void>;
declare function posted(): PostedAnswer[];
declare function route(url: string, init?: { body?: string }): PreludeRoute;
declare function respond(status: number, body: unknown): Promise<PreludeResponse>;

declare namespace looprail.modal {
  interface Handle {
    ov: HTMLElement;
    sheet: HTMLElement;
    head: HTMLElement;
    body: HTMLElement;
    foot: HTMLElement;
    open(): boolean;
    close(): void;
  }

  const queue: ReadonlySet<string>;
  function openName(): string | null;
  function open(): Handle | null;
  function make(opts: { el: string; size?: string }): Handle;
}

declare namespace looprail.format {
  function dayTime(iso: string): string;
}
