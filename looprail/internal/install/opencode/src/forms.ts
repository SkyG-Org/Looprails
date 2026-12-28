// How a pending request is asked as a native OpenCode session form, and how
// the form's answer, or the answers to the TUI's prompts in the same fields,
// become the answerRequest payload. It imports only ./state.ts, so the tests
// run it under node.

import type { PendingRequest, RequestField } from "./state.ts";

// FormField is a field of a session form, as OpenCode's Form.Field says.
export type FormField = {
	key: string;
	type: "string" | "number" | "integer" | "boolean" | "multiselect";
	title?: string;
	description?: string;
	required?: boolean;
	default?: string | number | boolean | string[];
	options?: { value: string; label: string; description?: string }[];
};

type Data = Record<string, unknown>;

const scalar = (v: unknown): FormField["default"] =>
	typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : v === undefined ? undefined : JSON.stringify(v);

const typeOf = (schema: Record<string, unknown> | undefined): FormField["type"] => {
	const t = String(schema?.type ?? "string");
	return t === "integer" || t === "number" || t === "boolean" ? t : "string";
};

const fieldOf = (f: RequestField): FormField => ({
	key: f.name,
	type: typeOf(f.schema),
	title: f.name,
	description: f.description,
	required: f.default === undefined,
	default: scalar(f.default),
});

const optionsOf = (r: PendingRequest) => (r.options ?? []).map((o) => ({ value: o.id, label: o.label ?? o.id, description: o.description }));

// formFields is the session form a request asks with. Every kind gets one:
// a sign-in's offers its actions and a field to paste the address the
// browser ended on, beside the links its title gives.
export function formFields(r: PendingRequest): FormField[] {
	switch (r.kind) {
		case "question":
			switch (r.questionKind) {
				case "confirm":
					return [{ key: "values", type: "boolean", title: r.ask, required: true, default: typeof r.default === "boolean" ? r.default : undefined }];
				case "choice":
					return [{ key: "values", type: "string", title: r.ask, required: true, options: optionsOf(r), default: typeof r.default === "string" ? r.default : undefined }];
				case "multi_choice":
					return [{ key: "values", type: "multiselect", title: r.ask, options: optionsOf(r), default: scalar(r.default) }];
				case "form": {
					const schema = (r.schema ?? {}) as { properties?: Record<string, Record<string, unknown>>; required?: string[] };
					const defaults = (r.default ?? {}) as Data;
					return Object.entries(schema.properties ?? {}).map(([key, p]) => ({
						key,
						type: typeOf(p),
						title: String(p.title ?? key),
						description: typeof p.description === "string" ? p.description : key === Object.keys(schema.properties ?? {})[0] ? r.ask : undefined,
						required: schema.required?.includes(key) ?? false,
						default: scalar(defaults[key] ?? p.default),
					}));
				}
				case "text":
					return [{ key: "values", type: "string", title: r.ask, required: true, default: typeof r.default === "string" ? r.default : undefined }];
			}
			if (r.choices?.length) {
				return [
					{ key: "action", type: "string", title: r.ask, required: true, options: r.choices.map((c) => ({ value: c, label: c })) },
					{ key: "text", type: "string", title: "Note", required: false },
				];
			}
			return [{ key: "text", type: "string", title: r.ask, required: true }];
		case "inputs":
		case "confirm":
			return (r.fields ?? []).map(fieldOf);
		case "checkpoint":
		case "proceed":
			return [{ key: "continue", type: "boolean", title: r.ask, required: true, default: true }];
		case "migrate":
			return [{ key: "update", type: "boolean", title: r.ask, required: true, default: true }];
		case "authorize":
			return [
				{ key: "action", type: "string", title: r.ask, required: true, options: (r.actions ?? ["retry", "cancel", "paste"]).map((a) => ({ value: a, label: a })), default: "retry" },
				{ key: "url", type: "string", title: "With paste, the address the browser ended on", required: false },
			];
	}
}

// payloadOf is the answerRequest payload of a request for the answer the
// fields of formFields got, by their keys.
export function payloadOf(r: PendingRequest, answer: Data): Data {
	switch (r.kind) {
		case "question":
			if (r.questionKind === "form") return { values: answer };
			if (r.questionKind) return { values: r.questionKind === "confirm" ? answer.values === true : answer.values };
			if (r.choices?.length) return answer.text ? { action: answer.action, text: answer.text } : { action: answer.action };
			return { text: String(answer.text ?? "") };
		case "inputs":
			return { inputs: answer };
		case "confirm":
			return { confirm: { start: true, inputs: answer } };
		case "checkpoint":
		case "proceed":
			return { continue: answer.continue !== false };
		case "migrate":
			return { update: answer.update !== false };
		case "authorize":
			return answer.url ? { action: answer.action ?? "paste", url: answer.url } : { action: answer.action ?? "retry" };
	}
}

// formId is the id of the session form of a request: one per request, so
// the server and every front end name the same form.
export function formId(runId: string, requestId: string): string {
	return `frm_looprail_${`${runId}_${requestId}`.replace(/[^A-Za-z0-9_]/g, "_")}`;
}

// formTitle is the form's title, which says which run asks and where to
// sign in.
export function formTitle(runId: string, r: PendingRequest): string {
	return `Looprail ${runId}: ${r.kind}${r.step ? ` (${r.step})` : ""}${r.kind === "authorize" && r.links?.length ? ` · open ${r.links.join(" , ")}` : ""}`;
}

// typedValues reads each field a panel typed as JSON when it parses, as a
// number or a list, and as the text it is otherwise; empty fields are left
// out, so their defaults hold.
export function typedValues(values: Record<string, string>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(values)) {
		if (v === "") continue;
		try {
			out[k] = JSON.parse(v);
		} catch {
			out[k] = v;
		}
	}
	return out;
}
