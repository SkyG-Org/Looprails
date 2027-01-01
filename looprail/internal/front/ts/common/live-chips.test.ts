// Tests of live-chips.ts: the path a chip's tip shows, the run id and what
// a screen reader hears once it copied. relative and runID in web/simple/head.go
// draw the Simple page's header the same way: both follow head.cases.json,
// which TestTheHeaderShowsPathsAsTheExpertPageDoes holds Go to.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, load } from '../load.ts';

const { copyOf, relative, runId, said, tipOf } = load('common/escape', 'common/kit', 'common/live-chips').chips;

type HeadCases = {
  relative: { name: string; path: string; root: string; rel: string }[];
  runId: { name: string; dir: string; id: string }[];
};

const cases = fixture<HeadCases>(new URL('./head.cases.json', import.meta.url));

test('a path is shown as the shared cases say', () => {
  for (const c of cases.relative) assert.equal(relative(c.path, c.root), c.rel, c.name);
});

test('a page told no folder shows a path short', () => {
  assert.equal(relative('/srv/looprails/ship.toml', undefined), '…/looprails/ship.toml');
});

test('the run id is as the shared cases say', () => {
  for (const c of cases.runId) assert.equal(runId(c.dir), c.id, c.name);
  assert.equal(runId(undefined), '');
});

test('a chip copies its absolute path, and its tip shows the relative one', () => {
  const chip = { chip: 'run', path: '/home/a/proj/.looprail/runs/x-0123456789ab', rel: '.looprail/runs/x-0123456789ab', what: 'the run folder' };
  assert.equal(copyOf(chip), '/home/a/proj/.looprail/runs/x-0123456789ab', 'a press copies the absolute path');
  assert.equal(tipOf(chip), '.looprail/runs/x-0123456789ab', 'the tip shows the relative path');
  assert.equal(copyOf({ chip: 'run', rel: 'r' }), '', 'a chip with no path copies nothing');
  assert.equal(tipOf({ chip: 'run', path: '/r' }), '', 'a chip with no relative path shows no tip');
});

test('a screen reader hears whether the path copied', () => {
  assert.equal(said('the run folder', '/r', true), 'Copied the absolute path of the run folder.');
  assert.equal(said('the run folder', '/r', false), 'Could not copy the path of the run folder: /r');
});
