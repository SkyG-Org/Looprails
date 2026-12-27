// estimate-tip.ts verifies that the time estimate's explanation shows only in
// its tooltip on keyboard focus or click, hides on Escape even across redraws,
// stays open across redraws, forgets open state when drawn without a tip, and
// closes on outside or second click.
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
    const { $, maybe, tick, until } = looprailTest;
    const { same } = looprailSimpleTest.readData<{ same: UpdatePayload }>();
    await until(() => es.latest(/^view/)?.onmessage, 'view stream');
    await tick(0);

    const eta = (): HTMLElement => $('.time1 [data-eta-tip]');
    const tip = (): HTMLElement => {
      const id = eta().getAttribute('aria-describedby') ?? '';
      const el = document.getElementById(id);
      looprailTest.check(el, `missing tip ${id}`);
      return el;
    };
    const shown = (): boolean => tip().getClientRects().length > 0;

    looprailTest.check(
      (tip().textContent ?? '').includes('Repeat of code'),
      'the estimate has no tip that says where it comes from',
    );
    looprailTest.check(!shown(), 'the tip shows before anything asks for it');
    eta().focus();
    await tick(20);
    looprailTest.check(shown(), 'the keyboard focus does not show the tip');
    eta().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick(20);
    looprailTest.check(!shown(), 'Escape does not hide the tip');

    const hushed: UpdatePayload = {
      ...same,
      parts: { ...same.parts, time: same.parts.time.replace('Excludes', 'Omits') },
    };
    es.push('message', hushed, /^view/);
    await tick(20);
    looprailTest.check(
      (tip().textContent ?? '').includes('Omits'),
      'the time part was not drawn anew while hushed',
    );
    const wrap = eta().closest<HTMLElement>('.etawrap');
    looprailTest.check(
      wrap && wrap.dataset.hush !== undefined && !shown(),
      'the tip Escape hid shows again as the part is drawn anew',
    );
    eta().blur();
    eta().click();
    await tick(20);
    looprailTest.check(
      shown() && eta().getAttribute('aria-expanded') === 'true',
      'a click does not open the tip',
    );

    const plain: UpdatePayload = {
      ...same,
      parts: {
        ...same.parts,
        time: '<section class="time1" aria-label="Time"><p class="eta1">Can’t tell yet</p></section>',
      },
    };
    es.push('message', plain, /^view/);
    await tick(20);
    es.push('message', hushed, /^view/);
    await tick(20);
    looprailTest.check(
      Boolean(maybe('.time1 [data-eta-tip]')) && !shown(),
      'a tip drawn away and back opens by itself',
    );
    eta().click();
    await tick(20);
    looprailTest.check(shown(), 'a click does not open the tip again');

    const changed: UpdatePayload = {
      ...same,
      parts: { ...same.parts, time: same.parts.time.replace('Excludes', 'Leaves out') },
    };
    es.push('message', changed, /^view/);
    await tick(20);
    looprailTest.check(
      (tip().textContent ?? '').includes('Leaves out'),
      'the time part was not drawn anew',
    );
    looprailTest.check(shown(), 'the tip closed as the part was drawn anew');

    $('.clockrow').click();
    await tick(20);
    looprailTest.check(
      !shown() && eta().getAttribute('aria-expanded') === 'false',
      'a click outside does not close the tip',
    );
    eta().click();
    eta().click();
    await tick(20);
    looprailTest.check(!shown(), 'a second click does not close the tip');
  });
})();
