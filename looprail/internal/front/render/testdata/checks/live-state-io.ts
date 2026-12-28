// live-state-io.ts checks the State part of In and out, which
// live-state-io.ts draws. On a looprail that declares no state, no In and
// out shows one. On state.toml, fed live-state-run.ts: each run of fix
// with what it saw at its start and what it changed, the first before of
// each entry what it saw; the same for fix as an agent step, with ?agent
// in the address; an item of a for_each shell step; a start state whose
// file is gone; a run that changes while its part is open; ticket and one
// of its items with the outputs its looprail hands back from its state,
// that state, and Open in State; and the keyboard. In Chromium, not in
// jsdom, which lays nothing out, it checks both themes keep the part's
// text readable and the part never overflows. On the run status --web
// serves of the recorded state run, from window.statusFed: fix of ticket
// 415 with its three runs, no run of any step of it disagreeing with its
// first change, and ticket and its items. The prelude comes first, and for
// state.toml live-state-run.ts.
(() => {
  // agent says fix is an agent step, from the design on.
  const agent = new URLSearchParams(location.search).has('agent');
  if (agent && window.testDesign) {
    const design: LooprailDesignEvent = window.testDesign;
    for (const s of design.steps) if (s.step === 'ticket/fix') s.kind = 'agent';
    const run: TestStateRun = window.testStateRun;
    for (const s of run.steps || []) if (s.path === 'ticket/fix') s.kind = 'agent';
  }
  // drawn says the page is laid out, as in Chromium, and not in jsdom.
  const drawn = !document.documentElement.hasAttribute('data-component');

  // get is the element selector finds under root, which the check needs.
  const get = (selector: string, root?: ParentNode | null): HTMLElement => {
    const e = $(selector, root);
    check(e, 'no ' + selector);
    return e;
  };
  const text = (selector: string, root?: ParentNode | null): string => get(selector, root).textContent ?? '';

  interface Did {
    entry: string;
    op: string;
    was: string;
    now: string;
    text: string;
  }
  interface Run {
    title: string;
    saw: Record<string, string>;
    gone: boolean;
    text: string;
    did: Did[];
  }
  interface Child {
    key: string;
    title: string;
    head: string;
    vals: Record<string, string>;
    open: HTMLElement | null;
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const L = looprail.live;
    const IO = looprail.io;
    const run: TestStateRun | undefined = window.testStateRun;
    const fed: TestStatusFed | undefined = window.statusFed;
    check(L && IO && looprail.state, 'live.js, live-io.js or live-state.js is missing');
    await until(() => L.design() && document.body.dataset.rail === 'on', 'the Line view');

    const shown = () => $('.lio-ov:not([hidden]) .lio-body');
    const part = (): HTMLElement | null => {
      const b = shown();
      return b && $('.lio-stpart .lio-state', b);
    };
    const thePart = (): HTMLElement => {
      const p = part();
      check(p, 'no State part');
      return p;
    };
    const ready = () => !!part() && !/Reading/.test(thePart().textContent ?? '');
    const btn = (key: string) => $$('.railhost .line [data-io]').filter((b) => b.dataset.io === key)[0];
    const open = async (key: string) => {
      IO.close(false);
      await until(() => btn(key), 'the In and out button ' + key);
      click(btn(key));
      await until(() => shown(), 'the modal of ' + key);
    };
    const toggle = (key: string) => $(`.railhost .line [data-tog="${key}"]`);
    const tog = async (key: string) => {
      await until(() => toggle(key), 'the toggle ' + key);
      const t = get(`.railhost .line [data-tog="${key}"]`);
      if (t.dataset.on !== '1') click(t);
      await until(() => toggle(key)?.dataset.on === '1', key + ' open');
    };
    // into opens the line of the run of ticket's item i.
    const into = async (i: number) => {
      await until(() => toggle('r|ticket') || toggle(`x|ticket[${i}]/`), 'the rows of ticket');
      if (toggle('r|ticket')) await tog('r|ticket');
      await tog(`x|ticket[${i}]/`);
    };
    // count is a value's line with a list said by its size alone, as
    // "3 items" for "3 items: a, b, …".
    const count = (t: string) => t.replace(/^(\d+ items?|empty list): [\s\S]*$/, '$1');
    // said is a value as its words, as a change's before and after say it.
    const said = (dd: Element): string => {
      const v = dd.firstElementChild;
      check(v, 'a value with nothing in it');
      if (v.matches('.lst-enum')) return $('.is-on', v)?.textContent ?? 'empty';
      if (v.matches('.lst-bool')) return v.matches('.is-on') ? 'true' : 'false';
      return count(v.textContent ?? '');
    };
    // runs reads the runs of a step's part: its title, what it saw by
    // entry, and its changes.
    const runs = (): Run[] =>
      $$('.lio-st-run', part()).map((r) => {
        const saw: Record<string, string> = {};
        for (const dd of $$('.lio-st-saw dd', r)) saw[dd.dataset.entry ?? ''] = said(dd);
        const sub = $(':scope > .lv-sub', r);
        return {
          title: sub ? (sub.textContent ?? '') : '',
          saw,
          gone: !!$('.lio-st-saw .lio-st-gone', r),
          text: r.textContent ?? '',
          did: $$('.lio-st-chg > li', r).map((li) => ({
            entry: li.dataset.entry ?? '',
            op: text('.lio-st-op', li),
            was: count(text('.lio-st-was', li)),
            now: count(text('.lio-st-now', li)),
            text: li.textContent ?? '',
          })),
        };
      });
    const changed = (r: Run) => r.did.map((c) => c.op + ' ' + c.entry + ' ' + c.was + '>' + c.now).join();
    // agree says no run saw at its start other than the before of its
    // first change of an entry.
    const agree = (rs: Run[], what: string) => {
      for (const r of rs) {
        const first: Record<string, string> = {};
        for (const c of r.did) if (!(c.entry in first)) first[c.entry] = c.was;
        for (const e of Object.keys(first)) {
          check(
            !(e in r.saw) || r.saw[e] === first[e],
            what + ' ' + r.title + ' saw ' + e + ' ' + r.saw[e] + ', and its first change starts from ' + first[e],
          );
        }
      }
    };
    const children = (): Child[] =>
      $$('.lio-st-child', part()).map((c) => ({
        key: c.dataset.key ?? '',
        title: $(':scope > .lv-sub', c)?.textContent ?? '',
        head: text('.lio-st-h', c),
        vals: Object.fromEntries($$('dd', c).map((dd) => [dd.getAttribute('data-entry') ?? '', said(dd)])),
        open: $('.lio-st-open', c),
      }));
    const lead = () => $('.lio-st-lead', part())?.textContent ?? '';

    // checkTicket checks In and out of ticket and of the item at key: what
    // its looprail hands back from its state, the state of each run, and
    // Open in State.
    const checkTicket = async (labels: string[], key: string) => {
      await open('io|ticket');
      await until(() => part(), 'the State part of ticket');
      check(
        /^It runs state-ticket\.toml, which keeps its own state, and hands back errors from state\.errors, passes from state\.passes and pr_url from state\.pr_url\.$/.test(lead()),
        'ticket says ' + lead(),
      );
      let cs = children();
      check(
        cs.map((c) => c.title).join() === labels.join() && cs.every((c) => c.open && /Its state (when it ended|now)/.test(c.head)),
        'ticket shows the runs ' + JSON.stringify(cs.map((c) => c.title + ': ' + c.head)),
      );
      const at = cs.filter((c) => c.key === key)[0];
      const want = looprail.state.values(key);
      check(
        at && at.vals.mode === want.mode && at.vals.passes === String(want.passes) && Object.keys(at.vals).join() === 'mode,passes,errors,ci_green,pr_url',
        'ticket shows ' + JSON.stringify(at),
      );
      const i = Number(/\[(\d+)\]\/$/.exec(key)?.[1]);
      await open('o|ticket|' + i);
      await until(() => part(), 'the State part of the item');
      cs = children();
      const only = cs[0];
      check(
        /hands back errors from state\.errors/.test(lead()) &&
          cs.length === 1 &&
          only.key === key &&
          only.title === '' &&
          /Its state when it ended/.test(only.head) &&
          JSON.stringify(only.vals) === JSON.stringify(at.vals),
        'the item shows ' + JSON.stringify(cs),
      );
      const opened: looprail.state.Target[] = [];
      const hear = (e: CustomEvent<looprail.state.Target>) => opened.push(e.detail);
      document.addEventListener('looprail-state-open', hear);
      check(only.open, 'the item has no Open in State');
      only.open.focus();
      click(only.open);
      document.removeEventListener('looprail-state-open', hear);
      check(
        !shown() && opened.length === 1 && opened[0].key === key && location.hash.endsWith('~state~' + encodeURIComponent(key)),
        'Open in State opened ' + JSON.stringify(opened) + ' at ' + location.hash,
      );
      history.replaceState(null, '', location.pathname);
    };

    if (!run && !fed) {
      // No state: In and out is as it was, with no State part.
      await send({
        type: 'snapshot',
        run: { state: 'running', loop: 'ship' },
        requests: [],
        steps: [{ name: 'code', path: 'code', kind: 'agent', status: 'running', loops: 1 }],
      });
      await open('io|code');
      check(!part() && get('.lio-stpart', shown()).childElementCount === 0 && !$('[class*="lio-st-"]'), 'a run with no state shows a State part');
      IO.close(false);
      pass();
      return;
    }

    if (fed) {
      window.searchRecords = fed.records;
      await send(fed.snapshot);
      await into(1);
      await open('io|ticket[1]/fix');
      await until(ready, 'the State part of fix');
      const rs = runs();
      check(rs.length === 3 && rs.map((r) => r.title).join() === 'Run 1,Run 2,Run 3', 'fix of 415 shows the runs ' + JSON.stringify(rs.map((r) => r.title)));
      const last = rs[2];
      check(last.saw.errors === '1 item' && last.saw.mode === 'deep', 'run 3 of fix saw ' + JSON.stringify(last.saw));
      check(
        last.did.length === 1 && last.did[0].entry === 'errors' && last.did[0].op === 'set' && last.did[0].was === '1 item' && last.did[0].now === 'empty list',
        'run 3 of fix changed ' + JSON.stringify(last.did),
      );
      agree(rs, 'fix');
      // Every step of ticket 415's run agrees with what it saw.
      for (const name of ['code', 'pass', 'collect', 'clean', 'pr']) {
        await open('io|ticket[1]/' + name);
        await until(ready, 'the State part of ' + name);
        check(runs().length > 0 || /neither/.test(thePart().textContent ?? ''), name + ' shows no run');
        agree(runs(), name);
      }
      await checkTicket(['412', '415', '419'], 'ticket@1[1]/');
      IO.close(false);
      pass();
      return;
    }

    // ---- state.toml, fed live-state-run.ts
    check(run, 'no run to show');
    window.searchRecords = run.records;
    await send({
      type: 'snapshot',
      run: { state: 'running', loop: 'ship-tickets' },
      requests: [],
      steps: run.steps,
      states: run.states.map((s) => (s.key === '' ? run.view('', 9.9) : s)),
    });

    // The run's own plan: what it saw, and its two changes from the defaults.
    await open('io|plan');
    await until(ready, 'the State part of plan');
    let rs = runs();
    check(
      get('.lio-stpart', shown()).previousElementSibling?.matches('.lio-run') && text('h3', part()) === 'State',
      'the State part is not after what plan took and gave',
    );
    check(
      rs.length === 1 && rs[0].title === '' && rs[0].saw.phase === 'plan' && rs[0].saw.open_tickets === 'empty list',
      'plan saw ' + JSON.stringify(rs),
    );
    check(changed(rs[0]) === 'set open_tickets empty list>3 items,set phase plan>build', 'plan changed ' + JSON.stringify(rs[0].did));
    check(
      rs[0].did[0].text.includes('+ {"id":"412","title":"Retry the billing webhook on a timeout"}'),
      'the change of open_tickets lists no item it added: ' + rs[0].did[0].text,
    );

    // fix of ticket 415, a shell step or, with ?agent, an agent step.
    await into(1);
    await open('io|ticket[1]/fix');
    await until(ready, 'the State part of fix');
    check(text('.lio-names .pill', shown()?.closest('.lio-sheet')).trim() === (agent ? 'agent' : 'shell'), 'fix is no ' + (agent ? 'agent' : 'shell') + ' step');
    rs = runs();
    check(rs.map((r) => r.title).join() === 'Run 1,Run 2', 'fix shows the runs ' + rs.map((r) => r.title).join());
    check(
      JSON.stringify(rs[0].saw) === '{"mode":"quick","passes":"1","errors":"2 items"}' && JSON.stringify(rs[1].saw) === '{"mode":"deep","passes":"2","errors":"1 item"}',
      'fix saw ' + JSON.stringify(rs.map((r) => r.saw)),
    );
    check(changed(rs[0]) === 'set mode quick>deep,set errors 2 items>1 item', 'run 1 of fix changed ' + JSON.stringify(rs[0].did));
    check(changed(rs[1]) === 'set errors 1 item>empty list', 'run 2 of fix changed ' + JSON.stringify(rs[1].did));
    check(
      /− \{[^}]*webhook\.go[^}]*unused variable retries/.test(rs[0].did[1].text) && !/invoice.go/.test(rs[0].did[1].text.replace(/^[^−]*/, '')),
      'the change of errors says ' + rs[0].did[1].text,
    );
    agree(rs, 'fix');
    if (agent) {
      IO.close(false);
      pass();
      return;
    }

    // An item of collect, a for_each shell step: the item's own run.
    await tog('r|ticket[1]/collect');
    await open('o|ticket[1]/collect|0');
    await until(ready, 'the State part of the item of collect');
    rs = runs();
    check(
      rs.length === 1 && /Run 2/.test(rs[0].title) && rs[0].saw.errors === 'empty list' && changed(rs[0]) === 'append errors empty list>1 item',
      'the item of collect shows ' + JSON.stringify(rs),
    );

    // merge, whose start state is gone, says so, and shows its changes as
    // the run makes them while its part is open.
    const mergeAt = L.step('merge')?.start_state;
    check(mergeAt, 'merge names no start state');
    delete window.testStates[mergeAt];
    await open('io|merge');
    await until(ready, 'the State part of merge');
    rs = runs();
    check(
      rs.length === 1 && rs[0].gone && /is gone/.test(rs[0].text) && rs[0].did.length === 0 && /Nothing/.test(rs[0].text),
      'merge before its changes shows ' + JSON.stringify(rs),
    );
    await send({ type: 'state', state: run.view('') });
    await until(() => ready() && runs()[0].did.length === 3, 'the changes of merge');
    rs = runs();
    check(
      rs[0].gone && changed(rs[0]) === 'set phase build>merge,set merged 0>1,set open_tickets 3 items>2 items',
      'merge changed ' + JSON.stringify(rs[0].did),
    );

    await checkTicket(['412', '415', '419'], 'ticket@1[1]/');

    // The keyboard: Open in State keeps its focus as the part follows the
    // run, and Enter on it opens the State view.
    await open('o|ticket|1');
    await until(() => part() && $('.lio-st-open', part()), 'Open in State of 415');
    get('.lio-st-open', part()).focus();
    const t415 = run.view('ticket@1[1]/');
    await send({ type: 'state', state: { ...t415, changes: t415.changes + 1, values: { ...t415.values, ci_green: true } } });
    await until(() => children()[0]?.vals.ci_green === 'true', 'the state of 415 after a change');
    const focused = document.activeElement;
    check(
      focused?.matches('.lio-st-open') && focused.getAttribute('data-key') === 'ticket@1[1]/',
      'Open in State lost the focus as the part followed the run: ' + focused?.outerHTML,
    );
    const openIn = get('.lio-st-open', part());
    check(openIn.tabIndex === 0 && openIn instanceof HTMLButtonElement && openIn.type === 'button', 'Open in State is no button');

    // In Chromium, both themes keep the text readable, and the part never
    // overflows.
    if (drawn) {
      await open('io|ticket[1]/fix');
      await until(ready, 'the State part of fix again');
      contrast(thePart());
      await open('io|ticket');
      contrast(thePart());
    }
    IO.close(false);
    pass();
  });

  // contrast checks each text of the part in light and dark, at 4.5 to 1,
  // and that it is no wider than the modal.
  function contrast(root: HTMLElement): void {
    type RGBA = [number, number, number, number];
    const rgba = (c: string): RGBA => {
      const n = (c.match(/-?[\d.]+(e-?\d+)?/g) || []).map(Number);
      return c.startsWith('color(') ? [n[0] * 255, n[1] * 255, n[2] * 255, n.length > 3 ? n[3] : 1] : [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
    };
    const over = (top: RGBA | number[], under: number[]): number[] => [0, 1, 2].map((i) => top[i] * (top[3] ?? 1) + under[i] * (1 - (top[3] ?? 1)));
    const lum = (c: number[]) => {
      const f = (v: number) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const background = (e: Element, theme: string): number[] => {
      const layers: RGBA[] = [];
      for (let n: Element | null = e; n && n.nodeType === 1; n = n.parentElement) {
        const c = rgba(getComputedStyle(n).backgroundColor);
        if (c[3] > 0) {
          layers.push(c);
          if (c[3] >= 1) break;
        }
      }
      let base: number[] = theme === 'dark' ? [0, 0, 0] : [255, 255, 255];
      for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
      return base;
    };
    const was = document.documentElement.dataset.theme;
    // The buttons fade to a theme's colours, which the check does not wait
    // for.
    for (const b of $$('.btn', root)) b.style.transition = 'none';
    for (const theme of ['light', 'dark']) {
      document.documentElement.dataset.theme = theme;
      let n = 0;
      for (const e of [root].concat($$('*', root)).filter((e) => [...e.childNodes].some((x) => x.nodeType === 3 && (x.textContent ?? '').trim()))) {
        const st = getComputedStyle(e);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        const bg = background(e, theme);
        const fg = over(rgba(st.color), bg);
        const a = lum(fg);
        const b = lum(bg);
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        check(ratio >= 4.5, theme + ': ' + JSON.stringify((e.textContent ?? '').slice(0, 40)) + ' (' + e.className + ') has a contrast of ' + ratio.toFixed(2));
        n++;
      }
      check(n > 5, theme + ': the contrast checked ' + n + ' texts');
    }
    if (was) document.documentElement.dataset.theme = was;
    else delete document.documentElement.dataset.theme;
    const body = root.closest('.lio-body');
    check(body, 'the State part is in no modal');
    check(
      body.scrollWidth <= body.clientWidth + 1 && $$('*', root).every((e) => e.getBoundingClientRect().right <= body.getBoundingClientRect().right + 1),
      'the State part is wider than the modal: ' + body.scrollWidth + ' > ' + body.clientWidth,
    );
  }
})();
