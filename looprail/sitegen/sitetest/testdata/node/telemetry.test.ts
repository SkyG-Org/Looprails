// The pages' telemetry, site/ts/telemetry.ts: what each page posts to the
// collector, served as looprails.io, and that it posts nothing when it may
// not. The Telemetry page's list, telemetry.SiteEvents, comes from Go. Each
// page's visit also holds that it runs cleanly and requests nothing off the
// site but GitHub's latest release. What each page draws at build time, its
// nav, brand, GitHub link, label and highlighted code, site_test.go and
// header_test.go hold from the built markup.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { $, $$, click, fixtures, json, open, type Page, type Win } from './site.ts';

const t = fixtures.telemetry;

// sent is what a page posts for event, with data, on the page at path with
// title, when the visitor came from referrer.
function sent(path: string, title: string, referrer: string, event?: string, data?: Record<string, string>): string {
  const payload: Record<string, unknown> = {
    website: t.website,
    hostname: t.host,
    url: path,
    referrer,
    title,
    language: 'en-GB',
    screen: '1440x960',
  };
  if (event) payload.name = event;
  if (data) payload.data = data;
  return canonical({ type: 'event', payload });
}

// canonical is v as JSON with its keys sorted.
function canonical(v: unknown): string {
  return JSON.stringify(v, (_, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1))) : x,
  );
}

// posts are the bodies the page posted to the collector, each canonical,
// sorted, after checking each is a keepalive JSON POST with no credentials.
function posts(p: Page): string[] {
  const out: string[] = [];
  for (const f of p.fetches) {
    if (new URL(f.url).pathname !== t.path) continue;
    const headers = new Headers(f.init.headers);
    assert.equal(f.init.method, 'POST', f.url);
    assert.equal(f.init.keepalive, true, 'a post is not keepalive');
    assert.equal(f.init.credentials, 'omit', 'a post sends credentials');
    assert.equal(headers.get('Content-Type'), 'application/json');
    assert.equal(new URL(f.url).search, '', 'a post has a query');
    out.push(canonical(JSON.parse(String(f.init.body))));
  }
  return out.sort();
}

// extra adds a link the page does not hold into parent.
function extra(w: Win, parent: Element, href: string): HTMLAnchorElement {
  const a = w.document.createElement('a');
  a.href = href;
  a.textContent = 'extra';
  parent.appendChild(a);
  return a;
}

function copy(w: Win, el: Element): void {
  const range = w.document.createRange();
  const selection = w.getSelection();
  range.selectNodeContents(el);
  selection?.removeAllRanges();
  selection?.addRange(range);
  el.dispatchEvent(new w.Event('copy', { bubbles: true, cancelable: true }));
  selection?.removeAllRanges();
}

// inView makes the element id the one the window shows, as a scroll there
// would, and every other out of it.
function inView(w: Win, id: string): void {
  w.Element.prototype.getBoundingClientRect = function (this: Element) {
    const shown = this.id === id;
    return { top: shown ? 10 : 5000, bottom: shown ? 400 : 5400, left: 0, right: 100, width: 100, height: 390, x: 0, y: 0, toJSON() {} } as DOMRect;
  };
}

// drive does on Home what each event is sent for, and what none is sent
// for: it copies the install command and the title, clicks every release
// link, the hero's buttons, Pause and Kill twice each, a link to the guide,
// and a release link and a hero button the page does not hold, scrolls to
// the Read section and back, then leaves twice.
async function drive(p: Page): Promise<void> {
  const { w, document: d } = p;
  const downloads = fixtures.repo + '/releases/latest/download/';
  copy(w, $(d, '#install-cmd'));
  copy(w, $(d, '#hero-title'));
  for (const a of $$<HTMLAnchorElement>(d, '#install a')) {
    if (a.href.startsWith(downloads) || a.href === fixtures.repo + '/releases') click(w, a);
  }
  click(w, extra(w, $(d, '#install'), downloads + 'looprail-windows-amd64'));
  for (const a of $$(d, '#hero .cta a')) click(w, a);
  click(w, extra(w, $(d, '#hero .cta'), '#why'));
  click(w, $(d, 'a[href="guide/#examples"]'));
  for (const id of ['#pause', '#pause', '#kill', '#kill']) click(w, $(d, id));
  inView(w, 'read');
  w.dispatchEvent(new w.Event('scroll'));
  await p.tick(400);
  inView(w, 'hero');
  w.dispatchEvent(new w.Event('scroll'));
  await p.tick(400);
  w.dispatchEvent(new w.Event('pagehide'));
  w.dispatchEvent(new w.Event('pagehide'));
}

test('the pages send the events the Telemetry page lists, to their own origin', async () => {
  const p = await open('index.html', { url: 'https://example.invalid/' });
  try {
    const site = (p.w as unknown as { looprail: { site: { telemetry: Record<string, unknown> } } }).looprail.site.telemetry;
    assert.equal(site.website, t.website);
    assert.equal(site.host, t.host);
    assert.equal(site.path, t.path);
    assert.deepEqual(JSON.parse(JSON.stringify(site.events)), t.events);
  } finally {
    p.close();
  }
});

const visits = [
  { name: 'home, a 404', page: 'index.html', answer: 404, from: 'https://news.example/a/b?c=d#e', referrer: 'https://news.example' },
  { name: 'home, no answer', page: 'index.html', answer: 0, from: '', referrer: '' },
  { name: 'docs, from the site', page: 'docs/index.html', answer: 200, from: 'https://looprails.io/cheatsheet/?utm_source=self', referrer: '' },
  { name: 'cheatsheet, a 500', page: 'cheatsheet/index.html', answer: 500, from: 'https://news.example/', referrer: 'https://news.example' },
  { name: 'guide, no answer', page: 'guide/index.html', answer: 0, from: '', referrer: '' },
];

for (const v of visits) {
  test('served as looprails.io, ' + v.name + ': each page posts its view, its GitHub link and Home its actions', async () => {
    const path = '/' + v.page.replace(/index\.html$/, '');
    const p = await open(v.page, {
      url: 'https://looprails.io' + path + '?utm_source=news&from=x&id=7&utm_campaign=launch#nowhere',
      referrer: v.from || undefined,
      answer: (url) => {
        if (new URL(url).pathname !== t.path) return json(200, { tag_name: 'looprail-' + fixtures.version, html_url: fixtures.release });
        if (!v.answer) return Promise.reject(new TypeError('Failed to fetch'));
        return Promise.resolve(new Response(v.answer === 200 ? '' : 'no', { status: v.answer }));
      },
    });
    try {
      const { w, document: d } = p;
      // A page follows no link the test clicks.
      w.addEventListener('click', (e) => e.preventDefault());
      click(w, $(d, 'header.top a.github'));
      const home = v.page === 'index.html';
      if (home) await drive(p);
      await p.tick(300);
      const title = d.title;
      const at = path + '?utm_source=news&utm_campaign=launch';
      const want = [sent(at, title, v.referrer), sent(at, title, v.referrer, 'outbound', { to: 'github' })];
      if (home) {
        want.push(sent(at, title, v.referrer, 'install_copy'));
        for (const file of ['linux-amd64', 'linux-arm64', 'darwin-arm64', 'checksums', 'releases']) want.push(sent(at, title, v.referrer, 'download', { file }));
        for (const [e, k, value] of [
          ['hero', 'to', 'start'],
          ['hero', 'to', 'read'],
          ['demo', 'action', 'pause'],
          ['demo', 'action', 'kill'],
          ['depth', 'section', 'read'],
        ]) {
          want.push(sent(at, title, v.referrer, e, { [k]: value }));
        }
      }
      assert.deepEqual(posts(p), want.sort());
      assert.equal(d.cookie, '', 'the page set a cookie');
      assert.equal(w.localStorage.length, 0, 'the page stored something in localStorage');
      const kept = Object.keys(w.sessionStorage).filter((k) => k !== 'looprail-release');
      assert.deepEqual(kept, [], 'the page stored something in sessionStorage');
      // The page requests nothing off the site but GitHub's latest
      // release, and runs with nothing thrown, rejected or logged.
      const other = p.fetches.filter((f) => new URL(f.url).origin !== 'https://looprails.io' && f.url !== fixtures.latest);
      assert.deepEqual(
        other.map((f) => f.url),
        [],
        'the page requested another site',
      );
      assert.deepEqual(p.problems, []);
    } finally {
      p.close();
    }
  });
}

const quiet = [
  { name: 'under Do Not Track', url: 'https://looprails.io/', visitor: { doNotTrack: '1' } },
  { name: 'with Global Privacy Control', url: 'https://looprails.io/', visitor: { globalPrivacyControl: true } },
  { name: 'when a browser automation drives it', url: 'https://looprails.io/', visitor: { webdriver: true } },
  { name: 'on another host', url: 'https://preview.example/', visitor: {} },
  { name: 'opened from disk', url: 'file:///home/someone/site/index.html', visitor: {} },
];

for (const q of quiet) {
  test('Home posts nothing, whatever the visitor does, ' + q.name, async () => {
    const p = await open('index.html', { url: q.url, visitor: q.visitor, answer: () => json(404, {}) });
    try {
      p.w.addEventListener('click', (e) => e.preventDefault());
      click(p.w, $(p.document, 'header.top a.github'));
      await drive(p);
      await p.tick(300);
      assert.deepEqual(
        p.fetches.filter((f) => f.url.includes(t.path)).map((f) => f.init.body),
        [],
      );
    } finally {
      p.close();
    }
  });
}
