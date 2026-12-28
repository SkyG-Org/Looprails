// live-opctl.ts feeds the Expert page run --web serves a run with an
// operator, and the header's op part as the Simple page's view stream
// sends it, and checks what of the Ask Operator control needs a real
// browser: it shows, with its badge, with the Simple page's look, and fits
// the screen. Where it sits, what it reads, its badge's count and where
// it leads are expert/op/opctl.component.ts's, in jsdom.
{
  const { $, until } = looprailTest;
  const visible = (e: Element | null): boolean => !!e && e.getClientRects().length > 0;

  looprailTest.runCheck(async () => {
    await until(() => document.body.dataset.mode === 'line', 'the Line view');
    await send({
      type: 'snapshot',
      run: { state: 'running', loop: 'ship', dir: '/tmp/runs/ship-1', operator: { state: 'running', ask: true } },
      steps: [{ name: 'code', path: 'code', kind: 'agent', status: 'running' }],
      requests: [],
      limits: {},
    });
    const op =
      '<button type="button" class="opctl op-watching" data-op-open data-updates="1 2" data-run="r1" title="Coding the parser.">\n' +
      '<svg class="opring" viewBox="0 0 48 48" width="44" height="44" aria-hidden="true"><g transform="rotate(-90 24 24)"><circle class="rtrack" cx="24" cy="24" r="20" pathLength="100"/></g><circle class="reye" cx="24" cy="24" r="9"/><circle class="rpupil" cx="24" cy="24" r="3.6"/></svg>\n' +
      '<span class="optext"><span class="opcta">Ask Operator</span><span class="sr">, the operator: </span><span class="opword">watching</span><span class="opline">Coding the parser.</span></span>\n' +
      '<span class="opnew" data-op-new hidden></span>\n</button>';
    await sendParts({ op });
    const ctl = $('header.top [data-op-open]');
    looprailTest.check(visible(ctl) && visible($('[data-op-new]', ctl)), 'the control or its badge does not show');
    const look = getComputedStyle(ctl);
    looprailTest.check(
      look.cursor === 'pointer' && look.fontFamily === getComputedStyle(document.body).fontFamily && look.borderTopLeftRadius === '3px' && parseFloat(look.minHeight) === (innerWidth > 700 ? 40 : 44),
      `the control does not look as on the Simple page: ${[look.cursor, look.fontFamily, look.borderTopLeftRadius, look.minHeight].join(' | ')}`,
    );
    const box = ctl.getBoundingClientRect();
    looprailTest.check(box.right <= innerWidth + 1 && box.left >= -1, `the control runs off the screen: ${box.left} to ${box.right} of ${innerWidth}`);
  });
}
