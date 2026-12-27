// authorize holds the pure sign-in selection and action helpers shared by
// the web pages (live-answer.ts) and the MCP App (mcpapp/app.ts), mirroring
// Acting, ActingHarness and HarnessActions in protocol/events/authorize.go.
namespace looprail.authorize {
  export interface Server {
    name: string;
    url: string;
    issuer?: string;
    scopes?: string[];
    state: string;
    link?: string;
    error?: string;
  }

  export interface Method {
    id: string;
    name: string;
    description?: string;
    type?: string;
    args?: string[];
  }

  export interface Harness {
    name: string;
    command?: string[];
    agents?: string[];
    state: string;
    methods?: Method[];
    method?: string;
    link?: string;
    redirect?: string;
    terminal?: string[];
    hint?: string;
    skippable?: boolean;
    error?: string;
  }

  export interface Form {
    servers?: Server[];
    harnesses?: Harness[];
  }

  export type Action = "method" | "paste" | "input" | "skip" | "retry" | "cancel";

  export interface ServerPick<S extends Server = Server> {
    server: S | null;
    index: number;
    total: number;
  }

  export interface HarnessPick<H extends Harness = Harness> {
    harness: H | null;
    index: number;
    total: number;
  }

  // signIn picks the server of form a person acts on, as Acting does in
  // protocol/events: the one open, failed or waiting, else the first not
  // signed in.
  export function signIn<S extends Server>(form: { servers?: S[] } | undefined | null): ServerPick<S> {
    const servers = (form && form.servers) || [];
    let index = servers.findIndex((s) => s.state === "open" || s.state === "failed" || s.state === "waiting");
    if (index < 0) index = servers.findIndex((s) => s.state !== "signed-in");
    return { server: index < 0 ? null : servers[index], index, total: servers.length };
  }

  // signInHarness picks the harness of form a person acts on, as
  // ActingHarness does in protocol/events: the one whose sign-in runs,
  // whose method is to be picked, or that failed or waits, else the first
  // not signed in or skipped.
  export function signInHarness<H extends Harness>(form: { harnesses?: H[] } | undefined | null): HarnessPick<H> {
    const hs = (form && form.harnesses) || [];
    let index = hs.findIndex((h) => h.state === "open" || h.state === "choose" || h.state === "failed" || h.state === "waiting");
    if (index < 0) index = hs.findIndex((h) => h.state !== "signed-in" && h.state !== "skipped");
    return { harness: index < 0 ? null : hs[index], index, total: hs.length };
  }

  // actingHarness is the harness of form a person acts on, or null when every
  // harness is signed in or skipped.
  export function actingHarness<H extends Harness>(form: { harnesses?: H[] } | undefined | null): H | null {
    return signInHarness(form).harness;
  }

  // harnessActions are the actions a person may take on h, the acting
  // harness of a form, as HarnessActions says in protocol/events.
  export function harnessActions(h: Harness): Action[] {
    const out: Action[] = [];
    const methods = h.methods || [];
    if (h.state === "choose" || (methods.length > 1 && h.state === "failed")) out.push("method");
    if (h.state === "open" && h.redirect) out.push("paste");
    const m = methods.find((x) => x.id === h.method);
    if (h.state === "open" && h.method && m && m.type === "terminal") out.push("input");
    if (h.skippable) out.push("skip");
    out.push("retry", "cancel");
    return out;
  }
}
