// run-details.ts verifies the Run details card's open/closed preservation
// across swaps and the header's +N chip modal of every input at phone width.
(() => {
  const es = looprailTest.installMockEventSource();

  looprailTest.runCheck(async () => {
    const { $, $$, maybe, tick, until } = looprailTest;
    const { changed } = looprailSimpleTest.readData<{ changed: string }>();
    await until(() => es.latest(/^view/)?.onmessage, 'view stream');
    await tick(0);

    const sendDetails = (html: string): void => {
      es.push(
        'message',
        { parts: { details: html }, title: 'demo', icon: '', end: '', needs: 0 },
        /^view/,
      );
    };
    const card = (): HTMLDetailsElement => $('details#run-details') as HTMLDetailsElement;

    looprailTest.check(!card().open, 'the card is not drawn closed');
    const more = maybe('.inchip.more');
    looprailTest.check(more && more.textContent === '+3', 'no +3 chip');
    looprailTest.check(
      !($('.inchips').textContent ?? '').includes('hunter2'),
      'a chip shows the secret',
    );
    $('.fold[data-fold="inputs"]').click();
    await tick(50);
    const y = window.scrollY;
    more.click();
    await tick(50);
    const dlg = maybe('dialog.jv-dlg[open]');
    looprailTest.check(
      dlg && !card().open && window.scrollY === y && !location.hash,
      '+3 did not open the inputs in a modal of their own, or moved the page',
    );
    const names = $$('dt', dlg).map((d) => d.textContent ?? '');
    looprailTest.check(
      names.length === 6 && !dlg.innerText.includes('hunter2') && dlg.innerText.includes('••••'),
      `the modal shows ${names.join(',')}: ${dlg.innerText}`,
    );
    $('.jv-chip[data-name="config"]', dlg).click();
    await tick(50);
    const all = $$('dialog.jv-dlg[open]');
    looprailTest.check(
      all.length === 2 && Boolean(maybe('.jt-tree', all[1])),
      'a chip in the modal did not open the viewer over it',
    );
    $('.jv-close', all[1]).click();
    $('.jv-close', dlg).click();
    await tick(20);
    const active = document.activeElement;
    looprailTest.check(
      active === maybe('.inchip.more'),
      `the focus did not go back to +3, but to ${active ? active.outerHTML.slice(0, 200) : 'none'}`,
    );

    card().open = true;
    await tick(50);
    const before = card();
    sendDetails(changed);
    await tick(50);
    looprailTest.check(
      card() !== before && (card().textContent ?? '').includes('last set by build'),
      'the card was not swapped',
    );
    looprailTest.check(card().open, 'the card closed as it was swapped');
    looprailTest.check(
      document.documentElement.scrollWidth <= window.innerWidth,
      `the page is ${document.documentElement.scrollWidth}px wide`,
    );
    card().open = false;
    await tick(50);
    sendDetails(before.outerHTML);
    await tick(50);
    looprailTest.check(!card().open, 'a card closed again opened as it was swapped');
  });
})();
