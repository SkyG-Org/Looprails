// A headless terminal: Screen reads what a program prints to its PTY, as
// xterm would, and keeps its screen as rows of styled spans for a front end
// that draws text, not a terminal. It knows what looprail runs status
// prints: the cursor and erase sequences, SGR colors up to 24 bits, scroll
// regions, the alternate screen, and the queries a TUI asks at start, which
// it answers through reply so the program does not wait on them.
// keyBytes is the other way: the bytes a terminal sends for a key.
//
// It imports nothing, so the tests run it under node.

export type Span = { text: string; fg?: string; bg?: string; bold?: boolean; dim?: boolean; underline?: boolean };
export type PtyRow = { spans: Span[] };
export type Cursor = { row: number; col: number; visible: boolean };

type Style = { fg?: string; bg?: string; bold?: boolean; dim?: boolean; underline?: boolean; inverse?: boolean };
// A cell holds one column: ch is "" for the right half of a wide character.
type Cell = { ch: string; style: Style };

const PLAIN: Style = {};

// The colors Screen answers a TUI that asks for the terminal's, and paints
// an inverse span on the default ones with.
export const DEFAULT_FG = "#c0caf5";
export const DEFAULT_BG = "#1a1b26";

const BASE16 = [
	"#000000",
	"#cd0000",
	"#00cd00",
	"#cdcd00",
	"#0000ee",
	"#cd00cd",
	"#00cdcd",
	"#e5e5e5",
	"#7f7f7f",
	"#ff0000",
	"#00ff00",
	"#ffff00",
	"#5c5cff",
	"#ff00ff",
	"#00ffff",
	"#ffffff",
];

const hex = (n: number) => Math.max(0, Math.min(255, n | 0)).toString(16).padStart(2, "0");
const rgb = (r: number, g: number, b: number) => `#${hex(r)}${hex(g)}${hex(b)}`;

// color256 is xterm's color n of its 256.
export function color256(n: number): string | undefined {
	if (!Number.isInteger(n) || n < 0 || n > 255) return undefined;
	if (n < 16) return BASE16[n];
	if (n < 232) {
		const v = [0, 95, 135, 175, 215, 255];
		const i = n - 16;
		return rgb(v[Math.floor(i / 36)] ?? 0, v[Math.floor(i / 6) % 6] ?? 0, v[i % 6] ?? 0);
	}
	const g = 8 + (n - 232) * 10;
	return rgb(g, g, g);
}

// WIDE is the ranges of code points that take two columns, as go-runewidth,
// which looprail's TUI lays out with, has them: East Asian wide and
// fullwidth characters, and emoji presented as emoji.
const WIDE: [number, number][] = [
	[0x1100, 0x115f],
	[0x231a, 0x231b],
	[0x2329, 0x232a],
	[0x23e9, 0x23ec],
	[0x23f0, 0x23f0],
	[0x23f3, 0x23f3],
	[0x25fd, 0x25fe],
	[0x2614, 0x2615],
	[0x2648, 0x2653],
	[0x267f, 0x267f],
	[0x2693, 0x2693],
	[0x26a1, 0x26a1],
	[0x26aa, 0x26ab],
	[0x26bd, 0x26be],
	[0x26c4, 0x26c5],
	[0x26ce, 0x26ce],
	[0x26d4, 0x26d4],
	[0x26ea, 0x26ea],
	[0x26f2, 0x26f3],
	[0x26f5, 0x26f5],
	[0x26fa, 0x26fa],
	[0x26fd, 0x26fd],
	[0x2705, 0x2705],
	[0x270a, 0x270b],
	[0x2728, 0x2728],
	[0x274c, 0x274c],
	[0x274e, 0x274e],
	[0x2753, 0x2755],
	[0x2757, 0x2757],
	[0x2795, 0x2797],
	[0x27b0, 0x27b0],
	[0x27bf, 0x27bf],
	[0x2b1b, 0x2b1c],
	[0x2b50, 0x2b50],
	[0x2b55, 0x2b55],
	[0x2e80, 0x303e],
	[0x3041, 0x33ff],
	[0x3400, 0x4dbf],
	[0x4e00, 0x9fff],
	[0xa000, 0xa4cf],
	[0xac00, 0xd7a3],
	[0xf900, 0xfaff],
	[0xfe10, 0xfe19],
	[0xfe30, 0xfe6f],
	[0xff00, 0xff60],
	[0xffe0, 0xffe6],
	[0x1f004, 0x1f004],
	[0x1f0cf, 0x1f0cf],
	[0x1f18e, 0x1f18e],
	[0x1f191, 0x1f19a],
	[0x1f200, 0x1f251],
	[0x1f300, 0x1f320],
	[0x1f32d, 0x1f335],
	[0x1f337, 0x1f37c],
	[0x1f37e, 0x1f393],
	[0x1f3a0, 0x1f3ca],
	[0x1f3cf, 0x1f3d3],
	[0x1f3e0, 0x1f3f0],
	[0x1f3f4, 0x1f3f4],
	[0x1f3f8, 0x1f43e],
	[0x1f440, 0x1f440],
	[0x1f442, 0x1f4fc],
	[0x1f4ff, 0x1f53d],
	[0x1f54b, 0x1f54e],
	[0x1f550, 0x1f567],
	[0x1f57a, 0x1f57a],
	[0x1f595, 0x1f596],
	[0x1f5a4, 0x1f5a4],
	[0x1f5fb, 0x1f64f],
	[0x1f680, 0x1f6c5],
	[0x1f6cc, 0x1f6cc],
	[0x1f6d0, 0x1f6d2],
	[0x1f6d5, 0x1f6d7],
	[0x1f6dc, 0x1f6df],
	[0x1f6eb, 0x1f6ec],
	[0x1f6f4, 0x1f6fc],
	[0x1f7e0, 0x1f7eb],
	[0x1f7f0, 0x1f7f0],
	[0x1f90c, 0x1f93a],
	[0x1f93c, 0x1f945],
	[0x1f947, 0x1f9ff],
	[0x1fa70, 0x1faff],
	[0x20000, 0x3fffd],
];

function wide(cp: number): boolean {
	if (cp < 0x1100) return false;
	let lo = 0;
	let hi = WIDE.length - 1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		const [from, to] = WIDE[mid] ?? [0, 0];
		if (cp < from) hi = mid - 1;
		else if (cp > to) lo = mid + 1;
		else return true;
	}
	return false;
}

// joins says the code point draws on the character before it.
function joins(cp: number): boolean {
	return (cp >= 0x300 && cp <= 0x36f) || (cp >= 0x200b && cp <= 0x200f) || cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0x20d0 && cp <= 0x20ff);
}

type Saved = { row: number; col: number; style: Style };

export class Screen {
	cols: number;
	rows: number;
	private main: Cell[][];
	private alt: Cell[][];
	private grid: Cell[][];
	private row = 0;
	private col = 0;
	// wrap is xterm's pending wrap: the last column was written, and the
	// next character goes on the next line.
	private wrap = false;
	private style: Style = PLAIN;
	private top = 0;
	private bottom: number;
	private autowrap = true;
	private visible = true;
	private saved: Saved = { row: 0, col: 0, style: PLAIN };
	private savedMain: Saved = { row: 0, col: 0, style: PLAIN };
	// The parser's state between writes, as a chunk may end mid-sequence.
	private state: "ground" | "esc" | "csi" | "osc" | "string" | "charset" = "ground";
	private seq = "";
	private stringEsc = false;
	private readonly reply: (data: string) => void;

	constructor(cols: number, rows: number, reply: (data: string) => void = () => {}) {
		this.cols = Math.max(1, cols | 0);
		this.rows = Math.max(1, rows | 0);
		this.bottom = this.rows - 1;
		this.main = this.blankGrid();
		this.alt = this.blankGrid();
		this.grid = this.main;
		this.reply = reply;
	}

	private blankRow(style: Style = PLAIN): Cell[] {
		return Array.from({ length: this.cols }, () => ({ ch: " ", style }));
	}

	private blankGrid(): Cell[][] {
		return Array.from({ length: this.rows }, () => this.blankRow());
	}

	resize(cols: number, rows: number): void {
		cols = Math.max(1, cols | 0);
		rows = Math.max(1, rows | 0);
		const fit = (grid: Cell[][]) => {
			const out = grid.slice(Math.max(0, grid.length - rows));
			while (out.length < rows) out.push([]);
			return out.map((r) => {
				const row = r.slice(0, cols);
				while (row.length < cols) row.push({ ch: " ", style: PLAIN });
				return row;
			});
		};
		const shift = Math.max(0, this.rows - rows);
		const onMain = this.grid === this.main;
		this.cols = cols;
		this.rows = rows;
		this.main = fit(this.main);
		this.alt = fit(this.alt);
		this.grid = onMain ? this.main : this.alt;
		this.top = 0;
		this.bottom = rows - 1;
		this.row = Math.min(rows - 1, Math.max(0, this.row - shift));
		this.col = Math.min(cols - 1, this.col);
		this.wrap = false;
	}

	write(data: string): void {
		for (const ch of data) this.feed(ch);
	}

	cursor(): Cursor {
		return { row: this.row, col: this.col, visible: this.visible };
	}

	// snapshot is the screen as rows of spans: cells of one style make one
	// span, and the blank cells that end a row in the default style go.
	snapshot(): PtyRow[] {
		return this.grid.map((cells) => {
			let end = cells.length;
			while (end > 0 && cells[end - 1]?.ch === " " && cells[end - 1]?.style === PLAIN) end--;
			const spans: Span[] = [];
			let last: Style | undefined;
			for (const c of cells.slice(0, end)) {
				if (last === c.style || (last && sameStyle(last, c.style))) {
					const s = spans[spans.length - 1];
					if (s) s.text += c.ch;
					continue;
				}
				last = c.style;
				spans.push({ text: c.ch, ...spanStyle(c.style) });
			}
			return { spans };
		});
	}

	// text is the screen as plain lines, for tests and logs.
	text(): string[] {
		return this.snapshot().map((r) => r.spans.map((s) => s.text).join(""));
	}

	private feed(ch: string): void {
		const cp = ch.codePointAt(0) ?? 0;
		switch (this.state) {
			case "esc":
				return this.escape(ch);
			case "csi":
				this.seq += ch;
				if (cp >= 0x40 && cp <= 0x7e) {
					this.state = "ground";
					this.csi(this.seq);
				} else if (this.seq.length > 256) {
					this.state = "ground";
				}
				return;
			case "osc":
			case "string":
				if (cp === 0x07 || (this.stringEsc && ch === "\\")) {
					if (this.state === "osc") this.osc(this.seq);
					this.state = "ground";
					this.stringEsc = false;
					return;
				}
				if (this.stringEsc) this.seq += "\x1b";
				this.stringEsc = cp === 0x1b;
				if (!this.stringEsc && this.seq.length < 4096) this.seq += ch;
				return;
			case "charset":
				this.state = "ground";
				return;
		}
		if (cp < 0x20 || cp === 0x7f) return this.control(cp);
		if (cp >= 0x80 && cp < 0xa0) return;
		this.print(ch, cp);
	}

	private control(cp: number): void {
		switch (cp) {
			case 0x1b:
				this.state = "esc";
				this.seq = "";
				return;
			case 0x08:
				if (this.col > 0) this.col--;
				this.wrap = false;
				return;
			case 0x09:
				this.col = Math.min(this.cols - 1, (Math.floor(this.col / 8) + 1) * 8);
				this.wrap = false;
				return;
			case 0x0a:
			case 0x0b:
			case 0x0c:
				this.lineFeed();
				return;
			case 0x0d:
				this.col = 0;
				this.wrap = false;
				return;
		}
	}

	private print(ch: string, cp: number): void {
		if (joins(cp)) {
			const at = this.wrap ? this.col : this.col - 1;
			const cell = this.grid[this.row]?.[at];
			if (cell && cell.ch !== "") cell.ch += ch;
			return;
		}
		const width = wide(cp) ? 2 : 1;
		if (this.wrap || this.col + width > this.cols) {
			if (this.autowrap && (this.wrap || this.col > 0)) {
				this.col = 0;
				this.lineFeed();
			} else {
				this.col = Math.max(0, this.cols - width);
			}
			this.wrap = false;
		}
		const line = this.grid[this.row];
		if (!line) return;
		this.clearWide(line, this.col);
		line[this.col] = { ch, style: this.style };
		if (width === 2 && this.col + 1 < this.cols) {
			this.clearWide(line, this.col + 1);
			line[this.col + 1] = { ch: "", style: this.style };
		}
		if (this.col + width >= this.cols) {
			this.col = this.cols - 1;
			this.wrap = this.autowrap;
		} else {
			this.col += width;
		}
	}

	// clearWide blanks the other half of a wide character col overwrites.
	private clearWide(line: Cell[], col: number): void {
		const cell = line[col];
		if (!cell) return;
		if (cell.ch === "" && col > 0 && line[col - 1]) line[col - 1] = { ch: " ", style: line[col - 1]?.style ?? PLAIN };
		const next = line[col + 1];
		if (next && next.ch === "" && cell.ch !== "") line[col + 1] = { ch: " ", style: next.style };
	}

	private lineFeed(): void {
		this.wrap = false;
		if (this.row === this.bottom) this.scrollUp(1);
		else if (this.row < this.rows - 1) this.row++;
	}

	private reverseFeed(): void {
		this.wrap = false;
		if (this.row === this.top) this.scrollDown(1);
		else if (this.row > 0) this.row--;
	}

	private scrollUp(n: number, top = this.top): void {
		n = Math.min(n, this.bottom - top + 1);
		if (n <= 0) return;
		this.grid.splice(top, n);
		this.grid.splice(this.bottom - n + 1, 0, ...Array.from({ length: n }, () => this.blankRow(this.erased())));
	}

	private scrollDown(n: number, top = this.top): void {
		n = Math.min(n, this.bottom - top + 1);
		if (n <= 0) return;
		this.grid.splice(this.bottom - n + 1, n);
		this.grid.splice(top, 0, ...Array.from({ length: n }, () => this.blankRow(this.erased())));
	}

	// erased is the style an erase fills with: only the background stays.
	private erased(): Style {
		return this.style.bg ? { bg: this.style.bg } : PLAIN;
	}

	private escape(ch: string): void {
		this.state = "ground";
		switch (ch) {
			case "[":
				this.state = "csi";
				this.seq = "";
				return;
			case "]":
				this.state = "osc";
				this.seq = "";
				this.stringEsc = false;
				return;
			case "P":
			case "X":
			case "^":
			case "_":
				this.state = "string";
				this.seq = "";
				this.stringEsc = false;
				return;
			case "(":
			case ")":
			case "*":
			case "+":
			case "#":
			case "%":
				this.state = "charset";
				return;
			case "7":
				this.saved = { row: this.row, col: this.col, style: this.style };
				return;
			case "8":
				this.restore(this.saved);
				return;
			case "D":
				this.lineFeed();
				return;
			case "E":
				this.col = 0;
				this.lineFeed();
				return;
			case "M":
				this.reverseFeed();
				return;
			case "c":
				this.reset();
				return;
		}
	}

	private restore(s: Saved): void {
		this.row = Math.min(this.rows - 1, s.row);
		this.col = Math.min(this.cols - 1, s.col);
		this.style = s.style;
		this.wrap = false;
	}

	private reset(): void {
		this.main = this.blankGrid();
		this.alt = this.blankGrid();
		this.grid = this.main;
		this.row = 0;
		this.col = 0;
		this.wrap = false;
		this.style = PLAIN;
		this.top = 0;
		this.bottom = this.rows - 1;
		this.autowrap = true;
		this.visible = true;
	}

	private csi(seq: string): void {
		const final = seq.slice(-1);
		let body = seq.slice(0, -1);
		const marker = /^[<=>?]/.test(body) ? (body[0] ?? "") : "";
		if (marker) body = body.slice(1);
		const inter = body.match(/[ -/]+$/)?.[0] ?? "";
		if (inter) body = body.slice(0, -inter.length);
		const params = body === "" ? [] : body.split(";");
		const num = (i: number, def = 1) => {
			const v = Number.parseInt((params[i] ?? "").split(":")[0] ?? "", 10);
			return Number.isNaN(v) || v === 0 ? def : v;
		};
		if (inter) return;
		if (marker === "?") return this.privateMode(final, params);
		if (marker === ">") {
			if (final === "c") this.reply("\x1b[>0;0;0c");
			return;
		}
		if (marker) return;
		const clampRow = (r: number) => Math.max(0, Math.min(this.rows - 1, r));
		const clampCol = (c: number) => Math.max(0, Math.min(this.cols - 1, c));
		const line = () => this.grid[this.row] ?? [];
		if (final !== "m") this.wrap = false;
		switch (final) {
			case "A":
				this.row = Math.max(this.row >= this.top ? this.top : 0, this.row - num(0));
				return;
			case "B":
			case "e":
				this.row = Math.min(this.row <= this.bottom ? this.bottom : this.rows - 1, this.row + num(0));
				return;
			case "C":
			case "a":
				this.col = clampCol(this.col + num(0));
				return;
			case "D":
				this.col = clampCol(this.col - num(0));
				return;
			case "E":
				this.row = clampRow(this.row + num(0));
				this.col = 0;
				return;
			case "F":
				this.row = clampRow(this.row - num(0));
				this.col = 0;
				return;
			case "G":
			case "`":
				this.col = clampCol(num(0) - 1);
				return;
			case "H":
			case "f":
				this.row = clampRow(num(0) - 1);
				this.col = clampCol(num(1) - 1);
				return;
			case "d":
				this.row = clampRow(num(0) - 1);
				return;
			case "I":
				for (let i = 0; i < num(0); i++) this.col = Math.min(this.cols - 1, (Math.floor(this.col / 8) + 1) * 8);
				return;
			case "Z":
				for (let i = 0; i < num(0); i++) this.col = Math.max(0, (Math.ceil(this.col / 8) - 1) * 8);
				return;
			case "J":
				return this.eraseDisplay(num(0, 0));
			case "K":
				return this.eraseLine(num(0, 0));
			case "X": {
				const l = line();
				for (let c = this.col; c < Math.min(this.cols, this.col + num(0)); c++) l[c] = { ch: " ", style: this.erased() };
				return;
			}
			case "@": {
				const l = line();
				const n = Math.min(num(0), this.cols - this.col);
				l.splice(this.col, 0, ...Array.from({ length: n }, () => ({ ch: " ", style: this.erased() })));
				l.length = this.cols;
				return;
			}
			case "P": {
				const l = line();
				const n = Math.min(num(0), this.cols - this.col);
				l.splice(this.col, n);
				while (l.length < this.cols) l.push({ ch: " ", style: this.erased() });
				return;
			}
			case "L":
				if (this.row >= this.top && this.row <= this.bottom) this.scrollDown(num(0), this.row);
				this.col = 0;
				return;
			case "M":
				if (this.row >= this.top && this.row <= this.bottom) this.scrollUp(num(0), this.row);
				this.col = 0;
				return;
			case "S":
				this.scrollUp(num(0));
				return;
			case "T":
				this.scrollDown(num(0));
				return;
			case "r": {
				const top = num(0) - 1;
				const bottom = (params[1] ? num(1) : this.rows) - 1;
				if (top < bottom && bottom < this.rows) {
					this.top = top;
					this.bottom = bottom;
					this.row = 0;
					this.col = 0;
				}
				return;
			}
			case "s":
				this.saved = { row: this.row, col: this.col, style: this.style };
				return;
			case "u":
				this.restore(this.saved);
				return;
			case "m":
				return this.sgr(params);
			case "n":
				if (num(0, 0) === 5) this.reply("\x1b[0n");
				if (num(0, 0) === 6) this.reply(`\x1b[${this.row + 1};${this.col + 1}R`);
				return;
			case "c":
				if (num(0, 0) === 0) this.reply("\x1b[?62;22c");
				return;
		}
	}

	private privateMode(final: string, params: string[]): void {
		if (final !== "h" && final !== "l") return;
		const on = final === "h";
		for (const p of params) {
			switch (p) {
				case "7":
					this.autowrap = on;
					break;
				case "25":
					this.visible = on;
					break;
				case "47":
				case "1047":
				case "1049":
					this.altScreen(on, p === "1049");
					break;
			}
		}
	}

	private altScreen(on: boolean, saveCursor: boolean): void {
		if (on === (this.grid === this.alt)) return;
		if (on) {
			if (saveCursor) this.savedMain = { row: this.row, col: this.col, style: this.style };
			this.alt = this.blankGrid();
			this.grid = this.alt;
		} else {
			this.grid = this.main;
			if (saveCursor) this.restore(this.savedMain);
		}
		this.top = 0;
		this.bottom = this.rows - 1;
		this.wrap = false;
	}

	private eraseLine(mode: number): void {
		const l = this.grid[this.row];
		if (!l) return;
		const [from, to] = mode === 0 ? [this.col, this.cols] : mode === 1 ? [0, this.col + 1] : [0, this.cols];
		for (let c = from; c < to; c++) l[c] = { ch: " ", style: this.erased() };
	}

	private eraseDisplay(mode: number): void {
		if (mode === 3) return;
		const rows = mode === 0 ? [this.row + 1, this.rows] : mode === 1 ? [0, this.row] : [0, this.rows];
		for (let r = rows[0] ?? 0; r < (rows[1] ?? 0); r++) this.grid[r] = this.blankRow(this.erased());
		if (mode === 0 || mode === 1) this.eraseLine(mode);
	}

	private sgr(params: string[]): void {
		if (params.length === 0) params = ["0"];
		// A colon form, 38:2::r:g:b, comes as one parameter.
		const list: number[][] = params.map((p) => p.split(":").map((x) => (x === "" ? 0 : Number.parseInt(x, 10))));
		let s: Style = { ...this.style };
		for (let i = 0; i < list.length; i++) {
			const sub = list[i] ?? [0];
			const p = sub[0] ?? 0;
			const extended = (): string | undefined => {
				if (sub.length > 1) {
					if (sub[1] === 5) return color256(sub[2] ?? -1);
					if (sub[1] === 2) {
						const v = sub.length >= 6 ? sub.slice(3, 6) : sub.slice(2, 5);
						return rgb(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
					}
					return undefined;
				}
				const kind = list[i + 1]?.[0];
				if (kind === 5) {
					const c = color256(list[i + 2]?.[0] ?? -1);
					i += 2;
					return c;
				}
				if (kind === 2) {
					const c = rgb(list[i + 2]?.[0] ?? 0, list[i + 3]?.[0] ?? 0, list[i + 4]?.[0] ?? 0);
					i += 4;
					return c;
				}
				return undefined;
			};
			if (p === 0) s = {};
			else if (p === 1) s.bold = true;
			else if (p === 2) s.dim = true;
			else if (p === 4) s.underline = sub[1] !== 0;
			else if (p === 7) s.inverse = true;
			else if (p === 21) s.underline = true;
			else if (p === 22) {
				s.bold = undefined;
				s.dim = undefined;
			} else if (p === 24) s.underline = undefined;
			else if (p === 27) s.inverse = undefined;
			else if (p >= 30 && p <= 37) s.fg = BASE16[p - 30];
			else if (p === 38) s.fg = extended();
			else if (p === 39) s.fg = undefined;
			else if (p >= 40 && p <= 47) s.bg = BASE16[p - 40];
			else if (p === 48) s.bg = extended();
			else if (p === 49) s.bg = undefined;
			else if (p === 58) extended();
			else if (p >= 90 && p <= 97) s.fg = BASE16[p - 90 + 8];
			else if (p >= 100 && p <= 107) s.bg = BASE16[p - 100 + 8];
		}
		this.style = isPlain(s) ? PLAIN : s;
	}

	private osc(body: string): void {
		const [code, value] = body.split(";", 2);
		if (value !== "?") return;
		const color = code === "10" ? DEFAULT_FG : code === "11" ? DEFAULT_BG : undefined;
		if (!color) return;
		const c = (i: number) => color.slice(i, i + 2).repeat(2);
		this.reply(`\x1b]${code};rgb:${c(1)}/${c(3)}/${c(5)}\x1b\\`);
	}
}

function isPlain(s: Style): boolean {
	return !s.fg && !s.bg && !s.bold && !s.dim && !s.underline && !s.inverse;
}

function sameStyle(a: Style, b: Style): boolean {
	return a.fg === b.fg && a.bg === b.bg && !a.bold === !b.bold && !a.dim === !b.dim && !a.underline === !b.underline && !a.inverse === !b.inverse;
}

function spanStyle(s: Style): Omit<Span, "text"> {
	const out: Omit<Span, "text"> = {};
	const fg = s.inverse ? (s.bg ?? DEFAULT_BG) : s.fg;
	const bg = s.inverse ? (s.fg ?? DEFAULT_FG) : s.bg;
	if (fg) out.fg = fg;
	if (bg) out.bg = bg;
	if (s.bold) out.bold = true;
	if (s.dim) out.dim = true;
	if (s.underline) out.underline = true;
	return out;
}

// Key is a key as a TUI host reports it: its name and modifiers, and the
// bytes it came as when the host has them.
export type Key = { name?: string; ctrl?: boolean; meta?: boolean; shift?: boolean; option?: boolean; sequence?: string; raw?: string };

const NAMED: Record<string, string> = {
	up: "\x1b[A",
	down: "\x1b[B",
	right: "\x1b[C",
	left: "\x1b[D",
	home: "\x1b[H",
	end: "\x1b[F",
	pageup: "\x1b[5~",
	pagedown: "\x1b[6~",
	insert: "\x1b[2~",
	delete: "\x1b[3~",
	return: "\r",
	enter: "\r",
	linefeed: "\n",
	tab: "\t",
	escape: "\x1b",
	esc: "\x1b",
	backspace: "\x7f",
	space: " ",
	f1: "\x1bOP",
	f2: "\x1bOQ",
	f3: "\x1bOR",
	f4: "\x1bOS",
	f5: "\x1b[15~",
	f6: "\x1b[17~",
	f7: "\x1b[18~",
	f8: "\x1b[19~",
	f9: "\x1b[20~",
	f10: "\x1b[21~",
	f11: "\x1b[23~",
	f12: "\x1b[24~",
};

// keyBytes is what a terminal sends for key: the bytes the host read, when
// it gives them, or else the key's escape sequence, its control code, or
// its character, after ESC for a meta key. "" is a key no terminal sends.
export function keyBytes(key: Key): string {
	const raw = key.raw ?? key.sequence;
	if (raw) return raw;
	const name = key.name ?? "";
	let out = "";
	if (name === "tab" && key.shift) out = "\x1b[Z";
	else if (NAMED[name] !== undefined) out = NAMED[name] ?? "";
	else if ([...name].length === 1) {
		const ch = key.shift ? name.toUpperCase() : name;
		const code = ch.toLowerCase().charCodeAt(0);
		if (key.ctrl && code >= 97 && code <= 122) out = String.fromCharCode(code - 96);
		else if (key.ctrl && ch === " ") out = "\x00";
		else out = ch;
	}
	if (!out) return "";
	return key.meta || key.option ? `\x1b${out}` : out;
}
