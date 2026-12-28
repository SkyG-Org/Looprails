import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { loadPage } from './load.ts';

// A bare import would prefer a checkout's node_modules to the shell's.
const modules = process.env.LOOPRAIL_PAGE_MODULES;
if (!modules || !path.isAbsolute(modules)) throw Error('LOOPRAIL_PAGE_MODULES must be an absolute directory');
const require = createRequire(import.meta.url);
const { JSDOM, VirtualConsole } = require(path.join(modules, 'jsdom'));
const timers = require(path.join(modules, '@sinonjs/fake-timers'));
const escape = require(path.join(modules, 'css.escape'));

const fixtures = JSON.parse(fs.readFileSync(process.env.LOOPRAIL_FIXTURES, 'utf8'));

// Run only inline classic scripts, in page order, in the window's realm.
// No resource loading, stylesheets, layout, scrolling or native dialog
// behaviour: stripping <style> blocks keeps jsdom from parsing sheets and
// scanning hundreds of CSS rules on every getComputedStyle call.
const headBlocks = /(<script\b[^>]*>[\s\S]*?<\/script>)|<style\b[^>]*>[\s\S]*?<\/style>/gi;

async function page(html, run, width = 1440, definition, query = '') {
  const errors = [];
  const console = new VirtualConsole();
  console.on('jsdomError', e => errors.push(e.detail || e));
  console.on('error', (...args) => errors.push(new Error(args.join(' '))));
  const headEnd = html.indexOf('</head>');
  const markup = headEnd === -1 ? html : html.slice(0, headEnd).replace(headBlocks, (_, script) => script || '') + html.slice(headEnd);
  const dom = new JSDOM(markup, { url: 'https://page.invalid/' + query, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console });
  const w = dom.window;
  w.document.documentElement.dataset.component = '';
  const clock = timers.withGlobal(w).install({ now: Date.UTC(2026, 10, 12, 1, 1, 5) });
  const blocked = () => { throw new Error('unexpected network request'); };
  w.fetch = blocked;
  w.XMLHttpRequest = w.WebSocket = class { constructor() { blocked(); } };
  w.CSS = { escape };
  w.innerWidth = width;
  w.innerHeight = width === 390 ? 844 : 1000;
  if (definition) {
    w.document.getElementById('looprail-definition').textContent = JSON.stringify(definition);
    const clientWidth = Object.getOwnPropertyDescriptor(w.Element.prototype, 'clientWidth').get;
    Object.defineProperty(w.Element.prototype, 'clientWidth', {
      get() { return this.id === 'lmap-mhost' ? width : clientWidth.call(this); },
    });
  }
  w.matchMedia = media => ({ media, matches: media.includes('max-width') && width < 900, addEventListener() {} });
  w.scrollTo = w.HTMLElement.prototype.scrollBy = w.HTMLElement.prototype.scrollIntoView = () => {};
  w.EventSource = class {
    constructor(url) { this.url = url; if (url.startsWith('view')) w.viewFeed = this; }
    close() {}
  };
  const tick = async ms => {
    await clock.tickAsync(ms);
    if (errors.length) throw errors[0];
    if (w.document.body.dataset.failure) throw Error(w.document.body.dataset.failure);
  };
  try {
    loadPage(dom);
    await tick(32);
    await run({ w, document: w.document, tick });
    await tick(0);
  } finally {
    clock.uninstall();
    w.close();
  }
}

// live runs the fixture file name, at query when given, as page does.
function live(name, run, width, query = '') {
  return page(fs.readFileSync(fixtures[name], 'utf8'), run, width, undefined, query);
}

// Hold reply posts until the test supplies the server response. The
// generated Expert fixture's prelude still handles content and events.
function ship(run) {
  return live('ship', async ({ w, document, tick }) => {
    const posts = [];
    const pending = [];
    const fetch = w.fetch;
    w.fetch = (url, init) => {
      if (url !== 'reply') return fetch(url, init);
      posts.push(JSON.parse(init.body));
      return new Promise(resolve => pending.push(resolve));
    };
    const answer = async (status, body) => {
      pending.shift()({ ok: status === 200, status, json: async () => body });
      await tick(40);
    };
    const send = async message => {
      w.feed.onmessage({ data: JSON.stringify(message) });
      await tick(40);
    };
    const $ = s => document.querySelector(s);
    const button = (label, root = $('.lrc-sheet')) => [...root.querySelectorAll('button')].find(b => b.textContent === label);
    const edit = (el, value) => {
      el.value = value;
      el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    };
    await run({ w, $, button, edit, posts, send, answer, tick });
  });
}

export { page, live, ship, fixtures };
