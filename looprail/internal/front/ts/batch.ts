// batch is what TestPageModulesInNode adds to node --test to run the unit
// tests in two processes with no isolation: the pure tests, every
// *.test.ts that opens no window, in one, and those that open a jsdom
// window in the other. It is both the process's preload, --import, and a
// reporter, --test-reporter, of the one module.
//
// As the preload, under LOOPRAIL_NODE_BATCH, pure or window, it takes the
// process's globals before any test file loads, and fails the process as
// it exits if a test left one or changed one. The test files of a batch
// share the process's globalThis, so a test puts what a page has and Node
// lacks in the globals of its own load, globalsOf of load.ts, or on its
// own window, never there.
//
// As the reporter, it writes one JSON line for each test node --test
// finds and each it ends, with its file, its place and its name, which the
// Go test holds to each other and to the files it gave.

const batched = ['pure', 'window'].includes(process.env.LOOPRAIL_NODE_BATCH ?? '');

type Taken = Map<PropertyKey, PropertyDescriptor | undefined>;
const taken = (): Taken => new Map(Reflect.ownKeys(globalThis).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));

// left is what a test did to the globals since before: each global it
// added, and each data global whose value it changed. Node's fetch adds
// its dispatchers, keyed by symbols named undici., as it is first used.
function left(before: Taken): string[] {
  const found: string[] = [];
  for (const [k, now] of taken()) {
    if (typeof k === 'symbol' && k.description?.startsWith('undici.')) continue;
    const was = before.get(k);
    if (!before.has(k)) found.push('added ' + String(k));
    else if (was && now && 'value' in was && 'value' in now && !Object.is(was.value, now.value)) found.push('changed ' + String(k));
  }
  return found;
}

if (batched) {
  const before = taken();
  process.on('exit', () => {
    const found = left(before);
    if (found.length === 0) return;
    process.stderr.write('LOOPRAIL_NODE_BATCH: the tests of a batch share one globalThis, and a test ' + found.join(', ') + ': put it in globalsOf of its load or on its window\n');
    process.exitCode = 1;
  });
}

interface Event {
  type: string;
  data: { name?: string; nesting?: number; file?: string; line?: number; column?: number; skip?: unknown; todo?: unknown };
}

export default async function* inventory(source: AsyncIterable<Event>): AsyncGenerator<string> {
  for await (const e of source) {
    const found = e.type === 'test:enqueue';
    const ended = e.type === 'test:pass' || e.type === 'test:fail';
    if (!found && !ended) continue;
    const d = e.data;
    yield JSON.stringify({
      event: found ? 'found' : e.type === 'test:pass' ? 'passed' : 'failed',
      file: d.file ?? '',
      line: d.line ?? 0,
      column: d.column ?? 0,
      nesting: d.nesting ?? 0,
      name: d.name ?? '',
      skipped: ended && (d.skip !== undefined || d.todo !== undefined),
    }) + '\n';
  }
}
