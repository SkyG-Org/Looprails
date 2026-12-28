// Every page of a release build, as a visitor's browser runs it: its
// scripts throw, reject and log nothing and request nothing but GitHub's
// latest release; the header and the footer hold Home, Docs, Cheatsheet and
// Spec; the brand reads Looprails and links Home; the header has the GitHub
// link and the version label; and code is highlighted with no tokeniser
// script.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { $, $$, fixtures, json, open, type Page } from './site.ts';

function nav(p: Page, where: string, root: string): void {
  const links = $$<HTMLAnchorElement>(p.document, where + ' nav.pages a');
  assert.deepEqual(
    links.map((a) => a.textContent?.trim()),
    fixtures.pages.map((f) => f.label),
    'the ' + where + "'s nav",
  );
  assert.deepEqual(
    links.map((a) => a.href),
    fixtures.pages.map((f) => root + f.file),
    'the ' + where + "'s links",
  );
}

for (const { file } of fixtures.pages) {
  test(file + ' holds the nav, the brand, the GitHub link and the label, and runs cleanly', async () => {
    const root = 'https://looprails.io/';
    const p = await open(file, {
      url: root + file,
      answer: (url) => (url === fixtures.latest ? json(200, { tag_name: 'looprail-' + fixtures.version, html_url: fixtures.release }) : json(404, {})),
    });
    try {
      await p.tick(1000);
      nav(p, 'header.top', root);
      nav(p, 'footer.foot', root);
      const current = $$(p.document, 'header.top nav.pages a[aria-current="page"]');
      assert.deepEqual(
        current.map((a) => a.getAttribute('href')),
        [$$(p.document, 'header.top nav.pages a')[fixtures.pages.findIndex((f) => f.file === file)].getAttribute('href')],
        'the current page is not marked',
      );

      const brand = $<HTMLAnchorElement>(p.document, 'header.top a.brand');
      assert.equal(brand.textContent?.trim(), 'Looprails');
      assert.equal(brand.href, root + 'index.html');

      const gh = $<HTMLAnchorElement>(p.document, 'header.top .tools a.github');
      assert.equal(gh.getAttribute('aria-label'), 'GitHub');
      assert.equal(gh.href, fixtures.repo);
      assert.equal(gh.textContent?.trim(), '', "the GitHub link's name is not GitHub alone");
      assert.equal(gh.previousElementSibling?.id, 'theme-open', 'the GitHub link does not follow the Theme button');

      const label = $(p.document, 'header.top #release');
      assert.equal(label.textContent, fixtures.version);
      assert.equal(label.getAttribute('href'), fixtures.release);

      const tokens = $$(p.document, 'pre [class^="tk-"]');
      assert.ok(tokens.length > 0, 'no code is highlighted');
      for (const code of $$(p.document, 'code.language-toml, code.language-sh')) {
        assert.ok(code.querySelector('[class^="tk-"]'), 'a ' + code.className + ' block is not highlighted: ' + (code.textContent || '').slice(0, 80));
      }
      for (const s of $$<HTMLScriptElement>(p.document, 'body script')) {
        assert.doesNotMatch(s.text, /function (?:toml|colour)\(|Demo\.colour\(/, 'the page holds a tokeniser');
      }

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
