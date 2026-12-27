// header-chips.ts checks that a header path chip shows its relative path on
// focus, copies its absolute path on click, flashes "copied", announces to a
// screen reader, and hides the tip on blur.
(() => {
  const copied: string[] = [];
  looprailSimpleTest.installClipboard(copied);

  looprailTest.runCheck(async () => {
    const { $, text, tick } = looprailTest;
    const { replay } = looprailSimpleTest.readData<{ replay: boolean }>();
    await tick(0);
    const chip = $('.pathchip[data-chip="run"]');
    const tip = $('.chiptip');
    const said = $('.chipsaid');
    looprailTest.check(
      chip instanceof HTMLButtonElement && chip.type === 'button',
      'the run chip is no button',
    );
    const label = chip.getAttribute('aria-label') ?? '';
    looprailTest.check(
      label.startsWith('run: copy the absolute path of the run folder'),
      `the chip is named ${label}`,
    );
    chip.focus();
    looprailTest.check(
      !tip.hidden && text(tip) === '.looprail/runs/x-0123456789ab',
      `the tip shows ${text(tip)}`,
    );
    chip.click();
    await tick(50);
    looprailTest.check(
      copied.join() === '/home/a/proj/.looprail/runs/x-0123456789ab',
      `copied ${copied.join()}`,
    );
    looprailTest.check(
      text(chip) === 'copied' && chip.classList.contains('copied'),
      `the chip says ${text(chip)}`,
    );
    looprailTest.check(
      text(said) === 'Copied the absolute path of the run folder.',
      `a screen reader hears ${text(said)}`,
    );
    if (replay) {
      await tick(1300);
      looprailTest.check(
        text(chip) === 'run' && text(said) === '',
        `the chip still says ${text(chip)}`,
      );
    }
    chip.blur();
    looprailTest.check(tip.hidden, 'the tip stays');
  });
})();
