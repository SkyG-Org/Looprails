// Tests of live-migrate-model.ts, which needs no page: the offer among the
// open requests, the words of its dialog, its card and its buttons, a
// diff's lines, a file's notes and places, which diffs a toggle opens, what
// Update and Cancel post, and what the note of a run that ended at the
// offer says, from this page's answer or from the run's view.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { load } from '../../load.ts';

const M = load('expert/requests/live-requests-model', 'expert/confirm/live-migrate-model').migrateModel;

const place: LooprailMigratePlace = { fix: 'llm-removed-provider', text: 'Replace an llm row of a removed provider.', field: 'agents.reviewer.llm[0].provider', line: 12 };
const file = (path: string, extra: Partial<LooprailMigrateFile> = {}): LooprailMigrateFile => ({ path, version: '1', automatic: 1, by_hand: 0, counts: '1 automatic', ...extra });
const offer: LooprailMigrateView = {
  file: 'ship.toml',
  from_version: '1',
  to_version: '2',
  by_hand: false,
  files: [file('ship.toml', { diff: '--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new\n same\n' }), file('sub.toml', { step: 'sub', diff: '+x\n' }), file('none.toml')],
  actions: [
    { id: 'update', key: 'u', label: 'update and start' },
    { id: 'cancel', key: 'x', label: 'cancel' },
  ],
};

test('the offer is the open request of the kind migrate that carries one', () => {
  const r: LooprailRequestView = { id: 'm1', kind: 'migrate', migrate: offer };
  assert.equal(M.offerOf([{ id: 'q', kind: 'question' }, { id: 'm0', kind: 'migrate' }, r])?.id, 'm1');
  assert.equal(M.offerOf([{ id: 'q', kind: 'question' }]), null);
});

test('the buttons take the words and keys of the actions, else their own', () => {
  assert.equal(M.label(offer, 'update'), 'Update and start');
  assert.equal(M.label(offer, 'cancel'), 'Cancel');
  assert.equal(M.label({ ...offer, actions: [] }, 'update'), 'Update');
  assert.equal(M.key(offer, 'cancel', 'c'), 'x');
  assert.equal(M.key(offer, 'diff', 'd'), 'd');
  assert.equal(M.actionOf(offer, 'nope'), null);
});

test("the dialog's words say the files, their spec and what is left by hand", () => {
  assert.deepEqual(M.title(offer), { file: 'ship.toml', to: ' to spec 2' });
  assert.equal(M.sub(offer), 'It loads files as old as spec 1. 3 files would be updated. Nothing runs until you answer.');
  assert.equal(M.sub({ ...offer, files: [file('a')] }), 'It loads files as old as spec 1. One file would be updated. Nothing runs until you answer.');
  assert.equal(M.lead(offer), '', 'nothing by hand');
  const byHand = { ...offer, by_hand: true, files: [file('a', { places: [place] })] };
  assert.match(M.lead(byHand), /^A step is left by hand\. Update writes what is automatic and stops the run/);
  assert.match(M.lead({ ...byHand, files: [file('a', { places: [place, place] })] }), /^Steps are left by hand\./);
  assert.equal(M.warned(1), 'A file still will not load once updated');
  assert.equal(M.warned(2), '2 files still will not load once updated');
  assert.deepEqual(M.from(offer), { file: 'ship.toml', versions: ' from spec 1 to 2' });
  assert.equal(M.placesHead(1), 'A place left by hand');
  assert.equal(M.placesHead(3), '3 places left by hand');
});

test("a diff's lines are marked as a file, an addition, a deletion or a hunk", () => {
  assert.deepEqual(M.diffLines('--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new\n same\n\n'), [
    { cls: 'is-file', text: '--- a' },
    { cls: 'is-file', text: '+++ b' },
    { cls: 'is-hunk', text: '@@ -1 +1 @@' },
    { cls: 'is-del', text: '-old' },
    { cls: 'is-add', text: '+new' },
    { cls: '', text: ' same' },
    { cls: '', text: ' ' },
  ]);
  assert.deepEqual(M.diffLines(undefined), [{ cls: '', text: ' ' }]);
});

test('a file says which step runs it, what to mind before it is written, and where a place is', () => {
  assert.deepEqual(M.by(file('a')), { step: '', spec: ' · spec 1' });
  assert.deepEqual(M.by(file('a', { step: 'sub', version: '' })), { step: 'sub', spec: '' });
  assert.deepEqual(M.notes(file('a')), []);
  assert.deepEqual(M.notes(file('a', { tracked: true, dirty: true, backup: 'a.toml.bak', writable: false })), [
    'Git tracks it and it has changes not committed: commit them first to keep the update apart from them.',
    'It gets a copy at a.toml.bak before it is written.',
    'It cannot be written, so the update fails.',
  ]);
  assert.deepEqual(M.notes(file('a', { dirty: true })), ['It has changes git has not committed.']);
  assert.equal(M.at(place), 'line 12 · agents.reviewer.llm[0].provider');
  assert.equal(M.at({ fix: 'x', text: '' }), '');
  assert.deepEqual(
    M.placesOf({ files: [{ path: 'a', places: [place] }, { path: 'b' }, { path: 'c', places: [place, place] }] }).map((x) => x.f.path),
    ['a', 'c', 'c'],
  );
});

test('a toggle opens or closes one diff, and with no path every diff', () => {
  const none = new Set<string>();
  const one = M.toggled(none, offer.files, 'sub.toml');
  assert.deepEqual([...one], ['sub.toml']);
  assert.deepEqual([...none], [], 'the set given stays as it was');
  assert.deepEqual([...M.toggled(one, offer.files, 'sub.toml')], []);
  assert.deepEqual([...M.toggled(one, offer.files, '')].sort(), ['ship.toml', 'sub.toml'], 'all open the diffs, none.toml has none');
  assert.deepEqual([...M.toggled(new Set(['ship.toml', 'sub.toml']), offer.files, '')], [], 'all open close');
});

test('Update and Cancel post whether to update', () => {
  assert.deepEqual(M.post(true), { migrate: { update: true } });
  assert.deepEqual(M.post(false), { migrate: { update: false } });
});

test('the note of a run that ended at the offer says why, and never that you cancelled what the page did not answer', () => {
  const m = { file: 'ship.toml', by_hand: true, files: [{ path: 'ship.toml', places: [place] }] };
  const end = (chose?: string): LooprailMigrateEndView => ({ ...m, chose });
  assert.deepEqual(M.ending(false, null, m), { why: 'The run ended at the offer to update ship.toml: you cancelled it, so no file was written and nothing ran.', places: false });
  assert.deepEqual(M.ending(null, end('cancel'), m), {
    why: 'The run ended at the offer to update ship.toml: the run was cancelled, so no file was written and nothing ran.',
    places: false,
  });
  assert.ok(!/\byou\b/.test(M.ending(null, end('cancel'), m).why));
  const written = M.ending(null, end('update'), m);
  assert.ok(written.places);
  assert.match(written.why, /the automatic steps of ship\.toml were written, and the places below are left by hand/);
  assert.deepEqual(M.ending(true, null, m), written, "this page's answer says the same");
  assert.deepEqual(M.ending(true, null, { ...m, by_hand: false }), { why: 'The run ended after the update, before its looprail loaded.', places: false });
  assert.deepEqual(M.ending(null, end(), {}), { why: 'The run ended while it offered to update the looprail, with no answer from this page.', places: false });
  assert.equal(M.ending(true, end('cancel'), m).places, true, "this page's answer counts over the run's view");
  assert.equal(M.choseOf(end('update')), true);
  assert.equal(M.choseOf(end('cancel')), false);
  assert.equal(M.choseOf(end('later')), null);
  assert.equal(M.choseOf(null), null);
});

type MigrateAction = looprail.migrateModel.Action;
type MigratePostOf = looprail.migrateModel.Post;

// session is the offer's desk driven by a case: posted are the answers
// sent and dialog the dialog's moves, oldest first.
function session() {
  let d = M.desk();
  const posted: MigratePostOf[] = [];
  const dialog: string[] = [];
  const act = (a: MigrateAction) => {
    const { state, effects } = M.step(d, a);
    d = state;
    if (effects.post) posted.push(effects.post);
    if (effects.dialog) dialog.push(effects.dialog);
    return effects;
  };
  return { act, posted, dialog, d: () => d };
}

const offered = (id: string): looprail.migrateModel.Offer => ({ id, kind: 'migrate', migrate: offer });

test('Cancel posts once and holds from then, and a run that ends at the offer says you cancelled it', () => {
  const s = session();
  assert.deepEqual(s.act({ type: 'offer', now: offered('m1') }), { draw: 'fresh', dialog: 'open', post: null, say: null, focus: null });
  s.act({ type: 'toggle', path: 'ship.toml', files: offer.files });
  assert.deepEqual(s.d().opened, ['ship.toml']);
  // The same offer again, as in a snapshot, keeps what it holds.
  assert.equal(s.act({ type: 'offer', now: offered('m1') }).draw, null);
  assert.deepEqual(s.d().opened, ['ship.toml']);
  s.act({ type: 'answer', update: false });
  s.act({ type: 'answer', update: true });
  assert.deepEqual(s.posted, [{ id: 'm1', token: 1, body: { migrate: { update: false } } }]);
  assert.equal(s.d().chose, false);
  // The run ends before the reply: the offer closes, the choice stays.
  assert.equal(s.act({ type: 'offer', now: null }).dialog, 'shut');
  assert.deepEqual(s.act({ type: 'reply', id: 'm1', token: 1, status: 200 }), { draw: null, dialog: null, post: null, say: null, focus: null });
  assert.equal(
    M.ending(s.d().chose, null, offer).why,
    'The run ended at the offer to update ship.toml: you cancelled it, so no file was written and nothing ran.',
  );
  // Each offer the person did not shut asks for the dialog open.
  assert.deepEqual(s.dialog, ['open', 'open', 'shut']);
});

test('a refused Update forgets the choice and gives the buttons back, and a reply to another offer is stale', () => {
  const s = session();
  s.act({ type: 'offer', now: offered('m1') });
  s.act({ type: 'answer', update: true });
  assert.deepEqual(s.act({ type: 'reply', id: 'm1', token: 1, status: 409, error: 'a file changed' }), {
    draw: 'again',
    dialog: null,
    post: null,
    say: 'a file changed',
    focus: 'update',
  });
  assert.deepEqual([s.d().busy, s.d().chose], [false, null]);
  s.act({ type: 'answer', update: false });
  assert.deepEqual(s.act({ type: 'reply', id: 'm1', token: 2, status: 500 }).focus, 'cancel');
  // Answer later shuts the dialog, and it opens no more by itself.
  assert.deepEqual(s.act({ type: 'later' }), { draw: null, dialog: 'shut', post: null, say: null, focus: 'card' });
  assert.equal(s.act({ type: 'offer', now: offered('m1') }).dialog, null);
  s.act({ type: 'review' });
  s.act({ type: 'answer', update: true });
  // A new offer comes before the reply: the old one's reply changes nothing.
  assert.equal(s.act({ type: 'offer', now: offered('m2') }).draw, 'fresh');
  assert.deepEqual([s.d().seen, s.d().busy, s.d().chose, s.d().shut], ['m2', false, null, false]);
  assert.equal(s.act({ type: 'reply', id: 'm1', token: 3, status: 409, error: 'gone' }).say, null);
  s.act({ type: 'answer', update: true });
  assert.deepEqual(
    s.posted.map((p) => [p.id, p.token, p.body.migrate.update]),
    [
      ['m1', 1, true],
      ['m1', 2, false],
      ['m1', 3, true],
      ['m2', 4, true],
    ],
  );
  assert.equal(s.act({ type: 'reply', id: 'm2', token: 3, status: 409 }).say, null, 'an older token');
});
