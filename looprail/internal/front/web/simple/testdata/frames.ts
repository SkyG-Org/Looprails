// frames.ts runs on a page that holds the pages it checks in frames, as a
// test does that checks pages of many sizes in one load, or a page that
// opens another, since a tab that loads another page stops the virtual
// time the checks run in. It passes once the checks of every frame passed,
// and fails with what failed in each frame.
looprailTest.runCheck(async () => {
  const frames = Array.from(document.querySelectorAll('iframe'));
  const body = (f: HTMLIFrameElement) => f.contentDocument?.body ?? null;
  const done = (f: HTMLIFrameElement) => !!body(f)?.dataset.failure || body(f)?.dataset.test === 'passed';
  try {
    await looprailTest.until(() => frames.every(done), "every frame's checks", 7000);
  } catch {
    // the frames that did not finish say so below
  }
  const bad = frames
    .filter((f) => body(f)?.dataset.test !== 'passed')
    .map((f) => `${f.title || f.src}: ${body(f)?.dataset.failure || 'the checks did not finish'}`);
  looprailTest.check(bad.length === 0, bad.join('; '));
});
