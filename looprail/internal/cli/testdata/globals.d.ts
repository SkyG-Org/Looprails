// Declarations for fixtures injected by statusweb_parity_test.go,
// render/testdata/checks/live-prelude.ts, and the Expert page's looprail namespace.
interface StatusFailureInfo {
  log?: string;
}

interface StatusRequest {
  failure?: StatusFailureInfo;
}

interface StatusSnapshot {
  type: string;
  requests?: StatusRequest[];
}

interface StatusFed {
  snapshot: StatusSnapshot;
  records: unknown[];
  views: string;
}

interface Window {
  statusFed: StatusFed;
  searchRecords: unknown[];
  stayed?: boolean;
}

declare function send(message: { type: string }): Promise<void>;
declare function posted(): unknown[];

declare namespace looprail.records {
  function summary(k: string, loop: number): string;
}

declare namespace looprail.state {
  function tracing(): { entry: string; path: string } | null;
}
