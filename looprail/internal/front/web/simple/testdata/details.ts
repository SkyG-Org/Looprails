// details.ts checks that the Run details card is closed until a person
// opens it, and stays open or closed as a person left it as it is swapped
// for a new one; that the header's +N chip opens every input of the run in
// a modal of its own, a secret's masked, with no move of the page, a chip
// in it opening the viewer over it; and that the open card fits a phone's
// width.
{
  const views = simpleTest.streams();
  const send = (html: string): void =>
    simpleTest.change(views, { parts: { details: html }, title: 'demo', icon: '', end: '', needs: 0 });

  looprailTest.runCheck(async () => {
    const { $, $$, maybe, tick } = looprailTest;
    await simpleTest.settled();
    const card = () => $('details#run-details') as HTMLDetailsElement;
    looprailTest.check(!card().open, 'the card is not drawn closed');
    const more = $('.inchip.more');
    looprailTest.check(more.textContent === '+3', 'no +3 chip');
    looprailTest.check(!($('.inchips').textContent ?? '').includes('hunter2'), 'a chip shows the secret');
    $('.fold[data-fold="inputs"]').click();
    await tick(50);
    const y = scrollY;
    more.click();
    await tick(50);
    const dlg = maybe('dialog.jv-dlg[open]');
    looprailTest.check(dlg && !card().open && scrollY === y && !location.hash, '+3 did not open the inputs in a modal of their own, or moved the page');
    const names = $$('dt', dlg).map((d) => d.textContent);
    looprailTest.check(
      names.length === 6 && !dlg.innerText.includes('hunter2') && dlg.innerText.includes('••••'),
      `the modal shows ${names}: ${dlg.innerText}`,
    );
    $('.jv-chip[data-name="config"]', dlg).click();
    await tick(50);
    const all = $$('dialog.jv-dlg[open]');
    looprailTest.check(all.length === 2 && maybe('.jt-tree', all[1]), 'a chip in the modal did not open the viewer over it');
    $('.jv-close', all[1]).click();
    $('.jv-close', dlg).click();
    await tick(20);
    looprailTest.check(
      document.activeElement === $('.inchip.more'),
      `the focus did not go back to +3, but to ${document.activeElement?.outerHTML.slice(0, 200)}`,
    );
    card().open = true;
    await tick(50);
    const before = card();
    send(simpleTest.need(simpleTest.fixture().details, 'details'));
    await tick(50);
    looprailTest.check(card() !== before && (card().textContent ?? '').includes('last set by build'), 'the card was not swapped');
    looprailTest.check(card().open, 'the card closed as it was swapped');
    looprailTest.check(document.documentElement.scrollWidth <= innerWidth, `the page is ${document.documentElement.scrollWidth}px wide`);
    card().open = false;
    await tick(50);
    send(before.outerHTML);
    await tick(50);
    looprailTest.check(!card().open, 'a card closed again opened as it was swapped');
  });
}
