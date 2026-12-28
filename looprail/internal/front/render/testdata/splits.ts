// splits.ts drives the Line view of forks.toml, as looprail render draws
// it, and marks the body data-test="passed" when every check holds. The
// looprail takes no inputs, so no inputs stop forks its first steps: they
// are lanes all the same, joined by build, and the last steps are lanes
// that nothing joins. Each split stacks its lanes as cards of one width,
// one under the other, each on one straight spur off the rail, which has
// no track above the first split's first spur or below the last split's
// last; a lane of two steps holds both in its card; and a lane stop's
// details open inside its card. It runs on a static page, after the
// testkit alone: it uses nothing of testdata/live-prelude.ts.
{
  const { $, $$, maybe, until } = looprailTest;
  const check: typeof looprailTest.check = looprailTest.check;
  window.requestAnimationFrame = (cb: FrameRequestCallback): number => window.setTimeout(() => cb(performance.now()), 16);
  const words = (e: Element): string => e.textContent ?? '';
  const items = (): string[] =>
    $$('.rl-list > .rl-item, .rl-list > .rl-split').map((e) =>
      e.matches('.rl-split')
        ? `[${$$('.rl-lane', e)
            .map((l) => $$('.rl-name', l).map(words).join(','))
            .join('|')}]`
        : words($('.rl-name', e)),
    );
  const box = (e: Element): DOMRect => e.getBoundingClientRect();
  // mid is the height of a stop's shape in the line's drawing.
  const mid = (it: HTMLElement): number => {
    const r = box($(':scope > .rl-row > .mini', it));
    const b = box($('.rl-body'));
    return r.top - b.top + r.height / 2;
  };
  const stop = (name: string): HTMLElement => {
    const it = $$('.rl-item').find((e) => words($('.rl-name', e)) === name);
    if (!it) throw new Error(`no stop ${name}`);
    return it;
  };
  const d = (p: Element): string => p.getAttribute('d') ?? '';
  // ys is the heights a path of the track holds: both ends of the rail, and
  // the one height of a spur.
  const ys = (path: string): number[] =>
    (path.match(/-?[\d.]+/g) ?? []).map(Number).filter((_, i) => (/V/.test(path) ? i !== 0 : i === 1));

  looprailTest.runCheck(async () => {
    // The page draws its Line on its own DOMContentLoaded, after this one:
    // until waits for it.
    await until(() => document.body.dataset.rail === 'on' && $$('.rl-svg path.e').length > 0, 'the line and its track');
    check(items().join(' ') === '[fetch,unpack|setup] build [docs|notes,post]', `the line reads ${items().join(' ')}`);
    check(maybe('.rl-split.is-first') && maybe('.rl-split.is-last'), 'the splits are not marked first and last');
    const also = maybe('.rl-also');
    check(!also, `a stop says it also waits for ${also?.textContent}`);
    const caps = $$('.rl-split').map((sp) => $$('.rl-cap', sp).map(words).join('/'));
    check(caps.join('|') === '2 at once/all 2 join|2 at once', `the splits are captioned ${caps.join('|')}`);

    // The lanes: cards of one left edge and width, stacked, 46 px right of
    // the list's edge, where a stop's text starts.
    const list = box($('.rl-list'));
    for (const sp of $$('.rl-split')) {
      const ls = $$(':scope > .rl-lane', sp);
      ls.forEach((l, i) => {
        const r = box(l);
        check(
          Math.abs(r.left - list.left - 46) < 1 && Math.abs(r.right - list.right) < 1,
          `a lane runs from ${r.left - list.left} to ${r.right - list.left} of the list`,
        );
        if (i) check(r.top >= box(ls[i - 1]).bottom - 0.5, 'a lane starts above the bottom of the lane before it');
      });
    }
    const two = $$('.rl-lane').find((l) => $$(':scope > .rl-item', l).length === 2 && words($('.rl-name', l)) === 'fetch');
    check(
      two && $$(':scope > .rl-item .rl-name', two).map(words).join() === 'fetch,unpack',
      'fetch and unpack are not one lane, in order',
    );

    // One straight spur per lane, level with its first shape, and no curve.
    const paths = $$('.rl-svg path.e');
    const spurs = paths.filter((p) => /^M[\d.]+ [\d.]+H[\d.]+$/.test(d(p)));
    check(!paths.some((p) => /[CQ]/.test(d(p))), 'a path has a curve');
    check(spurs.length === 4, `the splits have ${spurs.length} spurs, not 4`);
    const firsts = $$('.rl-lane').map((l) => mid($(':scope > .rl-item', l)));
    spurs.forEach((p, i) =>
      check(Math.abs(ys(d(p))[0] - firsts[i]) < 0.5, `spur ${i} is not level with its lane's first shape`),
    );
    // The rail runs from the first spur to the last: no track above the
    // split that starts the line, none below the one that ends it.
    const rail = paths.filter((p) => /^M[\d.]+ [\d.]+V[\d.]+$/.test(d(p)));
    check(rail.length === 1, `the line has ${rail.length} rails`);
    const [a, z] = ys(d(rail[0]));
    check(
      Math.abs(a - mid(stop('fetch'))) < 0.5 && Math.abs(z - mid(stop('notes'))) < 0.5,
      `the rail runs from ${a} to ${z}, not from fetch to notes`,
    );
    for (const p of paths) {
      for (const y of ys(d(p))) check(y >= a - 0.5 && y <= z + 0.5, `a path runs outside the first and last spurs: ${d(p)}`);
    }

    // A lane stop's details open under its line, inside its card.
    $('.rl-row', stop('unpack')).click();
    const opened = await until(() => maybe('.rl-det'), 'the details of unpack');
    const det = box(opened);
    const card = box(two);
    check(
      opened.closest('.rl-lane') === two && det.left >= card.left && det.right <= card.right && det.bottom <= card.bottom,
      'the details of unpack are not inside its card',
    );
  });
}
