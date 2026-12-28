// The release label under the wordmark shows the version the page was built
// with, then the latest release's, which it asks GitHub for once a visit and
// keeps in sessionStorage under looprail-release, so the other pages of the
// visit reuse it. When GitHub does not answer, or refuses, the built version
// stays, and nothing is logged.
namespace looprail.site.release {
  export interface Release {
    version: string;
    url: string;
  }

  export const key = 'looprail-release';

  // latest is build.Latest, the one request a page makes to another site.
  export const latest = 'https://api.github.com/repos/SkyG-Org/Looprails/releases/latest';

  // read gives a release from GitHub's answer, or null: its tag without
  // looprail-, and its page, which must be on github.com over https.
  export function read(answer: unknown): Release | null {
    if (!answer || typeof answer !== 'object') return null;
    const { tag_name: tag, html_url: page } = answer as { tag_name?: unknown; html_url?: unknown };
    if (typeof tag !== 'string' || typeof page !== 'string') return null;
    let url: URL;
    try {
      url = new URL(page);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' || url.hostname !== 'github.com') return null;
    const version = tag.replace(/^looprail-/, '');
    return version ? { version, url: url.href } : null;
  }

  function show(label: HTMLAnchorElement, release: Partial<Release> | null): void {
    if (!release || typeof release.version !== 'string' || !release.version) return;
    label.textContent = release.version;
    if (typeof release.url === 'string') label.href = release.url;
  }

  function keep(release: Release | Record<string, never>): void {
    try {
      sessionStorage.setItem(key, JSON.stringify(release));
    } catch {
      // The next page asks again.
    }
  }

  function start(): void {
    const label = document.getElementById('release');
    if (!(label instanceof HTMLAnchorElement) || typeof fetch !== 'function') return;
    try {
      const kept = sessionStorage.getItem(key);
      if (kept !== null) {
        show(label, JSON.parse(kept) as Partial<Release> | null);
        return;
      }
    } catch {
      // No storage, or a value spoilt: ask GitHub.
    }
    void fetch(latest, { credentials: 'omit' })
      .then((response) => (response.ok ? response.json() : null))
      .then(read)
      .then(
        (release) => {
          // A failed answer is kept too, so the visit asks only once.
          keep(release || {});
          show(label, release);
        },
        () => keep({}),
      );
  }

  if (typeof document !== 'undefined') start();
}
