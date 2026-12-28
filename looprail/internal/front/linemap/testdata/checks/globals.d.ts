// Declarations the line map's checks share: what one check script leaves
// on the window for the next, as any.ts runs what keys.ts sets.
interface Window {
  afterAny?: () => Promise<void>;
}
