// The run of state.toml live-state-run.ts sets on window.testStateRun, for
// the checks of the run's state to feed the live page with.

// TestStateChange is one change of the run's state: t in seconds from the
// run's start, key the run it changed and step the step's name inside it.
interface TestStateChange {
  t: number;
  key: string;
  step: string;
  loop: number;
  item: number | null;
  op: string;
  name: string;
  value: unknown;
}

interface TestStateRun {
  // changes are every change, oldest first.
  changes: TestStateChange[];
  // records are the state records of every change, oldest first, as the
  // records search answers them.
  records: LooprailRecord[];
  // view is the state view of the run key, from the changes up to t, all
  // of them without t, as the server sends it.
  view(key: string, t?: number): LooprailStateView;
  // states are the state view of every run, the run itself first.
  states: LooprailStateView[];
  // steps are the run's step views, as the snapshot carries them.
  steps: LooprailStepView[];
  // at is the time t seconds after the run started.
  at(t: number): string;
}

// TestStatusFed is what internal/cli's status --web tests hand the page
// status --web served, which live-prelude.ts puts on window.statusFed:
// the recorded run's snapshot, its records oldest first, the views part
// its server drew and the state each step run saw at its start.
interface TestStatusFed {
  snapshot: LiveSnapshot;
  records: SearchRecord[];
  views: string;
  states?: Record<string, unknown>;
}

// Json is a value of the run's state as the checks read it, which
// live-state.ts holds as unknown: JSON of any shape.
// biome-ignore lint/suspicious/noExplicitAny: a state value is JSON of any shape
type Json = any;
