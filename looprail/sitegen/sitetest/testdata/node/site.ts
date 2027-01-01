// site opens a page of the built site in jsdom, as a visitor's browser
// would run it, for the node tests beside it, which TestThePagesInNode in
// sitetest runs with node --test. The site is the folder LOOPRAIL_SITE
// names, which the Go test built, and LOOPRAIL_FIXTURES names a JSON file of
// what the tests hold the pages to (Fixtures). The page's inline scripts run
// in document order, its styles are left out (jsdom lays nothing out), and
// its timers, frames and clock are fake, so a test moves time on with tick.
// Each window stubs what jsdom lacks or what a test sets: matchMedia,
// ResizeObserver, IntersectionObserver, a canvas, scrolling, the dialog's
// showModal, fetch, the clipboard, and what the page reads of the visitor.
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';

const modules = process.env.LOOPRAIL_PAGE_MODULES;
if (!modules || !path.isAbsolute(modules)) throw new Error('LOOPRAIL_PAGE_MODULES must be an absolute directory');
const site = process.env.LOOPRAIL_SITE;
if (!site) throw new Error('LOOPRAIL_SITE must name the built site');
const require = createRequire(import.meta.url);

// What the tests use of jsdom and of @sinonjs/fake-timers, which ship no
// declarations the tests can read.
interface VirtualConsole {
  on(event: string, listener: (...args: unknown[]) => void): void;
}
interface JSDOMInstance {
  window: Win;
}
interface JSDOMOptions {
  url: string;
  referrer?: string;
  runScripts: 'dangerously';
  pretendToBeVisual: boolean;
  virtualConsole: VirtualConsole;
  beforeParse(window: Win): void;
}
interface Clock {
  tickAsync(ms: number): Promise<number>;
  runToLastAsync(): Promise<number>;
  uninstall(): void;
}
const { JSDOM, VirtualConsole: Console } = require(path.join(modules, 'jsdom')) as {
  JSDOM: new (html: string, options: JSDOMOptions) => JSDOMInstance;
  VirtualConsole: new () => VirtualConsole;
};
const timers = require(path.join(modules, '@sinonjs/fake-timers')) as {
  withGlobal(w: Win): { install(options: { now: number; toFake?: string[] }): Clock };
};

export type Win = Window & typeof globalThis;

// Fixtures are what the Go test passes the node tests.
export interface Fixtures {
  // version is the release the site was built with, and release its page.
  version: string;
  release: string;
  // latest is build.Latest, the one request a page makes to another site.
  latest: string;
  // repo is build.Repo.
  repo: string;
  // telemetry is what telemetry.Site* says the pages send.
  telemetry: {
    website: string;
    host: string;
    path: string;
    events: Record<string, Record<string, string[]>>;
  };
  // pages are the built pages, as sitetest.Pages names them, with the label
  // of each in the nav.
  pages: { file: string; label: string }[];
}

export const fixtures = JSON.parse(fs.readFileSync(process.env.LOOPRAIL_FIXTURES || '', 'utf8')) as Fixtures;

// Fault is a change to one script of the site, or to the theme-head script
// every page runs, that its tests must reject: sitetest's
// TestTheSiteTestsRejectTheirFaults puts it in LOOPRAIL_FAULT as JSON.
// file is the source under the repository's root, and find and replace the
// text of its compiled script and what goes in its place. Unset, nothing
// is changed.
export interface Fault {
  file: string;
  find: string;
  replace: string;
}
export const fault: Fault | null = process.env.LOOPRAIL_FAULT ? (JSON.parse(process.env.LOOPRAIL_FAULT) as Fault) : null;

// faulted is text with the fault's change in it, where it holds the
// fault's text once, as a page holds the scripts it carries once each. A
// text that holds it more than once fails, so a change cannot land in the
// wrong place.
export function faulted(text: string, what: string): string {
  if (!fault) return text;
  const n = text.split(fault.find).length - 1;
  if (n > 1) throw new Error('LOOPRAIL_FAULT: ' + JSON.stringify(fault.find) + ' is in ' + what + ' ' + n + ' times, not once');
  return n === 1 ? text.replace(fault.find, () => fault.replace) : text;
}

// html is the built page at name, as sitetest.Pages names it, with the
// fault in it when LOOPRAIL_FAULT names one.
export function html(name: string): string {
  return faulted(fs.readFileSync(path.join(site || '', name), 'utf8'), name);
}

// Post is a request the page made, with what it sent.
export interface Post {
  url: string;
  init: RequestInit;
}

export interface Options {
  // url is the address the page is opened at: looprails.io's, by default.
  url?: string;
  referrer?: string;
  // width is the window's width, which (max-width: ...) queries read.
  width?: number;
  height?: number;
  dark?: boolean;
  reduced?: boolean;
  // answer answers each fetch; with none, a fetch fails.
  answer?: (url: string, init: RequestInit) => Promise<Response>;
  // local and session are what the storage holds when the page opens.
  local?: Record<string, string>;
  session?: Record<string, string>;
  // visitor is what navigator says, over webdriver false, doNotTrack
  // null, globalPrivacyControl false and language en-GB.
  visitor?: Record<string, unknown>;
  // screen is the screen's width and height.
  screen?: [number, number];
  // before runs on the window before the page's first script.
  before?: (w: Win) => void;
}

export interface Page {
  w: Win;
  document: Document;
  // fetches are the requests the page made, in order.
  fetches: Post[];
  // copied is what the page wrote to the clipboard.
  copied: string[];
  // problems are what the page threw, rejected or logged.
  problems: string[];
  // tick moves the page's time on by ms, running its timers and frames.
  tick(ms: number): Promise<void>;
  close(): void;
}

// stripStyles leaves the page's <style> blocks out: jsdom lays nothing out,
// and parsing the sheets slows every getComputedStyle.
function stripStyles(page: string): string {
  return page.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
}

// headOf is the built page at name cut to what runs before its body: its
// <html> tag, as the page draws it, and the inline scripts of its <head>,
// in order, with nothing else.
export function headOf(name: string): string {
  const page = html(name);
  const root = /<html\b[^>]*>/i.exec(page);
  const end = page.search(/<\/head>/i);
  if (!root || end < 0) throw new Error(name + ' has no <html> or no </head>');
  const scripts = [...page.slice(0, end).matchAll(/<script>([\s\S]*?)<\/script>/gi)].map((m) => m[0]);
  if (scripts.length === 0) throw new Error(name + ' runs no inline script in its head');
  return '<!doctype html>' + root[0] + '<head>' + scripts.join('') + '</head><body></body></html>';
}

// open opens the built page at name and runs it until its scripts have
// started.
export function open(name: string, o: Options = {}): Promise<Page> {
  return openMarkup(name, html(name), o);
}

// head runs the head of the built page at name alone (headOf), as open runs
// the page, at the page's address: what the page does before it paints,
// with none of its body to read.
export function head(name: string, o: Options = {}): Promise<Page> {
  return openMarkup(name, headOf(name), o);
}

async function openMarkup(name: string, markup: string, o: Options): Promise<Page> {
  const problems: string[] = [];
  const fetches: Post[] = [];
  const copied: string[] = [];
  const console = new Console();
  console.on('jsdomError', (e) => problems.push('jsdom: ' + String((e as Error).message || e)));
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    console.on(level, (...args) => problems.push('logged (' + level + '): ' + args.map(String).join(' ')));
  }
  let clock: Clock | undefined;
  const width = o.width ?? 1280;
  const dom = new JSDOM(stripStyles(markup), {
    url: o.url ?? 'https://looprails.io/' + name.replace(/index\.html$/, ''),
    referrer: o.referrer,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole: console,
    beforeParse(w) {
      clock = timers.withGlobal(w).install({ now: Date.UTC(2026, 11, 7, 9, 0, 0) });
      stub(w, o, width, fetches, copied);
      w.addEventListener('error', (e) => problems.push('threw: ' + e.message));
      w.addEventListener('unhandledrejection', (e) => problems.push('unhandled rejection: ' + String(e.reason)));
      o.before?.(w);
    },
  });
  const w = dom.window;
  const tick = async (ms: number): Promise<void> => {
    await clock?.tickAsync(ms);
  };
  if (w.document.readyState !== 'complete') await new Promise((resolve) => w.addEventListener('load', resolve, { once: true }));
  await tick(50);
  return {
    w,
    document: w.document,
    fetches,
    copied,
    problems,
    tick,
    close() {
      clock?.uninstall();
      w.close();
    },
  };
}

function define(obj: object, key: string, value: unknown): void {
  Object.defineProperty(obj, key, { configurable: true, get: () => value });
}

// matches says whether the media query q holds in a window of width, dark
// and reduced as asked: the colour scheme, reduced motion, and max- and
// min-width in px or rem.
function matches(q: string, width: number, o: Options): boolean {
  return q.split(',').some((part) =>
    part.split(/\band\b/).every((term) => {
      const t = term.trim();
      if (!t || t === 'screen' || t === 'all') return true;
      if (/prefers-color-scheme:\s*dark/.test(t)) return !!o.dark;
      if (/prefers-color-scheme:\s*light/.test(t)) return !o.dark;
      if (/prefers-reduced-motion:\s*reduce/.test(t)) return !!o.reduced;
      if (/prefers-reduced-motion:\s*no-preference/.test(t)) return !o.reduced;
      const m = /(max|min)-width:\s*([\d.]+)(px|rem|em)/.exec(t);
      if (m) {
        const px = Number(m[2]) * (m[3] === 'px' ? 1 : 16);
        return m[1] === 'max' ? width <= px : width >= px;
      }
      if (/hover:\s*hover/.test(t) || /pointer:\s*fine/.test(t)) return true;
      return false;
    }),
  );
}

function stub(w: Win, o: Options, width: number, fetches: Post[], copied: string[]): void {
  define(w, 'innerWidth', width);
  define(w, 'innerHeight', o.height ?? 900);
  // The root's client box is the window's.
  for (const [key, size] of [
    ['clientWidth', width],
    ['clientHeight', o.height ?? 900],
  ] as const) {
    const own = Object.getOwnPropertyDescriptor(w.Element.prototype, key)?.get;
    Object.defineProperty(w.Element.prototype, key, {
      configurable: true,
      get(this: Element) {
        return this === this.ownerDocument.documentElement ? size : own ? (own.call(this) as number) : 0;
      },
    });
  }
  w.matchMedia = (q: string) =>
    ({
      media: q,
      matches: matches(q, width, o),
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
  class Observer {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): [] {
      return [];
    }
  }
  define(w, 'ResizeObserver', Observer);
  define(w, 'IntersectionObserver', Observer);
  w.HTMLCanvasElement.prototype.getContext = (() => null) as typeof w.HTMLCanvasElement.prototype.getContext;
  w.scrollTo = (() => {}) as typeof w.scrollTo;
  w.scrollBy = (() => {}) as typeof w.scrollBy;
  w.Element.prototype.scrollIntoView = () => {};
  w.Element.prototype.scrollTo = (() => {}) as typeof w.Element.prototype.scrollTo;
  const dialog = w.HTMLDialogElement.prototype as HTMLDialogElement & { requestClose?: () => void };
  dialog.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  dialog.show = dialog.showModal;
  dialog.close = function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new w.Event('close'));
  };
  dialog.requestClose = function (this: HTMLDialogElement) {
    if (this.dispatchEvent(new w.Event('cancel', { cancelable: true }))) this.close();
  };
  w.document.execCommand = () => false;
  const visitor: Record<string, unknown> = { webdriver: false, doNotTrack: null, globalPrivacyControl: false, language: 'en-GB', ...o.visitor };
  for (const [k, v] of Object.entries(visitor)) define(w.navigator, k, v);
  define(w.navigator, 'clipboard', {
    writeText(text: string) {
      copied.push(text);
      return Promise.resolve();
    },
  });
  const [sw, sh] = o.screen ?? [1440, 960];
  define(w.screen, 'width', sw);
  define(w.screen, 'height', sh);
  w.fetch = ((input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, w.location.href).href;
    fetches.push({ url, init });
    if (o.answer) return o.answer(url, init);
    return Promise.reject(new TypeError('Failed to fetch'));
  }) as typeof w.fetch;
  try {
    for (const [k, v] of Object.entries(o.local ?? {})) w.localStorage.setItem(k, v);
    for (const [k, v] of Object.entries(o.session ?? {})) w.sessionStorage.setItem(k, v);
  } catch {
    // A page opened from disk has no storage.
  }
}

// json is an answer of status with body as JSON.
export function json(status: number, body: unknown): Promise<Response> {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

// click clicks el as a visitor does, and returns whether the page let the
// click's default action happen.
export function click(w: Win, el: Element | null): boolean {
  if (!el) throw new Error('nothing to click');
  return el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, view: w }));
}

// $ is the element of the page sel finds, or an error naming sel.
export function $<T extends Element = HTMLElement>(d: Document | Element, sel: string): T {
  const el = d.querySelector<T>(sel);
  if (!el) throw new Error('the page has no ' + sel);
  return el;
}

export function $$<T extends Element = HTMLElement>(d: Document | Element, sel: string): T[] {
  return [...d.querySelectorAll<T>(sel)];
}
