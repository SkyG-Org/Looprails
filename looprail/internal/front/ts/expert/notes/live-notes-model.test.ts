// Tests of live-notes-model.ts, run by TestPageModulesInNode with
// node --test: the rules of the margin notes with no page under them.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const model = load('expert/notes/live-notes-model').notesModel;

const at = (s: number): string => new Date(Date.UTC(2026, 10, 12, 1, 0, 0) + s * 1000).toISOString();
let seq = 0;
const row = (key: string, kind: string, text: string, more?: Partial<looprail.notesModel.Row>): looprail.notesModel.Row =>
  Object.assign({ id: 'r' + ++seq, key, loop: 1, source: 'shell', kind, text, began: at(seq) }, more);

// A data layer over rows by key: a node's own rows, and the newest row
// from inside it.
const layer = (rows: looprail.notesModel.Row[], summaries?: Record<string, string>): looprail.notesModel.Env => ({
  rows: (k) => rows.filter((w) => w.key === k),
  latest: (k) => {
    const inside = rows.filter((w) => w.key.startsWith(k + '/') || w.key.startsWith(k + '['));
    const w = inside.sort((a, b) => Date.parse(a.began ?? '') - Date.parse(b.began ?? '')).pop();
    return w ? { row: w } : null;
  },
  crumbs: (key, base) => key.slice(base.length).replace(/^\//, '').split('/'),
  parent: (k) => {
    const i = Math.max(k.lastIndexOf('/'), k.lastIndexOf('['));
    return i > 0 ? k.slice(0, i) : '';
  },
  summary: (k, loop) => (summaries || {})[k + ':' + loop] || '',
  within: (k, o) => o === k || o.startsWith(k + '/') || o.startsWith(k + '['),
  short: (path) => path.join('/'),
  elapsed: () => '12s',
});

test('layoutFor picks the mode by the pane, the window and the toggle', () => {
  const cases: { name: string; pane: number; win: number; on: boolean; mode: 'margin' | 'under' | 'off'; nw?: number; cw?: number }[] = [
    { name: '899 px is under', pane: 899, win: 1440, on: true, mode: 'under' },
    { name: '900 px is the margin', pane: 900, win: 1440, on: true, mode: 'margin' },
    { name: 'a pane wide but the window narrow is under', pane: 1000, win: 899, on: true, mode: 'under' },
    { name: 'a narrowed pane of 900 holds the margin', pane: 900, win: 1440, on: true, mode: 'margin', nw: 246, cw: 600 },
    { name: 'a phone is under', pane: 390, win: 390, on: true, mode: 'under' },
    { name: 'off is off at any width', pane: 1440, win: 1440, on: false, mode: 'off' },
  ];
  for (const c of cases) {
    const got = model.layoutFor(c.pane, c.win, c.on);
    assert.equal(got.mode, c.mode, c.name);
    if (c.mode !== 'margin') assert.deepEqual([got.cw, got.nw, got.cl], [0, 0, 0], c.name);
    if (c.cw) assert.deepEqual([got.cw, got.nw], [c.cw, c.nw], c.name);
  }
});

test('layoutFor sizes the column and the note of the margin', () => {
  const cases: { pane: number; cw: number; nw: number; cl?: number }[] = [
    { pane: 1000, cw: 646, nw: 300 },
    { pane: 1440, cw: 720, nw: 440, cl: 16 + Math.floor((1440 - 54 - 720 - 440) / 2) },
    { pane: 900, cw: 600, nw: 246, cl: 16 },
  ];
  for (const c of cases) {
    const got = model.layoutFor(c.pane, 1440, true);
    assert.equal(got.cw, c.cw, 'column at ' + c.pane);
    assert.equal(got.nw, c.nw, 'note at ' + c.pane);
    if (c.cl) assert.equal(got.cl, c.cl, 'left at ' + c.pane);
    assert.equal(got.chars, Math.max(20, Math.floor((c.nw - 64) / 7)));
  }
  assert.equal(model.layoutFor(390, 390, true).chars, 34);
});

test('the toggle is on unless a stored 0 says it is off', () => {
  const fake = (value?: string): looprail.notesModel.Storage & { items: Record<string, string> } => ({
    items: value === undefined ? {} : { 'looprail-notes': value },
    getItem(k: string) {
      return k in this.items ? this.items[k] : null;
    },
    setItem(k: string, v: string) {
      this.items[k] = v;
    },
  });
  assert.equal(model.readToggle(fake()), true, 'on when nothing is stored');
  assert.equal(model.readToggle(fake('1')), true);
  assert.equal(model.readToggle(fake('0')), false);
  const s = fake();
  model.writeToggle(s, false);
  assert.equal(s.items['looprail-notes'], '0');
  assert.equal(model.readToggle(s), false);
  model.writeToggle(s, true);
  assert.equal(s.items['looprail-notes'], '1');
  const refusing: looprail.notesModel.Storage = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  assert.equal(model.readToggle(refusing), true);
  model.writeToggle(refusing, false);
});

test('a growing line keeps its end behind an ellipsis', () => {
  assert.equal(model.tail('short', 40), 'short');
  assert.equal(model.tail('abcdefghij', 5), '…ghij');
  assert.equal(model.tail('😀😀😀😀😀😀', 4), '…😀😀😀');
  const t = model.forData(layer([])).said(row('a', 'thought', 'x'.repeat(30) + '\nThe canary pins two zones in the east region of the fleet'), 20);
  assert.equal(t.tag, 'think');
  assert.equal(t.cls, 'is-think');
  assert.equal(Array.from(t.text).length, 1 + 20);
  assert.ok(t.text.startsWith('“…') && t.text.endsWith('of the fleet'), t.text);
});

test('a call and its result are one line, a failure has its class', () => {
  const m = model.forData(layer([]));
  const open = row('check[2]', 'call', 'echo disk', { source: 'shell' });
  assert.deepEqual([m.said(open, 40).tag, m.said(open, 40).end, m.said(open, 40).endCls], ['$', '⋯', '']);
  const ok = Object.assign({}, open, { end: { text: 'exit 0' }, ended: at(seq + 3) });
  const done = m.said(ok, 40);
  assert.equal(done.end, '✓ 3.0s');
  assert.equal(done.endCls, 'ok');
  const failed = Object.assign({}, open, { end: { text: 'exit 1\nmore' }, failed: true });
  const bad = m.said(failed, 40);
  assert.equal(bad.end, '✗ exit 1');
  assert.equal(bad.cls, 'is-failed');
  assert.equal(bad.what, 'failure');
  const out = m.said(row('check[2]', 'output', 'disk full\nno space left\n'), 40);
  assert.deepEqual([out.tag, out.text, out.cls, out.what], ['out', 'disk full', 'is-bad', 'failure']);
  const line = m.lineOf({ w: failed, path: '' }, 0, 40);
  assert.deepEqual(line, {
    cls: 'ln-l o0 is-failed',
    record: failed.id,
    rowKey: 'check[2]',
    rowLoop: '1',
    what: 'failure',
    title: 'echo disk',
    tag: '$',
    text: 'echo disk',
    end: '✗ exit 1',
    endCls: 'ln-end is-bad',
  });
  assert.equal(m.lineOf({ w: ok, path: '' }, 2, 40).endCls, 'ln-end is-ok');
  assert.equal(m.lineOf({ w: ok, path: '' }, 2, 40).cls, 'ln-l o2');
  assert.equal(m.lineOf({ w: open, path: '' }, 0, 40).endCls, 'ln-end', 'an open call ends with no class');
  const file = m.lineOf({ w: row('check[2]', 'file', 'src/a "b".go\nmore'), path: '' }, 0, 40);
  assert.deepEqual([file.what, file.file, file.tag, file.text, file.end], ['files', 'src/a "b".go', 'file', 'src/a "b".go', undefined]);
  assert.equal(m.took(Object.assign({}, open, { began: at(0), ended: at(30) })), '12s');
});

test('a parent rolls up the newest row from inside it, with its short path', () => {
  const rows = [row('region/zone/probe', 'call', 'sh probe.sh'), row('region/zone/canary', 'call', 'sh canary.sh')];
  const m = model.forData(layer(rows));
  const got = m.content({ key: 'region', keys: ['region'], loop: 1, max: 3, state: 'running' });
  assert.equal(got.length, 1);
  assert.ok('w' in got[0]);
  assert.equal(got[0].w, rows[1]);
  assert.equal(got[0].path, 'zone/canary');
  const line = m.lineOf(got[0], 0, 40);
  assert.equal(line.path, 'zone/canary');
  assert.equal(line.title, 'zone/canary: sh canary.sh');
  assert.equal(m.lineOf({ w: rows[0], path: '' }, 0, 40).path, undefined, 'a line with no path has one');
  assert.equal(m.lineOf({ w: { ...rows[0], text: 'x'.repeat(400) }, path: '' }, 0, 40).title.length, 300);
  // A row of the node itself has no path.
  const own = model.forData(layer([row('plan', 'call', 'sh plan.sh')])).content({ key: 'plan', keys: ['plan'], loop: 1, max: 3, state: 'running' });
  assert.ok('w' in own[0]);
  assert.equal(own[0].path, '');
});

test('a settled node says its summary, a running one its rows', () => {
  const m = model.forData(layer([row('plan', 'call', 'sh plan.sh')], { 'plan:1': '✓ planned 3 steps' }));
  const base = { key: 'plan', keys: ['plan'], loop: 1, max: 3 };
  assert.deepEqual(m.content(Object.assign({ state: 'passed' }, base)), [{ sum: '✓ planned 3 steps' }]);
  const skipped = m.content(Object.assign({ state: 'skipped' }, base))[0];
  assert.ok('sum' in skipped);
  assert.equal(skipped.sum, '✓ planned 3 steps');
  const running = m.content(Object.assign({ state: 'running' }, base))[0];
  assert.ok('w' in running);
  assert.equal(running.w.text, 'sh plan.sh');
  assert.equal(m.content(Object.assign({ state: 'passed' }, base, { loop: 2 })).length, 1, 'with no summary of that run it falls back to the rows');
  assert.deepEqual(m.lineOf({ sum: '✓ planned <3>', key: 'plan', loop: 1 }, 0, 40), {
    cls: 'ln-l is-sum',
    rowKey: 'plan',
    rowLoop: '1',
    title: '✓ planned <3>',
    tag: '∑',
    text: '✓ planned <3>',
  });
});

test('the fold of 300 items rolls up only what it hides', () => {
  const rows = Array.from({ length: 300 }, (_, i) => row('check[' + i + ']', 'call', 'echo c' + i));
  const m = model.forData(layer(rows));
  const hidden = Array.from({ length: 6 }, (_, i) => 'check[' + (290 + i) + ']');
  const got = m.content({ key: null, keys: hidden, loop: 1, max: 1, fold: true, state: 'passed' });
  assert.equal(got.length, 1);
  assert.ok('w' in got[0]);
  assert.equal(got[0].w.text, 'echo c295');
  assert.equal(got[0].path, '[295]');
  assert.equal(m.newest(['check[0]'], 'check', 5).length, 1);
  assert.equal(m.scopeOf(hidden), 'check');
  assert.equal(m.scopeOf(['plan']), 'plan');
  assert.equal(m.scopeOf(['a', 'b']), '');
});

test('a note stands for its one step and the run its node shows, and its ⟩ for the subtree that holds its keys', () => {
  assert.equal(model.keyOf(['plan'], false), 'plan', 'a node of one step');
  assert.equal(model.keyOf(['plan'], true), null, 'a fold rolls up what it hides');
  assert.equal(model.keyOf(['check[0]', 'check[1]'], false), null, 'a node of many');
  assert.equal(model.loopOf('3', 2), 3, 'the run its node shows');
  assert.equal(model.loopOf(undefined, 2), 2, 'else the step view’s latest');
  assert.equal(model.loopOf('', 0), 1, 'else the first');
  assert.equal(model.loopOf(undefined, null), 1);
  const m = model.forData(layer([]));
  // The scope of each kind of note: a step, an item, the items a fold
  // hides, steps of one parent, and steps with none in common.
  assert.equal(m.scopeOf(['region[0]/zone[1]/canary']), 'region[0]/zone[1]/canary');
  assert.equal(m.scopeOf(['check[4]']), 'check[4]');
  assert.equal(m.scopeOf(['region[0]/zones', 'region[0]/zone[1]']), 'region[0]', 'steps of one parent scope to it');
  assert.equal(m.scopeOf(['region[0]/zone[0]/canary', 'region[1]/zone[0]/canary']), 'region', 'items of a step scope to the step');
  assert.equal(m.scopeOf(['plan', 'check']), '', 'no subtree holds both');
  assert.equal(m.scopeOf([]), '');
});
