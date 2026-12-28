// The Plugin RPC contract "looprail" between the server part, src/index.ts,
// which holds the runs, and the TUI and Desktop parts, which only call it
// and hear its events. OpenCode validates every input, output, error and
// event against the JSON Schemas of src/schemas.ts.

import { Rpc } from "@opencode/plugin/rpc";
import { ERRORS, EVENTS, METHODS } from "./schemas.ts";

const errors = { errors: ERRORS };

export const LooprailRpc = Rpc.define({
	id: "looprail",
	methods: Object.fromEntries(Object.entries(METHODS).map(([name, m]) => [name, { ...m, ...errors }])) as {
		[K in keyof typeof METHODS]: (typeof METHODS)[K] & typeof errors;
	},
	events: Object.fromEntries(Object.entries(EVENTS).map(([name, schema]) => [name, { schema }])) as {
		[K in keyof typeof EVENTS]: { schema: (typeof EVENTS)[K] };
	},
});

export type { PtyFrame } from "./embedded.ts";
export { KEEP_MS } from "./schemas.ts";
export type { PendingRequest, RunDetail, RunSummary, StepSummary } from "./state.ts";
export type { Cursor, PtyRow, Span } from "./terminal.ts";
