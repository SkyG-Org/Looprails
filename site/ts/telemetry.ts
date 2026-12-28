// The page reports its view, and on Home a few clicks, to the telemetry
// collector: one JSON object per event, posted to /t/site on its own
// origin in the form of Umami's /api/send, as the Telemetry page of the
// Spec lists. It sends only from looprails.io, never under Do Not Track,
// Global Privacy Control or a browser automation drives, so a preview, a
// page opened from disk, the Pages copy and the tests send nothing. It
// keeps no cookie and no storage key, sends no ID, never throws or logs,
// and never waits for an answer. Each data value is one of the lists of
// events, which a test holds to telemetry.SiteEvents.
namespace looprail.site.telemetry {
  export const website = '6cb1f330-444e-4f23-94b2-16c7d89f1990';
  export const host = 'looprails.io';
  export const path = '/t/site';
  const repo = 'https://github.com/SkyG-Org/Looprails';
  const downloads = repo + '/releases/latest/download/';

  // events are the named events, each with its one data field and the
  // values it may take.
  export const events: Record<string, Record<string, string[]>> = {
    install_copy: {},
    download: { file: ['linux-amd64', 'linux-arm64', 'darwin-arm64', 'checksums', 'releases'] },
    hero: { to: ['start', 'read'] },
    depth: { section: ['hero', 'start', 'watch', 'read', 'why', 'spec'] },
    demo: { action: ['pause', 'kill'] },
    outbound: { to: ['github'] },
  };

  const sections = events.depth.section;

  // page is the page's path, and of its query only the utm_ parameters.
  function page(): string {
    const kept = new URLSearchParams();
    new URLSearchParams(location.search).forEach((value, key) => {
      if (/^utm_/.test(key)) kept.append(key, value);
    });
    const query = kept.toString();
    return location.pathname + (query ? '?' + query : '');
  }

  // referrer is the origin of the page that linked this one, when it is
  // another site's, else "".
  function referrer(): string {
    try {
      const from = new URL(document.referrer);
      return /^https?:$/.test(from.protocol) && from.origin !== location.origin ? from.origin : '';
    } catch {
      return '';
    }
  }

  // download is the file a release link names, as events lists it: a
  // binary's <os>-<arch>, without the .gz the release compresses it in.
  function download(href: string): string {
    if (href === repo + '/releases') return 'releases';
    if (href.indexOf(downloads) !== 0) return '';
    const file = href.slice(downloads.length);
    return file === 'SHA256SUMS' ? 'checksums' : file.replace(/^looprail-/, '').replace(/\.gz$/, '');
  }

  // allowed says the page may send: from looprails.io, with fetch, and
  // with no Do Not Track, Global Privacy Control or automation.
  function allowed(): boolean {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (location.hostname !== host || typeof fetch !== 'function') return false;
    return !(nav.doNotTrack === '1' || nav.globalPrivacyControl === true || nav.webdriver === true);
  }

  function start(): void {
    let base: Record<string, string>;
    try {
      if (!allowed()) return;
      base = {
        website,
        hostname: host,
        url: page(),
        referrer: referrer(),
        title: document.title,
        language: navigator.language,
        screen: screen.width + 'x' + screen.height,
      };
    } catch {
      return;
    }

    // send posts one event: a page view with no name, else name and data.
    const send = (name?: string, data?: Record<string, string>): void => {
      try {
        const payload: Record<string, unknown> = { ...base };
        if (name) payload.name = name;
        if (data) payload.data = data;
        fetch(path, {
          method: 'POST',
          keepalive: true,
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'event', payload }),
        }).catch(() => {});
      } catch {
        // Nothing a visitor sees.
      }
    };

    // track sends the event name, with key set to value when it has a
    // field, and nothing for a name, a key or a value not in events.
    const track = (name: string, key?: string, value?: string): void => {
      if (!Object.prototype.hasOwnProperty.call(events, name)) return;
      const fields = events[name];
      if (!key) {
        if (Object.keys(fields).length === 0) send(name);
        return;
      }
      if (!Object.prototype.hasOwnProperty.call(fields, key) || value === undefined || !fields[key].includes(value)) return;
      send(name, { [key]: value });
    };

    send();

    const home = document.body.classList.contains('page-landing');
    const pressed: Record<string, boolean> = {};
    let deepest = -1;
    let left = false;
    document.addEventListener(
      'click',
      (e) => {
        try {
          const t = e.target instanceof Element ? e.target : null;
          if (!t) return;
          const a = t.closest('a[href]');
          if (home) {
            const action = t.closest('#pause, #kill')?.id;
            if (action && !pressed[action]) {
              pressed[action] = true;
              track('demo', 'action', action);
            }
          }
          if (!(a instanceof HTMLAnchorElement)) return;
          if (home && a.closest('#hero .cta')) track('hero', 'to', a.hash.slice(1));
          else if (home && download(a.href)) track('download', 'file', download(a.href));
          else if (a.href === repo || a.href.indexOf(repo + '/') === 0) track('outbound', 'to', 'github');
        } catch {
          // Nothing a visitor sees.
        }
      },
      true,
    );
    if (!home) return;
    document.addEventListener(
      'copy',
      (e) => {
        try {
          const cmd = document.getElementById('install-cmd');
          const from = window.getSelection()?.anchorNode;
          if (cmd && ((e.target instanceof Node && cmd.contains(e.target)) || (from && cmd.contains(from)))) track('install_copy');
        } catch {
          // Nothing a visitor sees.
        }
      },
      true,
    );
    // look notes the last section that is in view now, or was before.
    const look = (): void => {
      try {
        sections.forEach((id, i) => {
          const r = document.getElementById(id)?.getBoundingClientRect();
          if (r && i > deepest && r.top < innerHeight && r.bottom > 0) deepest = i;
        });
      } catch {
        // Nothing a visitor sees.
      }
    };
    // leave sends how deep the visit went, once, as the page is hidden or
    // left.
    const leave = (): void => {
      if (left) return;
      look();
      if (deepest < 0) return;
      left = true;
      track('depth', 'section', sections[deepest]);
    };
    look();
    addEventListener('scroll', look, { passive: true });
    addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') leave();
    });
  }

  if (typeof document !== 'undefined') start();
}
