// Pure data models and helpers for the MCP App (ui://looprail/runs and
// ui://looprail/run). Holds no DOM so model.test.ts runs it directly in Node.
namespace looprail.mcpapp {
  export interface JsonRpcError {
    code?: number;
    message: string;
    data?: unknown;
  }

  export interface JsonRpcMessage {
    jsonrpc: "2.0";
    id?: number;
    method?: string;
    params?: unknown;
    result?: unknown;
    error?: JsonRpcError;
  }

  export interface ToolContentBlock {
    type?: string;
    text?: string;
  }

  export interface ToolCallResult {
    content?: ToolContentBlock[];
    isError?: boolean;
  }

  export interface FieldError {
    field?: string;
    message: string;
  }

  export interface InputField {
    name: string;
    type?: string;
    default?: unknown;
    values?: string[];
    description?: string;
  }

  export interface LooprailEntry {
    name?: string;
    file: string;
    scope?: string;
    description?: string;
    inputs?: InputField[];
    errors?: FieldError[];
  }

  export interface ListLoopsPayload {
    loops?: LooprailEntry[];
  }

  export interface TokensInfo {
    in: number;
    out: number;
  }

  export interface ChangesInfo {
    added: number;
    removed: number;
    files_read: number;
  }

  export interface StepItem {
    status: string;
  }

  export interface StepInfo {
    name: string;
    kind?: string;
    status: string;
    outcome?: string;
    items?: StepItem[];
    started?: string;
    finished?: string;
    model?: string;
    tokens?: TokensInfo;
    changes?: ChangesInfo;
    error?: string;
    output?: string;
  }

  export interface WaitInfo {
    step: string;
    description: string;
    since?: string;
  }

  export type AuthServer = looprail.authorize.Server;
  export type AuthMethod = looprail.authorize.Method;
  export type AuthHarness = looprail.authorize.Harness;
  export type AuthorizeInfo = looprail.authorize.Form;
  export type HarnessAction = looprail.authorize.Action;

  export interface QuestionAttachment {
    path: string;
    size: number;
    type?: string;
    label?: string;
  }

  export interface QuestionProposal {
    value?: unknown;
    text?: string;
    evidence?: string;
  }

  export interface QuestionOption {
    id: string;
    label?: string;
    description?: string;
    group?: string;
    selected?: boolean;
  }

  export interface PendingRequest {
    id: string;
    kind: string;
    step?: string;
    item?: number;
    ask?: string;
    schema?: unknown;
    errors?: FieldError[];
    authorize?: AuthorizeInfo;
    source?: string;
    question_kind?: string;
    choices?: string[];
    attachments?: QuestionAttachment[];
    proposal?: QuestionProposal;
    default?: unknown;
    options?: QuestionOption[];
  }

  export interface RunInfo {
    run_id: string;
    looprail?: string;
    loop?: string;
    file?: string;
    state: string;
    started?: string;
    note?: string;
    pid?: number;
    resumable?: boolean;
    dir?: string;
    changes?: ChangesInfo;
    pending?: PendingRequest[];
    waiting?: WaitInfo[];
    steps?: StepInfo[];
    errors?: string[];
    last_output?: string[];
  }

  export interface StatusPayload {
    runs?: RunInfo[];
  }

  export interface EventRecord {
    seq?: number | null;
    id?: string;
    [key: string]: unknown;
  }

  export interface EventsPayload {
    events?: EventRecord[];
  }

  export interface Draft {
    values: Record<string, unknown>;
    raw: Record<string, unknown>;
    picked?: Record<string, boolean>;
  }

  export const liveStates: ReadonlySet<string> = new Set([
    "awaiting_inputs",
    "running",
    "needs_input",
    "waiting",
  ]);

  export function isRecord(v: unknown): v is Record<string, unknown> {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  // dataOf is the JSON block of a tool result: the last text that parses as
  // an object.
  export function dataOf(result: unknown): Record<string, unknown> | null {
    const content = isRecord(result) && Array.isArray(result.content) ? result.content : [];
    for (let i = content.length - 1; i >= 0; i--) {
      const block = content[i];
      if (!isRecord(block) || typeof block.text !== "string") continue;
      try {
        const v: unknown = JSON.parse(block.text);
        if (isRecord(v)) return v;
      } catch {
        // Ignore non-JSON text blocks.
      }
    }
    return null;
  }

  // runOf is the one run of a status answer's data, or the data as it is.
  export function runOf(v: unknown): Record<string, unknown> | null {
    if (!isRecord(v)) return null;
    if (Array.isArray(v.runs) && v.runs.length === 1 && isRecord(v.runs[0])) return v.runs[0];
    return v;
  }

  // fieldValue is what a text or number field sends for what it shows, or
  // undefined to leave it out.
  export function fieldValue(f: Pick<InputField, "type">, v: string): string | number | undefined {
    if (f.type !== "int" && f.type !== "float") return v;
    if (v.trim() === "") return undefined;
    const n = f.type === "int" ? Number.parseInt(v, 10) : Number.parseFloat(v);
    return Number.isNaN(n) ? undefined : n;
  }

  // createDraftStore holds what was typed into each form, by form key, so the
  // refresh that re-renders the page every 2 seconds does not lose it. raw
  // is what each field shows, values what is sent: a field left empty, or a
  // number that does not parse, is left out of values.
  export function createDraftStore(): Map<string, Draft> {
    return new Map<string, Draft>();
  }

  export function draftOf(store: Map<string, Draft>, key: string): Draft {
    let d = store.get(key);
    if (!d) {
      d = { values: {}, raw: {} };
      store.set(key, d);
    }
    return d;
  }

  export function setDraftField(d: Draft, name: string, raw: unknown, value: unknown): void {
    d.raw[name] = raw;
    if (value === undefined) delete d.values[name];
    else d.values[name] = value;
  }

  export function hasDraftRaw(d: Draft, name: string): boolean {
    return Object.prototype.hasOwnProperty.call(d.raw, name);
  }

  export function pickedOf(d: Draft, options: readonly QuestionOption[] | undefined): Record<string, boolean> {
    if (!d.picked) {
      d.picked = Object.fromEntries((options || []).filter((o) => o.selected).map((o) => [o.id, true]));
    }
    return d.picked;
  }

  // harnessActionLabel is the button label for a sign-in action.
  export function harnessActionLabel(action: HarnessAction, h?: AuthHarness | null): string {
    switch (action) {
      case "method":
        return "Choose method";
      case "paste":
        return "Send the address";
      case "input":
        return "Send";
      case "skip":
        return "Skip it";
      case "retry":
        return h && h.state === "failed" ? "Try again" : "Start again";
      case "cancel":
        return "Cancel";
    }
  }

  export function parseInputFields(schema: unknown): InputField[] {
    try {
      const parsed: unknown = typeof schema === "string" ? JSON.parse(schema) : schema || [];
      return Array.isArray(parsed) ? (parsed as InputField[]) : [];
    } catch {
      return [];
    }
  }

  export function elapsed(s: Pick<StepInfo, "started" | "finished">, nowMs = Date.now()): string {
    if (!s.started) return "";
    const end = s.finished ? new Date(s.finished).getTime() : nowMs;
    return Math.round((end - new Date(s.started).getTime()) / 1000) + "s";
  }

  export function changesText(c: ChangesInfo): string {
    return "+" + c.added + " -" + c.removed + ", " + c.files_read + (c.files_read === 1 ? " file read" : " files read");
  }

  // eventID names an event's tree by what stays with the event as the list
  // shifts, its seq, its id or else its JSON, never its place in the list.
  export function eventID(e: EventRecord | null | undefined): string {
    if (e && e.seq != null) return "seq:" + e.seq;
    if (e && e.id) return "id:" + e.id;
    return "v:" + looprail.json.compact(e);
  }

  export function errorMessage(err: unknown): string {
    if (err instanceof Error && err.message) return err.message;
    if (isRecord(err) && typeof err.message === "string" && err.message) return err.message;
    return String(err);
  }
}
