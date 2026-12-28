// Home's own script, site/ts/landing/landing.ts, in jsdom: the rail and its
// stops, the hero's tour, the scroll from chip to chip, the callouts of the
// Read figure, the mock of the run page with Pause, Resume and Kill, and the
// install command that names the host. jsdom lays nothing out, so the ride
// runs on a track of no length and only its states are checked; where the
// robot is, the chips beside their headings, the sticky parts and what moves
// are TestHomeInTheBrowser's.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { $, $$, click, open, type Page, type Win } from './site.ts';

// Scroll is how far the visitor has scrolled Home, in the stub of laidOut.
interface Scroll {
  y: number;
}

// laidOut lays Home's sections out a thousand px apart, less scroll.y, so
// at the top of the page the reading line is in the hero and every other
// section is below it. Everything else jsdom leaves at the origin.
function laidOut(scroll: Scroll): (w: Win) => void {
  return (w) => {
    const own = w.Element.prototype.getBoundingClientRect;
    w.Element.prototype.getBoundingClientRect = function (this: Element) {
      const i = this instanceof w.HTMLElement && this.dataset.chip !== undefined ? $$(w.document, '[data-chip]').indexOf(this) : -1;
      if (i < 0) return own.call(this);
      const top = i * 1000 - scroll.y;
      return { top, bottom: top + 900, left: 0, right: 1280, width: 1280, height: 900, x: 0, y: top, toJSON() {} } as DOMRect;
    };
  };
}

// home opens Home, laid out as laidOut says.
function home(o: { url?: string; reduced?: boolean; scroll?: Scroll } = {}): Promise<Page> {
  return open('index.html', { url: o.url, reduced: o.reduced, before: laidOut(o.scroll ?? { y: 0 }) });
}

// seen is what the ride and the mock did, as it happened: hero<i>:<state>
// for the hero's stops, back while the hot track is on_fail's, <item id>:<state>
// for the mock's steps, and divider once the Trail holds one.
function seen(p: Page): Set<string> {
  const out = new Set<string>();
  const note = (): void => {
    $$(p.document, '#rail .stop.hero').forEach((s, i) => {
      for (const st of ['running', 'passed', 'failed']) if (s.classList.contains('st-' + st)) out.add('hero' + i + ':' + st);
    });
    if (p.document.querySelector('#hot.fail')) out.add('back');
    for (const it of $$(p.document, '.rl-item')) {
      for (const st of ['running', 'asking', 'passed', 'failed']) if (it.classList.contains('st-' + st)) out.add(it.id + ':' + st);
    }
    if (p.document.querySelector('.tr-div')) out.add('divider');
  };
  new p.w.MutationObserver(note).observe(p.document.body, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
  note();
  return out;
}

// until moves the page's time on, 50 ms at a time, until ok holds, and
// fails naming what it waited for when it does not within ms.
async function until(p: Page, ok: () => boolean, what: string, ms: number): Promise<void> {
  for (let t = 0; t <= ms; t += 50) {
    if (ok()) return;
    await p.tick(50);
  }
  assert.fail('waited ' + ms + ' ms for ' + what);
}

const text = (p: Page, sel: string): string => $(p.document, sel).textContent || '';
const records = (p: Page): number => $$(p.document, '#trail .tr-r').length;
const chips = (p: Page): Element[] => $$(p.document, '#rail .stop.chip');

test('Home draws the rail: the track, the robot, five hero stops, a chip per section and every shape', async () => {
  const p = await home();
  try {
    // The load rebuilds the rail a moment after the page opens.
    await p.tick(200);
    const d = p.document;
    assert.ok(d.querySelector('#rail #track') && d.querySelector('#rail #bot'), 'the rail has no track or no robot');
    assert.equal($$(d, '#rail .stop.hero').length, 5, 'the hero rail does not have five stops');
    assert.equal(chips(p).length, $$(d, '[data-chip]').length - 1, 'a section has no chip on the rail');
    assert.equal($$(d, '#rail .stop .mini').length, 10, 'the kit did not draw every stop of the rail');
    assert.equal($$(d, '#fig [data-mini] .mini').length, 8, 'the kit did not draw every shape of the figure');
    assert.ok(d.querySelector('#rail .stop.hero .mini.k-agent'), 'the code stop is not the robot');
    // At the top of the page the hero's tour plays: no chip runs.
    for (const c of chips(p)) assert.match(c.getAttribute('class') || '', /\bst-pending\b/, 'at the top of the page a chip runs');
    assert.ok($<HTMLDetailsElement>(d, 'details.op').open, 'the operator disclosure is not open when the page loads');
    assert.deepEqual(p.problems, []);
  } finally {
    p.close();
  }
});

test('the scroll takes the robot to each section’s chip in turn', async () => {
  const scroll = { y: 0 };
  const p = await home({ scroll });
  try {
    await p.tick(200);
    const n = chips(p).length;
    assert.ok(n > 0, 'the rail has no chip');
    for (let i = 0; i < n; i++) {
      scroll.y = (i + 1) * 1000;
      p.w.dispatchEvent(new p.w.Event('scroll'));
      await until(p, () => chips(p)[i].classList.contains('st-running'), 'chip ' + i + ' to run', 3000);
      chips(p).forEach((c, j) => {
        if (j < i) assert.ok(c.classList.contains('st-passed'), 'at chip ' + i + ', chip ' + j + ' before it is not passed');
        if (j > i) assert.ok(c.classList.contains('st-pending'), 'at chip ' + i + ', chip ' + j + ' after it is not pending');
      });
      for (const h of $$(p.document, '#rail .stop.hero')) assert.ok(h.classList.contains('st-passed'), 'past the hero, a hero stop is not passed');
    }
    scroll.y = 0;
    p.w.dispatchEvent(new p.w.Event('scroll'));
    await p.tick(100);
    for (const c of chips(p)) assert.ok(c.classList.contains('st-pending'), 'back at the top, a chip is not pending');
    assert.deepEqual(p.problems, []);
  } finally {
    p.close();
  }
});

test("focusing or hovering a callout highlights only its part of the figure and its TOML", async () => {
  const p = await home();
  try {
    const d = p.document, fig = $(d, '#fig');
    const notes = $$(d, '.note');
    assert.equal(notes.map((n) => n.dataset.n).join(' '), '1 2 3 4 5 6 7 8 9 10 11', 'the callouts are not eleven, in order');
    for (const n of notes) {
      const k = n.dataset.n || '';
      assert.equal(n.tabIndex, 0, 'callout ' + k + ' is not focusable');
      n.focus();
      assert.equal(d.activeElement, n, 'callout ' + k + ' does not take focus');
      assert.ok(fig.classList.contains('has-hi'), 'focusing callout ' + k + ' does not dim the figure');
      const lit = $$(d, '#fig [data-n].hi');
      assert.ok(lit.length > 0 && lit.every((g) => g.dataset.n === k), 'focusing callout ' + k + ' highlights the wrong part of the figure');
      const toml = $$(d, 'pre [data-n="' + k + '"]');
      assert.ok(toml.length > 0 && toml.every((s) => s.classList.contains('hi')), 'focusing callout ' + k + ' does not highlight its TOML');
      assert.equal(d.querySelector('pre [data-n]:not([data-n="' + k + '"]).hi'), null, 'focusing callout ' + k + ' highlights other TOML');
    }
    notes[notes.length - 1].blur();
    assert.ok(!fig.classList.contains('has-hi') && !d.querySelector('.hi'), 'leaving the callouts keeps a highlight');
    const path = $(d, '#fig g[data-n="6"]');
    path.dispatchEvent(new p.w.MouseEvent('mouseenter'));
    assert.ok($(d, '.note[data-n="6"]').classList.contains('hi') && $(d, 'pre [data-n="6"]').classList.contains('hi'), 'hovering the on_fail path does not light its callout and TOML');
    path.dispatchEvent(new p.w.MouseEvent('mouseleave'));
    assert.equal(d.querySelector('.hi'), null, 'leaving the figure keeps a highlight');
    assert.deepEqual(p.problems, []);
  } finally {
    p.close();
  }
});

test('the mock fails a check, sends the run back, ships, starts again, and obeys Pause, Resume and Kill, while the hero’s tour is rejected at review, goes back and ships', async () => {
  const p = await home();
  try {
    const d = p.document, s = seen(p);
    const pause = $(d, '#pause'), kill = $(d, '#kill'), pill = (): string => text(p, '#runstate');
    await until(p, () => s.has('divider'), 'the mock to send the run back', 9000);
    assert.ok(s.has('it-checks:failed'), 'the mock never failed checks');
    const tags = new Set($$(d, '#trail .tg').map((t) => t.textContent));
    for (const t of ['$', 'tool', 'out', 'msg']) assert.ok(tags.has(t), 'the trail has no ' + t + ' record: ' + [...tags].join(' '));
    assert.notEqual(text(p, '#newpill'), '0 new', 'the trail pill counts nothing new');
    assert.equal(text(p, '#newpill'), records(p) + ' new', 'the trail pill does not count the records');

    await until(p, () => s.has('it-ship:passed'), 'the mock to ship', 9000);
    assert.ok($(d, '#it-ship').classList.contains('st-passed'), 'ship did not pass');
    assert.ok(pill() === 'passed' && pause.hidden && kill.hidden, 'the mock did not end as passed');
    await until(p, () => pill() === 'running' && $(d, '#it-ship').classList.contains('st-pending'), 'the mock to start again', 5000);
    assert.ok(!pause.hidden && !kill.hidden, 'the mock started again without its buttons');

    // Pause lets the step finish, then holds; Resume goes on.
    click(p.w, pause);
    assert.ok(pill() === 'pausing' && text(p, '#pause') === 'Resume', 'Pause did not start pausing');
    await until(p, () => pill() === 'paused', 'the run to pause', 3000);
    const held = records(p);
    await p.tick(3000);
    assert.equal(records(p), held, 'a paused run went on');
    click(p.w, pause);
    assert.ok(pill() === 'running' && text(p, '#pause') === 'Pause', 'Resume did not resume');
    await until(p, () => records(p) > held, 'the resumed run to go on', 2000);

    // Kill asks first, then ends the run; Replay starts it again.
    click(p.w, kill);
    assert.ok(text(p, '#kill') === 'Kill the run?' && pill() === 'running', 'Kill did not ask first');
    click(p.w, kill);
    assert.ok(pill() === 'killed' && pause.hidden && text(p, '#kill') === 'Replay', 'Kill did not end the run');
    assert.ok($(d, '#mon').classList.contains('killed') && text(p, '#mon .cont').includes('looprail run --continue'), 'a killed run does not show how to continue it');
    assert.ok($$(d, '.tr-div').some((x) => x.textContent === 'looprail: a person killed the run'), 'the trail does not record the kill');
    const killed = records(p);
    await p.tick(3000);
    assert.equal(records(p), killed, 'a killed run went on');
    click(p.w, kill);
    assert.ok(pill() === 'running' && !pause.hidden && text(p, '#kill') === 'Kill' && records(p) === 0, 'Replay did not start the mock again');
    await until(p, () => records(p) > 0, 'the replayed run to go on', 2000);
    // The hero's tour played meanwhile, as the window stayed at the top.
    await until(p, () => s.has('hero3:failed') && s.has('back') && s.has('hero4:running'), 'the tour to be rejected at review, go back and ship', 5000);
    assert.deepEqual(p.problems, []);
  } finally {
    p.close();
  }
});

test('an unanswered Kill disarms itself', async () => {
  const p = await home();
  try {
    const kill = $(p.document, '#kill');
    click(p.w, kill);
    assert.ok(text(p, '#kill') === 'Kill the run?' && kill.classList.contains('armed'), 'Kill did not ask first');
    await p.tick(4100);
    assert.ok(text(p, '#kill') === 'Kill' && !kill.classList.contains('armed'), 'Kill stayed armed');
    assert.equal(text(p, '#runstate'), 'running');
    assert.deepEqual(p.problems, []);
  } finally {
    p.close();
  }
});

test('with reduced motion the mock holds still, Pause and Resume still work, and the tour plays in hops', async () => {
  const p = await home({ reduced: true });
  try {
    const s = seen(p), pill = (): string => text(p, '#runstate');
    const held = records(p);
    assert.ok(held > 0, 'the held mock shows no records');
    await p.tick(3000);
    assert.equal(records(p), held, 'the mock is not holding still');
    assert.equal(text(p, '#clock'), '0:03', 'the held mock’s clock moves');
    click(p.w, $(p.document, '#pause'));
    assert.equal(pill(), 'paused', 'Pause does not pause a held mock');
    click(p.w, $(p.document, '#pause'));
    assert.equal(pill(), 'running', 'Resume does not resume a held mock');
    await p.tick(3000);
    assert.equal(records(p), held, 'Resume set the held mock going');
    await until(p, () => s.has('hero3:failed') && s.has('back') && s.has('hero4:running'), 'the stepped tour to be rejected at review, go back and ship', 20000);
    assert.deepEqual(p.problems, []);
  } finally {
    p.close();
  }
});

test('the install command names the host it was served from', async () => {
  const landing = (w: Win): typeof looprail.site.landing => (w as unknown as { looprail: typeof looprail }).looprail.site.landing;
  const p = await home({ url: 'https://example.test/looprail/' });
  try {
    const want = 'curl -fsSL https://example.test/looprail/install.sh | sh\nlooprail install';
    assert.equal(text(p, '#install-cmd'), want);
    assert.equal(landing(p.w).installCommand('https://example.test/looprail/index.html?x#y'), want);
    assert.deepEqual(p.problems, []);
  } finally {
    p.close();
  }
  // Opened from disk, it keeps the one the page was built with.
  const q = await home({ url: 'file:///srv/site/index.html' });
  try {
    assert.equal(text(q, '#install-cmd'), 'curl -fsSL https://looprails.io/install.sh | sh\nlooprail install');
    assert.deepEqual(q.problems, []);
  } finally {
    q.close();
  }
});
