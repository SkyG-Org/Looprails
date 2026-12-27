// gen-host.ts waits for every Gen view iframe on the host page to finish and
// aggregates any failures onto the host document body.
window.addEventListener('load', () => {
  window.setTimeout(() => {
    const bad: string[] = [];
    document.querySelectorAll<HTMLIFrameElement>('iframe').forEach((f) => {
      const b = f.contentDocument?.body;
      if (!b || b.dataset.test !== 'passed') {
        bad.push(`${f.title}: ${b?.dataset.failure || 'the checks did not finish'}`);
      }
    });
    if (bad.length > 0) document.body.dataset.failure = bad.join('; ');
    else document.body.dataset.test = 'passed';
  }, 100);
});
