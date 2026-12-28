// theme.ts drives the Theme dialog of a served Simple page, whose server
// printed the style moss on <html> and refuses the second save: a native
// button opens it with the focus on Mode, under the button and
// right-aligned to it on a desktop, a sheet across the bottom of a phone
// with 44px controls; a change shows at once, and a refused save says why
// and keeps the choice. It leaves an old looprail-theme of the sun and
// moon button in the browser before the head script runs, which a served
// page does not take, and the page saves nothing in the browser.
try {
  localStorage.setItem('looprail-theme', 'dark');
} catch {
  // a browser that keeps nothing has no old theme either
}
looprailTest.installMockEventSource();

looprailTest.runCheck(async () => {
  const { $, $$, until } = looprailTest;
  await simpleTest.settled(50);
  const root = document.documentElement;
  const btn = $('#theme-open');
  const dlg = $('#theme-dialog') as HTMLDialogElement;
  const status = $('[data-thm-status]');
  const select = (choice: string) => $(`#thm-${choice}`) as HTMLSelectElement;
  const narrow = innerWidth <= 480;
  looprailTest.check(
    !root.dataset.theme && root.dataset.palette === 'moss',
    `the page took ${root.dataset.theme} ${root.dataset.palette} over what the server printed`,
  );
  looprailTest.check(
    btn instanceof HTMLButtonElement && btn.type === 'button' && btn.getAttribute('aria-label') === 'Theme' && btn.getAttribute('aria-haspopup') === 'dialog',
    `the Theme button is ${btn.outerHTML}`,
  );
  looprailTest.check($$('.theme-toggle, [data-theme-toggle], svg.moon, svg.sun').length === 0, 'the sun and moon button is still on the page');
  const b = btn.getBoundingClientRect();
  looprailTest.check(b.height >= 40 && b.width >= 44, `the Theme button is ${b.width}x${b.height}`);
  btn.focus();
  btn.click();
  looprailTest.check(
    dlg.open && document.activeElement === select('mode') && btn.getAttribute('aria-expanded') === 'true',
    'the dialog did not open with focus on Mode',
  );
  looprailTest.check(
    select('mode').value === 'auto' && select('style').value === 'moss' && select('vision').value === 'none',
    `the dialog shows ${select('mode').value} ${select('style').value} ${select('vision').value}`,
  );
  looprailTest.check(status.textContent === '', `before any change the status says ${status.textContent}`);
  for (const an of dlg.getAnimations()) an.finish();
  const d = dlg.getBoundingClientRect();
  const w = root.clientWidth;
  if (narrow) {
    looprailTest.check(
      Math.abs(d.left) <= 1 && Math.abs(d.right - w) <= 1 && Math.abs(d.bottom - root.clientHeight) <= 1,
      `at ${innerWidth}px the dialog is no bottom sheet: ${JSON.stringify(d)}`,
    );
    for (const e of $$('#theme-dialog select, #theme-dialog button')) {
      const r = e.getBoundingClientRect();
      looprailTest.check(r.height >= 44 && r.width >= 44, `${e.outerHTML.slice(0, 60)} is ${r.width}x${r.height}`);
    }
  } else {
    looprailTest.check(
      Math.abs(d.width - 21.5 * 16) <= 2 && d.top >= b.bottom && Math.abs(d.right - b.right) <= 2,
      `the dialog is not under the button, right-aligned to it: ${JSON.stringify(d)} under ${JSON.stringify(b)}`,
    );
  }
  simpleTest.notWide('the page');
  looprailTest.check($$('.thm-sw i').length === 17, `the swatches are ${$$('.thm-sw i').length}`);

  const pick = (choice: string, value: string): void => {
    select(choice).value = value;
    select(choice).dispatchEvent(new Event('change', { bubbles: true }));
  };
  pick('mode', 'dark');
  looprailTest.check(
    root.dataset.theme === 'dark' && $('#thm-mode-hint').textContent === 'Stays dark, whatever the device does.',
    'Dark did not show at once',
  );
  await until(() => status.dataset.state === 'saved', `the save of Dark: ${status.textContent}`);
  pick('vision', 'deuteranopia');
  looprailTest.check(root.dataset.vision === 'deuteranopia', 'Deuteranopia did not show at once');
  await until(() => status.dataset.state === 'error', `the refused save: ${status.textContent}`);
  looprailTest.check(
    String(status.textContent) ===
      'Not saved: ~/.looprail/config.toml is managed and read-only: root owns it, and looprail never writes it. This tab keeps your choice.',
    `the status says ${status.textContent}`,
  );
  looprailTest.check(root.dataset.vision === 'deuteranopia' && root.dataset.theme === 'dark', 'the refused save dropped the choice');
  looprailTest.check(
    localStorage.getItem('looprail-theme-style') === null && localStorage.getItem('looprail-color-vision') === null,
    'a served page saved in the browser',
  );

  // Escape asks the dialog to close, as requestClose does.
  const closing = dlg as HTMLDialogElement & { requestClose?: () => void };
  if (closing.requestClose) closing.requestClose();
  else dlg.close();
  await until(
    () => !dlg.open && document.activeElement === btn && btn.getAttribute('aria-expanded') === 'false',
    'the dialog closing and giving the focus back',
  );
  btn.click();
  const r = dlg.getBoundingClientRect();
  dlg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: Math.max(0, r.left - 5), clientY: Math.max(0, r.top - 5) }));
  looprailTest.check(!dlg.open && document.activeElement === btn, 'a click on the backdrop did not close the dialog');
});
