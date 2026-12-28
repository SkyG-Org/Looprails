// live-prelude.ts runs first on a live page in a headless browser, or in a
// jsdom window, in place of the server: a fake EventSource the scenario
// feeds with send and push, which hands the page the run's design,
// window.testDesign, as soon as the page follows it, and a fake fetch that
// keeps the answers and controls the page posts to reply, answers a search
// of content from window.searchRecords (live-search.ts), a brief from
// window.testBriefs, an output.log from window.testOutputs and the state a
// step run saw at its start from window.testStates.
//
// The test that draws the page hands it its fixture as JSON in
// <meta name="looprail-test-live">, a LiveFixture, which this puts on
// window before the page's scripts run. A scenario that fakes more of the
// server reads what the page asks with route. A scenario runs its checks
// with looprailTest.runCheck of the testkit, or on DOMContentLoaded calling
// pass() when every check holds; a thrown error marks the body
// data-failure. It waits with until, never with a fixed sleep.

// LiveMessage is one message of the run's event stream, as the server
// sends it.
interface LiveMessage {
  type: string;
  [field: string]: unknown;
}

// ParityElement is one element front/parity's replay reads: its data-el
// and the facts to read off it, as front/parity.toml names them.
interface ParityElement {
  web: string;
  facts: string[];
}

// LiveSnapshot is the snapshot the server sends a page as it connects.
interface LiveSnapshot extends LiveMessage {
  design?: LooprailDesignEvent | null;
  run?: LooprailRunView;
  steps?: LooprailStepView[];
  requests?: LooprailRequestView[];
  records?: LooprailRecord[];
  states?: LooprailStateView[];
}

// LiveFixture is what the test that drew the page hands it in
// <meta name="looprail-test-live">.
interface LiveFixture {
  // design is the looprail the server sends first.
  design?: LooprailDesignEvent | null;
  // briefs is the text of each brief the design names, by its path.
  briefs?: Record<string, string>;
  // views is the views part of a run that keeps state, as the Simple
  // page's changes draw it, with 987654 for its count of changes.
  views?: string;
  // snapshot, records and elements are front/parity's: the snapshot the
  // server sent for a recorded run, every record of it, and what to read.
  snapshot?: LiveSnapshot;
  records?: SearchRecord[];
  elements?: ParityElement[];
  // states is the state each step run saw at its start, by start_state.
  states?: Record<string, unknown>;
  // status is the recorded run of cli's status --web tests, which stands
  // for design and states.
  status?: TestStatusFed;
  // held keeps the design back, as a run that offers to update its files
  // does: the page gets none, and window.heldDesign holds it for the case
  // to send.
  held?: boolean;
  // replay marks the page data-replay, which a check whose reduction
  // LOOPRAIL_BROWSER_REPLAY names reads to run its earlier Chromium
  // assertions too.
  replay?: boolean;
}

// PostedReply is one reply the page posted, without the fields that name
// the reply.
interface PostedReply {
  id?: string;
  values?: unknown;
  [field: string]: unknown;
}

// Routed is what the page asked of the server: is names the reply, as
// answer or control, or what it read of content, as search or output.
interface Routed {
  is: string;
  body: PostedReply | null;
  params: URLSearchParams;
}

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

// LiveFeed stands in for EventSource. The scenario feeds the run's events
// through window.feed; a stream of the Simple page's changes, at view, is
// window.viewFeed, and gets nothing unless the scenario sends it parts.
class LiveFeed {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readonly url: string;
  readyState = LiveFeed.OPEN;
  onerror: ((e?: Event) => void) | null = null;
  private handler: ((e: { data: string }) => void) | null = null;

  constructor(url: string | URL) {
    this.url = String(url);
    if (!this.url.startsWith('view')) window.feed = this;
    else window.viewFeed = this;
  }

  // The server sends the design first, so the page draws the looprail
  // before the scenario sends anything.
  set onmessage(fn: ((e: { data: string }) => void) | null) {
    this.handler = fn;
    if (fn && window.testDesign && this === window.feed) fn({ data: JSON.stringify({ type: 'design', design: window.testDesign }) });
  }

  get onmessage(): ((e: { data: string }) => void) | null {
    return this.handler;
  }

  close(): void {
    this.readyState = LiveFeed.CLOSED;
  }

  // message delivers e from the server, as the page's handler hears it,
  // and fails while the page has none.
  message(e: { data: string }): void {
    if (!this.handler) throw Error(`the page does not listen to ${this.url}`);
    this.handler(e);
  }

  // error tells the page its stream broke, and fails while the page does
  // not listen for that.
  error(): void {
    if (!this.onerror) throw Error(`the page does not hear ${this.url} break`);
    this.onerror();
  }
}

// testDesign is the design the server sends first, and fails when the
// test gave the page none.
const testDesign = (): LooprailDesignEvent => {
  if (!window.testDesign) throw Error('the test gave the page no design');
  return window.testDesign;
};

// stateRun is the run of state.toml live-state-run.ts sets, and fails
// before it ran.
const stateRun = (): TestStateRun => {
  if (!window.testStateRun) throw Error('live-state-run.ts did not run before this check');
  return window.testStateRun;
};

// liveFeed is the run's event stream the page follows, and fails before
// the page follows one.
const liveFeed = (): LiveFeed => {
  if (!window.feed) throw Error('the page follows no event stream');
  return window.feed;
};

const liveFixture: LiveFixture = (() => {
  const m = document.querySelector<HTMLMetaElement>('meta[name="looprail-test-live"]');
  return m ? (JSON.parse(m.content) as LiveFixture) : {};
})();
if (liveFixture.replay) document.documentElement.dataset.replay = '';
if (liveFixture.status) {
  window.statusFed = liveFixture.status;
  window.testDesign = liveFixture.status.snapshot.design;
}
if (liveFixture.design !== undefined) window.testDesign = liveFixture.design;
if (liveFixture.held) {
  window.heldDesign = window.testDesign;
  window.testDesign = null;
}
window.testBriefs = { ...window.testBriefs, ...liveFixture.briefs };
window.testStates = { ...window.testStates, ...liveFixture.status?.states, ...liveFixture.states };
window.testOutputs = {};
window.testViews = liveFixture.views ?? '';
if (liveFixture.snapshot) window.testSnapshot = liveFixture.snapshot;
if (liveFixture.records) window.testRecords = liveFixture.records;
if (liveFixture.elements) window.testElements = liveFixture.elements;
window.searchRecords = [];
window.searchCap = 10000;

window.requestAnimationFrame = (cb: FrameRequestCallback): number => window.setTimeout(() => cb(performance.now()), 16);
const failed = (message: string): void => {
  if (document.body && !document.body.dataset.failure) document.body.dataset.failure = message;
};
window.addEventListener('error', (e) => failed(`${e.message} at ${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => {
  const reason: unknown = e.reason;
  const message = typeof reason === 'object' && reason !== null && 'message' in reason ? reason.message : '';
  failed(message ? String(message) : String(reason));
});
window.EventSource = LiveFeed as unknown as typeof EventSource;

// searches are the queries of content?of=search the page made.
const searches: URLSearchParams[] = [];
const answers: PostedReply[] = [];
const controls: PostedReply[] = [];

// route names what the page asks of the server with url and init: a reply
// it posts to reply, as answer, control, ask, reflect or stop, with body,
// the post without the fields that name the reply; or what it reads from
// content, as search, note, transcript, lines, output, brief or state, with
// its params.
const route = (url: string, init?: RequestInit): Routed => {
  if (url === 'reply') {
    const { reply, operator, ...body } = JSON.parse(String(init?.body)) as PostedReply & { reply?: string; operator?: string };
    return { is: String(reply === 'operator' ? operator : reply), body, params: new URLSearchParams() };
  }
  if (url.startsWith('content?')) {
    const params = new URLSearchParams(url.slice(8));
    return { is: params.get('of') ?? '', body: null, params };
  }
  return { is: url, body: null, params: new URLSearchParams() };
};

// respond is a response of the fake server: status, and body as its JSON.
const respond = (status: number, body: unknown): Promise<Response> =>
  Promise.resolve({ ok: status === 200, status, json: () => Promise.resolve(body) } as unknown as Response);

window.fetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const r = route(String(input), init);
  if (r.is === 'answer' && r.body) answers.push(r.body);
  if (r.is === 'control' && r.body) controls.push(r.body);
  const param = (k: string): string => r.params.get(k) ?? '';
  if (r.is === 'search') {
    searches.push(r.params);
    const { status, body } = fakeSearch(window.searchRecords, window.searchCap, r.params);
    return respond(status, body);
  }
  if (r.is === 'output') {
    const text = window.testOutputs[param('step')];
    return text === undefined ? respond(404, { error: 'no output.log' }) : respond(200, { output: text });
  }
  if (r.is === 'brief') {
    const text = window.testBriefs[param('path')];
    return text === undefined ? respond(404, { error: 'no such brief' }) : respond(200, { brief: text });
  }
  if (r.is === 'state') {
    const state = window.testStates[param('path')];
    return state === undefined ? respond(404, { error: `no step event names ${param('path')}` }) : respond(200, { state });
  }
  return respond(200, { ok: true });
}) as typeof fetch;

// posted are the answers the page posted, oldest first.
const posted = (): PostedReply[] => answers.slice();

// updates counts the paints of the page, each a looprail-update.
let updates = 0;
document.addEventListener('looprail-update', () => updates++);

// check throws message unless ok holds.
const check: (ok: unknown, message: string) => asserts ok = (ok, message) => {
  if (!ok) throw Error(message);
};
const until = async (ok: () => unknown, what: string): Promise<void> => {
  for (const end = Date.now() + 3000; !ok(); ) {
    if (Date.now() > end) throw Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};
// $ and $$ are the element, or the elements, sel finds in el or the page.
const $ = (sel: string, el?: ParentNode | null): HTMLElement | null => (el || document).querySelector<HTMLElement>(sel);
const $$ = (sel: string, el?: ParentNode | null): HTMLElement[] => [...(el || document).querySelectorAll<HTMLElement>(sel)];
// click dispatches a click on e, and fails when there is none.
const click = (e: Element | null | undefined): void => {
  if (!e) throw Error('nothing to click');
  e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
};

// send delivers one message from the server and waits until the page
// painted it.
const send = async (message: LiveMessage): Promise<void> => {
  await until(() => window.feed, 'the event source');
  const n = updates;
  liveFeed().message({ data: JSON.stringify(message) });
  await until(() => updates > n, `a ${message.type} painted`);
};

// push delivers one message from the server that paints nothing, as a
// record, and waits a frame for its listeners.
const push = async (message: LiveMessage): Promise<void> => {
  await until(() => window.feed, 'the event source');
  liveFeed().message({ data: JSON.stringify(message) });
  await new Promise((resolve) => requestAnimationFrame(resolve));
};

// sendParts delivers one change of the Simple page, the HTML of each of
// parts by its name, to the header of an Expert page served beside it, and
// waits until the header drew each.
const sendParts = async (parts: Record<string, string>): Promise<void> => {
  await until(() => window.viewFeed?.onmessage, 'the view stream');
  const drawn = new Set<string>();
  const mark = (e: Event): void => {
    if (e instanceof CustomEvent) drawn.add(String(e.detail));
  };
  document.addEventListener('looprail-header', mark);
  window.viewFeed?.onmessage?.({ data: JSON.stringify({ parts }) });
  await until(() => Object.keys(parts).every((n) => drawn.has(n)), 'the parts drawn');
  document.removeEventListener('looprail-header', mark);
};

const pass = (): void => {
  if (!document.body.dataset.failure) document.body.dataset.test = 'passed';
};

// MARKDOWN is agent text with each block the page renders, and
// markdownShows checks that box shows it as elements: a table, a nested
// list, a hard break, strikethrough, fenced code and a link that opens in
// a new tab, with the raw HTML as text, the image as its alt text and the
// javascript: link as its text.
const MARKDOWN =
  '**Found** two bugs.\n\n| file | bug |\n|---|---|\n| a.go | nil |\n\n- one\n  - nested\n\nfirst\nsecond ~~old~~\n\n```\nx := 1\n```\n\n' +
  '<b>raw</b> ![chart](http://example.invalid/c.png) [bad](javascript:alert(1)) [doc](https://example.com/doc)';
const markdownShows = (box: Element | null, what: string): void => {
  if (!box) throw Error(`${what} is not there`);
  const missing = ['strong', 'table th', 'td', 'ul ul li', 'br', 's', 'pre code'].filter((sel) => !box.querySelector(sel));
  const links = [...box.querySelectorAll('a')];
  const t = box.textContent ?? '';
  check(
    !missing.length &&
      !box.querySelector('b, img, script') &&
      t.includes('<b>raw</b> chart [bad](javascript:alert(1))') &&
      box.closest('.md') &&
      links.length === 1 &&
      links[0].getAttribute('href') === 'https://example.com/doc' &&
      links[0].target === '_blank' &&
      links[0].rel === 'noopener noreferrer',
    `${what} does not show its Markdown${missing.length ? `, lacking ${missing.join(', ')}` : ''}: ${box.innerHTML.slice(0, 600)}`,
  );
};
