// Tests of live-op-model.ts, run by TestPageModulesInNode with
// node --test: what the page says of the run's operator with no page
// under it.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const M = load('common/format', 'expert/op/live-op-model').opModel;

const T0 = Date.UTC(2026, 10, 12, 1, 0, 0);
const at = (s: number): string => new Date(T0 + s * 1000).toISOString();
const failure = (more?: Partial<LooprailRequestView>): LooprailRequestView => ({ id: 'f1', kind: 'question', step: 'review', path: 'review', ask: 'Step review failed.', ...more }) as LooprailRequestView;
const investigation = (id: string, more?: Partial<LooprailOpTurn>): LooprailOpTurn => ({ id, kind: 'investigation', step: 'review', queued: at(0), ...more });
const label = (choice: string, r: LooprailRequestView): string => (choice === 'retry' ? 'Retry ' + r.step : choice);

test('a turn says what it is for, and a note on several steps names them', () => {
  assert.equal(M.nameOf({ step: 'check', item: 2 }), 'check[2]');
  assert.equal(M.nameOf({ step: 'check', item: null }), 'check');
  assert.equal(M.nameOf({ step: 'review', steps: ['review', 'docs'] }), 'review, docs');
  const cases: [Partial<LooprailOpTurn>, string, string][] = [
    [{ kind: 'investigation', step: 'code' }, 'investigating code', 'investigation of code'],
    [{ kind: 'investigation' }, 'investigating a failure', 'investigation of a failure'],
    [{ kind: 'note', step: 'review' }, 'writing a note on review', 'note on review'],
    [{ kind: 'note', steps: ['review', 'docs'] }, 'writing a note on review, docs', 'note on review, docs'],
    [{ kind: 'note' }, 'writing a note on the run', 'note on the run'],
    [{ kind: 'stuck_check', step: 'code' }, 'checking on code', 'stuck check on code'],
    [{ kind: 'stuck_check' }, 'checking on a step', 'stuck check on a step'],
    [{ kind: 'reflection' }, 'reflecting on the run', 'reflection on the run'],
    [{ kind: 'status' }, 'writing a status update', 'status update'],
    [{ kind: 'report' }, 'writing a progress report', 'progress report'],
    [{ kind: 'answer' }, 'answering a question', 'answer'],
    [{ kind: 'other' }, 'taking a turn', 'other'],
  ];
  for (const [t, purpose, title] of cases) {
    assert.equal(M.purpose(t), purpose);
    assert.equal(M.title({ queued: at(0), ...t } as LooprailTurn), title);
  }
});

test('what a turn does is its latest tool call in words, else the start of its latest thought', () => {
  const t = (lines: LooprailOpLine[], more?: Partial<LooprailOpTurn>): Partial<LooprailOpTurn> => ({ kind: 'investigation', step: 'code', started: at(0), lines, ...more });
  assert.equal(M.doing(t([{ n: 0, kind: 'tool', text: 'call: mcp__looprail-operator__log_read' }])), 'reading the log of code');
  assert.equal(M.doing(t([{ n: 0, kind: 'tool', text: 'done: mcp__looprail-operator__fs_read' }])), 'reading a file');
  assert.equal(M.doing(t([{ n: 0, kind: 'tool', text: 'failed: git_ls_files' }])), 'listing tracked files');
  assert.equal(M.doing(t([{ n: 0, kind: 'tool', text: 'call: Bash' }])), 'calling Bash');
  assert.equal(M.doing(t([{ n: 0, kind: 'thought', text: '**Looking** at the log first. Then the memory.' }])), 'looking at the log first');
  assert.equal(M.doing(t([{ n: 0, kind: 'message', text: 'W'.repeat(70) }])), 'w' + 'W'.repeat(58) + '…');
  // A line that says nothing, as a log line, is passed over.
  assert.equal(M.doing(t([{ n: 0, kind: 'thought', text: 'Reading.' }, { n: 1, kind: 'log', text: 'x' }])), 'reading');
  assert.equal(M.doing(t([])), 'investigating code');
  assert.equal(M.doing(t([], { started: undefined })), 'queued');
  assert.equal(M.doing(null), 'queued');
});

test('how a turn ended reads in a word or two', () => {
  const t = (more: Partial<LooprailTurn>): LooprailTurn => ({ kind: 'note', queued: at(0), ...more });
  assert.equal(M.outcome(t({ kind: 'investigation', verdict: 'answer', outcome: 'done' })), 'answered');
  assert.equal(M.outcome(t({ kind: 'investigation', verdict: 'give_up' })), 'no answer');
  assert.equal(M.outcome(t({ kind: 'investigation', verdict: 'stopped' })), 'stopped');
  assert.equal(M.outcome(t({ kind: 'investigation', verdict: 'odd' })), 'odd');
  assert.equal(M.outcome(t({ kind: 'answer', outcome: 'done' })), 'answered');
  assert.equal(M.outcome(t({ outcome: 'done' })), 'done');
  assert.equal(M.outcome(t({ outcome: 'stopped' })), 'stopped');
  assert.equal(M.outcome(t({ outcome: 'cancelled' })), 'cancelled');
  assert.equal(M.outcome(t({ outcome: 'ran_out' })), 'ran out');
  assert.equal(M.outcome(t({ outcome: 'failed' })), 'error');
  assert.equal(M.outcome(t({ ended: at(1) })), 'ended');
  assert.equal(M.outcome(t({})), 'interrupted');
});

test("a turn's lines feed as an agent step's, and its popover shows the last five", () => {
  const lines = Array.from({ length: 7 }, (_, n): LooprailOpLine => ({ n, kind: n === 0 ? 'looprail' : 'thought', text: 'line ' + n }));
  assert.deepEqual(M.feed(lines.slice(0, 2)), [
    { kind: 'log', text: 'line 0' },
    { kind: 'thought', text: 'line 1' },
  ]);
  assert.deepEqual(M.feed(undefined), []);
  const t: LooprailOpTurn = { id: 't1', kind: 'note', queued: at(0), started: at(1), lines };
  assert.deepEqual(
    M.popLines(t).map((l) => l.n),
    [2, 3, 4, 5, 6],
  );
  const sig = M.popSig(t);
  assert.equal(sig, 't1|2:line 26,3:line 36,4:line 46,5:line 56,6:line 66');
  assert.notEqual(M.popSig({ ...t, ended: at(9) }), sig, 'an ended turn draws its popover again');
  assert.equal(M.popEmpty(t), 'Nothing yet.');
  assert.equal(M.popEmpty({ ...t, started: undefined }), 'It waits for the turn before it.');
  assert.equal(M.since(t), at(1));
  assert.equal(M.since({ ...t, started: undefined }), at(0));
});

test("the failure's investigation is found running, starting, queued or beside a note", () => {
  const r = failure();
  assert.equal(M.state(r, null), 'none');
  assert.equal(M.state(r, { running: [investigation('t1', { step: 'code' })] }), 'none', 'another step');
  assert.equal(M.state(failure({ item: 2 }), { running: [investigation('t1')] }), 'none', 'another item');
  const running = investigation('t1', { started: at(1) });
  assert.deepEqual(M.working(r, { running: [running] }), { t: running, ahead: null });
  assert.equal(M.state(r, { running: [running] }), 'working');
  const starting = investigation('t9');
  assert.equal(M.state(r, { running: [starting] }), 'starting');
  const note: LooprailOpTurn = { id: 't8', kind: 'note', step: 'review', queued: at(0), started: at(1) };
  assert.equal(M.state(r, { running: [note], queue: [starting] }), 'queued');
  assert.equal(M.working(r, { running: [note], queue: [starting] })?.ahead, note);
  assert.equal(M.state(r, { running: [note, running] }), 'working', 'beside a note');
  assert.equal(M.state(r, { queue: [starting] }), 'starting', 'a queued turn with none running waits for no turn');
  // A queued turn waits behind the newest running turn of its kind, else the oldest.
  const other = investigation('t5', { step: 'code', started: at(1) });
  assert.equal(M.aheadOf([note, other, { ...other, id: 't6' }], starting)?.id, 't6');
  assert.equal(M.aheadOf([note, { ...note, id: 't7' }], starting)?.id, 't8');
  assert.equal(M.aheadOf([], starting), null);
  // A response decides the state, whatever runs.
  assert.equal(M.state(failure({ failure: { operator: { verdict: 'answer', what_happened: '' } } }), { running: [running] }), 'answer');
  assert.equal(M.state(failure({ failure: { operator: { verdict: 'give_up', what_happened: '' } } }), null), 'gaveup');
  assert.equal(M.state(failure({ failure: { operator: { verdict: 'stopped', what_happened: '' } } }), null), 'stopped');
});

test("the failure bar's chip says where the operator is", () => {
  const r = failure();
  const running = investigation('t1', { started: at(1), lines: [{ n: 1, kind: 'tool', text: 'call: mcp__looprail-operator__log_read' }] });
  assert.deepEqual(M.chip(r, { running: [running] }, label), { state: 'working', mark: 'spin', words: 'operator · reading the log of review', since: at(1) });
  assert.deepEqual(M.chip(r, { running: [investigation('t9')] }, label), { state: 'starting', mark: 'ring', words: 'operator · starting' });
  const note: LooprailOpTurn = { id: 't8', kind: 'note', queued: at(0), started: at(0) };
  assert.deepEqual(M.chip(r, { running: [note], queue: [investigation('t9')] }, label), { state: 'queued', mark: 'ring', words: 'operator · queued' });
  const answer = (o: Partial<LooprailOperatorResponse>) => failure({ failure: { operator: { verdict: 'answer', what_happened: '', ...o } } });
  assert.deepEqual(M.chip(answer({ recommended: { choice: 'retry' } }), null, label), { state: 'answer', mark: 'star', words: 'operator recommends Retry review' });
  assert.deepEqual(M.chip(answer({}), null, label), { state: 'answer', mark: 'star', words: 'operator answered' });
  assert.equal(M.chip(answer({ verdict: 'give_up' }), null, label)?.words, 'operator found no answer');
  assert.equal(M.chip(answer({ verdict: 'give_up' }), null, label)?.mark, '');
  assert.equal(M.chip(answer({ verdict: 'stopped' }), null, label)?.words, 'operator stopped');
  assert.equal(M.chip(r, null, label), null);
});

test('the column says what the operator does now and each step so far', () => {
  const r = failure({ step: 'code', path: 'code' });
  const t = (lines: LooprailOpLine[]): LooprailOpTurn => investigation('t1', { step: 'code', started: at(0), lines });
  const thought: LooprailOpLine = { n: 0, kind: 'thought', text: 'Looking at the log first. Then the memory.' };
  assert.equal(M.nowText(t([thought]), r), 'Looking at the log first.');
  assert.equal(M.nowText(t([]), r), 'Starting the investigation');
  assert.equal(M.nowText(t([{ n: 1, kind: 'tool', text: 'call: mcp__looprail-operator__log_read' }]), r), 'Reading the log of code');
  assert.equal(M.nowText(t([{ n: 1, kind: 'message', text: 'a'.repeat(200) }]), r), 'A' + 'a'.repeat(158) + '…');
  assert.equal(M.nowText(t([{ n: 1, kind: 'thought', text: '  ' }]), r), 'Investigating code', 'an empty thought says what it is for');
  assert.equal(M.stepWords(thought, r), 'Looking at the log first. Then the memory.');
  assert.equal(M.stepWords({ n: 1, kind: 'tool', text: 'call: mcp__looprail-operator__log_read' }, r), 'Reading the log of code');
  assert.equal(M.stepMark(thought, true), '“');
  assert.equal(M.stepMark({ n: 1, kind: 'tool', text: 'call: log_read' }, true), '…');
  assert.equal(M.stepMark({ n: 1, kind: 'tool', text: 'call: log_read' }, false), '✓');
  assert.equal(M.stepMark({ n: 1, kind: 'tool', text: 'done: log_read' }, true), '✓');
  assert.equal(M.stepMark({ n: 1, kind: 'tool', text: 'failed: log_read' }, true), '✕');
  const w = { t: investigation('t9'), ahead: null };
  assert.equal(M.workingHead('working', w), 'Investigating');
  assert.equal(M.workingHead('starting', w), 'Starting to investigate');
  assert.equal(M.workingHead('queued', { t: w.t, ahead: { id: 't8', kind: 'note', step: 'review', queued: at(0) } }), 'Queued behind writing a note on review');
  assert.equal(M.workingHead('queued', w), 'Queued behind another turn');
  assert.equal(M.took({ kind: 'investigation', queued: at(0), started: at(0), ended: at(14) }), ' in 14s');
  assert.equal(M.took({ kind: 'investigation', queued: at(0), started: at(0) }), '');
  assert.equal(M.took(null), '');
  assert.equal(M.cap('reading'), 'Reading');
});

test('the newest investigation of the failure that ended with a transcript is the one its response came from', () => {
  const r = failure();
  const turns: LooprailTurn[] = [
    { n: 3, kind: 'investigation', step: 'review', queued: at(0) },
    { n: 4, kind: 'note', step: 'review', queued: at(0) },
    { kind: 'investigation', step: 'review', queued: at(0) },
    { n: 6, kind: 'investigation', step: 'code', queued: at(0) },
  ];
  assert.equal(M.investigated(r, turns)?.n, 3);
  assert.equal(M.investigated(r, []), null);
});

test('a fix is its commands, or its brief, in a field as tall as it needs', () => {
  const fix = { number: 1, kind: 'shell', description: 'copy the fixture', commands: ['cp a b', 'ls'] };
  assert.equal(M.fixText(fix), 'cp a b\nls');
  assert.equal(M.fixText({ ...fix, commands: [], brief: 'Copy it.' }), 'Copy it.');
  assert.equal(M.fixText({ ...fix, commands: undefined }), '');
  assert.equal(M.fixWhat(fix), 'commands');
  assert.equal(M.fixWhat({ ...fix, script: true }), 'script, run as one command');
  assert.equal(M.fixWhat({ ...fix, kind: 'agent' }), 'brief');
  assert.equal(M.fixRows('cp a b'), 2);
  assert.equal(M.fixRows('x'.repeat(130) + '\nls'), 5);
  assert.equal(M.fixRows('x\n'.repeat(20)), 9);
  // An edit holds while it is of the same fix and changed it.
  assert.equal(M.fixEdited({ orig: 'cp a b', value: 'cp a c' }, 'cp a b'), true);
  assert.equal(M.fixEdited({ orig: 'cp a b', value: 'cp a b' }, 'cp a b'), false);
  assert.equal(M.fixEdited({ orig: 'cp x y', value: 'cp a c' }, 'cp a b'), false);
  assert.equal(M.fixEdited(null, 'cp a b'), false);
});

test('what the operator checked leaves out empty lists, and counts the rest', () => {
  const o: LooprailOperatorResponse = { verdict: 'answer', what_happened: '', access_missing: [], looked_at: [], would_help: ['the CI log', ''], ruled_out: ['disk'] };
  const more = M.answerMore(o);
  assert.deepEqual(more, [
    { t: 'Ruled out', items: ['disk'] },
    { t: 'What else would help', items: ['the CI log'] },
  ]);
  assert.equal(M.moreCounts(more), '1 ruled out · 1 what else would help');
  assert.equal(M.moreCounts(M.answerMore({ ...o, ruled_out: [] })), '1 what else would help');
  const gave: LooprailOperatorResponse = { verdict: 'give_up', what_happened: '', looked_at: ['test.log'], access_missing: [{ what: 'CI', why: 'no token' }, { what: 'the runner' }] };
  assert.deepEqual(M.gaveUpMore(gave), [
    { t: 'Access it did not have', items: ['CI: no token', 'the runner'] },
    { t: 'Looked at', items: ['test.log'] },
  ]);
  assert.deepEqual(M.nonEmpty(undefined), []);
});

test('the column is drawn again only when what it shows changed', () => {
  const r = failure();
  const w = { t: investigation('t9'), ahead: investigation('t8') };
  const sig = M.columnSig(r, 'queued', w, null, null, true, true);
  assert.equal(sig, 'f1|queued|t9~t8|null||true|true');
  assert.notEqual(M.columnSig(r, 'queued', { ...w, ahead: null }, null, null, true, true), sig);
  assert.notEqual(M.columnSig(r, 'queued', w, null, null, true, false), sig, 'once the operator no longer stops');
});

test("the view says the operator's state, and what Now says while it is idle", () => {
  assert.equal(M.stateWords({ state: 'running' }), 'watches the run');
  assert.equal(M.stateWords({ state: 'running', reflecting: true }), 'reflects on the run');
  assert.equal(M.stateWords({ state: 'stopped' }), 'stopped with the run');
  assert.equal(M.stateWords({ state: 'failed', error: 'no harness' }), 'failed: no harness');
  assert.equal(M.stateWords({ state: 'reflected' }), 'reflected on the run');
  assert.equal(M.stateWords({ state: 'odd' }), 'odd');
  assert.equal(M.idleWords({ state: 'running' }), "The operator is idle: it waits for the run's next event.");
  assert.equal(M.idleWords({ state: 'stopped' }), 'The operator stopped with the run.');
});

test('Now draws a running turn again once its lines change, and a fold once its turn does', () => {
  const t: LooprailOpTurn = { id: 't1', kind: 'note', queued: at(0), started: at(0), lines: [{ n: 0, kind: 'tool', text: 'call: fs_read' }] };
  const sig = M.turnSig(t);
  assert.equal(sig, 't1|s|1|0:call: 13');
  assert.notEqual(M.turnSig({ ...t, lines: [{ n: 0, kind: 'tool', text: 'done: fs_read' }] }), sig, 'a tool line that ends');
  assert.equal(M.turnSig({ ...t, started: undefined, lines: [] }), 't1||0|');
  assert.equal(M.nowSig({ state: 'running', stop: true }, [t]), sig + '|true');
  assert.equal(M.nowSig({ state: 'running' }, [t, { ...t, id: 't2' }]), sig + '/' + sig.replace('t1', 't2') + '|false');
  assert.equal(M.nowSig({ state: 'stopped' }, []), 'idle|stopped');
  const done: LooprailTurn = { kind: 'answer', queued: at(0), outcome: 'done', result: 'It waits.' };
  assert.equal(M.foldSig(done), 'done|undefined|9|');
  assert.notEqual(M.foldSig({ ...done, error: 'x' }), M.foldSig(done));
  assert.notEqual(M.at(done), '');
  assert.equal(M.at({ kind: 'answer', queued: 'never' }), '');
});

test('once looprail stopped serving the page its controls name the commands to run', () => {
  assert.equal(M.folder({ state: 'done', dir: '/tmp/runs/ship-1' }), '/tmp/runs/ship-1');
  assert.equal(M.folder({ state: 'done' }), '<run folder>');
  assert.equal(M.goneTip('reflect', '/tmp/runs/ship-1'), 'looprail stopped serving this page: run looprail runs reflect /tmp/runs/ship-1 instead');
});

test('a reply names its turn, or once the events ended stands for it', () => {
  const asked: LooprailTurn = { id: 'page-1', kind: 'answer', ask: 'and now?', queued: at(0), started: at(0) };
  const turn: LooprailTurn = { n: 9, kind: 'answer', ask: 'and now?', queued: at(0), outcome: 'done', result: 'It failed.' };
  assert.equal(M.replyTurn('answer', asked, { status: 200, body: { turn } }, 'x', true, at(5)), turn);
  assert.equal(M.replyTurn('answer', asked, { status: 200, body: { answer: 'x' } }, 'x', false, at(5)), null, 'while the events go they bring the turn');
  assert.deepEqual(M.replyTurn('answer', asked, { status: 200, body: { answer: 'It waits.' } }, 'It waits.', true, at(5)), {
    kind: 'answer',
    ask: 'and now?',
    queued: at(0),
    started: at(0),
    ended: at(5),
    outcome: 'done',
    result: 'It waits.',
  });
  const stopped = M.replyTurn('reflection', { ...asked, kind: 'reflection', ask: '' }, { status: 0, body: { aborted: true, error: 'stopped by you' } }, undefined, true, at(5));
  assert.equal(stopped?.outcome, 'stopped');
  assert.equal(stopped?.result, '');
  assert.equal(M.replyTurn('answer', asked, { status: 409, body: { error: 'no' } }, undefined, true, at(5)), null);
  assert.equal(M.replyTurn('answer', null, { status: 200, body: {} }, 'x', true, at(5)), null);
});

test('a question or a Self-reflect that failed says why, but not once a person stopped it or looprail went', () => {
  assert.equal(M.failWords({ status: 200, body: {} }, 'answer'), '');
  assert.equal(M.failWords({ status: 409, body: { error: 'the operator is busy' } }, 'answer'), 'the operator is busy');
  assert.equal(M.failWords({ status: 500, body: {} }, 'answer'), 'The operator did not answer (500).');
  assert.equal(M.failWords({ status: 500, body: {} }, 'reflect'), 'The operator did not reflect (500).');
  assert.equal(M.failWords({ status: 0, body: { gone: true, error: 'gone' } }, 'reflect'), '');
  assert.equal(M.failWords({ status: 0, body: { aborted: true, error: 'The question was stopped by you.' } }, 'answer'), '');
});

test("a status update's estimate says the time left, the times it gave, or that it is unknown or finished", () => {
  const now = T0;
  const e = { from: at(12 * 60), to: at(20 * 60), basis: 'two steps left', source: 'operator', check: 'looprail counts 40 to 70 min' };
  const s: LooprailOperatorStatus = { headline: 'Testing.', eta: e, confidence: 'high' };
  assert.deepEqual(M.eta(s, true, false, now), {
    words: 'about 12 to 20 min more',
    from: e.from,
    to: e.to,
    confidence: 'high confidence',
    confCls: 'is-high',
    more: { by: "operator's own", basis: 'two steps left', check: 'Check: looprail counts 40 to 70 min' },
  });
  const old = M.eta(s, false, false, now);
  assert.match(old.words, /^ends \d\d:\d\d to \d\d:\d\d$/);
  assert.equal(old.from, undefined);
  assert.ok(old.more);
  assert.deepEqual(M.eta({ headline: 'x', confidence: 'medium' }, true, false, now), { words: 'unknown', confidence: 'medium confidence', confCls: 'is-medium', more: null });
  assert.deepEqual(M.eta({ headline: 'x' }, true, false, now), { words: 'unknown', more: null });
  assert.deepEqual(M.eta(s, true, false, T0 + 21 * 60e3).words, 'unknown', 'once its latest time passed');
  assert.equal(M.eta(s, true, false, T0 + 21 * 60e3).more, null);
  assert.equal(M.eta(s, true, true, now).words, 'finished');
  assert.match(M.eta(s, false, true, now).words, /^ends /, 'an earlier update keeps its times once the run ended');
  assert.equal(M.eta({ ...s, confidence: 'very-high' }, true, false, now).confCls, 'is-veryhigh');
  assert.equal(M.eta({ ...s, eta: { from: e.from, to: e.to } }, true, false, now).more?.by, '');
  assert.equal(M.updateSig({ state: 'running' }, false), '');
  assert.notEqual(M.updateSig({ state: 'running', status: s }, true), M.updateSig({ state: 'running', status: s }, false));
});
