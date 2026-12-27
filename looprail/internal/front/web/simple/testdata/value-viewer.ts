// value-viewer.ts verifies Run details value chips, modal tree viewer,
// Expand/Collapse all, secret masking & Reveal, Copy, live update preservation,
// and focus restoration on close.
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
    const chip = (name: string): HTMLElement =>
      $(`#run-details .jv-chip[data-name="${name}"]`);
    const maybeDlg = (): HTMLElement | null => maybe('dialog.jv-dlg[open]');
    const dlg = (): HTMLElement => $('dialog.jv-dlg[open]');
    const folds = (): HTMLDetailsElement[] =>
      $$('details.jt-n', dlg()) as HTMLDetailsElement[];
    const button = (cls: string): HTMLElement => $(`.${cls}`, dlg());

    const runDetails = $('details#run-details') as HTMLDetailsElement;
    runDetails.open = true;
    await tick(50);

    const inlineVal = maybe('#run-details .jv-line');
    looprailTest.check(
      inlineVal && inlineVal.textContent === 'fix-login',
      'a short value does not show inline',
    );
    looprailTest.check(
      (chip('body').textContent ?? '').length <= 81,
      'a long value has no chip, or its line is longer than 80',
    );
    chip('config').focus();
    chip('config').click();
    await tick(50);
    looprailTest.check(
      Boolean(maybeDlg()) && dlg().matches(':modal') && Boolean(maybe('.jt-tree', dlg())),
      'the chip opened no viewer with a tree',
    );
    const labelId = dlg().getAttribute('aria-labelledby') ?? '';
    looprailTest.check(
      document.getElementById(labelId)?.textContent === 'config',
      'the viewer is not named by the value',
    );
    looprailTest.check(!dlg().innerText.includes('s3cret'), 'the viewer shows a secret');
    const expand = button('jv-expand');
    looprailTest.check(
      !expand.hidden && !folds().every((d) => d.open),
      'no Expand all, or nothing to expand',
    );
    expand.click();
    await tick(50);
    looprailTest.check(
      folds().every((d) => d.open) && expand.textContent === 'Collapse all',
      'Expand all left a fold closed',
    );
    looprailTest.check(!dlg().innerText.includes('s3cret'), 'Expand all revealed a secret');

    const copied: string[] = [];
    looprailSimpleTest.installClipboard(copied);
    button('jv-copy').click();
    await tick(50);
    looprailTest.check(
      copied.length === 1 && !copied[0].includes('s3cret') && copied[0].includes('db.internal'),
      `Copy copied ${copied[0] ?? ''}`,
    );

    const open = dlg();
    sendDetails(changed);
    await tick(50);
    looprailTest.check(
      ($('details#run-details').textContent ?? '').includes('last set by build'),
      'the card was not swapped',
    );
    looprailTest.check(
      maybeDlg() === open && folds().every((d) => d.open),
      'the update closed or reset the viewer',
    );
    $('.jv-close', open).click();
    await tick(20);
    looprailTest.check(!maybeDlg() && !open.isConnected, 'Close left the viewer open');
    const active = document.activeElement;
    looprailTest.check(
      active === chip('config'),
      `the focus did not go back to the chip drawn since, but to ${active ? active.outerHTML.slice(0, 200) : 'none'} of ${$$('.jv-chip[data-name="config"]').length} open ${($('details#run-details') as HTMLDetailsElement).open}`,
    );

    chip('body').click();
    await tick(50);
    looprailTest.check(
      Boolean(maybeDlg()) &&
        Boolean(maybe('pre.jv-text', dlg())) &&
        (dlg().textContent ?? '').includes('a long body of text') &&
        button('jv-expand').hidden,
      'text does not show as text',
    );
    button('jv-close').click();
    await tick(50);

    looprailTest.check(
      chip('api_key').textContent === '••••',
      `a secret's chip shows ${chip('api_key').textContent ?? ''}`,
    );
    chip('api_key').click();
    await tick(50);
    const sec = maybe('details.jt-sec', dlg()) as HTMLDetailsElement | null;
    looprailTest.check(
      sec && !sec.open && !dlg().innerText.includes('s3cret-key'),
      'a secret shows in the viewer',
    );
    copied.length = 0;
    button('jv-copy').click();
    await tick(50);
    looprailTest.check(copied[0] === '••••', `Copy of a secret copied ${copied[0] ?? ''}`);
    $('summary', sec).click();
    await tick(50);
    looprailTest.check(dlg().innerText.includes('s3cret-key'), 'Reveal shows nothing');
    button('jv-close').click();
    await tick(50);
    chip('api_key').click();
    await tick(50);
    looprailTest.check(
      !dlg().innerText.includes('s3cret-key'),
      'the viewer opened again shows the secret revealed before',
    );
    button('jv-close').click();
  });
})();
