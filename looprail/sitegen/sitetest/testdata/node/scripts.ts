// scripts runs compiled scripts of the site, site/ts/, as a page carries
// them, with no page under them, for the tests of what they decide from
// typed fixtures alone: no built site, no window and no clock. Each call
// runs them in a context of its own, where no document is, so no script
// starts, and gives back the looprail namespace they fill.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as vm from 'node:vm';

// gen is where go generate writes site/ts/'s scripts, as
// site/ts/tsconfig.json's outDir says.
const gen = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'build', 'assets', 'gen', 'site', 'ts');

// fault is what LOOPRAIL_FAULT names, as site.ts reads it: here it
// changes the compiled script of its file, which must hold its text once.
const fault = process.env.LOOPRAIL_FAULT ? (JSON.parse(process.env.LOOPRAIL_FAULT) as { file: string; find: string; replace: string }) : null;

// script is the compiled script of the file under site/ts/ name, with the
// fault in it when it is that file's.
function script(name: string): { file: string; text: string } {
  const file = path.join(gen, name + '.js');
  const text = fs.readFileSync(file, 'utf8');
  if (!fault || fault.file !== 'site/ts/' + name + '.ts') return { file, text };
  const n = text.split(fault.find).length - 1;
  if (n !== 1) throw new Error('LOOPRAIL_FAULT: ' + JSON.stringify(fault.find) + ' is in ' + fault.file + ' ' + n + ' times, not once');
  return { file, text: text.replace(fault.find, () => fault.replace) };
}

// load runs the scripts named, each by its path under site/ts/ without
// .ts, in order, and gives the namespace they fill.
export function load(...names: string[]): typeof looprail {
  return loadIn({}, ...names).root;
}

// loadIn runs the scripts named as load does, then gives their context
// the globals of window, such as a small document, for a decision that
// reads nodes. They are set after the scripts ran, so no script starts.
export function loadIn(window: Record<string, unknown>, ...names: string[]): { root: typeof looprail } {
  const context = vm.createContext({ URL });
  for (const name of names) {
    const s = script(name);
    vm.runInContext(s.text, context, { filename: s.file });
  }
  Object.assign(context, window);
  const root = (context as { looprail?: typeof looprail }).looprail;
  if (!root) throw new Error('the scripts ' + names.join(', ') + ' fill no looprail namespace');
  return { root };
}
