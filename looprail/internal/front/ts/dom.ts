// dom.ts is the jsdom window harness of the component tests,
// *.component.ts: a fresh jsdom window per case, with a fake clock, a
// blocked network and the fixtures the Go test drew. node runs it by
// stripping its types, as it runs load.ts.
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type * as vm from 'node:vm';
import { prepare, runPrepared } from './load.ts';

// Feed is a stand-in EventSource the page follows: the view stream of the
// Simple page's changes, or the run's events render's live-prelude.ts
// fakes.
export interface Feed {
  url: string;
  onmessage: (e: { data: string }) => void;
}

// ComponentWindow is the window a case runs in, with the streams the page
// opened and the root of its scripts.
export type ComponentWindow = Window &
  typeof globalThis & {
    viewFeed: Feed;
    feed: Feed;
    looprail: typeof looprail;
  };

// Case is what a case gets: the window, its document, and tick, which
// moves the fake clock on by ms and fails on a page error.
export interface Case {
  w: ComponentWindow;
  document: Document;
  tick(ms: number): Promise<void>;
}

// Ship is what ship gives a case on the Expert fixture: replies to reply
// wait in posts until answer gives the server's response.
export interface Ship {
  w: ComponentWindow;
  $(selector: string): HTMLElement | null;
  button(label: string, root?: ParentNode | null): HTMLButtonElement | undefined;
  edit(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void;
  posts: unknown[];
  send(message: unknown): Promise<void>;
  answer(status: number, body: unknown): Promise<void>;
  tick(ms: number): Promise<void>;
}

// What dom.ts reads of the shell's jsdom, @sinonjs/fake-timers and
// css.escape, which have no types in the shell.
interface VirtualConsole {
  on(event: 'jsdomError', listener: (e: Error & { detail?: unknown }) => void): void;
  on(event: 'error', listener: (...args: unknown[]) => void): void;
}
type JSDOM = new (
  html: string,
  opts: { url: string; runScripts: 'outside-only'; pretendToBeVisual: boolean; virtualConsole: VirtualConsole },
) => { window: ComponentWindow; getInternalVMContext(): vm.Context };
interface Clock {
  tickAsync(ms: number): Promise<number>;
  uninstall(): void;
}
interface FakeTimers {
  withGlobal(w: object): { install(opts: { now: number }): Clock };
}

// A bare import would prefer a checkout's node_modules to the shell's.
const modules = process.env.LOOPRAIL_PAGE_MODULES;
if (!modules || !path.isAbsolute(modules)) throw Error('LOOPRAIL_PAGE_MODULES must be an absolute directory');
const require = createRequire(import.meta.url);
const { JSDOM, VirtualConsole } = require(path.join(modules, 'jsdom')) as { JSDOM: JSDOM; VirtualConsole: new () => VirtualConsole };
const timers = require(path.join(modules, '@sinonjs/fake-timers')) as FakeTimers;
const escape = require(path.join(modules, 'css.escape')) as (s: string) => string;

const fixturesFile = process.env.LOOPRAIL_FIXTURES;
if (!fixturesFile) throw Error('LOOPRAIL_FIXTURES must name the fixtures the Go test drew');

// fixtures are what the Go test drew, by name.
export const fixtures = JSON.parse(fs.readFileSync(fixturesFile, 'utf8')) as Record<string, unknown>;

// Run only inline classic scripts, in page order, in the window's realm.
// No resource loading, stylesheets, layout, scrolling or native dialog
// behaviour: stripping <style> blocks keeps jsdom from parsing sheets and
// scanning hundreds of CSS rules on every getComputedStyle call. The
// scripts are cut out of the markup before the window parses it, compiled
// once per page (prepare in load.ts), so each window parses only the rest
// of the page, not its hundreds of kilobytes of script text.
const headBlocks = /(<script\b[^>]*>[\s\S]*?<\/script>)|<style\b[^>]*>[\s\S]*?<\/style>/gi;

// page runs html, a generated page, in a fresh window width wide, at
// query in its address, and run against it. A definition, a line map's,
// goes in the page's #looprail-definition, with #lmap-mhost width wide.
export async function page(html: string, run: (c: Case) => unknown, width = 1440, definition?: unknown, query = ''): Promise<void> {
  const errors: unknown[] = [];
  const console = new VirtualConsole();
  console.on('jsdomError', (e) => errors.push(e.detail || e));
  console.on('error', (...args) => errors.push(new Error(args.join(' '))));
  const prepared = prepare(html);
  const rest = prepared.markup;
  const headEnd = rest.indexOf('</head>');
  const markup = headEnd === -1 ? rest : rest.slice(0, headEnd).replace(headBlocks, (_, script: string | undefined) => script || '') + rest.slice(headEnd);
  const dom = new JSDOM(markup, { url: 'https://page.invalid/' + query, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console });
  const w = dom.window;
  w.document.documentElement.dataset.component = '';
  const clock = timers.withGlobal(w).install({ now: Date.UTC(2026, 10, 12, 1, 1, 5) });
  const blocked = (): never => {
    throw new Error('unexpected network request');
  };
  class Blocked {
    constructor() {
      blocked();
    }
  }
  class FakeSource {
    readonly url: string;
    declare onmessage: (e: { data: string }) => void;
    constructor(url: string) {
      this.url = url;
      if (url.startsWith('view')) w.viewFeed = this;
    }
    close(): void {}
  }
  w.fetch = blocked;
  // jsdom's window has no CSS, matchMedia or EventSource, and its sizes
  // are read-only: Object.assign gives it the fakes of each.
  Object.assign(w, {
    XMLHttpRequest: Blocked,
    WebSocket: Blocked,
    CSS: { escape },
    innerWidth: width,
    innerHeight: width === 390 ? 844 : 1000,
    matchMedia: (media: string) => ({ media, matches: media.includes('max-width') && width < 900, addEventListener() {} }),
    EventSource: FakeSource,
  });
  if (definition) {
    const holder = w.document.getElementById('looprail-definition');
    if (!holder) throw Error('the page has no #looprail-definition');
    holder.textContent = JSON.stringify(definition);
    const clientWidth = Object.getOwnPropertyDescriptor(w.Element.prototype, 'clientWidth')?.get;
    if (!clientWidth) throw Error('jsdom has no Element.clientWidth');
    Object.defineProperty(w.Element.prototype, 'clientWidth', {
      get(this: Element): number {
        return this.id === 'lmap-mhost' ? width : (clientWidth.call(this) as number);
      },
    });
  }
  w.scrollTo = w.HTMLElement.prototype.scrollBy = w.HTMLElement.prototype.scrollIntoView = () => {};
  const tick = async (ms: number): Promise<void> => {
    await clock.tickAsync(ms);
    if (errors.length) throw errors[0];
    if (w.document.body.dataset.failure) throw Error(w.document.body.dataset.failure);
  };
  try {
    runPrepared(dom, prepared);
    await tick(32);
    await run({ w, document: w.document, tick });
    await tick(0);
  } finally {
    clock.uninstall();
    w.close();
  }
}

// fixtureFile reads the fixture file name.
function fixtureFile(name: string): string {
  const file = fixtures[name];
  if (typeof file !== 'string') throw Error('no fixture file ' + name);
  return fs.readFileSync(file, 'utf8');
}

// widths is the widths a scenario of the replay group boots at: width
// alone, or a phone's and a desktop's when LOOPRAIL_BROWSER_REPLAY names the
// group, as browsertest.Replay reads it, for parity with the journeys that
// booted at both.
export function widths(group: string, width: number): number[] {
  return (process.env.LOOPRAIL_BROWSER_REPLAY || '').split(',').includes(group) ? [390, 1440] : [width];
}

// live runs the fixture file name, at query when given, as page does.
export function live(name: string, run: (c: Case) => unknown, width?: number, query = ''): Promise<void> {
  return page(fixtureFile(name), run, width, undefined, query);
}

// ship runs run on the generated Expert fixture, holding its replies:
// each post to reply waits until the test answers it. The fixture's
// prelude still answers content and events.
export function ship(run: (s: Ship) => unknown): Promise<void> {
  return live('ship', async ({ w, document, tick }) => {
    const posts: unknown[] = [];
    const pending: ((r: Response) => void)[] = [];
    const fetch = w.fetch;
    w.fetch = (url, init) => {
      if (url !== 'reply') return fetch(url, init);
      posts.push(JSON.parse(String(init?.body)));
      return new Promise<Response>((resolve) => pending.push(resolve));
    };
    const answer = async (status: number, body: unknown): Promise<void> => {
      const reply = pending.shift();
      if (!reply) throw Error('no reply waits for an answer');
      reply({ ok: status === 200, status, json: async () => body } as unknown as Response);
      await tick(40);
    };
    const send = async (message: unknown): Promise<void> => {
      w.feed.onmessage({ data: JSON.stringify(message) });
      await tick(40);
    };
    const $ = (s: string): HTMLElement | null => document.querySelector<HTMLElement>(s);
    const button = (label: string, root: ParentNode | null = $('.lrc-sheet')): HTMLButtonElement | undefined => {
      if (!root) throw Error('no sheet to find ' + label + ' in');
      return [...root.querySelectorAll('button')].find((b) => b.textContent === label);
    };
    const edit = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void => {
      el.value = value;
      el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    };
    await run({ w, $, button, edit, posts, send, answer, tick });
  });
}
