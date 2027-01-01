// Tests of live-outputs-model.ts, run by TestPageModulesInNode with
// node --test: what the Outputs button and modal show of the run, with no
// page. Each case feeds the paints a page would see, so outputs shown while
// the run goes, a modal drawn again for nothing, stale outputs kept, a
// modal that opens by itself twice or on a page opened on a run already
// over, and a log rendered as Markdown show. outputs.component.ts holds
// what only a page holds: the button in the run bar, the modal, its rows,
// Copy and Copy all, masking and the shell's queue.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const M = load('expert/shell/live-outputs-model').outputsModel;
type Seen = looprail.outputsModel.Seen;
type Effects = looprail.outputsModel.Effects;

// session is the paints of a case: each returns its effects, and draws,
// closes and queues count them.
function session() {
  let state = M.start();
  const did = { draws: 0, closes: 0, queues: 0 };
  const paint = (seen: Seen): Effects => {
    const { state: next, effects } = M.step(state, seen);
    state = next;
    if (effects.draw) did.draws++;
    if (effects.close) did.closes++;
    if (effects.queue) did.queues++;
    return effects;
  };
  return { paint, did, state: () => state };
}

const outputs = { report: 'The build passed, ship it.', artifact: 'out/app', files: ['a', 'b'] };
const going: Seen = { run: { outputs }, over: false, end: '', watched: true };
const passed: Seen = { run: { exit: 0, outputs }, over: true, end: 'passed', watched: true };

test('the outputs show, sorted by name, only once the run is over', () => {
  const s = session();
  assert.deepEqual(s.paint(going), { draw: true, close: true, queue: false });
  assert.deepEqual(s.state().names, [], 'outputs show while the run goes');
  s.paint(passed);
  assert.deepEqual(s.state().names, ['artifact', 'files', 'report']);
  assert.deepEqual(s.state().outputs, outputs);
  // A run with no outputs, or outputs that are no object, shows none.
  const none = session();
  none.paint({ ...passed, run: { exit: 0 } });
  none.paint({ ...passed, run: { exit: 0, outputs: null } });
  assert.deepEqual(none.state().names, []);
  assert.equal(none.did.queues, 0);
});

test('a paint that sees the same outputs, exit and end draws nothing again, and a change draws once', () => {
  const s = session();
  s.paint(passed);
  assert.equal(s.did.draws, 1);
  for (let i = 0; i < 3; i++) assert.deepEqual(s.paint({ ...passed, run: { exit: 0, outputs: { ...outputs } } }), { draw: false, close: false, queue: false });
  assert.equal(s.did.draws, 1, 'the same outputs drew again');
  // A changed value, exit or end is drawn, and the stale one is gone.
  s.paint({ ...passed, run: { exit: 0, outputs: { ...outputs, artifact: 'out/app2' } } });
  assert.equal(s.did.draws, 2);
  assert.equal(s.state().outputs.artifact, 'out/app2', 'the stale value is kept');
  s.paint({ ...passed, run: { exit: 1, outputs: { ...outputs, artifact: 'out/app2' } }, end: 'failed' });
  assert.equal(s.did.draws, 3, 'a new end did not draw');
});

test('outputs that go away close the modal quietly', () => {
  const s = session();
  s.paint(passed);
  assert.deepEqual(s.paint({ ...passed, run: { exit: 0, outputs: {} } }), { draw: true, close: true, queue: false });
  assert.deepEqual(s.state().names, []);
});

test('the modal queues to open by itself once per page, once the page saw the run go and end with outputs', () => {
  const s = session();
  s.paint(going);
  assert.equal(s.did.queues, 0, 'the modal queued while the run goes');
  assert.deepEqual(s.paint(passed), { draw: true, close: false, queue: true });
  s.paint(passed);
  s.paint({ ...passed, run: { exit: 0, outputs: { ...outputs, more: 1 } } });
  assert.equal(s.did.queues, 1, 'the modal queued again');
  // Outputs that went and came back queue nothing more.
  s.paint({ ...passed, run: { exit: 0, outputs: {} } });
  s.paint(passed);
  assert.equal(s.did.queues, 1);

  // A page opened on a run already over shows the button only.
  const opened = session();
  opened.paint({ ...passed, watched: false });
  assert.equal(opened.did.queues, 0, 'a page opened on a run already over queued the modal');
  assert.deepEqual(opened.state().names, ['artifact', 'files', 'report']);
  // A run that starts and ends with no paint between still queues it.
  const quick = session();
  quick.paint(passed);
  assert.equal(quick.did.queues, 1);
});

test("the line under the title counts the outputs and says who set a run's that did not pass", () => {
  assert.equal(M.sub(1, 'passed'), '1 output of the run');
  assert.equal(M.sub(0, ''), '0 outputs of the run');
  assert.equal(M.sub(4, 'failed'), '4 outputs, set by the steps that passed before the run failed');
  assert.equal(M.sub(2, 'cancelled'), '2 outputs, set by the steps that passed before the run was cancelled');
  assert.equal(M.sub(2, 'interrupted'), '2 outputs, set by the steps that passed before the run was interrupted');
});

test("an output renders as Markdown when at least half of it is prose the run's agent steps gave", () => {
  // prose stands in for looprail.markdown.prose: words with a space.
  const prose = (s: unknown) => typeof s === 'string' && /\s/.test(s.trim());
  const steps: LooprailStepView[] = [
    { name: 'code', path: 'code', kind: 'agent', status: 'passed', output: 'The report, in **bold**.\n', outputs: { note: 'A note it gave.', n: '1' } },
    { name: 'build', path: 'build', kind: 'shell', status: 'passed', output: 'Build *1.2.3* done | ok' },
    {
      name: 'review',
      path: 'review',
      kind: 'agent-gate',
      status: 'passed',
      output: 'Looks good now.',
      attempts: [{ status: 'failed', output: 'Two nits left.', items: [{ index: 0, status: 'failed', output: 'An item said this.' }] }],
    },
  ];
  const texts = M.agentTexts(steps, prose);
  assert.deepEqual(texts, ['The report, in **bold**.', 'An item said this.', 'A note it gave.', 'Looks good now.', 'Two nits left.'], 'the texts, once each, longest first');
  assert.ok(M.agentSaid('The report, in **bold**.', texts, prose));
  assert.ok(M.agentSaid('Review: Two nits left. Then: Looks good now.', texts, prose), 'a template of agent texts with a few words around');
  assert.ok(!M.agentSaid('Build *1.2.3* done | ok', texts, prose), "a shell step's log renders as Markdown");
  assert.ok(!M.agentSaid('A long log line that only quotes Looks good now. and goes on and on', texts, prose), 'a log that quotes an agent renders as Markdown');
  assert.ok(!M.agentSaid(['The report, in **bold**.'], texts, prose), 'a list renders as Markdown');
  assert.ok(!M.agentSaid('out/app', texts, prose));
});
