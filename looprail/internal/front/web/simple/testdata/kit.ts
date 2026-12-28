// kit.ts is what the Simple page's browser checks share beside the
// testkit: the data a test drew for its check, the page's streams, which it
// keeps as they open, and a box's place in the window.
namespace simpleTest {
  let drawn: SimpleFixture | undefined;

  // fixture is what the test drew on the server, as JSON in the page's
  // <meta name="looprail-test-fixture">.
  export function fixture(): SimpleFixture {
    if (!drawn) {
      const m = document.querySelector<HTMLMetaElement>('meta[name="looprail-test-fixture"]');
      if (!m) throw new Error('the test put no <meta name="looprail-test-fixture"> on the page');
      drawn = JSON.parse(m.content) as SimpleFixture;
    }
    return drawn;
  }

  // need is a part of the fixture the check cannot go without.
  export function need<T>(value: T | undefined, what: string): T {
    if (value === undefined) throw new Error('the fixture has no ' + what);
    return value;
  }

  // streams stands in for the page's EventSource before its scripts run:
  // each stream it opens is kept, and feeds what the check pushes.
  export function streams(): looprailTest.MockEventSourceController {
    return looprailTest.installMockEventSource();
  }

  // view is the view stream the page follows last.
  export function view(c: looprailTest.MockEventSourceController): looprailTest.MockEventSource {
    const s = c.latest(/^view/);
    if (!s) throw new Error('the page follows no view stream');
    return s;
  }

  // change sends u on the view stream the page follows.
  export function change(c: looprailTest.MockEventSourceController, u: unknown): void {
    c.push('message', u, /^view/);
  }

  // box is where e is in the window.
  export function box(e: Element | string): DOMRect {
    return (typeof e === 'string' ? looprailTest.$(e) : e).getBoundingClientRect();
  }

  // shown says e is laid out in the page.
  export function shown(e: Element | null): boolean {
    return !!e && e.getClientRects().length > 0;
  }

  // notWide fails when the page is wider than its window.
  export function notWide(what: string): void {
    const w = document.documentElement.clientWidth;
    looprailTest.check(
      document.documentElement.scrollWidth <= w,
      `${what} is ${document.documentElement.scrollWidth}px wide in ${w}`,
    );
  }

  // settled waits for the page's own scripts to start after
  // DOMContentLoaded.
  export function settled(ms = 0): Promise<void> {
    return looprailTest.tick(ms);
  }
}

void simpleTest;
