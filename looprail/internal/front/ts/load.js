// load runs the compiled scripts of the named TypeScript files, each named
// by its path under ts/ without .ts, as a page carries them: one after
// another in one global scope. It returns the looprail namespace they fill.
// The unit tests, *.test.js beside the files they test, use it under
// node --test, which TestPageModulesInNode runs.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// built is where go generate writes a page's compiled TypeScript, as the
// page's tsconfig.json says: its outDir, with each script at its path under
// the tsconfig's rootDir. A name under simple/ is the Simple page's, one
// under linemap/ the line map page's, one under mcpapp/ the MCP app's, and
// every other the Expert page's, which compiles the shared common/ too.
const pages = ['simple', 'linemap', 'mcpapp'];

function built(name) {
  const page = path.join(__dirname, pages.find((p) => name.startsWith(p + '/')) || 'expert');
  const { compilerOptions: o } = JSON.parse(fs.readFileSync(path.join(page, 'tsconfig.json'), 'utf8'));
  const rel = path.relative(path.join(page, o.rootDir), path.join(__dirname, name));
  return path.join(page, o.outDir, rel + '.js');
}

function load(...names) {
  for (const name of names) {
    const file = built(name);
    vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
  }
  return globalThis.looprail;
}

// The generated page already supplies the compiled files in production
// order. Keep each classic script in the document's own global scope,
// compiling identical inline scripts once per Node process.
const scripts = new Map();

function loadPage(dom) {
  const context = dom.getInternalVMContext();
  for (const [i, script] of [...dom.window.document.scripts].entries()) {
    if (script.src) throw Error('external script ' + script.src);
    if (!script.type || script.type === 'text/javascript') {
      const code = script.textContent;
      let compiled = scripts.get(code);
      if (!compiled) {
        compiled = new vm.Script(code, { filename: 'page-' + i + '.js' });
        scripts.set(code, compiled);
      }
      compiled.runInContext(context);
    }
  }
}

module.exports = { load, loadPage };
