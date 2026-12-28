// The release label under the wordmark, site/ts/release.ts: it shows the
// built version until GitHub answers, then the latest release's, or the
// built version still when GitHub fails or refuses, with nothing logged; a
// second page of the visit asks GitHub nothing.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { $, fixtures, json, open, type Page, type Win } from './site.ts';

const stub = { version: '2027.1.2', url: 'https://github.com/SkyG-Org/Looprails/releases/tag/looprail-2027.1.2' };
const built = { version: fixtures.version, url: fixtures.repo + '/releases/latest' };

function label(p: Page): { version: string; url: string | null } {
  const l = $(p.document, 'header.top #release');
  return { version: l.textContent || '', url: l.getAttribute('href') };
}

// asked opens Home with GitHub answering as answer, 80 ms of the page's fake
// clock after it asks, and returns the page and what the label showed when
// the page asked. The delay runs on the window's timers, not Node's, so it
// ends within the tick of 100 ms after open's own tick of 50 ms, however
// fast the machine is.
async function asked(answer: () => Promise<Response>): Promise<{ p: Page; before: { version: string; url: string | null } | null }> {
  let before: { version: string; url: string | null } | null = null;
  let win: Win | null = null;
  const p = await open('index.html', {
    before: (w) => {
      win = w;
    },
    answer: (url) => {
      if (url !== fixtures.latest) return json(404, {});
      const w: Win | null = win;
      if (!w) throw new Error('the page asked GitHub before its window was set up');
      const l = w.document.getElementById('release');
      before = { version: l?.textContent || '', url: l?.getAttribute('href') ?? null };
      return new Promise((resolve, reject) => w.setTimeout(() => answer().then(resolve, reject), 80));
    },
  });
  await p.tick(100);
  return { p, before };
}

for (const c of [
  { name: 'GitHub answers', answer: () => json(200, { tag_name: 'looprail-' + stub.version, html_url: stub.url }), after: stub },
  { name: 'GitHub fails', answer: () => Promise.reject(new TypeError('Failed to fetch')), after: built },
  { name: 'GitHub refuses', answer: () => json(403, { message: 'API rate limit exceeded' }), after: built },
  { name: 'GitHub answers a page off github.com', answer: () => json(200, { tag_name: 'looprail-9.9.9', html_url: 'https://evil.example/x' }), after: built },
]) {
  test('the label shows the built version, then what it has when ' + c.name + '; a second page asks nothing', async () => {
    const { p, before } = await asked(c.answer);
    let second: Page | null = null;
    try {
      const latest = p.fetches.filter((f) => !f.url.includes(fixtures.telemetry.path));
      assert.deepEqual(
        latest.map((f) => [f.url, f.init.credentials]),
        [[fixtures.latest, 'omit']],
        'the page asked ' + JSON.stringify(latest.map((f) => f.url)),
      );
      assert.deepEqual(before, built, 'before the answer');
      assert.deepEqual(label(p), c.after, 'after the answer');
      assert.deepEqual(p.problems, []);

      // The second page of the visit has the first's session storage.
      const session = Object.fromEntries(Object.entries(p.w.sessionStorage));
      second = await open('docs/index.html', { session, answer: () => json(404, {}) });
      await second.tick(100);
      assert.deepEqual(
        second.fetches.filter((f) => f.url === fixtures.latest),
        [],
        'the second page asked GitHub too',
      );
      assert.deepEqual(label(second), c.after, 'on the second page');
      assert.deepEqual(second.problems, []);
    } finally {
      p.close();
      second?.close();
    }
  });
}

test('a spoilt kept release is asked for again', async () => {
  const p = await open('index.html', { session: { 'looprail-release': '{not json' }, answer: () => json(200, { tag_name: 'looprail-' + stub.version, html_url: stub.url }) });
  try {
    await p.tick(100);
    assert.equal(p.fetches.filter((f) => f.url === fixtures.latest).length, 1);
    assert.deepEqual(label(p), stub);
    assert.deepEqual(p.problems, []);
  } finally {
    p.close();
  }
});
