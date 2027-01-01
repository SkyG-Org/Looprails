// look gives the page another look within its load, for a check that
// asserts the same page at several sizes or themes: it does not reload.
namespace looprailTest {
  export interface Look {
    // width and height are the page's viewport, as ExactViewport sets it.
    width: number;
    height: number;
    // dark emulates prefers-color-scheme: dark, and still
    // prefers-reduced-motion: reduce; each is off when not set.
    dark?: boolean;
    still?: boolean;
  }

  interface LookHost {
    looprailTestLook?: (look: string) => void;
    looprailTestLooked?: () => void;
    looprailTestLooking?: boolean;
  }

  // look asks the harness for l and resolves once the page has it, as
  // after a resize of the window: the harness waits for two of its frames,
  // so it has heard the resize and the media's changes, and its resize
  // observers have run. While look waits, looprailTestLooking tells the
  // harness that the load's budget ran out on the wait, not on the page. It
  // rejects in a page no harness gives looks.
  export async function look(l: Look): Promise<void> {
    const host = window as unknown as LookHost;
    const ask = host.looprailTestLook;
    if (!ask) throw new Error('the harness gives this page no looks');
    // What the page has left to do, as a history traversal it started, runs
    // first: the harness draws the page with its virtual time paused.
    await tick();
    host.looprailTestLooking = true;
    try {
      await new Promise<void>((resolve) => {
        host.looprailTestLooked = () => {
          delete host.looprailTestLooked;
          resolve();
        };
        ask(JSON.stringify(l));
      });
    } finally {
      host.looprailTestLooking = false;
    }
  }

  // name is how a failure names the look l.
  export function lookName(l: Look): string {
    return `${l.width}x${l.height}${l.dark ? ' dark' : ''}${l.still ? ' still' : ''}`;
  }

  // eachLook gives the page each of looks in turn, and runs fn at each,
  // one after another, for a check of the same page at several sizes or
  // themes in one load. A failure names the look it failed at.
  export async function eachLook(looks: Look[], fn: (l: Look) => Promise<void> | void): Promise<void> {
    for (const l of looks) {
      await look(l);
      try {
        await fn(l);
      } catch (err) {
        throw new Error(`${lookName(l)}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
}

void looprailTest;
