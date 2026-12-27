// replay-header.ts verifies that hovering a path chip keeps its tip across a
// header redraw and that a header redraw waits while the chip flashes "copied".
(() => {
  const es = looprailTest.installMockEventSource();
  const copied: string[] = [];
  looprailSimpleTest.installClipboard(copied);

  looprailTest.runCheck(async () => {
    const { $, maybe, tick, until } = looprailTest;
    const { heads } = looprailSimpleTest.readData<{ heads: string[] }>();
    await until(() => es.latest(/^view/)?.onmessage, 'view stream');
    await tick(0);

    const sendHead = (html: string): void => {
      es.push(
        'message',
        { parts: { head: html }, title: 'demo', icon: '', end: '', needs: 0 },
        /^view/,
      );
    };
    const chip = (): HTMLElement => $('.pathchip[data-chip="run"]');
    const tip = (): HTMLElement => $('.chiptip');
    const said = (): HTMLElement => $('.chipsaid');
    const title = (): string => maybe('.runtitle')?.textContent ?? '';

    const before = chip();
    before.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    looprailTest.check(
      !tip().hidden && tip().textContent === '.looprail/runs/x-0123456789ab',
      `the tip shows ${tip().textContent ?? ''}`,
    );
    sendHead(heads[0]);
    await tick(50);
    looprailTest.check(chip() !== before && title() === 'Second', 'the header was not drawn anew');
    looprailTest.check(
      !tip().hidden && tip().textContent === '.looprail/runs/x-0123456789ab',
      'the tip is gone as the header was drawn anew',
    );
    chip().dispatchEvent(
      new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }),
    );
    looprailTest.check(tip().hidden, 'the tip stays once the pointer left the chip drawn anew');

    const flashed = chip();
    flashed.click();
    await tick(50);
    looprailTest.check(flashed.textContent === 'copied', `the chip says ${flashed.textContent ?? ''}`);
    sendHead(heads[1]);
    await tick(50);
    looprailTest.check(
      chip() === flashed && chip().textContent === 'copied' && title() === 'Second',
      'the header was drawn while the chip flashed',
    );
    looprailTest.check(
      said().textContent === 'Copied the absolute path of the run folder.',
      `a screen reader hears ${said().textContent ?? ''}`,
    );
    await tick(1300);
    looprailTest.check(
      title() === 'Third' && chip() !== flashed,
      'the header was not drawn once the flash ended',
    );
    looprailTest.check(
      chip().textContent === 'run' && said().textContent === '',
      `the chip still says ${chip().textContent ?? ''}`,
    );
  });
})();
