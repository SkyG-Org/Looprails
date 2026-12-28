// Tests of live-format.ts, run by TestPageModulesInNode with node --test:
// what live.js says of the run in words, numbers and names, with no page
// under it.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const F = load('common/escape', 'common/format', 'common/kit', 'expert/core/live-format').runFormat;

const at = (s: number): string => new Date(Date.UTC(2026, 10, 12, 1, 0, 0) + s * 1000).toISOString();
const step = (more: Partial<LooprailStepView>): LooprailStepView => Object.assign({ name: 'a', path: 'a', kind: 'shell', status: 'passed' }, more);

test('a run ends as its end says, else by its exit, and only once it is over with one', () => {
  assert.equal(F.endOf({ state: 'done', exit: 1, end: 'cancelled' }, true), 'cancelled');
  assert.equal(F.endOf({ state: 'done', exit: 0 }, true), 'passed');
  assert.equal(F.endOf({ state: 'done', exit: 2, end: 'nope' }, true), 'failed');
  assert.equal(F.endOf({ state: 'done' }, true), '');
  assert.equal(F.endOf({ state: 'running', exit: 0 }, false), '');
});

test('a status says its words, and an ended run stopped what ran and ran none of what waited', () => {
  assert.equal(F.says('asking', false), 'needs input');
  assert.equal(F.says('pending', false), 'waiting');
  assert.equal(F.says('pending', true), 'not run');
  assert.equal(F.says('running', true), 'stopped');
  assert.equal(F.says('waiting', false, 'file'), 'waits on file');
  assert.equal(F.says('odd', false), 'odd');
  assert.deepEqual(F.order, ['running', 'failed', 'pending', 'passed', 'skipped']);
});

test('a step view ran again with attempts, a drop or a cut, and waits while all it runs waits', () => {
  assert.equal(F.again(null), false);
  assert.equal(F.again({ attempts: [{}] }), true);
  assert.equal(F.again({ dropped: 1 }), true);
  assert.equal(F.again({ cut: [2] }), true);
  assert.equal(F.again({}), false);
  const wait = { description: 'the build', until: 'file' };
  assert.equal(F.waiting(step({ status: 'running', wait })), true);
  assert.equal(F.waiting(step({ status: 'passed', wait })), false);
  assert.equal(F.until(step({ status: 'running', wait })), 'file');
  const items = [
    { index: 0, status: 'running', wait: { description: 'x', until: 'api' } },
    { index: 1, status: 'passed' },
  ];
  assert.equal(F.waiting(step({ status: 'running', items })), true);
  assert.equal(F.until(step({ status: 'running', items })), 'api');
  assert.equal(F.waiting(step({ status: 'running', items: [...items, { index: 2, status: 'running' }] })), false);
});

test('a page path drops loops and items, a reference splits on its dots and quotes, and a record has an id', () => {
  assert.equal(F.pathOf('ticket@1[1]/checks@2/'), 'ticket/checks');
  assert.equal(F.pathOf(null), '');
  assert.deepEqual(F.refParts('steps."a b".outputs.x'), ['steps', 'a b', 'outputs', 'x']);
  assert.deepEqual(F.refParts('steps."a \\"q\\"".outputs.y'), ['steps', 'a "q"', 'outputs', 'y']);
  const r = { v: 1, id: '', seq: 4, at: at(0), session: 1, source: 'shell', kind: 'call', step: 'lint', loop: 1, text: '' } as LooprailRecord;
  assert.equal(F.idOf(r), 'lint#4');
  assert.equal(F.idOf({ ...r, id: 'r9' }), 'r9');
});

test('chunks of a thought join the line before them, other lines add one, and the newest most stay', () => {
  const lines: LooprailLiveLine[] = [];
  F.joinLine(lines, { kind: 'message', text: 'Hel' }, 3);
  F.joinLine(lines, { kind: 'message', text: 'lo' }, 3);
  F.joinLine(lines, { kind: 'log', text: 'a' }, 3);
  F.joinLine(lines, { kind: 'log', text: 'b' }, 3);
  assert.deepEqual(
    lines.map((l) => l.text),
    ['Hello', 'a', 'b'],
  );
  F.joinLine(lines, { kind: 'log', text: 'c' }, 3);
  assert.deepEqual(
    lines.map((l) => l.text),
    ['a', 'b', 'c'],
  );
  const long: LooprailLiveLine[] = [{ kind: 'thought', text: 'x'.repeat(3999) }];
  F.joinLine(long, { kind: 'thought', text: 'yz' }, 9);
  assert.equal(long[0].text.length, 4000);
  assert.ok(long[0].text.endsWith('yz'));
});

test('a wait says what it waits for, its facts and how it ended', () => {
  const w = { description: 'the build is out', until: 'file', waited: '2m', facts: ['every 5s'] };
  assert.equal(F.waitWords(w), 'waiting for: the build is out');
  assert.deepEqual(F.waitFacts(w), ['until.file', 'waited 2m', 'every 5s']);
  assert.equal(F.waitLine(w), 'waiting for: the build is out · waited 2m · every 5s');
  assert.equal(F.waitEnd('wait', 'passed', '', ''), 'its condition held');
  assert.equal(F.waitEnd('wait', 'failed', 'timed_out', ''), 'it timed out');
  assert.equal(F.waitEnd('wait', 'failed', '', 'exit 1\nmore'), 'its condition failed: exit 1');
  assert.equal(F.waitEnd('shell', 'failed', '', 'x'), '');
});

test('the meters are the limits that cap, the saturated first, then by name', () => {
  const ms = F.meters({ 'agent.codex': { max: 2, in_use: 1 }, shell: { max: 3, in_use: 3 }, api: { max: 0 }, agents: { max: 2, in_use: 0, waiting: 1 } });
  assert.deepEqual(
    ms.map((m) => [m.key, m.name, m.full, m.idle]),
    [
      ['agents', 'agents', true, false],
      ['shell', 'shell', true, false],
      ['agent.codex', 'codex', false, false],
    ],
  );
});

test('the stat groups and the folded line say the tokens and the code, and leave out what has nothing', () => {
  const t = { in: 1200, out: 300, context: 0, unknown: false };
  const c = { added: 5, removed: 2, files_edited: 1, files_read: 3 };
  assert.deepEqual(F.groups(t, c), [
    {
      label: 'tokens',
      parts: [
        [
          ['1.2k', 'sn'],
          [' in', 'sw'],
        ],
        [
          ['300', 'sn'],
          [' out', 'sw'],
        ],
      ],
    },
    {
      label: 'code',
      parts: [
        [
          ['+5', 'add'],
          [' −2', 'del'],
        ],
        [
          ['1', 'sn'],
          [' edited', 'sw'],
        ],
        [
          ['3', 'sn'],
          [' read', 'sw'],
        ],
      ],
    },
  ]);
  assert.deepEqual(F.groups(null, undefined), []);
  assert.deepEqual(
    F.tokens({ in: 0, out: 0, unknown: true }).map((p) => p.map((x) => x[0]).join('')),
    ['unknown (cut off)'],
  );
  assert.deepEqual(
    F.tokens({ in: 10, out: 0, unknown: true, context: 5 }).map((p) => p.map((x) => x[0]).join('')),
    ['10 in', '0 out', '+ unknown', '5 ctx'],
  );
  const ms = F.meters({ shell: { max: 3, in_use: 1 } });
  assert.equal(
    F.summed(ms, t, c)
      .map((p) => p[0])
      .join(''),
    '1/3 busy · 1.5k tok · +5 −2',
  );
  assert.equal(
    F.summed([], { in: 1, out: 1, context: 9000 }, undefined)
      .map((p) => p[0])
      .join(''),
    '9.0k ctx',
  );
  assert.equal(F.changes(c), '+5 -2, 1 file edited, 3 files read');
  assert.equal(F.changes({ added: 0, removed: 0, files_read: 1 }), '+0 -0, 1 file read');
  assert.equal(F.changes(undefined), '');
});

test('the run took from its first start to its last end once over', () => {
  const steps = [step({ started: at(0), finished: at(30) }), step({ name: 'b', started: at(10), finished: at(65) })];
  assert.equal(F.took(steps, true), '1m 5s');
  assert.equal(F.took([], true), '');
  assert.equal(F.took([step({ started: at(0) })], true), '0s');
});

test('the tally counts the steps by state, the ended ones stopped or not run, and adds up their tokens', () => {
  const steps = [
    step({ status: 'running', tokens: { in: 10, out: 1 } }),
    step({ name: 'b', status: 'pending' }),
    step({ name: 'c', status: 'passed', tokens: { in: 5, out: 2, context: 7, unknown: true } }),
  ];
  assert.deepEqual(F.tally(steps, false), { n: { running: 1, pending: 1, passed: 1 }, t: { in: 15, out: 3, context: 7, unknown: true } });
  assert.deepEqual(F.tally(steps, true).n, { stopped: 1, notrun: 1, passed: 1 });
  assert.equal(F.tally([], false).t, null);
});

test('the waits and the steps of a state say themselves, and an end says why', () => {
  const steps = [
    step({ name: 'ready', status: 'running', wait: { description: 'the build', left: '5m' } }),
    step({ name: 'fan', shown: 'fan out', status: 'running', items: [{ index: 1, status: 'running', wait: { description: 'x' } }] }),
    step({ name: 'old', status: 'failed', earlier: true, wait: { description: 'no' } }),
    step({ name: 'b', status: 'failed' }),
  ];
  assert.deepEqual(F.waits(steps), ['ready waiting for: the build, 5m left', 'fan out item 2 waiting for: x']);
  assert.equal(F.named(steps, 'failed'), 'step b');
  assert.equal(F.named(steps, 'running'), 'steps ready and fan out');
  const many = ['a', 'b', 'c', 'd', 'e'].map((n) => step({ name: n, status: 'failed' }));
  assert.equal(F.named(many, 'failed'), 'steps a, b, c and 2 more');
  assert.equal(F.named(steps, 'skipped'), '');
  const run = { state: 'done', exit: 1, verdict: 'review rejected' };
  assert.equal(F.endWords('failed', run, '', ''), 'The run failed, exit 1: review rejected.');
  assert.equal(F.endWords('failed', run, 'step b', ''), 'The run failed, exit 1: step b failed.');
  assert.equal(F.endWords('cancelled', run, '', 'step a'), 'The run was cancelled, exit 1: review rejected while step a ran.');
  assert.equal(F.endWords('passed', { state: 'done', exit: 0 }, '', 'step a'), 'The run passed, exit 0.');
  assert.equal(F.ends.interrupted.mark, '!');
});

test('the tab shows the end, the bot while it follows no run, waiting while it waits, else running', () => {
  const s = { end: '', over: false, connected: true, ran: true, open: 0 };
  assert.equal(F.runIcon({ ...s, end: 'failed' }), 'failed');
  assert.equal(F.runIcon({ ...s, connected: false }), '');
  assert.equal(F.runIcon({ ...s, ran: false }), '');
  assert.equal(F.runIcon({ ...s, over: true }), '');
  assert.equal(F.runIcon(s), 'running');
  assert.equal(F.runIcon({ ...s, open: 1 }), 'waiting');
  assert.equal(F.runIcon({ ...s, pause: 'paused' }), 'waiting');
  assert.equal(F.runIcon({ ...s, idle: true }), 'waiting');
});

test('an icon steps through its frames by the clock, its own at 1 a second while hidden, and waiting only while asked', () => {
  const frames = ['f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'];
  assert.equal(F.play('passed', frames, 0, false), null);
  assert.equal(F.play('running', [], 0, false), null);
  assert.equal(F.play('waiting', frames, 0, false), null);
  const p = F.play('running', frames, 0, false);
  assert.ok(p);
  assert.deepEqual([p.key, p.fps, p.seq.length], ['running', 4, 8]);
  assert.deepEqual(F.frame(p, 1000, 1000), { href: 'f0', due: 1250 });
  assert.deepEqual(F.frame(p, 1000, 1600), { href: 'f2', due: 1750 });
  assert.deepEqual(F.frame(p, 1000, 3100), { href: 'f0', due: 3250 });
  const h = F.play('running', frames, 0, true);
  assert.ok(h);
  assert.deepEqual([h.key, h.fps, h.seq], ['running hidden', 1, [0, 2, 4, 6]]);
  assert.deepEqual(F.frame(h, 0, 1500), { href: 'f2', due: 2000 });
  const w = F.play('waiting', ['w0', 'w1', 'w2', 'w3'], 1, true);
  assert.ok(w);
  assert.deepEqual(F.frame(w, 0, 2500), { href: 'w0', due: 3000 });
});
