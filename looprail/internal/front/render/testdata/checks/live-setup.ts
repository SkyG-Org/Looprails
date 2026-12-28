// live-setup.ts feeds the live page of setup.toml the run's limits and
// checks the Setup view, drawn from the run's design, names its agents and
// limits; its Limits table counts each key's slots in use and waiting as
// they change, and shows a key --limit set that the files do not, or set
// to another value, as from --limit; and the home's kind limits show.
// Each named agent is one card: its steps as a badge, the folder of its
// files once and a chip for each, a +N more chip past five, and its llm
// rows on one line, as an operator defined in 15 files checks. The modal
// of a step shows its agent's files, every one, and its llm line.
// TestLiveSetup runs it in jsdom; that the folder and the hidden chips
// keep the card to its width and height is the sheets' rules, which
// TestTheSetupCardKeepsItsFolderAndChipsInIt holds.
(() => {
  const looprails = '/home/someone/project/.agents/looprails/';
  (liveDesign().agents ??= []).push({
    name: 'operator',
    lifetime: 'run',
    llm: [
      { provider: 'claude', model: 'claude-haiku-5-5' },
      { provider: 'grok', model: 'grok-4.5' },
    ],
    files: Array.from({ length: 15 }, (_, i) => looprails + 'f' + i + '.toml'),
  });
  const text = (e: Element | null | undefined) => e?.textContent ?? '';

  document.addEventListener('DOMContentLoaded', async () => {
    const row = (key: string) => $('.setup tr[data-limit="' + key + '"]');
    const cells = (key: string) => ['lmax', 'lsrc', 'luse', 'lwait'].map((c) => text($('td.' + c, row(key)))).join(' | ');

    await until(() => window.feed, 'the event source');
    location.hash = '#overview~setup';
    await until(() => document.body.dataset.mode === 'setup', 'the Setup view');
    check(cells('shell') === "4 | from the looprail's files | 0 | 0", 'shell before the run reads ' + cells('shell'));
    const agent = $('.setup .sitem[data-agent="coder"]');
    check(agent && text($('.inname', agent)) === 'coder', 'the Setup does not name the agent coder');
    check(!$('.setup ol.llm') && !/Used by no step|Defined in/.test(text($('.setup'))), 'the Setup still draws an llm box or a sentence of files');
    const llm = text($('.sllm', agent));
    check(llm === "claude / opus→amp / the harness's default→pi / openrouter/llama-3.3-70b-versatile", "the coder's models read " + llm);
    check(text($('.schip.own', agent)) === 'setup', "the coder's own file is not a chip named setup");
    const steps = $('.inhead button.sbadge', agent);
    const used = $('.used', agent);
    check(steps && used && steps.textContent === '1 step' && used.hidden, "the coder's badge reads " + text(steps));
    steps.click();
    check(!used.hidden && steps.getAttribute('aria-expanded') === 'true' && $('a[href]', used), "the coder's badge does not show its steps");

    const op = $('.setup .sitem[data-agent="operator"]');
    const dir = $('.sdir', op);
    check(op && dir, 'the operator has no card or no folder');
    check(text($('.inhead .sbadge', op)) === 'unused' && !$('button.sbadge', op), 'the operator is not marked unused');
    check(
      $$('.sdir', op).length === 1 && dir.title === '/home/someone/project/.agents/looprails/' && dir.textContent === dir.title,
      "the operator's folder reads " + dir.title,
    );
    const shown = () => $$('.schips > li:not([hidden]) code.schip', op).map((c) => c.textContent);
    check(shown().join(' ') === 'f0 f1 f2 f3 f4' && text($('.schip.more', op)) === '+10 more', 'the operator shows the files ' + shown());
    check(
      $$('.schips > li[hidden]', op).length === 10 && $$('.schips > li[hidden]', op).every((li) => !!$('code.schip', li)),
      'the files past five are not hidden, the card holds them all in its height',
    );
    check($$('.schip', op)[0].title === '/home/someone/project/.agents/looprails/f0.toml', 'a chip has no full path to hover');
    $('.schip.more', op)?.click();
    check(shown().length === 15 && !$('.schip.more', op), 'the operator shows ' + shown().length + ' files after +10 more');
    location.hash = '#overview';
    await until(() => document.body.dataset.mode !== 'setup' && $('.rl-item[data-path="code"] .rl-iob'), 'the In and out button of code');
    click($('.rl-item[data-path="code"] .rl-iob'));
    const sec = $$('.lio-sec').filter((s) => text($('h3', s)) === 'Agent')[0];
    check(
      sec && $('.sllm', sec) && $('.schip.own', sec) && !$('.schips li[hidden]', sec) && !$('button', sec),
      "the modal of code does not show the coder's files and models: " + text(sec),
    );
    click($('.lio-x'));
    location.hash = '#overview~setup';
    await until(() => document.body.dataset.mode === 'setup', 'the Setup view again');
    check($('[data-el="setup"]') === $('.setup'), 'the Setup is not found by its data-el');

    await send({
      type: 'snapshot',
      run: { state: 'running', loop: 'setup' },
      steps: [],
      requests: [],
      limits: { shell: { max: 2, in_use: 2, waiting: 1 } },
      kinds: { agent: 30, shell: 80 },
    });
    await until(() => $('.setup .skinds'), 'the kind limits of the home');
    check(text($('.setup .skinds tbody')) === 'agent30shell80', 'the kind limits read ' + text($('.setup .skinds tbody')));
    await until(() => cells('shell') === '2 | from --limit | 2 | 1', 'shell from --limit, in use and waiting: ' + cells('shell'));
    check(row('shell')?.classList.contains('busy') && row('shell')?.classList.contains('waits'), 'shell is not marked busy and waiting');

    await send({
      type: 'limits',
      limits: { shell: { max: 2, in_use: 1 }, 'agent.extra': { max: 5, in_use: 0 }, 'agent.grok': { in_use: 1 } },
    });
    await until(() => cells('shell') === '2 | from --limit | 1 | 0', 'shell after a slot freed: ' + cells('shell'));
    check(row('agent.extra') && cells('agent.extra') === '5 | from --limit | 0 | 0', 'agent.extra reads ' + cells('agent.extra'));
    check(cells('agent.grok') === 'no cap | nothing sets it: no cap | 1 | 0', 'agent.grok reads ' + cells('agent.grok'));
    check(cells('agent.claude-agent-acp') === "2 | from the looprail's files | 0 | 0", 'agent.claude-agent-acp reads ' + cells('agent.claude-agent-acp'));
    const keys = $$('.setup table.limits tbody tr').map((r) => r.dataset.limit);
    check(keys.join(' ') === keys.slice().sort().join(' '), 'the keys are out of order: ' + keys);
    check(!row('shell')?.classList.contains('waits'), 'shell still waits');
    pass();
  });
})();
