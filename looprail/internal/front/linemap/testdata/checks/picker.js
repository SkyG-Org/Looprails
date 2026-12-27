addEventListener('load', async () => {
  const $ = (s) => document.querySelector(s);
  const trigger = $('#lm-name');
  const dialog = $('#lm-picker');
  const search = $('#lm-picker input');
  const rows = () => [...document.querySelectorAll('#lm-results button:not([hidden])')];
  const check = (ok, message) => {
    if (!ok) throw new Error(message + ' at ' + location.hash);
  };
  const key = (k) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const filter = (q) => {
    search.value = q;
    search.dispatchEvent(new Event('input'));
  };
  const travel = (delta) => new Promise((resolve) => {
    addEventListener('hashchange', resolve, { once: true });
    history.go(delta);
  });
  const showing = (page, name, hash) => {
    check(trigger.textContent === name && !$('#lm-page-' + page).hidden && location.hash === hash, 'expected ' + name + ' at ' + hash);
  };

  try {
    const atTitle = () => {
      trigger.scrollIntoView({ block: 'nearest' });
      const rect = trigger.getBoundingClientRect();
      return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    };
    const selected = '#map&file=noinput.toml&sel=make';
    const initial = innerWidth < 900 ? selected : selected + '&card=1';
    if (innerWidth < 900) {
      check(atTitle() === $('#lm-scrim'), 'expected the open card to cover the title');
      atTitle().click();
      check($('#lm-scrim').hidden && location.hash === selected, 'closing the card lost the selected step');
    }
    check(atTitle() === trigger, 'title is not tappable');
    atTitle().click();
    check(dialog.open && trigger.getAttribute('aria-expanded') === 'true', 'picker did not open');
    const r = dialog.getBoundingClientRect();
    const title = trigger.getBoundingClientRect();
    if (innerWidth <= 900) check(r.bottom === innerHeight && r.left === 0 && r.right === document.documentElement.clientWidth, 'expected bottom sheet');
    else check(Math.abs(r.left - title.left) < 1 && r.top >= title.bottom && r.top < title.bottom + 16, 'expected dropdown below title');
    for (const el of [document.documentElement, dialog, $('#lm-results'), ...rows()]) check(el.scrollWidth <= el.clientWidth, 'horizontal overflow in ' + el.tagName);
    for (const el of [trigger, search, ...dialog.querySelectorAll('button')]) check(el.offsetHeight >= 44, 'short touch target');
    const list = $('#lm-results');
    list.scrollTop = list.scrollHeight;
    check(list.scrollTop > 0 && search.getBoundingClientRect().top >= r.top, 'results must scroll below search');
    check($('#lm-results [aria-current="true"]').textContent.includes('No input'), 'wrong current file');
    filter('A looprail with');
    check(rows().length === 2 && rows().map((row) => row.querySelector('code')?.textContent).join() === 'copy.toml,original.toml', 'identical metadata needs distinct paths');
    // Model a keyboard that reduces the visible height and then pans the
    // viewport while the layout viewport stays the same size.
    const viewport = window.visualViewport;
    search.focus();
    Object.defineProperty(viewport, 'height', { configurable: true, value: 340 });
    viewport.dispatchEvent(new Event('resize'));
    filter('');
    check(dialog.getBoundingClientRect().top >= 0 && dialog.getBoundingClientRect().bottom <= 340, 'keyboard covers list');
    Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 100 });
    viewport.dispatchEvent(new Event('scroll'));
    filter('NOTHING BACK');
    check(rows().length === 1 && rows()[0].textContent.includes('No output'), 'description search');
    const visible = (el) => {
      const rect = el.getBoundingClientRect();
      return rect.top >= viewport.offsetTop && rect.bottom <= viewport.offsetTop + viewport.height;
    };
    check(visible(dialog) && visible(rows()[0]) && visible(search), 'keyboard covers filtered result');
    const status = $('#lm-picker [role=status]');
    check(status.getClientRects().length && !status.textContent, 'empty status must already be present');
    filter('not found');
    check(!rows().length && status.textContent === 'No matching looprails' && status.offsetHeight, 'missing empty result');
    check(visible(status) && document.activeElement === search, 'empty result obscured or search lost focus');
    delete viewport.height;
    delete viewport.offsetTop;
    viewport.dispatchEvent(new Event('resize'));
    filter('');
    check(!status.textContent, 'empty result message remained after clearing search');
    check(rows().length === 14, 'clear did not restore all files');
    for (const dismiss of [() => key('Escape'), () => $('#lm-picker [aria-label=Close]').click(), () => dialog.dispatchEvent(new MouseEvent('click', { clientX: 1, clientY: 1 }))]) {
      dismiss();
      check(!dialog.open && document.activeElement === trigger && location.hash === initial, 'dismissal changed selection or lost focus');
      trigger.click();
    }

    for (const page of ['map', 'state', 'setup']) {
      if (page !== 'map') {
        $('.lm-menu [data-page=' + page + ']').click();
        trigger.click();
      }
      const before = location.hash;
      filter('no output');
      search.focus();
      key('ArrowDown');
      check(document.activeElement === rows()[0] && rows().length === 1, 'keyboard navigation');
      document.activeElement.click();
      const after = '#' + page + '&file=nooutput.toml';
      showing(page, 'No output', after);
      await travel(-1);
      showing(page, 'No input', before);
      if (page === 'map') check(before === initial && $('.st.stop.sel[data-step="make"]'), 'Back did not restore the selected step');
      await travel(1);
      showing(page, 'No output', after);
      trigger.click();
      filter('no input');
      search.focus();
      key('Enter');
      showing(page, 'No input', '#' + page + '&file=noinput.toml');
    }
    check($('#lm-page-setup .chooser a[data-file="nooutput.toml"]'), 'Setup directory missing');
    trigger.click();
    filter('long-01');
    rows()[0].click();
    check(trigger.textContent.startsWith('long-01') && trigger.scrollWidth <= trigger.clientWidth && document.documentElement.scrollWidth <= innerWidth, 'long title overflows');
    document.body.dataset.test = 'passed';
  } catch (e) {
    document.body.dataset.failure = e.message;
  }
});
