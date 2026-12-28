// Declarations for what web/simple's browser tests put on the Simple page
// before its scripts, the fixture kit.ts reads and the looprail design.ts
// puts on window.testDesign, for render's live-prelude.ts,
// which the checks of the Expert page's modals and of the Expert page
// served beside it run after, and for the parts of the page's own looprail
// namespace the checks call.

// SimpleUpdate is a change of the page's view stream, as simple.Update
// sends it.
interface SimpleUpdate {
  parts: Record<string, string>;
  title: string;
  icon: string;
  end: string;
  needs: number;
  asking?: string;
}

// SimpleFixture is what a test drew on the server for its check: changes
// to send, and the parts they draw.
interface SimpleFixture {
  // details is the Run details card drawn anew.
  details?: string;
  // open, shut and other are the changes of a stop pinned, of none, and
  // of another stop.
  open?: SimpleUpdate;
  shut?: SimpleUpdate;
  other?: SimpleUpdate;
  // later is the change once a third update of the operator came.
  later?: SimpleUpdate;
  // same is the first change, which draws the page as it is.
  same?: SimpleUpdate;
  // heads are the header drawn anew under a second and a third title.
  heads?: string[];
  // to and title are the view of the Expert page a press opens, and
  // views the selector the Simple page's change draws.
  to?: string;
  title?: string;
  views?: string;
}

interface Window {
  testDesign?: unknown;
  testBriefs?: Record<string, string>;
  // went is whether a click on the selector's Expert went on to the
  // Expert page.
  went?: boolean | null;
}

// What live-prelude.ts defines: send feeds the run's events and waits
// until the page painted one, posted is the answers the page posted, and
// sendParts feeds the Simple page's changes to the Expert page's header.
declare function send(message: unknown): Promise<void>;
declare function posted(): { id?: string; values?: unknown; authorize?: unknown }[];
declare function sendParts(parts: Record<string, string>): Promise<void>;

declare namespace looprail.modal {
  function make(opts: LooprailModalOptions): LooprailModalPart | null;
  function open(): LooprailModalPart | null;
  function openName(): string;
  const queue: { has(name: string): boolean };
}

declare namespace looprail.format {
  function dayTime(at: string | number | Date): string;
}
