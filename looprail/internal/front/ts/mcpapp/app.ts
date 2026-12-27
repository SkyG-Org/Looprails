// MCP App UI: JSON-RPC postMessage transport, typed DOM rendering (zero
// innerHTML), focus/caret preservation, ResizeObserver sizing and polling.
namespace looprail.mcpapp {
  type Child = Node | string | number | boolean | null | undefined | readonly Child[];

  type EventAttrs = {
    [K in keyof HTMLElementEventMap as `on${K}`]?: (event: HTMLElementEventMap[K]) => void;
  };

  type Attrs = EventAttrs & {
    class?: string;
    id?: string;
    type?: string;
    value?: string;
    placeholder?: string;
    checked?: boolean;
    selected?: boolean;
    href?: string;
    target?: string;
    rel?: string;
    title?: string;
    autocomplete?: string;
    "data-key"?: string;
  };

  interface PendingRPC {
    resolve: (value: unknown) => void;
    reject: (reason: Error) => void;
  }

  type ProvideArgs = Record<string, unknown>;
  type ProvideFn = (args: ProvideArgs) => void;

  let nextID = 1;
  const waiting = new Map<number, PendingRPC>();
  let view = "runs";
  let eventsTool = "get_looprail_events";
  let runID = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  let busy = false;
  let runLive = false;
  let composing = false;
  let ready = false;
  const drafts = createDraftStore();

  function draft(key: string): Draft {
    return draftOf(drafts, key);
  }

  function send(msg: Omit<JsonRpcMessage, "jsonrpc">): void {
    window.parent.postMessage({ jsonrpc: "2.0", ...msg }, "*");
  }

  function request(method: string, params: unknown): Promise<unknown> {
    const id = nextID++;
    send({ id, method, params });
    return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }));
  }

  function appendChildNodes(target: DocumentFragment, kids: readonly Child[]): void {
    for (const k of kids) {
      if (k === undefined || k === null || k === false) continue;
      if (Array.isArray(k)) {
        appendChildNodes(target, k);
      } else if (k instanceof Node) {
        target.appendChild(k);
      } else {
        target.appendChild(document.createTextNode(String(k)));
      }
    }
  }

  function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs: Attrs | null,
    ...kids: Child[]
  ): HTMLElementTagNameMap[K] {
    const n = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k.startsWith("on") && typeof v === "function") {
          n.addEventListener(k.slice(2), v as EventListener);
        } else if (v !== undefined && v !== null && v !== false && typeof v !== "function") {
          n.setAttribute(k, v === true ? "" : String(v));
        }
      }
    }
    if (kids.length > 0) {
      const frag = document.createDocumentFragment();
      appendChildNodes(frag, kids);
      n.appendChild(frag);
    }
    return n;
  }

  // said is an element whose text is s, set as textContent: what an agent
  // wrote is shown, never parsed as markup.
  function said<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    cls: string,
    s: string,
  ): HTMLElementTagNameMap[K] {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    n.textContent = s;
    return n;
  }

  async function call(name: string, args?: Record<string, unknown>): Promise<ToolCallResult> {
    const res = (await request("tools/call", { name, arguments: args || {} })) as ToolCallResult | null | undefined;
    if (res && res.isError) {
      const first = res.content && res.content[0];
      throw new Error((first && first.text) || name + " failed");
    }
    return res || {};
  }

  function pickRun(v: unknown): void {
    const r = runOf(v);
    if (r && typeof r.run_id === "string" && r.run_id) {
      runID = r.run_id;
      view = "run";
    } else if (r && Array.isArray(r.loops)) {
      view = "runs";
    }
    void refresh();
  }

  // sized tells the host the page's height, once the ui/initialize
  // handshake is done: show may draw a failure before it, and a
  // ResizeObserver reports a size as soon as it observes, so the observer
  // starts after it. A JSON value's fold that opens or closes, or shows
  // more, changes the height between two draws, which the observer reports.
  function sized(): void {
    send({ method: "ui/notifications/size-changed", params: { height: document.documentElement.scrollHeight } });
  }

  // show replaces the page, and gives the focus and the caret back to the
  // field that had them, found again by its data-key. A field that is gone,
  // as when its request was answered elsewhere, keeps nothing.
  function show(...kids: Child[]): void {
    const app = document.getElementById("app");
    if (!app) return;
    const had = document.activeElement;
    const key = had instanceof HTMLElement ? had.dataset.key : undefined;
    const isTextControl = had instanceof HTMLInputElement || had instanceof HTMLTextAreaElement;
    const start = isTextControl && typeof had.selectionStart === "number" ? had.selectionStart : null;
    const end = start === null || !isTextControl ? null : had.selectionEnd;
    const frag = document.createDocumentFragment();
    appendChildNodes(frag, kids);
    app.replaceChildren(frag);
    const again = key
      ? Array.from(app.querySelectorAll<HTMLElement>("[data-key]")).find((n) => n.dataset.key === key) || null
      : null;
    if (again) {
      again.focus({ preventScroll: true });
      if (start !== null && (again instanceof HTMLInputElement || again instanceof HTMLTextAreaElement)) {
        try {
          again.setSelectionRange(start, end);
        } catch {
          // Some input types do not support selection ranges.
        }
      }
    }
    if (ready) sized();
  }

  function failure(err: unknown): HTMLParagraphElement {
    return el("p", { class: "error" }, errorMessage(err));
  }

  async function act(fn: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await fn();
    } catch (err) {
      alert(errorMessage(err));
    } finally {
      busy = false;
      void refresh();
    }
  }

  // inputFields are the fields of the form key, each with the data-key show
  // finds it again by.
  function inputFields(fields: readonly InputField[] | undefined, d: Draft, key: string): HTMLDivElement[] {
    return (fields || []).map((f) => {
      let input: HTMLElement;
      const dk = key + " " + f.name;
      if (f.type === "bool") {
        input = el("input", {
          type: "checkbox",
          "data-key": dk,
          checked: hasDraftRaw(d, f.name) ? Boolean(d.raw[f.name]) : f.default === true,
          onchange: (e) => {
            if (e.target instanceof HTMLInputElement) setDraftField(d, f.name, e.target.checked, e.target.checked);
          },
        });
      } else if (f.type === "enum") {
        const chosen = hasDraftRaw(d, f.name) ? d.raw[f.name] : f.default;
        input = el(
          "select",
          {
            "data-key": dk,
            onchange: (e) => {
              if (e.target instanceof HTMLSelectElement) setDraftField(d, f.name, e.target.value, e.target.value);
            },
          },
          el("option", { value: "", selected: chosen === "" }, "—"),
          (f.values || []).map((v) => el("option", { value: v, selected: chosen === v }, v)),
        );
      } else {
        const rawVal = d.raw[f.name];
        input = el("input", {
          type: f.type === "int" || f.type === "float" ? "number" : "text",
          "data-key": dk,
          value: typeof rawVal === "string" ? rawVal : undefined,
          placeholder: f.default !== undefined ? String(f.default) : "",
          oninput: (e) => {
            if (e.target instanceof HTMLInputElement) setDraftField(d, f.name, e.target.value, fieldValue(f, e.target.value));
          },
        });
      }
      return el(
        "div",
        { class: "row" },
        el("label", {}, f.name + (f.default === undefined ? " *" : "")),
        input,
        f.description ? el("span", { class: "muted" }, f.description) : null,
      );
    });
  }

  async function renderRuns(): Promise<Child[]> {
    const [listing, status] = await Promise.all([call("list_looprails", {}), call("get_looprail_status", {})]);
    const listData = dataOf(listing) as ListLoopsPayload | null;
    const statusData = dataOf(status) as StatusPayload | null;
    const looprails = (listData && listData.loops) || [];
    const runs = (statusData && statusData.runs) || [];
    return [
      el("h1", {}, "Looprails"),
      looprails.length
        ? looprails.map((w) => {
            if (w.errors) {
              return el(
                "div",
                { class: "card" },
                el("b", {}, w.file),
                el(
                  "p",
                  { class: "error" },
                  "not valid: " + w.errors.map((e) => (e.field ? e.field + ": " : "") + e.message).join("; "),
                ),
              );
            }
            const key = "start " + w.file;
            const d = draft(key);
            return el(
              "div",
              { class: "card" },
              el("div", { class: "row" }, el("b", {}, w.name || w.file), el("span", { class: "muted" }, (w.scope || "") + " · " + w.file)),
              w.description ? el("p", {}, w.description) : null,
              inputFields(w.inputs, d, key),
              el(
                "button",
                {
                  class: "primary",
                  onclick: () => {
                    void act(async () => {
                      const res = await call("start_looprail", { file: w.file, inputs: d.values });
                      drafts.delete(key);
                      pickRun(dataOf(res));
                    });
                  },
                },
                "Start",
              ),
            );
          })
        : el("p", { class: "muted" }, "No looprails found."),
      el("h2", {}, "Runs"),
      runs.length
        ? el(
            "table",
            {},
            el("tr", {}, el("th", {}, "Run"), el("th", {}, "Looprail"), el("th", {}, "State"), el("th", {}, "Started")),
            runs
              .slice()
              .reverse()
              .map((r) =>
                el(
                  "tr",
                  {},
                  el(
                    "td",
                    {},
                    el(
                      "a",
                      {
                        onclick: () => {
                          runID = r.run_id;
                          view = "run";
                          void refresh();
                        },
                      },
                      r.run_id,
                    ),
                  ),
                  el("td", {}, r.looprail || r.loop || ""),
                  el("td", { class: "state " + r.state }, r.state),
                  el("td", {}, r.started ? new Date(r.started).toLocaleString() : ""),
                ),
              ),
          )
        : el("p", { class: "muted" }, "No runs yet."),
    ];
  }

  // groupedOptions are the options, each drawn by draw, those with no group
  // first, then each group under its heading, in the order it first appears.
  function groupedOptions<T extends { group?: string }>(
    options: readonly T[] | undefined,
    draw: (o: T) => HTMLElement,
  ): Child[] {
    const groups: string[] = [];
    const byGroup = new Map<string, T[]>();
    for (const o of options || []) {
      const g = o.group || "";
      let list = byGroup.get(g);
      if (!list) {
        list = [];
        byGroup.set(g, list);
        if (g) groups.push(g);
      }
      list.push(o);
    }
    const out: Child[] = (byGroup.get("") || []).map(draw);
    for (const g of groups) {
      out.push(said("div", "muted", g));
      out.push(...(byGroup.get(g) || []).map(draw));
    }
    return out;
  }

  // authorizeCard is the card of a sign-in: each server, or each harness,
  // with where it stands, and the answers the one acted on takes. A paste
  // and an input go in the authorize argument, which the run hands to its
  // sign-in and never keeps; the input is a password field, emptied once it
  // is sent.
  function authorizeCard(
    p: PendingRequest,
    a: AuthorizeInfo,
    d: Draft,
    key: string,
    provide: ProvideFn,
    head: HTMLDivElement,
  ): HTMLDivElement {
    const ask = p.ask ? said("p", "", p.ask) : null;
    const sendAuth = (authorize: Record<string, unknown>): void => provide({ authorize });
    const link = (href: string): HTMLAnchorElement => el("a", { href, target: "_blank", rel: "noopener noreferrer" }, href);
    if (!(a.harnesses || []).length) {
      const url = el("input", {
        placeholder: "The address the browser ended on",
        "data-key": key + " url",
        oninput: (e) => {
          if (e.target instanceof HTMLInputElement) d.raw.url = e.target.value;
        },
      });
      url.value = typeof d.raw.url === "string" ? d.raw.url : "";
      return el(
        "div",
        { class: "card" },
        head,
        ask,
        (a.servers || []).map((s) =>
          el(
            "div",
            { class: "row" },
            said("b", "", s.name),
            said("span", "muted", s.url),
            said("span", "state", s.state),
            s.link ? link(s.link) : null,
            s.error ? said("span", "error", s.error) : null,
          ),
        ),
        url,
        el("button", { class: "primary", onclick: () => sendAuth({ action: "paste", url: url.value }) }, harnessActionLabel("paste")),
        el("button", { onclick: () => sendAuth({ action: "retry" }) }, "Try again"),
        el("button", { onclick: () => sendAuth({ action: "cancel" }) }, harnessActionLabel("cancel")),
      );
    }
    const h = looprail.authorize.actingHarness(a);
    const actions: HarnessAction[] = h ? looprail.authorize.harnessActions(h) : ["retry", "cancel"];
    const rows = (a.harnesses || []).map((x) =>
      el(
        "div",
        { class: "row" },
        said("b", "", x.name),
        said("span", "muted", (x.command || []).join(" ")),
        said("span", "state", x.state),
        (x.agents || []).length ? said("span", "muted", "agents " + (x.agents || []).join(", ")) : null,
      ),
    );
    const parts: Child[] = [];
    if (h) {
      if (h.link) parts.push(el("p", {}, "Open ", link(h.link)));
      if (h.terminal && h.terminal.length) parts.push(said("pre", "", h.terminal.join("\n")));
      if (h.hint) parts.push(said("p", "muted", "Outside looprail: " + h.hint));
      if (h.error) parts.push(said("p", "error", h.error));
      if (actions.includes("method")) {
        parts.push(
          (h.methods || []).map((m) =>
            el("button", { title: m.description || "", onclick: () => sendAuth({ action: "method", method: m.id }) }, m.name),
          ),
        );
      }
      if (actions.includes("paste")) {
        const url = el("input", {
          placeholder: "The address the browser ended on, " + (h.redirect || ""),
          "data-key": key + " url",
          oninput: (e) => {
            if (e.target instanceof HTMLInputElement) d.raw.url = e.target.value;
          },
        });
        url.value = typeof d.raw.url === "string" ? d.raw.url : "";
        parts.push(
          url,
          el("button", { class: "primary", onclick: () => sendAuth({ action: "paste", url: url.value }) }, harnessActionLabel("paste")),
        );
      }
      if (actions.includes("input")) {
        const text = el("input", {
          type: "password", autocomplete: "off",
          placeholder: "What the sign-in asks for",
          "data-key": key + " input",
          oninput: (e) => {
            if (e.target instanceof HTMLInputElement) d.raw.input = e.target.value;
          },
        });
        text.value = typeof d.raw.input === "string" ? d.raw.input : "";
        const typed = (): void => {
          const v = text.value;
          text.value = ""; d.raw.input = "";
          sendAuth({ action: "input", text: v });
        };
        text.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !composing) {
            e.preventDefault();
            typed();
          }
        });
        parts.push(text, el("button", { class: "primary", onclick: typed }, harnessActionLabel("input")));
      }
    }
    if (actions.includes("skip")) {
      parts.push(el("button", { onclick: () => sendAuth({ action: "skip" }) }, harnessActionLabel("skip")));
    }
    parts.push(
      el("button", { onclick: () => sendAuth({ action: "retry" }) }, harnessActionLabel("retry", h)),
      el("button", { onclick: () => sendAuth({ action: "cancel" }) }, harnessActionLabel("cancel")),
    );
    return el("div", { class: "card" }, head, ask, rows, parts);
  }

  // typedCard is the card of a typed question: its ask, the files it shows
  // and the operator's proposal, then the answer of its kind, with its options
  // under their groups and the selected ones picked. A step's agent's question
  // also takes decline, which leaves the answer to the agent; a human step's
  // takes its values alone, and stop, which ends the run.
  function typedCard(
    p: PendingRequest,
    d: Draft,
    key: string,
    provide: ProvideFn,
    answer: HTMLTextAreaElement,
  ): HTMLDivElement {
    const kind = p.question_kind || "text";
    const agent = p.source === "agent";
    const asker = agent
      ? "the agent's " + kind + " question" + (p.step ? " · step " + p.step : "")
      : (p.step ? "step " + p.step + " asks a " : "a ") + kind + " question";
    const head = el("div", { class: "row" }, el("b", {}, p.id), said("span", "muted", asker));
    const files = (p.attachments || []).map((a) =>
      said(
        "div",
        "muted",
        "file: " + a.path + " (" + a.size + " bytes" + (a.type ? ", " + a.type : "") + ")" + (a.label ? ": " + a.label : ""),
      ),
    );
    let proposal: HTMLDivElement | null = null;
    if (p.proposal) {
      const pr = p.proposal;
      const give: ProvideArgs | null =
        pr.value !== undefined
          ? pr.text
            ? { values: pr.value, text: pr.text }
            : { values: pr.value }
          : kind === "text" && pr.text
            ? { text: pr.text }
            : null;
      proposal = el(
        "div",
        { class: "card" },
        said("div", "", pr.value !== undefined ? "The operator proposes:" : "The operator proposes. It proposes; you decide."),
        pr.value !== undefined
          ? [looprail.json.view(pr.value, { id: "proposal:" + p.id }), said("div", "", "It proposes; you decide.")]
          : null,
        pr.text ? said("div", "", pr.text) : null,
        pr.evidence ? said("div", "muted", "Evidence: " + pr.evidence) : null,
        give ? el("button", { onclick: () => provide(give) }, "Answer with the proposal") : null,
      );
    }
    let form: Child[];
    if (kind === "confirm") {
      const no = p.default === false;
      form = [
        el("button", { class: no ? "" : "primary", onclick: () => provide({ values: true }) }, "Yes"),
        el("button", { class: no ? "primary" : "", onclick: () => provide({ values: false }) }, "No"),
      ];
    } else if (kind === "choice") {
      // The selected option is the one an empty answer takes.
      form = groupedOptions(p.options, (o) => {
        const b = said("button", o.selected ? "primary" : "", o.label || o.id);
        if (o.description) b.title = o.description;
        b.addEventListener("click", () => provide({ values: o.id }));
        return b;
      });
    } else if (kind === "multi_choice") {
      // The selected options start picked, until the person changes one.
      const picked = pickedOf(d, p.options);
      form = [
        groupedOptions(p.options, (o) =>
          el(
            "div",
            { class: "row" },
            el("input", {
              type: "checkbox",
              "data-key": key + " " + o.id,
              checked: !!picked[o.id],
              onchange: (e) => {
                if (e.target instanceof HTMLInputElement) picked[o.id] = e.target.checked;
              },
            }),
            said("span", "", o.label || o.id),
            o.description ? said("span", "muted", o.description) : null,
          ),
        ),
        el(
          "button",
          {
            class: "primary",
            onclick: () => provide({ values: (p.options || []).filter((o) => picked[o.id]).map((o) => o.id) }),
          },
          "Answer",
        ),
      ];
    } else if (kind === "form") {
      if (d.raw.json === undefined) d.raw.json = p.default !== undefined ? JSON.stringify(p.default, null, 2) : "{}";
      const box = el(
        "textarea",
        {
          "data-key": key + " json",
          oninput: (e) => {
            if (e.target instanceof HTMLTextAreaElement) d.raw.json = e.target.value;
          },
        },
        typeof d.raw.json === "string" ? d.raw.json : "{}",
      );
      form = [
        said("div", "muted", "Fields (JSON Schema):"),
        looprail.json.view(p.schema, { id: "schema:" + p.id }),
        box,
        el(
          "button",
          {
            class: "primary",
            onclick: () => {
              let v: unknown;
              try {
                v = JSON.parse(box.value);
              } catch (err) {
                alert("The answer is not JSON: " + errorMessage(err));
                return;
              }
              provide({ values: v });
            },
          },
          "Answer",
        ),
      ];
    } else {
      form = [
        answer,
        el("button", { class: "primary", onclick: () => provide(agent ? { text: answer.value } : { values: answer.value }) }, "Answer"),
      ];
    }
    const leave = agent
      ? el("button", { onclick: () => provide({ action: "decline" }) }, "Decline: leave it to the agent")
      : el("button", { onclick: () => provide({ text: "stop" }) }, "Stop: end the run at this step");
    return el("div", { class: "card" }, head, p.ask ? said("pre", "", p.ask) : null, files, proposal, form, leave);
  }

  function pendingCard(st: RunInfo, p: PendingRequest): HTMLDivElement {
    const ask = p.ask ? el("p", {}, p.ask) : null;
    const head = el(
      "div",
      { class: "row" },
      el("b", {}, p.id),
      el(
        "span",
        { class: "muted" },
        p.kind + (p.step ? " · step " + p.step : "") + (p.item !== undefined ? " · item " + p.item : ""),
      ),
    );
    const key = "answer " + st.run_id + " " + p.id;
    const d = draft(key);
    const provide: ProvideFn = (args) => {
      void act(async () => {
        await call("provide_looprail_input", { run_id: st.run_id, id: p.id, ...args });
        drafts.delete(key);
      });
    };
    if (p.kind === "checkpoint") {
      return el(
        "div",
        { class: "card" },
        head,
        ask,
        el("button", { class: "primary", onclick: () => provide({ continue: true }) }, "Continue"),
        el("button", { onclick: () => provide({ continue: false }) }, p.id === "proceed" ? "Stop" : "Start over"),
      );
    }
    if (p.kind === "inputs") {
      const fields = parseInputFields(p.schema);
      return el(
        "div",
        { class: "card" },
        head,
        (p.errors || []).map((e) => el("p", { class: "error" }, (e.field ? e.field + ": " : "") + e.message)),
        inputFields(fields, d, key),
        el("button", { class: "primary", onclick: () => provide({ inputs: d.values }) }, "Send inputs"),
      );
    }
    if (p.kind === "authorize" && p.authorize) return authorizeCard(p, p.authorize, d, key, provide, head);
    const answer = el(
      "textarea",
      {
        placeholder: "Your answer",
        "data-key": key + " text",
        oninput: (e) => {
          if (e.target instanceof HTMLTextAreaElement) d.raw.text = e.target.value;
        },
      },
      typeof d.raw.text === "string" ? d.raw.text : undefined,
    );
    if (p.source === "agent" || p.question_kind) return typedCard(p, d, key, provide, answer);
    const choices = (p.choices || []).map((c) =>
      el("button", { onclick: () => provide(answer.value ? { action: c, text: answer.value } : { action: c }) }, c),
    );
    return el(
      "div",
      { class: "card" },
      head,
      ask,
      answer,
      el("button", { class: "primary", onclick: () => provide({ text: answer.value }) }, "Answer"),
      choices,
    );
  }

  function itemSummary(items: readonly StepItem[] | undefined): string {
    if (!items || !items.length) return "";
    const counts: Record<string, number> = {};
    for (const it of items) counts[it.status] = (counts[it.status] || 0) + 1;
    return " " + Object.entries(counts).map(([k, v]) => v + " " + k).join(", ");
  }

  async function renderRun(): Promise<Child[]> {
    const st = runOf(dataOf(await call("get_looprail_status", { run_id: runID }))) as RunInfo | null;
    if (!st) throw new Error("get_looprail_status gave no run");
    runLive = liveStates.has(st.state);
    let events: EventRecord[] = [];
    try {
      const evData = dataOf(await call(eventsTool, { run_id: runID, limit: 20 })) as EventsPayload | null;
      events = (evData && evData.events) || [];
    } catch {
      // Events are optional when unavailable.
    }
    const tokens = (st.steps || []).reduce((n, s) => n + (s.tokens ? s.tokens.in + s.tokens.out : 0), 0);
    return [
      el(
        "div",
        { class: "row" },
        el(
          "a",
          {
            onclick: () => {
              view = "runs";
              void refresh();
            },
          },
          "← all runs",
        ),
        el("h1", {}, st.looprail || st.file || st.run_id),
      ),
      el(
        "div",
        { class: "row" },
        el("span", { class: "state " + st.state }, st.state),
        el("span", { class: "muted" }, st.run_id),
        st.pid ? el("span", { class: "muted" }, "pid " + st.pid) : null,
        tokens ? el("span", { class: "muted" }, tokens + " tokens") : null,
        st.changes ? el("span", { class: "muted" }, changesText(st.changes)) : null,
      ),
      st.note ? el("p", { class: "muted" }, st.note) : null,
      el(
        "div",
        { class: "row" },
        liveStates.has(st.state)
          ? el(
              "button",
              {
                onclick: () => {
                  void act(async () => {
                    await call("cancel_looprail", { run_id: st.run_id });
                  });
                },
              },
              "Cancel",
            )
          : null,
        st.resumable
          ? el(
              "button",
              {
                class: "primary",
                onclick: () => {
                  void act(async () => {
                    await call("resume_looprail", { run_id: st.run_id });
                  });
                },
              },
              "Resume from checkpoint",
            )
          : null,
      ),
      (st.pending || []).length ? [el("h2", {}, "Waiting for"), (st.pending || []).map((p) => pendingCard(st, p))] : null,
      (st.waiting || []).length
        ? [
            el("h2", {}, "Waiting steps"),
            (st.waiting || []).map((w) =>
              el(
                "p",
                {},
                w.step + ": waiting for: " + w.description + " ",
                el("span", { class: "muted" }, w.since ? "since " + new Date(w.since).toLocaleString() : ""),
              ),
            ),
          ]
        : null,
      el("h2", {}, "Steps"),
      el(
        "table",
        {},
        el("tr", {}, ["Step", "Kind", "Status", "Elapsed", "Model", "Tokens", "Changes", "Output"].map((h) => el("th", {}, h))),
        (st.steps || []).map((s) =>
          el(
            "tr",
            {},
            el("td", {}, s.name),
            el("td", {}, s.kind || ""),
            el("td", { class: "state " + s.status }, s.status + (s.outcome ? " (" + s.outcome + ")" : "") + itemSummary(s.items)),
            el("td", {}, elapsed(s)),
            el("td", {}, s.model || ""),
            el("td", {}, s.tokens ? s.tokens.in + " in, " + s.tokens.out + " out" : ""),
            el("td", {}, s.changes ? changesText(s.changes) : ""),
            el("td", {}, s.error ? el("span", { class: "error" }, s.error) : s.output || ""),
          ),
        ),
      ),
      el("h2", {}, "Checkpoint"),
      el(
        "p",
        {},
        st.resumable ? "The run folder keeps a checkpoint: resume continues from it." : "Nothing to resume.",
        " ",
        el("span", { class: "muted" }, st.dir || ""),
      ),
      (st.errors || []).length ? [el("h2", {}, "Errors"), (st.errors || []).map((e) => el("pre", { class: "error" }, e))] : null,
      events.length ? [el("h2", {}, "Last events"), events.map((e) => looprail.json.view(e, { id: "event:" + eventID(e), open: 1 }))] : null,
      (st.last_output || []).length ? [el("h2", {}, "Last output"), el("pre", {}, (st.last_output || []).join("\n"))] : null,
    ];
  }

  async function refresh(): Promise<void> {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    let liveRun = false;
    try {
      if (view === "run" && runID) {
        show(...(await renderRun()));
        liveRun = runLive;
      } else {
        show(...(await renderRuns()));
      }
    } catch (err) {
      show(failure(err));
    }
    // A refresh waits while an answer is on its way, while an input method
    // composes text, and while a select is focused, as a new one would close
    // its list. A field being typed in keeps its focus and caret through it.
    const tick = (): void => {
      const held = document.activeElement instanceof Element && document.activeElement.matches("select");
      if (busy || composing || held) timer = setTimeout(tick, 2000);
      else void refresh();
    };
    if (view === "runs" || liveRun) timer = setTimeout(tick, 2000);
  }

  function boot(): void {
    const root = document.getElementById("app");
    if (!root) return;
    if (root.dataset.view) view = root.dataset.view;
    if (root.dataset.eventsTool) eventsTool = root.dataset.eventsTool;

    document.addEventListener("compositionstart", () => {
      composing = true;
    });
    document.addEventListener("compositionend", () => {
      composing = false;
    });

    window.addEventListener("message", (e: MessageEvent) => {
      const m = e.data as JsonRpcMessage | null | undefined;
      if (!m || m.jsonrpc !== "2.0") return;
      if (m.id !== undefined && waiting.has(m.id) && !m.method) {
        const w = waiting.get(m.id);
        waiting.delete(m.id);
        if (w) {
          if (m.error) w.reject(new Error(m.error.message));
          else w.resolve(m.result);
        }
        return;
      }
      if (m.method === "ui/notifications/tool-input") {
        pickRun(isRecord(m.params) ? m.params.arguments : undefined);
      }
      if (m.method === "ui/notifications/tool-result") {
        pickRun(dataOf(m.params));
      }
    });

    request("ui/initialize", {
      protocolVersion: "2026-01-26",
      appInfo: { name: "looprail", version: "1" },
      appCapabilities: {},
    })
      .then(() => {
        send({ method: "ui/notifications/initialized", params: {} });
        ready = true;
        new ResizeObserver(sized).observe(document.documentElement);
        void refresh();
      })
      .catch((err: unknown) => show(failure(err)));
  }

  if (typeof document !== "undefined" && document.getElementById("app")) {
    boot();
  }
}
