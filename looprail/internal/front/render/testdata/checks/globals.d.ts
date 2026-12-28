// Declarations for the strict TypeScript checks of the live page in
// Chromium: what ../live-prelude.js, which stands in for the server and
// runs before them, defines, and the parts of the page's own looprail
// namespace the checks call.

// send feeds one of the run's events and waits until the page painted it;
// posted is the answers the page posted, without the fields that name the
// reply.
declare function send(message: unknown): Promise<void>;
declare function posted(): Record<string, unknown>[];

declare namespace looprail.modal {
  function openName(): string;
  const queue: { has(name: string): boolean };
}
