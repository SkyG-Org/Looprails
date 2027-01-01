// The component tests of the Ask Operator control on the Expert page run
// --web serves, which TestLiveComponents runs in jsdom: the Simple page's
// own control, which the Simple page's changes bring as the header's op
// part, in the Simple page's place, first in the title row's right, before
// the selector of the views, with no entry of its own in the selector;
// none before the part comes; its badge counts the updates new to this
// browser; it opens the Ask Operator view, where it reads Close Operator
// and is current, no entry of the selector is, and what the view shows is
// seen; Close Operator returns to the view it was opened from and keeps
// Expert as the mode last used; from the view, the selector's Expert opens
// the Line in place and its Simple leads to the Simple page; and back on
// the Line a new update shows the badge again. How many updates the badge
// counts, as marks come and go, is common/live-opctl.test.ts's, with no
// page: here the badge shows what looprail.opctl counts. How the control
// looks and that it
// fits the screen is render/testdata/checks/live-opctl.ts's, in Chromium.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { live } from '../../dom.ts';

// op is the part as web/simple's op template draws it, for the updates
// marked updates, of the run run.
const op = (updates: string, run: string): string =>
  '<button type="button" class="opctl op-watching" data-op-open data-updates="' +
  updates +
  '" data-run="' +
  run +
  '" title="Coding the parser.">\n' +
  '<svg class="opring" viewBox="0 0 48 48" width="44" height="44" aria-hidden="true"><g transform="rotate(-90 24 24)"><circle class="rtrack" cx="24" cy="24" r="20" pathLength="100"/></g><circle class="reye" cx="24" cy="24" r="9"/><circle class="rpupil" cx="24" cy="24" r="3.6"/></svg>\n' +
  '<span class="optext"><span class="opcta">Ask Operator</span><span class="sr">, the operator: </span><span class="opword">watching</span><span class="opline">Coding the parser.</span></span>\n' +
  '<span class="opnew" data-op-new hidden></span>\n</button>';

test('the Ask Operator control of the served Expert page counts new updates, opens the view and closes back to where it was opened', () =>
  live('opctl', async ({ w, document, tick }) => {
    const maybe = (s: string): HTMLElement | null => document.querySelector<HTMLElement>(s);
    const $ = (s: string): HTMLElement => {
      const e = maybe(s);
      assert.ok(e, 'no ' + s);
      return e;
    };
    const ctl = () => $('header.top [data-op-open]');
    const badge = () => $('header.top [data-op-new]');
    // badgeShows checks the badge shows what looprail.opctl counts of the
    // updates marks, against the mark this browser stored, else the one the
    // page first counted as seen. How many it counts is
    // common/live-opctl.test.ts's: this holds only that the control reads
    // its marks and the stored mark, and writes the count.
    const O = w.looprail.opctl;
    const seenAt = () => w.localStorage.getItem(O.seenKey(run)) ?? O.firstSeen(O.marks('1 2'));
    const badgeShows = (marks: string, why: string) => {
      const k = O.unread(O.marks(marks), seenAt());
      assert.equal(badge().hidden, k === 0, why);
      assert.equal(badge().textContent, k > 0 ? k + ' new' : '', why);
    };
    const cta = () => $('header.top [data-op-open] .opcta').textContent;
    const sw = (mode: string) => $('header.top .pageswitch a[data-to="' + mode + '"]');
    const current = (a: HTMLElement) => a.getAttribute('aria-current') === 'page';
    const run = 'r1';
    // went is whether a click on the selector's Simple went on to the
    // Simple page: the page left it as a link, and this stops it there, as
    // jsdom navigates to no other page.
    let went: boolean | null = null;
    w.addEventListener('click', (e) => {
      if (!(e.target instanceof w.Element) || !e.target.closest('.pageswitch a[data-to="simple"]')) return;
      went = !e.defaultPrevented;
      e.preventDefault();
    });
    const click = async (e: HTMLElement): Promise<MouseEvent> => {
      const ev = new w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
      e.dispatchEvent(ev);
      await tick(40);
      return ev;
    };
    const parts = async (p: Record<string, string>) => {
      w.viewFeed.onmessage({ data: JSON.stringify({ parts: p }) });
      await tick(40);
    };
    const mode = async (m: string) => {
      for (let i = 0; i < 20 && document.body.dataset.mode !== m; i++) await tick(20);
      assert.equal(document.body.dataset.mode, m);
    };
    // opened opens the Ask Operator view from the control.
    const opened = async () => {
      await click($('header.top [data-op-open] .opcta'));
      await mode('operator');
      assert.ok(!$('.opview').hidden);
    };

    await mode('line');
    const right = $('header.top .hdr-right');
    const wrap = $('header.top .hdr-right .opwrap');
    assert.equal(wrap.parentElement, right);
    assert.equal(wrap.dataset.part, 'op');
    assert.equal(wrap.previousElementSibling, null, 'Ask Operator is not first in the title row');
    const views = wrap.nextElementSibling as HTMLElement;
    assert.equal(views.dataset.part, 'views');
    assert.ok(views.querySelector('.pageswitch'));
    assert.equal(views.nextElementSibling?.id, 'theme-open');
    assert.equal(maybe('.opmode'), null);
    assert.equal(maybe('.modes'), null);
    assert.equal(maybe('header.top .pageswitch a[data-to="operator"]'), null, 'the Expert page has an Ask Operator link of its own');
    assert.equal(maybe('header.top [data-op-open]'), null, 'the control shows before the part came');
    assert.ok(current(sw('expert')) && !current(sw('simple')));

    w.feed.onmessage({
      data: JSON.stringify({
        type: 'snapshot',
        run: { state: 'running', loop: 'ship', dir: '/tmp/runs/ship-1', operator: { state: 'running', ask: true } },
        steps: [{ name: 'code', path: 'code', kind: 'agent', status: 'running' }],
        requests: [],
        limits: {},
      }),
    });
    await tick(40);
    await parts({ op: op('1 2', run) });
    assert.ok(ctl().closest('.opwrap') === wrap);
    assert.equal(cta(), 'Ask Operator');
    assert.ok(!ctl().hasAttribute('aria-pressed') && !ctl().hasAttribute('aria-current'), 'the control says the view shows');
    badgeShows('1 2', 'the badge of the updates found as the page loaded');

    // Ask Operator, then Close Operator: what the view shows is seen, and
    // Close Operator returns to the Line it was opened from.
    await opened();
    assert.equal(w.location.hash, '#overview~operator');
    assert.equal(ctl().getAttribute('aria-current'), 'page');
    assert.equal(cta(), 'Close Operator');
    assert.ok(!current(sw('expert')) && !current(sw('simple')), 'the selector marks an entry on the view');
    badgeShows('1 2', 'the badge on the view');
    assert.equal(w.localStorage.getItem('looprail-operator-seen-n:' + run), '2');
    await parts({ op: op('1 2 3', run) });
    assert.equal(ctl().getAttribute('aria-current'), 'page', 'the control drawn again lost its state');
    assert.ok(!ctl().hasAttribute('aria-pressed'));
    assert.equal(cta(), 'Close Operator');
    badgeShows('1 2 3', 'the badge of an update the view shows');
    await click($('header.top [data-op-open] .opcta'));
    await mode('line');
    assert.equal(w.location.hash, '#overview~line');
    assert.equal(cta(), 'Ask Operator');
    assert.ok(!ctl().hasAttribute('aria-current'));
    assert.ok(current(sw('expert')));
    assert.equal(w.localStorage.getItem('looprail-mode'), 'expert');

    // Opened from Setup, Close Operator returns to Setup.
    w.location.hash = '#overview~setup';
    await mode('setup');
    await opened();
    await click($('header.top [data-op-open] .opcta'));
    await mode('setup');
    assert.equal(w.location.hash, '#overview~setup');

    // From the view, the selector's Expert opens the Line, in place.
    await opened();
    const expert = await click(sw('expert'));
    assert.ok(expert.defaultPrevented, 'Expert left the page');
    await mode('line');
    assert.equal(w.location.hash, '#overview~line');
    assert.ok(current(sw('expert')));
    assert.equal(cta(), 'Ask Operator');

    // From the view, the selector's Simple leads to the Simple page.
    await opened();
    await click(sw('simple'));
    assert.equal(went, true, 'Simple did not lead to the Simple page');

    // Back on the Line, a new update shows the badge again. How many it
    // counts is live-opctl.test.ts's, with no page.
    w.location.hash = '#overview~line';
    await mode('line');
    assert.ok(!ctl().hasAttribute('aria-current'), 'the control stays current on the Line');
    await parts({ op: op('1 2 3 4', run) });
    badgeShows('1 2 3 4', 'the badge of a new update after the view was seen');
  }));
