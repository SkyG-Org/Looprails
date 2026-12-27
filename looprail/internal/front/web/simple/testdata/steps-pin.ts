// steps-pin.ts verifies pinning a stop in place without reload, resubscribing
// the view stream, focus transfer to the Steps panel heading, local time
// formatting, Show log persistence across redraws, scroll preservation on
// redraw vs reset on new pin, and Close focus return.
(() => {
  const es = looprailTest.installMockEventSource();
  const fetches: string[] = [];
  window.fetch = (input: RequestInfo | URL): Promise<Response> => {
    fetches.push(String(input));
    return Promise.resolve({
      ok: false,
      json: () => Promise.resolve({ error: 'the run names no output.log of setup' }),
    } as unknown as Response);
  };

  looprailTest.runCheck(async () => {
    const { $, maybe, tick, until } = looprailTest;
    const { open, shut, other } = looprailSimpleTest.readData<{
      open: unknown;
      shut: unknown;
      other: unknown;
    }>();
    const viewStreams = (): looprailTest.MockEventSource[] =>
      es.sources.filter((s) => /^view/.test(s.url));

    await until(() => viewStreams().length >= 1, 'initial view stream');
    await tick(0);

    const stop = maybe('a.hlink[data-loop="setup"]');
    looprailTest.check(
      stop && (stop.getAttribute('aria-label') ?? '').startsWith('setup, passed: pin and open its steps'),
      'no link on the stop',
    );
    looprailTest.check(!maybe('#steps'), 'a panel before any press');

    stop.focus();
    stop.click();
    await tick(50);
    looprailTest.check(location.search.includes('pin=setup'), `the address is ${location.search}`);
    const s1 = viewStreams();
    looprailTest.check(
      s1.length === 2 &&
        s1[0].readyState === looprailTest.MockEventSource.CLOSED &&
        s1[1].url === 'view?pin=setup',
      `the stream follows ${s1.map((s) => s.url).join(',')}`,
    );
    s1[1].push('message', open);
    await tick(50);
    const active1 = document.activeElement;
    looprailTest.check(
      active1 && active1.id === 'steps-h',
      `the focus is on ${active1 ? active1.outerHTML.slice(0, 80) : 'none'}`,
    );
    looprailTest.check(
      $('[data-live]').textContent === 'Steps of setup open',
      `a screen reader hears ${$('[data-live]').textContent ?? ''}`,
    );
    looprailTest.check(
      Boolean(maybe('a.hlink[data-loop="setup"][aria-current="true"]')),
      'the pressed stop is not current',
    );

    const at = maybe('#steps time[data-at]') as HTMLTimeElement | null;
    looprailTest.check(
      at &&
        !/ UTC$/.test(at.textContent ?? '') &&
        at.textContent === looprail.format.dayTime(at.dateTime),
      `a time of the panel reads ${at ? at.textContent ?? '' : 'none'}`,
    );
    $('#steps').scrollTop = 30;
    looprailTest.check($('#steps').scrollTop === 30, 'the panel does not scroll');

    $('button[data-log]').click();
    await tick(50);
    looprailTest.check(
      fetches.join() === 'content?of=output&step=setup',
      `fetched ${fetches.join()}`,
    );
    const log = $('[data-log-text]');
    looprailTest.check(
      !log.hidden && log.textContent === 'no log for this step',
      `the log says ${log.textContent ?? ''}`,
    );

    s1[1].push('message', JSON.stringify(open).replace('lv-meta', 'lv-meta '));
    await tick(50);
    looprailTest.check(
      $('[data-log-text]').textContent === 'no log for this step',
      'the log went as the panel was drawn again',
    );
    looprailTest.check(
      $('#steps').scrollTop === 30,
      'the panel lost its scroll as it was drawn again',
    );
    looprailTest.check(
      document.documentElement.scrollWidth <= window.innerWidth,
      `the page is ${document.documentElement.scrollWidth}px wide`,
    );

    $('a.hlink[data-loop="existing"]').click();
    await tick(50);
    const s2 = viewStreams();
    s2[2].push('message', other);
    await tick(50);
    looprailTest.check(
      $('#steps .ttl').textContent === 'existing',
      `the panel shows ${$('#steps .ttl').textContent ?? ''}`,
    );
    looprailTest.check(
      $('#steps').scrollTop === 0,
      `the panel of another stop opens scrolled to ${$('#steps').scrollTop}`,
    );

    $('#steps a[data-unpin]').click();
    await tick(50);
    const s3 = viewStreams();
    looprailTest.check(
      !location.search.includes('pin=') && s3[3].url === 'view',
      `Close left the pin: ${location.search}`,
    );
    s3[3].push('message', shut);
    await tick(50);
    looprailTest.check(!maybe('#steps'), 'the panel stayed');
    const active2 = document.activeElement as HTMLElement | null;
    looprailTest.check(
      active2 && active2.dataset.loop === 'existing',
      'the focus did not go back to the stop',
    );

    const setupStop = $('a.hlink[data-loop="setup"]');
    setupStop.focus();
    setupStop.click();
    await tick(50);
    const s4 = viewStreams();
    s4[4].push('message', shut);
    await tick(50);
    s4[4].push('message', open);
    await tick(50);
    looprailTest.check(
      !(document.activeElement && document.activeElement.id === 'steps-h'),
      'a pin that drew no panel pulled the focus to a later one',
    );
  });
})();
