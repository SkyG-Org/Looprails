// load runs the compiled scripts of the named TypeScript files, each named
// by its path under ts/ without .ts, as a page carries them: one after
// another in one global scope. It returns the looprail namespace they fill.
// The unit tests, *.test.ts beside the files they test, use it under
// node --test, which TestPageModulesInNode runs.
import * as fs from 'node:fs';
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

// readScript reads and parses a compiled page script, retrying briefly when a
// concurrent `go generate` / `tsc` is rewriting the file in place (which
// truncates the target before writing the new contents).
function readScript(file: string): vm.Script {
  const deadline = Date.now() + 5000;
  let lastErr: unknown;
  for (;;) {
    try {
      const src = fs.readFileSync(file, 'utf8');
      if (src.trim() !== '' && (!src.includes('var looprail;') || src.includes('looprail || (looprail = {})'))) {
        return new vm.Script(src, { filename: file });
      }
      lastErr = new Error(`${file} is empty or truncated`);
    } catch (err) {
      lastErr = err;
    }
    if (Date.now() >= deadline) throw lastErr;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
  }
}

export function load(...names: string[]): typeof looprail {
  for (const name of names) {
    const file = built(name);
    readScript(file).runInThisContext();
  }
  return (globalThis as unknown as { looprail: typeof looprail }).looprail;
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
