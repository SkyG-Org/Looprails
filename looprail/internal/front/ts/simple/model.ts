// model.ts holds what the Simple page's script decides with no page under
// it: the shapes of a change the server sends, the pin and the view stream
// of an address, what the page announces of the requests, a step's
// output.log as Show log shows it, a running clock's time and its words,
// and the stall rows a person keeps waiting on. page.ts draws them; the
// tests beside it, model.test.ts, run them under node --test.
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

  // pinOf is the pin of the query search, '' for none.
  export function pinOf(search: string): string {
    return new URLSearchParams(search).get('pin') ?? '';
  }

  // viewURL is the view stream of the page at the query search, relative
  // to the page, so a page served under a run's path follows its own.
  export function viewURL(search: string): string {
    return 'view' + search;
  }

  // Asked is what the page last heard the run asks: how many requests,
  // and the words of the one it names.
  export interface Asked {
    needs: number;
    asking: string;
  }

  // announcement is what the page announces as the run asks u after
  // before: a request more, or one in place of another that asks other
  // words, and '' when nothing is new. Before the first change, needs is
  // below zero, and the page announces nothing.
  export function announcement(before: Asked, u: Pick<Update, 'needs' | 'asking'>): string {
    const words = u.asking ?? '';
    if (before.needs < 0 || u.needs <= 0) return '';
    if (u.needs <= before.needs && (words === '' || words === before.asking)) return '';
    return 'Needs you' + (words ? ': ' + words : '');
  }

  // logKey names the output.log of a step's item.
  export function logKey(step: string | undefined, item: string | undefined): string {
    return (step ?? '') + '|' + (item ?? '');
  }

  // logOf is the output.log a read of the content route gave, as its text:
  // a reply with no output is an empty log, and a refused one, of a log
  // the run names no more, is none.
  export function logOf(ok: boolean, body: { output?: unknown }): string | null {
    if (!ok) return null;
    return typeof body.output === 'string' ? body.output : '';
  }

  // logWords is what Show log shows of a log.
  export function logWords(text: string | null): string {
    if (text === null) return 'no log for this step';
    return text || 'The output.log is empty.';
  }

  // clockSeconds is the time a running clock shows at now: its base, at
  // the time since it counts from, plus the time since; null when since is
  // no time.
  export function clockSeconds(since: string, base: string, now: number): number | null {
    const from = Date.parse(since);
    if (Number.isNaN(from)) return null;
    return Number(base || '0') + (now - from) / 1000;
  }

  // words is a duration of seconds in words, as the Gen view writes it: 45 s,
  // 7 min 05 s, 12 min, 1 h 05 min.
  export function words(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    const pad = (n: number) => (n < 10 ? '0' : '') + n;
    if (s < 60) return s + ' s';
    if (s < 600) return s % 60 === 0 ? s / 60 + ' min' : Math.floor(s / 60) + ' min ' + pad(s % 60) + ' s';
    if (s < 3600) return Math.floor((s + 30) / 60) + ' min';
    return Math.floor(s / 3600) + ' h ' + pad(Math.floor(s / 60) % 60) + ' min';
  }

  // Piece is a piece of a large value: a number, or its unit, which the
  // page draws small.
  export interface Piece {
    text: string;
    unit: boolean;
  }

  // pieces splits a large value's text into its numbers and its units.
  export function pieces(text: string): Piece[] {
    return text
      .split(/(\d+)/)
      .filter((p) => p.trim() !== '')
      .map((p) => (/^\d+$/.test(p) ? { text: p, unit: false } : { text: p.trim(), unit: true }));
  }

  // HUSH_KEY is where a browser keeps the stall rows a person chose to
  // keep waiting on, each until when, and HUSH_FOR how long.
  export const HUSH_KEY = 'looprail.gen.hush';
  export const HUSH_FOR = 5 * 60 * 1000;

  export type Hushes = Record<string, number>;

  // hushesOf reads the stall rows kept, as the browser stored them: none
  // when it stored nothing, or nothing it reads.
  export function hushesOf(stored: string | null): Hushes {
    try {
      const h: unknown = JSON.parse(stored ?? '{}');
      return h && typeof h === 'object' && !Array.isArray(h) ? (h as Hushes) : {};
    } catch {
      return {};
    }
  }

  // isHushed says the stall row key is kept waiting on at now.
  export function isHushed(h: Hushes, key: string, now: number): boolean {
    return (h[key] ?? 0) > now;
  }

  // hushed keeps waiting on the stall row key from now, for HUSH_FOR,
  // dropping each row whose wait is over.
  export function hushed(h: Hushes, key: string, now: number): Hushes {
    const kept: Hushes = {};
    for (const k of Object.keys(h)) if ((h[k] ?? 0) >= now) kept[k] = h[k];
    kept[key] = now + HUSH_FOR;
    return kept;
  }

  // PartChange is a change of one part, as the page finds it: whether the
  // page has a place for the part, what it shows now, whether a chip of
  // the header flashes or a person writes the title, and, until the
  // part's first change, the part as the server drew it in the page and
  // the change read the same way (canon), else undefined.
  export interface PartChange {
    name: PartName;
    html: string;
    placed: boolean;
    shown: string | undefined;
    flashing: boolean;
    titling: boolean;
    first: string | undefined;
    canon: string | undefined;
  }

  // Replace is what the page does with a change of a part: reload the
  // page, which has no place for it; ignore it, as it shows it already or
  // it is empty; hold it, a header, until a chip's flash ends or the title
  // is written; keep the part the server drew the same as it is; or draw
  // the part anew.
  export type Replace = 'reload' | 'ignore' | 'hold' | 'keep' | 'draw';

  // replacement is what the page does with the change c.
  export function replacement(c: PartChange): Replace {
    if (!c.placed) return c.html ? 'reload' : 'ignore';
    if (c.name === 'head' && c.titling) return 'hold';
    if (c.shown === c.html) return 'ignore';
    if (c.name === 'head' && c.flashing) return 'hold';
    if (c.first !== undefined && c.first === c.canon) return 'keep';
    return 'draw';
  }

  // released says a header held back is drawn now: once no chip of it
  // flashes and no person writes the title.
  export function released(flashing: boolean, titling: boolean): boolean {
    return !flashing && !titling;
  }

  // Tip is the estimate's tip: open once a click or a tap opened it, and
  // hush once Escape hid it while the pointer or the focus stays on the
  // estimate. Both outlive a redraw of the time part.
  export interface Tip {
    open: boolean;
    hush: boolean;
  }

  // TipAction is what befalls the tip: a click or a tap on the estimate;
  // one elsewhere, inTip when on the tip itself; Escape, shown when the
  // pointer or the keyboard's focus shows the tip; the pointer or the
  // focus leaving the estimate, redrawing when it is the time part drawn
  // anew that took it; and the time part drawn with tips estimates.
  export type TipAction =
    | { type: 'press' }
    | { type: 'outside'; inTip: boolean }
    | { type: 'escape'; shown: boolean }
    | { type: 'leave'; redrawing: boolean }
    | { type: 'drawn'; tips: number };

  // tipStep is the tip after a.
  export function tipStep(s: Tip, a: TipAction): Tip {
    switch (a.type) {
      case 'press':
        return { open: !s.open, hush: false };
      case 'outside':
        return s.open && !a.inTip ? { open: false, hush: false } : s;
      case 'escape':
        return s.open || a.shown ? { open: false, hush: true } : s;
      case 'leave':
        return s.hush && !a.redrawing ? { open: s.open, hush: false } : s;
      case 'drawn':
        return a.tips === 0 ? { open: false, hush: false } : s;
    }
  }

  // Stream is what the page does with the view stream's changes: whether
  // it follows the run live, as Follow live says, and the latest change
  // it holds back while it does not.
  export interface Stream {
    following: boolean;
    pending: Update | null;
  }

  // StreamAction is a change the stream sent, or Follow live turned on or
  // off.
  export type StreamAction = { type: 'update'; u: Update } | { type: 'follow'; on: boolean };

  // streamStep is the stream after a, and the change the page draws now,
  // null for none: a change while the page does not follow is held in
  // place of the one held before, and drawn once Follow live is on again.
  export function streamStep(s: Stream, a: StreamAction): { next: Stream; draw: Update | null } {
    if (a.type === 'update') {
      if (!s.following) return { next: { following: false, pending: a.u }, draw: null };
      return { next: { following: true, pending: null }, draw: a.u };
    }
    if (!a.on) return { next: { following: false, pending: s.pending }, draw: null };
    return { next: { following: true, pending: null }, draw: s.pending };
  }

  // FocusTo is where the focus goes once the stream a press on a stop
  // follows draws its first change: the Steps panel's heading, or the stop
  // of a loop path.
  export type FocusTo = { panel: true } | { loop: string } | null;

  // pinFocus is where the focus goes after a press on a link that pins a
  // stop, or that unpins it, Close, from the pin before: back to the stop
  // pinned before once the panel closes.
  export function pinFocus(unpin: boolean, before: string): FocusTo {
    return unpin ? { loop: before } : { panel: true };
  }

  // keepsPlace says the part name drawn anew keeps where a person was in
  // it: every part but a Steps panel drawn for another pin than drawnFor,
  // which starts at its top.
  export function keepsPlace(name: PartName, drawnFor: string, pin: string): boolean {
    return name !== 'detail' || drawnFor === pin;
  }

  // titleNote is what the title's field says once the reply route
  // answered a title, r: null when it took it and the field closes, else
  // why not.
  export function titleNote(r: ReplyResult): string | null {
    if (r.ok) return null;
    return r.error ?? 'The run did not take the title.';
  }
}
