// replay-update.ts verifies that an initial update matching server-rendered
// HTML swaps no part, and a subsequent change replaces only the changed part.
(() => {
  const es = looprailTest.installMockEventSource();

  interface UpdatePayload {
    parts: Record<string, string>;
    title: string;
    icon: string;
    end: string;
    needs: number;
  }

  looprailTest.runCheck(async () => {
    const { $, $$, tick, until } = looprailTest;
    const { same } = looprailSimpleTest.readData<{ same: UpdatePayload }>();
    await until(() => es.latest(/^view/)?.onmessage, 'view stream');
    await tick(0);

    const swapped: string[] = [];
    const watch = new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.target instanceof HTMLElement && m.target.dataset.part) {
          swapped.push(m.target.dataset.part);
        }
      }
    });
    const parts = $$('[data-part]');
    looprailTest.check(parts.length >= 8, `the page draws ${parts.length} parts`);
    for (const p of parts) watch.observe(p, { childList: true });
    const first = $('[data-part="now"]').firstElementChild;
    es.push('message', same, /^view/);
    await tick(50);
    looprailTest.check(swapped.length === 0, `the first change swapped ${swapped.join(', ')}`);

    const changed: UpdatePayload = {
      ...same,
      parts: { ...same.parts, now: '<p>swapped in</p>' },
    };
    es.push('message', changed, /^view/);
    await tick(50);
    looprailTest.check(
      $('[data-part="now"]').firstElementChild !== first && swapped.join() === 'now',
      `the change swapped ${swapped.join(', ')}`,
    );
    watch.disconnect();
  });
})();
