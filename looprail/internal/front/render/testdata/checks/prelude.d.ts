// What live-prelude.ts and live-search.ts leave for the checks after them:
// the parts of the fixture they put on window, and the helpers they put on
// globalThis, which a check calls by its bare name. live-prelude.ts says
// what each helper does.

interface Window {
  feed?: LiveFeed;
  viewFeed?: LiveFeed;
  testDesign?: LooprailDesignEvent | null;
  heldDesign?: LooprailDesignEvent | null;
  testBriefs: Record<string, string>;
  testOutputs: Record<string, string>;
  testStates: Record<string, unknown>;
  testViews: string;
  testSnapshot?: LiveSnapshot;
  testRecords?: SearchRecord[];
  testElements?: ParityElement[];
  testStateRun?: TestStateRun;
  searchRecords: SearchRecord[];
  searchCap: number;
  statusFed?: TestStatusFed;
  stayed?: boolean;
}

// live-search.ts's.
declare var fakeSearch: (records: readonly SearchRecord[], cap: number, params: URLSearchParams) => SearchAnswer;
declare var searchVisited: number;
declare var searchCompared: number;

// live-prelude.ts's.
declare var liveDesign: () => LooprailDesignEvent;
declare var stateRun: () => TestStateRun;
declare var liveFeed: () => LiveFeed;
declare var route: (url: string, init?: RequestInit) => Routed;
declare var posted: () => PostedReply[];
declare var check: (ok: unknown, message: string) => asserts ok;
declare var until: (ok: () => unknown, what: string) => Promise<void>;
declare var $: (sel: string, el?: ParentNode | null) => HTMLElement | null;
declare var $$: (sel: string, el?: ParentNode | null) => HTMLElement[];
declare var click: (e: Element | null | undefined) => void;
declare var send: (message: LiveMessage) => Promise<void>;
declare var push: (message: LiveMessage) => Promise<void>;
declare var sendParts: (parts: Record<string, string>) => Promise<void>;
declare var pass: () => void;
declare var MARKDOWN: string;
declare var markdownShows: (box: Element | null, what: string) => void;
