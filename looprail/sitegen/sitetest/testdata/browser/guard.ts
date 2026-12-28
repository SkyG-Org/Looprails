// guard runs first on every page the browser tests of the built site
// serve, after a Content-Security-Policy that blocks any request to another
// site. It stands in for GitHub: the one request a page may make to another
// site, the latest release, is answered with window.testBuilt, the version
// the site was built with, so the label keeps it. It notes, for
// window.testProblems to return, an error the page throws, rejects or logs,
// a file it cannot load, and a request to another site: a fetch, a request
// the policy blocks, or a file the browser fetched.
namespace looprailSite.guard {
  const latest = 'https://api.github.com/repos/SkyG-Org/Looprails/releases/latest';
  const problems: string[] = [];
  const own = window.fetch.bind(window);

  // A ResizeObserver that deferred a notification to the next frame is
  // reported as an error event but logged to no console: no error here.
  window.addEventListener(
    'error',
    (e) => {
      const el = e.target;
      if (el && el !== window && el instanceof Element) problems.push('could not load ' + (el.getAttribute('src') || el.getAttribute('href') || el.tagName));
      else if (!/^ResizeObserver loop/.test(e.message)) problems.push('threw: ' + e.message);
    },
    true,
  );
  window.addEventListener('unhandledrejection', (e) => problems.push('unhandled rejection: ' + String(e.reason)));
  for (const k of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    console[k] = (...args: unknown[]) => {
      problems.push('logged (' + k + '): ' + args.map(String).join(' '));
    };
  }
  document.addEventListener('securitypolicyviolation', (e) => problems.push('requested ' + e.blockedURI + ' (' + e.violatedDirective + ')'));
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.origin === location.origin) return own(input, init);
    if (url.href !== latest) {
      problems.push('fetched ' + url.href);
      return Promise.reject(new TypeError('Failed to fetch'));
    }
    const answer = JSON.stringify({ tag_name: 'looprail-' + window.testBuilt.version, html_url: window.testBuilt.href });
    return Promise.resolve(new Response(answer, { status: 200, headers: { 'Content-Type': 'application/json' } }));
  };
  window.testProblems = (): string[] => {
    for (const r of performance.getEntriesByType('resource')) {
      if (!/^(data|blob):/.test(r.name) && new URL(r.name).origin !== location.origin) problems.push('fetched ' + r.name);
    }
    return problems.slice();
  };
}
