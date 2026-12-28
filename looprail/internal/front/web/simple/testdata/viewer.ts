// viewer.ts checks that a long value of the Run details card is a chip
// that opens the value viewer, a native modal: a tree with its folds,
// Expand all and Copy, its secrets masked, which a live update of the card
// leaves open and as it was, and Close gives the focus back to the chip
// drawn since. A value its line holds shows inline, text shows as text,
// and a secret's value shows the mask on its chip and under Reveal in the
// viewer.
{
  const copied: string[] = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText(t: string): Promise<void> {
        copied.push(t);
        return Promise.resolve();
      },
    },
  });
  const views = simpleTest.streams();

  looprailTest.runCheck(async () => {
    const { $, maybe, tick } = looprailTest;
    await simpleTest.settled();
    const card = () => $('details#run-details') as HTMLDetailsElement;
    const chip = (name: string) => $(`#run-details .jv-chip[data-name="${name}"]`);
    const dlg = () => maybe('dialog.jv-dlg[open]') as HTMLDialogElement | null;
    const open = (): HTMLDialogElement => {
      const d = dlg();
      looprailTest.check(d, 'no viewer is open');
      return d;
    };
    const folds = () => Array.from(open().querySelectorAll<HTMLDetailsElement>('details.jt-n'));
    const button = (cls: string) => $(`.${cls}`, open());
    card().open = true;
    await tick(50);
    looprailTest.check(maybe('#run-details .jv-line')?.textContent === 'fix-login', 'a short value does not show inline');
    looprailTest.check(chip('body').textContent.length <= 81, 'a long value has no chip, or its line is longer than 80');
    chip('config').focus();
    chip('config').click();
    await tick(50);
    looprailTest.check(open().matches(':modal') && maybe('.jt-tree', open()), 'the chip opened no modal viewer with a tree');
    looprailTest.check(document.getElementById(open().getAttribute('aria-labelledby') ?? '')?.textContent === 'config', 'the viewer is not named by the value');
    looprailTest.check(!open().innerText.includes('s3cret'), 'the viewer shows a secret');
    const expand = button('jv-expand');
    looprailTest.check(!expand.hidden && !folds().every((d) => d.open), 'no Expand all, or nothing to expand');
    expand.click();
    await tick(50);
    looprailTest.check(folds().every((d) => d.open) && expand.textContent === 'Collapse all', 'Expand all left a fold closed');
    looprailTest.check(!open().innerText.includes('s3cret'), 'Expand all revealed a secret');
    button('jv-copy').click();
    await tick(50);
    looprailTest.check(copied.length === 1 && !copied[0].includes('s3cret') && copied[0].includes('db.internal'), `Copy copied ${copied[0]}`);
    const was = open();
    simpleTest.change(views, {
      parts: { details: simpleTest.need(simpleTest.fixture().details, 'details') },
      title: 'demo',
      icon: '',
      end: '',
      needs: 0,
    });
    await tick(50);
    looprailTest.check((card().textContent ?? '').includes('last set by build'), 'the card was not swapped');
    looprailTest.check(dlg() === was && folds().every((d) => d.open), 'the update closed or reset the viewer');
    $('.jv-close', was).click();
    await tick(20);
    looprailTest.check(!dlg() && !was.isConnected, 'Close left the viewer open');
    looprailTest.check(
      document.activeElement === chip('config'),
      `the focus did not go back to the chip drawn since, but to ${document.activeElement?.outerHTML.slice(0, 200)}`,
    );
    chip('body').click();
    await tick(50);
    looprailTest.check(
      maybe('pre.jv-text', open()) && (open().textContent ?? '').includes('a long body of text') && button('jv-expand').hidden,
      'text does not show as text',
    );
    button('jv-close').click();
    await tick(50);
    looprailTest.check(chip('api_key').textContent === '••••', `a secret's chip shows ${chip('api_key').textContent}`);
    chip('api_key').click();
    await tick(50);
    const sec = maybe('details.jt-sec', open()) as HTMLDetailsElement | null;
    looprailTest.check(sec && !sec.open && !open().innerText.includes('s3cret-key'), 'a secret shows in the viewer');
    copied.length = 0;
    button('jv-copy').click();
    await tick(50);
    looprailTest.check(copied[0] === '••••', `Copy of a secret copied ${copied[0]}`);
    $('summary', sec).click();
    await tick(50);
    looprailTest.check(open().innerText.includes('s3cret-key'), 'Reveal shows nothing');
    button('jv-close').click();
    await tick(50);
    chip('api_key').click();
    await tick(50);
    looprailTest.check(!open().innerText.includes('s3cret-key'), 'the viewer opened again shows the secret revealed before');
    button('jv-close').click();
  });
}
