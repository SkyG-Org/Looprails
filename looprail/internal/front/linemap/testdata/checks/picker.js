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
    const initial = '#map&file=noinput.toml&sel=make&card=1';
    trigger.click();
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
    filter('NOTHING BACK');
    check(rows().length === 1 && rows()[0].textContent.includes('No output'), 'description search');
    filter('not found');
    check(!rows().length && $('#lm-picker [role=status]').offsetHeight, 'missing empty result');
    filter('');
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
