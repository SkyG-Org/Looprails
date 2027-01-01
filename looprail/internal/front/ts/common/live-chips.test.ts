// Tests of live-chips.ts: the path a chip's tip shows, the run id and what
// a screen reader hears once it copied. relative and runID in web/simple/head.go
// draw the Simple page's header the same way: both follow head.cases.json,
// which TestTheHeaderShowsPathsAsTheExpertPageDoes holds Go to.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture, load } from '../load.ts';

const { copyOf, faceOf, FLASH, flashOf, relative, runId, said, tipOf } = load('common/escape', 'common/kit', 'common/live-chips').chips;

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

test('a press flashes copied, or not copied, with what a screen reader hears, until FLASH later, then the chip reads its name again', () => {
  const chip = { chip: 'run', path: '/r', rel: 'r', what: 'the run folder' };
  const at = 1_000_000;
  assert.equal(FLASH, 1200, 'a flash does not last 1.2 s');
  const f = flashOf(true, at);
  assert.equal(f.until, at + FLASH, 'a flash does not end FLASH after the press');
  assert.deepEqual({ ...faceOf(chip, f, at) }, { text: 'copied', copied: true, uncopied: false, said: 'Copied the absolute path of the run folder.' }, 'a press that copied shows otherwise');
  assert.deepEqual({ ...faceOf(chip, f, at + FLASH - 1) }, { ...faceOf(chip, f, at) }, 'the flash ends before FLASH');
  assert.deepEqual({ ...faceOf(chip, f, at + FLASH) }, { text: 'run', copied: false, uncopied: false, said: '' }, 'the flash does not end at FLASH');
  assert.deepEqual(
    { ...faceOf(chip, flashOf(false, at), at) },
    { text: 'not copied', copied: false, uncopied: true, said: 'Could not copy the path of the run folder: /r' },
    'a press that did not copy shows otherwise',
  );
  assert.deepEqual({ ...faceOf(chip, null, at) }, { text: 'run', copied: false, uncopied: false, said: '' }, 'a chip with no flash shows otherwise');
});
