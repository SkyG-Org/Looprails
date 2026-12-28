// load runs the compiled scripts of the named TypeScript files, each named
// by its path under ts/ without .ts, as a page carries them: one after
// another in one global scope. It returns the looprail namespace they fill.
// The unit tests, *.test.ts beside the files they test, use it under
// node --test, which TestPageModulesInNode runs.
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as vm from 'node:vm';

const here = path.dirname(fileURLToPath(import.meta.url));

// built is where go generate writes a page's compiled TypeScript, as the
// page's tsconfig.json says: its outDir, with each script at its path under
// the tsconfig's rootDir. A name under simple/ is the Simple page's, one
// under linemap/ the line map page's, one under mcpapp/ the MCP app's, and
// every other the Expert page's, which compiles the shared common/ too.
const pages = ['simple', 'linemap', 'mcpapp'];

type PageTSConfig = {
  compilerOptions: {
    rootDir: string;
    outDir: string;
  };
};

function built(name: string): string {
  const page = path.join(here, pages.find((p) => name.startsWith(p + '/')) || 'expert');
  const { compilerOptions: o } = JSON.parse(fs.readFileSync(path.join(page, 'tsconfig.json'), 'utf8')) as PageTSConfig;
  const rel = path.relative(path.join(page, o.rootDir), path.join(here, name));
  return path.join(page, o.outDir, rel + '.js');
}

export function load(...names: string[]): typeof looprail {
  for (const name of names) {
    const file = built(name);
    vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
  }
  return (globalThis as unknown as { looprail: typeof looprail }).looprail;
}

// Window is a jsdom window, with the looprail its scripts fill.
export type Window = typeof globalThis & { looprail: typeof looprail };

type JSDOMClass = new (
  html: string,
  opts: { url: string; runScripts: 'outside-only'; pretendToBeVisual: boolean },
) => { window: Window; getInternalVMContext(): vm.Context };

// jsdom is the shell's jsdom, from LOOPRAIL_PAGE_MODULES, which nix develop
// sets, as dom.ts loads it for the component tests.
function jsdom(): JSDOMClass {
  const modules = process.env.LOOPRAIL_PAGE_MODULES;
  if (!modules || !path.isAbsolute(modules)) throw new Error('LOOPRAIL_PAGE_MODULES must be an absolute directory: run the tests in nix develop');
  const required: { JSDOM: JSDOMClass } = createRequire(import.meta.url)(path.join(modules, 'jsdom'));
  return required.JSDOM;
}

const contexts = new WeakMap<object, vm.Context>();

// loadWindow runs the compiled scripts of the named TypeScript files, as
// load does, in a fresh jsdom window of the page html, for a module that
// draws: the window's document is the one the scripts see. It returns the
// window, whose looprail they fill. run runs more of them in it later, as
// after a test gave the window what jsdom lacks, such as matchMedia.
export function loadWindow(html: string, ...names: string[]): Window {
  const JSDOM = jsdom();
  const dom = new JSDOM(html, { url: 'https://page.invalid/', runScripts: 'outside-only', pretendToBeVisual: true });
  contexts.set(dom.window, dom.getInternalVMContext());
  run(dom.window, ...names);
  return dom.window;
}

export function run(w: Window, ...names: string[]): void {
  const context = contexts.get(w);
  if (!context) throw new Error('run: not a window of loadWindow');
  for (const name of names) {
    const file = built(name);
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
}

type DOMScript = {
  src: string;
  type: string;
  textContent: string | null;
};

export type PageDOM = {
  getInternalVMContext(): vm.Context;
  window: {
    document: {
      scripts: Iterable<DOMScript>;
    };
  };
};

// The generated page already supplies the compiled files in production
// order. Keep each classic script in the document's own global scope,
// compiling identical inline scripts once per Node process.
const scripts = new Map<string, vm.Script>();

export function loadPage(dom: PageDOM): void {
  const context = dom.getInternalVMContext();
  for (const [i, script] of [...dom.window.document.scripts].entries()) {
    if (script.src) throw new Error('external script ' + script.src);
    if (!script.type || script.type === 'text/javascript') {
      const code = script.textContent ?? '';
      let compiled = scripts.get(code);
      if (!compiled) {
        compiled = new vm.Script(code, { filename: 'page-' + i + '.js' });
        scripts.set(code, compiled);
      }
      compiled.runInContext(context);
    }
  }
}
