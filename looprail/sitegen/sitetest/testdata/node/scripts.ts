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

// load runs the scripts named, each by its path under site/ts/ without
// .ts, in order, and gives the namespace they fill.
export function load(...names: string[]): typeof looprail {
  const context = vm.createContext({ URL });
  for (const name of names) {
    const file = path.join(gen, name + '.js');
    vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  }
  const root = (context as { looprail?: typeof looprail }).looprail;
  if (!root) throw new Error('the scripts ' + names.join(', ') + ' fill no looprail namespace');
  return root;
}
