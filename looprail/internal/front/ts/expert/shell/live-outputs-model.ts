// live-outputs-model.js decides what live-outputs.js shows of what the run
// produced, with no page: it is looprail.outputsModel, and
// live-outputs.js loads right after it. A State is what the Outputs
// button and modal show now, with no element in it, and step takes what
// the page sees of the run at a paint to the next State and the Effects
// live-outputs.js carries out: draw the button and the modal again, close
// the modal quietly, and queue it to open by itself. live-outputs-model.test.ts
// holds them.
//
// - The outputs show once the run is over, by name, sorted; none while it
//   goes.
// - A paint that sees the same outputs, exit and end draws nothing again.
// - Outputs that went away close the modal, quietly, and leave the queue.
// - The modal queues to open by itself once per page, and only once the
//   page saw the run go and end with outputs, not on a page opened on a
//   run already over.
namespace looprail.outputsModel {
  // State is what shows: key the outputs, exit and end it was drawn for,
  // names the outputs' names, sorted, outputs their values, and queued
  // whether the modal was queued to open by itself.
  export interface State {
    key: string;
    names: string[];
    outputs: Record<string, unknown>;
    queued: boolean;
  }

  // Seen is what a paint sees: the run's exit and outputs, whether it is
  // over, how it ended, and whether the page saw it go (live.watched).
  export interface Seen {
    run: { exit?: number | null; outputs?: Record<string, unknown> | null };
    over: boolean;
    end: string;
    watched: boolean;
  }

  export interface Effects {
    draw: boolean;
    close: boolean;
    queue: boolean;
  }

  export interface Step {
    state: State;
    effects: Effects;
  }

  export function start(): State {
    return { key: '', names: [], outputs: {}, queued: false };
  }

  export function step(s: State, seen: Seen): Step {
    const run = seen.run;
    const o = seen.over && run.outputs && typeof run.outputs === 'object' ? run.outputs : {};
    const names = Object.keys(o).sort();
    const key = JSON.stringify([run.exit, seen.end, names.map((n) => [n, o[n]])]);
    let next = s;
    const effects: Effects = { draw: false, close: false, queue: false };
    if (key !== s.key) {
      next = { ...s, key, names, outputs: o };
      effects.draw = true;
      effects.close = !names.length;
    }
    if (next.names.length && seen.watched && !next.queued) {
      next = { ...next, queued: true };
      effects.queue = true;
    }
    return { state: next, effects };
  }

  // sub is the line under the modal's title: how many outputs, and for a
  // run that did not pass, that the steps that passed before it set them.
  export function sub(n: number, end: string): string {
    const how = end === 'failed' ? 'failed' : end === 'cancelled' || end === 'interrupted' ? 'was ' + end : '';
    return (n === 1 ? '1 output' : n + ' outputs') + (how ? ', set by the steps that passed before the run ' + how : ' of the run');
  }

  // A step view and its earlier attempts each hold an output, outputs and
  // items; an item holds the first two.
  type Gave = LooprailStepView | LooprailAttemptView | LooprailItemView;

  // agentTexts are the prose texts the agent steps of steps gave, each
  // once and the longest first: the output and the outputs of a step, of
  // each of its earlier attempts and of each of their items. prose says
  // whether a text is prose, as looprail.markdown.prose does.
  export function agentTexts(steps: LooprailStepView[], prose: (s: unknown) => boolean): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    function add(s: unknown): void {
      if (typeof s !== 'string' || !prose(s)) return;
      const t = s.trim();
      if (!seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    }
    function gave(src: Gave | undefined): void {
      if (!src) return;
      add(src.output);
      const o = src.outputs || {};
      Object.keys(o).forEach((k) => {
        add(o[k]);
      });
    }
    steps.forEach((v) => {
      if (!/^agent/.test(v.kind || '')) return;
      const runs: (LooprailStepView | LooprailAttemptView)[] = [v, ...(v.attempts || [])];
      runs.forEach((a) => {
        gave(a);
        (a.items || []).forEach((it) => {
          gave(it);
        });
      });
    });
    return out.sort((a, b) => b.length - a.length);
  }

  // agentSaid says whether value is prose that agent steps of the run gave:
  // at least half of it is their texts, so an output a template makes of
  // one or more of them, with a few words around, renders too. An output
  // carries no step, so a log or a shell step's words, which Markdown
  // would mangle, show as they are, also when they quote an agent's line.
  // texts are agentTexts, made once for every output of a draw.
  export function agentSaid(value: unknown, texts: string[], prose: (s: unknown) => boolean): boolean {
    if (typeof value !== 'string' || !prose(value)) return false;
    let rest = value.trim();
    const whole = rest.length;
    let said = 0;
    texts.forEach((t) => {
      const at = rest.indexOf(t);
      if (at < 0) return;
      said += t.length;
      rest = rest.slice(0, at) + rest.slice(at + t.length);
    });
    return said * 2 >= whole;
  }
}
