// Tests of setup-page.ts: the blocks of the Setup page (U1-U17), each
// left out when the file has none of it, in their order; the rows of
// "Environment and secrets"; and the slots of a limit the file can take
// at once. The page's theme and the app's addresses are stood in for by
// stubs: every kind has a fill, and a step link's address is its key.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { globalsOf, load } from '../load.ts';

const lr = load('common/escape', 'common/kit', 'linemap/data', 'linemap/syntax', 'linemap/source', 'linemap/address', 'linemap/layout', 'linemap/words', 'linemap/marks', 'linemap/card', 'linemap/setup-page');
const { setupPage, address } = lr.linemap;

type StepDef = looprail.linemap.data.StepDef;
type FileDef = looprail.linemap.data.FileDef;
type Definition = looprail.linemap.data.Definition;
type EnvDef = looprail.linemap.data.EnvDef;

Object.assign(globalsOf(lr), { getComputedStyle: () => ({ getPropertyValue: () => '#123456' }) });
Object.assign(lr.linemap, { app: { addressOf: (k: string) => '#sel=' + k } });

let n = 0;
const step = (name: string, extra?: Partial<StepDef>): StepDef => ({
  name,
  kind: 'shell',
  number: ++n,
  needs: [],
  gate: false,
  limit_keys: [],
  keys: [],
  reads: [],
  reads_state_file: false,
  outputs: [],
  state_update: [],
  ...extra,
});
const file = (path: string, steps: StepDef[], extra?: Partial<FileDef>): FileDef => ({ path, name: path, spec_version: '1.3.0', format: 'toml', source: '', steps, ...extra });
const text = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const blocks = (html: string): string[] => [...html.matchAll(/<div class="group[^"]*"(?: data-block="([^"]*)")?><h3 tabindex="-1">(.*?)<\/h3>/g)].map((m) => (m[1] ? m[1] + ': ' : '') + text(m[2]));
const reads = (from: string, name: string): StepDef['reads'] => [{ scope: 'steps', step: from, field: 'outputs', name, in: ['run'] }];

const child = file('flows/b.toml', [step('one')], { name: 'B' });
const f = file(
  'dir/a.toml',
  [
    step('plan', { outputs: [{ name: 'spec', description: 'The plan.', own: true, read_by: ['build', 'test'] }] }),
    step('build', { needs: ['plan'], agent: 'coder', reads: reads('plan', 'spec') }),
    step('test', { needs: ['build'], reads: reads('plan', 'spec') }),
    step('fan', { needs: ['test'], limit_keys: ['shell'], for_each: { text: '{{ inputs.items }}', max_items: 4 } }),
    step('nest', { kind: 'looprail', needs: ['fan'], runs: { file: 'b.toml', path: 'flows/b.toml' } }),
  ],
  {
    name: 'A',
    tmpdirs: ['WORK'],
    config: [{ key: 'enable_nix', value: true }],
    inputs: [
      { name: 'issue', group: 'static', schema: { type: 'integer' }, default: 3, description: 'The issue.', read_by: ['plan'] },
      { name: 'slug', group: 'derived', value: '{{ inputs.issue }}-x', read_by: [] },
    ],
    limits: [
      { key: 'shell', max_parallel: 20, steps: ['fan', 'plan'] },
      { key: 'free', max_parallel: 0, steps: [] },
    ],
    agents: [{ name: 'coder', lifetime: 'run', llm: [{ provider: 'claude' }], steps: ['build'], operator: true }],
    outputs: [{ name: 'result', from: '{{ steps.test.outputs.ok }}', description: 'Done.' }],
    env: [
      { group: 'set', name: 'TOKEN', value: '‹hidden›', takes: ['env.GH'], at: [{ step: 'build', key: 'env' }], used_by: ['build'] },
      { group: 'request', name: 'Authorization', value: '{{ env.GH }}', at: [{ table: 'mcp-servers.gh', key: 'headers' }], used_by: [] },
      { group: 'environment', name: 'GH', at: [{ step: 'build', key: 'env' }], used_by: ['build'] },
      { group: 'provided', name: 'WORK', at: [{ table: 'config.tmpdirs', key: 'WORK' }], used_by: [] },
      { group: 'command', name: 'HOME', at: [{ step: 'test', key: 'run' }], used_by: ['test'] },
    ],
    env_below: [{ step: 'nest', file: 'b.toml', names: 2 }],
  },
);
const d: Definition = { version: '1', root: 'a.toml', files: { 'a.toml': f, 'b.toml': child }, hidden: '‹hidden›' };
const place = { ...address.start(d), page: 'setup' as const };
const env = (name: string): EnvDef => f.env!.find((e) => e.name === name)!;

test('U1: the heading, then the blocks in their order', () => {
  const html = setupPage.page(d, place, f);
  assert.ok(html.startsWith('<div class="lmap-pg lmap-setup"><div class="lmap-phead" data-head="setup"><h2>Setup</h2><p>What <b>A</b>, <code>a.toml</code>, sets up around its steps.</p></div><div class="groups">'));
  assert.deepEqual(blocks(html), [
    'config.tmpdirs: Temp folders · [config.tmpdirs]',
    'config: Config · [config]',
    'env: Environment and secrets',
    'inputs: Inputs · [inputs.*]',
    'Values that travel',
    'limits: Limits · [limits.*]',
    'agents: Named agents · [agents.*]',
    'outputs: Outputs · [outputs.*]',
  ]);
  assert.equal(setupPage.page(d, place, null), '<div class="lmap-pg lmap-setup"></div>', 'a folder with no file that loads');
});

test('U1, U11: a file with nothing set up has only "Environment and secrets", which says so', () => {
  const bare = file('c.toml', [step('x')], { name: 'C' });
  const html = setupPage.page(d, place, bare);
  assert.deepEqual(blocks(html), ['env: Environment and secrets']);
  assert.ok(text(html).includes('C sets no environment variable, sends no request header and reads none from the environment.'));
  for (const fn of [setupPage.tmpdirs, setupPage.config, setupPage.outputs, setupPage.otherTables, setupPage.operator]) assert.equal(fn(bare), '');
  assert.equal(setupPage.inputs(bare, []), '');
  assert.equal(setupPage.travel(bare, []), '');
  assert.equal(setupPage.limits(bare, []), '');
  assert.equal(setupPage.agents(d, bare, []), '');
});

test('U1: on a folder the chooser comes first, the shown file current, a file that does not load with its errors', () => {
  const folder: Definition = { ...d, root: '', folder: { path: 'dir', entries: [{ key: 'a.toml', path: 'dir/a.toml' }, { path: 'dir/bad.toml', errors: 'line 1: <bad>' }] } };
  const html = setupPage.page(folder, { ...address.start(folder), page: 'setup' }, f);
  assert.ok(html.startsWith('<div class="lmap-pg lmap-setup"><div class="group wide chooser"><h3>The looprails of <code>dir</code></h3>'));
  assert.ok(html.includes('<a class="fl" href="#setup" data-file="a.toml" aria-current="page"><code>dir/a.toml</code><span>A</span></a>'));
  assert.ok(html.includes('<code class="inname">dir/bad.toml</code><span class="type">does not load</span></div><pre class="cb">line 1: &lt;bad&gt;</pre>'));
});

test('U2, U3: each temp folder by name, and each config key with its value', () => {
  assert.equal(text(setupPage.tmpdirs(f)), "Temp folders · [config.tmpdirs]WORKenvironment variable of every stepEach name is a temp folder of the run's own, made before the first step and removed when the run ends.");
  assert.equal(text(setupPage.config(f)), 'Config · [config]enable_nixtrue');
});

test('U4: each input with its schema or what it is derived from, its default, description and readers', () => {
  const items = [...setupPage.inputs(f, []).matchAll(/<li class="sitem" data-input="([^"]*)">(.*?)<\/li>/g)].map((m) => m[1] + ': ' + text(m[2]));
  assert.deepEqual(items, ['issue: issue integer default 3The issue.Read by plan', "slug: slug derived from {{ inputs.issue }}-xRead by no step's template."]);
  assert.ok(setupPage.inputs(f, ['up']).includes('<a class="sl" href="#sel=up/plan" data-key="up/plan"><code>plan</code></a>'));
});

test('U5: an output read at two or more later stages travels: who makes it and who reads it, in which keys', () => {
  const html = setupPage.travel(f, []);
  assert.ok(html.includes('<li data-life="plan.spec"><b><code>steps.plan.outputs.spec</code></b>'));
  assert.ok(text(html).includes('plan makes it; build reads it in run; test reads it in run. The plan.'));
  const once = file('d.toml', [step('a', { outputs: [{ name: 'o', own: true, read_by: ['b'] }] }), step('b', { needs: ['a'], reads: reads('a', 'o') })]);
  assert.equal(setupPage.travel(once, []), '', 'read at one later stage only');
});

test('U6: a limit is a row of slots, at most 16, the slots the file can take filled', () => {
  const html = setupPage.limits(f, []);
  const shell = html.match(/<tr data-limit="shell">(.*?)<\/tr>/)![1];
  assert.ok(shell.includes('<span class="slots" aria-hidden="true" style="--kf: var(--f-shell, var(--edge))">'));
  assert.equal((shell.match(/<i[ >]/g) || []).length, 16);
  assert.equal((shell.match(/<i class="on">/g) || []).length, 4);
  assert.ok(shell.includes('<span class="lnum">20</span>'));
  assert.equal(text(html.match(/<tr data-limit="free">(.*?)<\/tr>/)![1]), 'free nothing caps it none');
});

test('U6: a for_each step fills as many slots as it runs at once, any other step one', () => {
  const lim = (max: number, steps: string[]) => ({ key: 'shell', max_parallel: max, steps });
  assert.equal(setupPage.filled(f, lim(20, ['fan', 'plan'])), 4, 'max_items 4');
  assert.equal(setupPage.filled(f, lim(3, ['fan'])), 3, 'never past max_parallel');
  assert.equal(setupPage.filled(f, lim(20, ['plan'])), 1);
  assert.equal(setupPage.filled(f, lim(20, ['nest'])), 1, 'a looprail step');
  assert.equal(setupPage.filled(f, lim(20, [])), 0);
});

test('U7, U9: each named agent with its lifetime, llm rows, users and operator; each output with where it is from', () => {
  const agents = text(setupPage.agents(d, f, []));
  assert.equal(agents, `Named agents · [agents.*]coderlifetime runllm 0provider"claude"The run's operator, by [operator]. Used by build`);
  assert.equal(text(setupPage.outputs(f)), 'Outputs · [outputs.*]resultfrom {{ steps.test.outputs.ok }}Done.');
});

test('U11: "Environment and secrets" holds its groups in the page order', () => {
  const html = setupPage.environment(d, f, place);
  assert.deepEqual([...html.matchAll(/<div class="eg" data-group="([^"]*)"><h4>([^<]*)/g)].map((m) => m[1] + ': ' + text(m[2])), setupPage.envGroups.map(([g, t]) => g + ': ' + t));
  assert.ok(html.startsWith('<div class="group wide" data-block="env"><h3 tabindex="-1">Environment and secrets</h3><p class="from">The variables and request secrets <code>a.toml</code> sets'));
});

test('U12, U13: a set or a request row shows its value: the placeholder with what it takes, or a template as written', () => {
  const set = setupPage.envRow(d, f, place, env('TOKEN'));
  assert.ok(set.startsWith('<li class="sitem env" data-group="set" data-name="TOKEN"><div class="inhead"><code class="inname">TOKEN</code><span class="type">set for the step\'s process</span></div>'));
  assert.match(set, /<div data-row="value"><dt>value<\/dt><dd><span class="t-hid"[^>]*>‹hidden›<\/span> · takes <code>env\.GH<\/code><\/dd><\/div>/);
  assert.deepEqual([...set.matchAll(/data-row="([^"]*)"/g)].map((m) => m[1]), ['value', 'where', 'used by']);
  const req = setupPage.envRow(d, f, place, env('Authorization'));
  assert.equal(text(req.match(/data-row="value">(.*?)<\/div>/)![1]), 'value{{ env.GH }}');
  assert.ok(text(req).includes('[mcp-servers.gh] headers'), 'a table no block shows is code');
});

test('U14-U16: the other rows have no value; a row found in a command is dashed', () => {
  const rows = ['GH', 'WORK', 'HOME'].map((k) => setupPage.envRow(d, f, place, env(k)));
  for (const r of rows) assert.ok(!r.includes('data-row="value"'));
  assert.match(rows[0], /^<li class="sitem env" data-group="environment"[^]*<span class="type">set outside the file<\/span>/);
  assert.ok(rows[1].includes('<a class="bl" href="#setup&amp;block=config.tmpdirs" data-block="config.tmpdirs" data-to=""><code>Temp folders</code></a>'), 'a temp folder links to its block');
  assert.ok(rows[1].includes('<span class="type">looprail sets it when the run starts</span>'));
  assert.match(rows[2], /^<li class="sitem env found" data-group="command"[^]*<span class="type">found in the command's text<\/span>/);
  assert.equal(setupPage.found(env('WORK')), false);
  assert.equal(setupPage.found({ ...env('WORK'), at: [{ step: 'test', key: 'run' }] }), true, 'a provided variable a command reads');
});

test('U17: a looprail step whose looprail has rows dives into its Setup page at this block', () => {
  const html = setupPage.environment(d, f, place);
  assert.ok(html.endsWith('<p class="below"><a class="dive" href="#setup&amp;at=nest&amp;block=env" data-below="nest"><code>nest</code> runs <code>b.toml</code>: 2 names</a></p></div>'));
  const none = { ...f, env_below: [{ step: 'nest', file: 'b.toml', names: 0 }] };
  assert.ok(!setupPage.environment(d, none, place).includes('class="below"'));
});

test('U8, U10: the operator and every other table are their own lines of the file', () => {
  const src = '[operator]\nagent = "coder"\n\n[runtimes.py]\nimage = "x"\n';
  const g = file('a.toml', [], { source: src, operator: { agent: 'coder', source_span: { start: 1, end: 2 } }, tables: [{ name: 'metadata', source_span: { start: 1, end: 1 } }, { name: 'runtimes.py', source_span: { start: 4, end: 5 } }] });
  const op = setupPage.operator(g);
  assert.ok(op.startsWith('<div class="group" data-block="operator"><h3 tabindex="-1">Operator · <code>[operator]</code></h3>'));
  assert.ok(text(op).includes('a.toml · lines 1 to 2'));
  const other = setupPage.otherTables(g);
  assert.ok(other.startsWith('<div class="group" data-block="runtimes.py"><h3 tabindex="-1"><code>[runtimes.py]</code></h3>'));
  assert.ok(text(other).includes('a.toml · lines 4 to 5'));
  assert.ok(!other.includes('metadata'), '[metadata] has fields of its own');
});
