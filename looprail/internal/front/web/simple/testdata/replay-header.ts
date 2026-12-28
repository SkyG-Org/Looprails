// replay-header.ts is the browser check the component test of the header's
// chips replaced, which LOOPRAIL_BROWSER_REPLAY=chips runs again: the tip
// stays under the chip the pointer is on as the header is drawn anew, and
// the header waits to be drawn while a chip flashes "copied".
{
  const views = simpleTest.streams();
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

  looprailTest.runCheck(async () => {
    const { $, maybe, tick } = looprailTest;
    await simpleTest.settled();
    const heads = simpleTest.need(simpleTest.fixture().heads, 'heads');
    const send = (html: string): void =>
      simpleTest.change(views, { parts: { head: html }, title: 'demo', icon: '', end: '', needs: 0 });
    const chip = () => $('.pathchip[data-chip="run"]');
    const tip = () => $('.chiptip');
    const said = () => $('.chipsaid').textContent;
    const title = () => maybe('.runtitle')?.textContent ?? '';
    const before = chip();
    before.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    looprailTest.check(!tip().hidden && tip().textContent === '.looprail/runs/x-0123456789ab', `the tip shows ${tip().textContent}`);
    send(heads[0]);
    await tick(50);
    looprailTest.check(chip() !== before && title() === 'Second', 'the header was not drawn anew');
    looprailTest.check(!tip().hidden && tip().textContent === '.looprail/runs/x-0123456789ab', 'the tip is gone as the header was drawn anew');
    chip().dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    looprailTest.check(tip().hidden, 'the tip stays once the pointer left the chip drawn anew');
    const flashed = chip();
    flashed.click();
    await tick(50);
    looprailTest.check(flashed.textContent === 'copied', `the chip says ${flashed.textContent}`);
    looprailTest.check(copied.join() === '/home/a/proj/.looprail/runs/x-0123456789ab', `copied ${copied.join()}`);
    send(heads[1]);
    await tick(50);
    looprailTest.check(chip() === flashed && chip().textContent === 'copied' && title() === 'Second', 'the header was drawn while the chip flashed');
    looprailTest.check(said() === 'Copied the absolute path of the run folder.', `a screen reader hears ${said()}`);
    await tick(1300);
    looprailTest.check(title() === 'Third' && chip() !== flashed, 'the header was not drawn once the flash ended');
    looprailTest.check(chip().textContent === 'run' && said() === '', `the chip still says ${chip().textContent}`);
  });
}
