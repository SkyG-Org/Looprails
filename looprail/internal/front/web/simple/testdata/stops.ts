// stops.ts checks that a press on a stop pins it with no reload: the view
// stream follows the new address and the focus moves to the Steps panel's
// heading; its times read in the browser's time; Show log reads the log,
// and says when there is none; the panel keeps its scroll as it is drawn
// again, but the panel of another stop opens at its top; Close gives the
// focus back to the stop; and a press that draws no panel does not pull
// the focus to one drawn later. The test styles #steps low, so it scrolls.
{
  const views = looprailTest.installMockEventSource();
  const fetches: string[] = [];
  window.fetch = ((u: string) => {
    fetches.push(u);
    return Promise.resolve({
      ok: false,
      json: () => Promise.resolve({ error: 'the run names no output.log of setup' }),
    });
  }) as unknown as typeof fetch;

  looprailTest.runCheck(async () => {
    const { $, maybe, tick } = looprailTest;
    const f = simpleTest.fixture();
    const open = simpleTest.need(f.open, 'open');
    const shut = simpleTest.need(f.shut, 'shut');
    const other = simpleTest.need(f.other, 'other');
    await simpleTest.settled();
    const streams = () => views.sources.filter((s) => /^view/.test(s.url));
    const send = (i: number, data: string): void => {
      streams()[i].dispatchEvent(new MessageEvent('message', { data }));
    };
    const steps = () => $('#steps');
    const stop = $('a.hlink[data-loop="setup"]');
    looprailTest.check((stop.getAttribute('aria-label') ?? '').startsWith('setup, passed: pin and open its steps'), 'no link on the stop');
    looprailTest.check(!maybe('#steps'), 'a panel before any press');
    stop.focus();
    stop.click();
    await tick(50);
    looprailTest.check(location.search.includes('pin=setup'), `the address is ${location.search}`);
    const s = streams();
    looprailTest.check(
      s.length === 2 && s[0].readyState === looprailTest.MockEventSource.CLOSED && s[1].url === 'view?pin=setup',
      `the stream follows ${s.map((e) => e.url)}`,
    );
    send(1, JSON.stringify(open));
    await tick(50);
    looprailTest.check(document.activeElement?.id === 'steps-h', `the focus is on ${document.activeElement?.outerHTML.slice(0, 80)}`);
    looprailTest.check($('[data-live]').textContent === 'Steps of setup open', `a screen reader hears ${$('[data-live]').textContent}`);
    looprailTest.check(maybe('a.hlink[data-loop="setup"][aria-current="true"]'), 'the pressed stop is not current');
    const at = maybe('#steps time[data-at]') as HTMLTimeElement | null;
    looprailTest.check(
      at && !/ UTC$/.test(at.textContent ?? '') && at.textContent === looprail.format.dayTime(at.dateTime),
      `a time of the panel reads ${at?.textContent}`,
    );
    steps().scrollTop = 30;
    looprailTest.check(steps().scrollTop === 30, 'the panel does not scroll');
    $('button[data-log]').click();
    await tick(50);
    looprailTest.check(fetches.join() === 'content?of=output&step=setup', `fetched ${fetches.join()}`);
    const log = $('[data-log-text]');
    looprailTest.check(!log.hidden && log.textContent === 'no log for this step', `the log says ${log.textContent}`);
    send(1, JSON.stringify(open).replace('lv-meta', 'lv-meta '));
    await tick(50);
    looprailTest.check($('[data-log-text]').textContent === 'no log for this step', 'the log went as the panel was drawn again');
    looprailTest.check(steps().scrollTop === 30, 'the panel lost its scroll as it was drawn again');
    simpleTest.notWide('the page');
    $('a.hlink[data-loop="existing"]').click();
    await tick(50);
    send(2, JSON.stringify(other));
    await tick(50);
    looprailTest.check($('#steps .ttl').textContent === 'existing', `the panel shows ${$('#steps .ttl').textContent}`);
    looprailTest.check(steps().scrollTop === 0, `the panel of another stop opens scrolled to ${steps().scrollTop}`);
    $('#steps a[data-unpin]').click();
    await tick(50);
    looprailTest.check(!location.search.includes('pin=') && streams()[3].url === 'view', `Close left the pin: ${location.search}`);
    send(3, JSON.stringify(shut));
    await tick(50);
    looprailTest.check(!maybe('#steps'), 'the panel stayed');
    looprailTest.check((document.activeElement as HTMLElement | null)?.dataset.loop === 'existing', 'the focus did not go back to the stop');
    $('a.hlink[data-loop="setup"]').focus();
    $('a.hlink[data-loop="setup"]').click();
    await tick(50);
    send(4, JSON.stringify(shut));
    await tick(50);
    send(4, JSON.stringify(open));
    await tick(50);
    looprailTest.check(document.activeElement?.id !== 'steps-h', 'a pin that drew no panel pulled the focus to a later one');
  });
}
