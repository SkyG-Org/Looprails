// Pure data models and helpers for the Simple page: patch deduplication,
// Follow live buffering, URL and pin helpers, clock formatting, stall hush
// state and operator-view transitions. Holds no DOM so model.test.ts runs it
// directly in Node.
namespace looprail.simple {
  export type PartName =
    | 'head'
    | 'ident'
    | 'state'
    | 'slots'
    | 'runclock'
    | 'inputs'
    | 'now'
    | 'op'
    | 'views'
    | 'time'
    | 'gen'
    | 'genlive'
    | 'genrest'
    | 'stack'
    | 'detail'
    | 'details'
    | 'end';

  // Update is one change of the page, as simple.Update sends it.
  export interface Update {
    parts: Partial<Record<PartName, string>>;
    title: string;
    icon: string;
    end: Std.End | '';
    needs: number;
    asking?: string;
  }

  // ReplyResult is what the reply route answers a post with.
  export interface ReplyResult {
    ok?: boolean;
    error?: string;
  }

  export type TitlePost = { reply: 'title'; title: string };

  export type FocusTarget = { panel: true } | { loop: string };

  export interface ConnectionStatus {
    words: string;
    connected: boolean;
  }

  export interface BigClockPart {
    text: string;
    unit: boolean;
  }

  export interface FollowState {
    following: boolean;
    pending: Update | null;
  }

  export interface OperatorTransition {
    effectiveOn: boolean;
    markRanHere: boolean;
    changed: boolean;
    hash: string;
  }

  export type SwapAction = 'skip-same' | 'skip-initial' | 'swap';

  // HUSH_KEY is where this browser keeps the stall rows a person chose to
  // keep waiting on, each until when, and HUSH_FOR_MS how long.
  export const HUSH_KEY = 'looprail.gen.hush';
  export const HUSH_FOR_MS = 5 * 60 * 1000;

  // createFollowState starts with Follow live on and no buffered update.
  export function createFollowState(): FollowState {
    return { following: true, pending: null };
  }

  // receiveUpdate returns u to apply immediately while following, or holds u
  // as pending while Follow live is off.
  export function receiveUpdate(state: FollowState, u: Update): Update | null {
    if (!state.following) {
      state.pending = u;
      return null;
    }
    state.pending = null;
    return u;
  }

  // setFollowing toggles Follow live and flushes any held update when turning
  // it back on.
  export function setFollowing(state: FollowState, on: boolean): Update | null {
    state.following = on;
    if (!on || !state.pending) return null;
    const next = state.pending;
    state.pending = null;
    return next;
  }

  // shouldDeferPart reports whether swapping name should wait until the
  // title field closes or a path chip's "copied" flash ends.
  export function shouldDeferPart(name: PartName, titling: boolean, chipFlashing: boolean): boolean {
    return name === 'head' && (titling || chipFlashing);
  }

  // decideSwap decides whether to skip a duplicate part, skip an initial
  // change that matches what the server drew, or swap the DOM.
  export function decideSwap(
    shown: Partial<Record<PartName, string>>,
    drawn: Partial<Record<PartName, string>>,
    name: PartName,
    html: string,
    canonHtml: () => string,
  ): SwapAction {
    if (shown[name] === html) return 'skip-same';
    shown[name] = html;
    const first = drawn[name];
    delete drawn[name];
    if (first !== undefined && first === canonHtml()) return 'skip-initial';
    return 'swap';
  }

  // samePanelForSwap reports whether a part swap keeps the previous scroll
  // and focus place: another pin's Steps panel starts fresh at its top.
  export function samePanelForSwap(name: PartName, drawnFor: string, currentPin: string): boolean {
    return name !== 'detail' || drawnFor === currentPin;
  }

  // needsAnnouncement returns the live-region announcement when the run
  // newly asks a person or replaces its asking words, else null.
  export function needsAnnouncement(
    prevNeeds: number,
    prevAsking: string,
    nextNeeds: number,
    nextAsking: string | undefined,
  ): string | null {
    const text = nextAsking ?? '';
    if (prevNeeds >= 0 && nextNeeds > 0 && (nextNeeds > prevNeeds || (text !== '' && text !== prevAsking))) {
      return 'Needs you' + (text ? ': ' + text : '');
    }
    return null;
  }

  // connectionForUpdate is the run bar's freshness text after an update.
  export function connectionForUpdate(end: string): ConnectionStatus {
    return { words: end ? 'Run ended' : 'Connected', connected: true };
  }

  // connectionForError is the run bar's freshness text when the stream errors.
  export function connectionForError(end: string | undefined): ConnectionStatus {
    return {
      words: end ? 'Run ended · looprail stopped' : 'Disconnected · reconnecting',
      connected: false,
    };
  }

  // pinFromSearch is the pin parameter of a query string, '' for none.
  export function pinFromSearch(search: string): string {
    return new URLSearchParams(search).get('pin') ?? '';
  }

  // viewStreamUrl is the relative SSE URL for the page's query string.
  export function viewStreamUrl(search: string): string {
    return 'view' + search;
  }

  // selfView names the selector entry that represents this page.
  export function selfView(viewAttr: string | undefined): 'gen' | 'simple' {
    return viewAttr === 'gen' ? 'gen' : 'simple';
  }

  // pinTargetUrl combines pathname with the target query while preserving the
  // header's open sections from currentSearch.
  export function pinTargetUrl(pathname: string, currentSearch: string, targetSearch: string): string {
    return pathname + looprail.header.withOpen(targetSearch, looprail.header.opened(currentSearch));
  }

  // pinFocusTarget is where focus moves once a pin or unpin update arrives.
  export function pinFocusTarget(unpin: boolean, previousPin: string): FocusTarget {
    return unpin ? { loop: previousPin } : { panel: true };
  }

  // logKey uniquely identifies a step's output.log by step and optional item.
  export function logKey(step: string, item?: string): string {
    return step + '|' + (item ?? '');
  }

  // logText formats the body shown for a step's output.log.
  export function logText(text: string | null): string {
    return text === null ? 'no log for this step' : text || 'The output.log is empty.';
  }

  // clockSeconds computes a running clock's elapsed seconds, or null if since
  // is not a valid timestamp.
  export function clockSeconds(sinceIso: string, baseSeconds: number, nowMs: number): number | null {
    const since = Date.parse(sinceIso);
    if (Number.isNaN(since)) return null;
    return baseSeconds + (nowMs - since) / 1000;
  }

  // words is a duration of seconds in words, as the Gen view writes it: 45 s,
  // 7 min 05 s, 12 min, 1 h 05 min.
  export function words(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    const pad = (n: number): string => (n < 10 ? '0' : '') + n;
    if (s < 60) return s + ' s';
    if (s < 600) return s % 60 === 0 ? s / 60 + ' min' : Math.floor(s / 60) + ' min ' + pad(s % 60) + ' s';
    if (s < 3600) return Math.floor((s + 30) / 60) + ' min';
    return Math.floor(s / 3600) + ' h ' + pad(Math.floor(s / 60) % 60) + ' min';
  }

  // bigClockParts splits a formatted duration into numeric parts and unit
  // labels so a fact's large clock draws its units small.
  export function bigClockParts(text: string): BigClockPart[] {
    return text
      .split(/(\d+)/)
      .filter((p) => p.trim() !== '')
      .map((p) => ({ text: /^\d+$/.test(p) ? p : p.trim(), unit: !/^\d+$/.test(p) }));
  }

  // parseHushes parses the stored stall-hush map, ignoring invalid JSON.
  export function parseHushes(raw: string | null): Record<string, number> {
    if (!raw) return {};
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
      }
      return out;
    } catch {
      return {};
    }
  }

  // isHushed reports whether key is currently hidden at nowMs.
  export function isHushed(hushes: Record<string, number>, key: string, nowMs: number): boolean {
    return (hushes[key] ?? 0) > nowMs;
  }

  // addHush prunes expired entries and hides key until nowMs + durationMs.
  export function addHush(
    hushes: Record<string, number>,
    key: string,
    nowMs: number,
    durationMs = HUSH_FOR_MS,
  ): Record<string, number> {
    const next: Record<string, number> = {};
    for (const k of Object.keys(hushes)) {
      const until = hushes[k];
      if (until !== undefined && until >= nowMs) next[k] = until;
    }
    next[key] = nowMs + durationMs;
    return next;
  }

  // isOperatorHash reports whether the URL hash opens the Ask Operator view.
  export function isOperatorHash(hash: string): boolean {
    return hash === '#operator';
  }

  // operatorTransition computes the state change for showing or hiding the
  // Ask Operator view.
  export function operatorTransition(
    on: boolean,
    hasControl: boolean,
    currentlyShown: boolean,
  ): OperatorTransition {
    const effectiveOn = on && hasControl;
    return {
      effectiveOn,
      markRanHere: !effectiveOn,
      changed: effectiveOn !== currentlyShown,
      hash: effectiveOn ? '#operator' : '',
    };
  }

  // operatorCloseTarget picks whether Close Operator navigates to Expert or
  // returns to the run in this Simple page.
  export function operatorCloseTarget(
    ranHere: boolean,
    lastUsed: string | null,
    hasExpertLink: boolean,
  ): 'expert' | 'simple' {
    const to = looprail.opctl.closeTo(ranHere ? 'simple' : null, lastUsed, 'simple');
    return to === 'expert' && hasExpertLink ? 'expert' : 'simple';
  }
}
