// live-grid.js draws a form's list field, one whose type is array, as a
// small spreadsheet in the request modal of live-ask.js: a row per item,
// and a column per key of an object item, or one column for a list of
// strings, numbers, whole numbers, yes or no, or a string enum. A cell left
// blank leaves the key out of its item; a row left blank is no item. What
// it decides with no page under it, how a cell is read and what is wrong
// with a list, is live-grid-model.js's, which loads before it.
//
// A column the schema types says its type, fixed: Text, Number, Whole
// number, Yes/No or Choice, and reads a cell as it, 3 as a number and yes
// or true as a boolean. An object item whose schema allows keys its
// properties do not name has Add column, which adds a key the person names.
// When the schema leaves those keys' values open, the person sets each such
// column's type: Auto, which reads a cell's type from what is typed (3 a
// number, true a boolean, anything else text), Text, Number, Yes/No, JSON,
// whose cell holds any JSON value, or Choice, whose allowed values they
// edit, filled from the column's values when they pick it. When the schema
// types those keys, the columns take its type.
//
// The keys: the arrows move between cells, Left and Right once the caret
// is at the cell's edge; a cell reached by a key has its text selected, so
// typing overwrites it; Enter moves down, and on the last row adds an item;
// Delete on a cell selected whole, or empty, removes its item; and a block
// pasted from a spreadsheet, its cells split by tabs and its rows by new
// lines, fills the cells from the one pasted into, adding items. A Choice
// or Yes/No cell offers its values in a list under it, or above it near the
// bottom of the view, filtered by what is typed: Down and Up move in it,
// Enter or a click picks, and Esc closes it. A JSON cell opens in the
// editor of live-jsonedit.js under the grid on Alt+Down or its { } button,
// where Done, or Ctrl+Enter, writes it back and Esc leaves it. In a column's
// key, Down or Enter moves to its first cell. A string enum list has Add
// from list, which adds the values ticked, the ones not yet in it when its
// items are unique.
//
// The problems of live-grid-model.js are flagged in place, on the cell or
// the column's key, and listed under the grid, with the list's JSON as it
// stands; live-ask.js sends nothing while one shows. Edit as JSON edits the
// whole list in the editor instead, where an item the grid cannot show is
// written; Edit as a grid goes back when the JSON is a list the grid can
// show. It builds its elements with looprail.dom, and adds to looprail.grid:
//
//   make(spec, value, labelId)  A grid editor of the list value.
namespace looprail.grid {
  let seq = 0;

  // el is an element of the tag with the classes cls and the text words,
  // through looprail.dom.
  function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, words?: string): HTMLElementTagNameMap[K] {
    const e = looprail.dom.el(tag, null, words);
    if (cls) e.className = cls;
    return e;
  }

  function btn(words: string, cls: string): HTMLButtonElement {
    return looprail.dom.el('button', { class: 'btn ' + cls, type: 'button' }, words);
  }

  // scroller is the box that clips e as it scrolls, or null for the view.
  function scroller(e: HTMLElement): HTMLElement | null {
    for (let p = e.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if (o === 'auto' || o === 'scroll' || o === 'hidden') return p;
    }
    return null;
  }

  export function make(spec: Spec, value: unknown, labelId: string): Grid {
    const id = 'lrg-' + ++seq;
    const root = el('div', 'lrg');
    const wrap = el('div', 'lrg-wrap');
    const table = el('table', 'lrg-table');
    const head = el('thead');
    const body = el('tbody');
    const tools = el('div', 'lrg-tools');
    const add = btn('+ Add item', 'lrg-addrow');
    const addCol = spec.type === 'object' && spec.extra ? btn('+ Add column', 'lrg-addcol') : null;
    const fromList = spec.type === 'string' && spec.enum && spec.enum.length ? btn('+ Add from list', 'lrg-addlist') : null;
    const mode = btn('Edit as JSON', 'lrg-mode');
    const picker = el('div', 'lrg-picker');
    const pop = el('ul', 'lrg-pop');
    const problemsList = el('ul', 'lrg-problems');
    const out = el('div', 'lrg-out');
    const outHead = el('p', 'lrg-outhead', 'JSON');
    const outCode = el('pre', 'lrg-outcode');
    const hint = el(
      'p',
      'lrg-hint',
      'Arrows move, Enter moves down and adds an item, Delete on a selected cell removes its item, and a block pasted from a spreadsheet adds many.' +
        (addCol ? ' Add column adds a key; Auto reads each cell’s type from what is typed, and Alt+Down opens a JSON cell in the editor.' : ''),
    );
    const note = el('p', 'lrg-note');
    note.setAttribute('role', 'status');
    let cols: Column[] = columns(spec);
    let rows: string[][] = [];
    let editor: looprail.jsonedit.Editor | null = null;
    let cellPanel: HTMLElement | null = null;
    let server: Problem[] = [];
    let open: { input: HTMLInputElement; col: Column; at: number; items: string[] } | null = null;

    root.setAttribute('role', 'group');
    root.setAttribute('aria-labelledby', labelId);
    root.id = id;
    table.setAttribute('role', 'grid');
    table.setAttribute('aria-labelledby', labelId);
    pop.id = id + '-pop';
    pop.setAttribute('role', 'listbox');
    pop.hidden = true;
    picker.hidden = true;
    problemsList.hidden = true;
    out.setAttribute('aria-label', 'The list as JSON');

    table.append(head, body);
    wrap.append(table);
    tools.append(add);
    if (addCol) tools.append(addCol);
    if (fromList) tools.append(fromList);
    tools.append(mode);
    out.append(outHead, outCode);
    root.append(wrap, pop, tools, picker, note, problemsList, out, hint);

    const blank = (): string[] => cols.map(() => '');

    const inputAt = (r: number, c: number): HTMLInputElement | null => body.querySelector<HTMLInputElement>('input[data-r="' + r + '"][data-c="' + c + '"]');
    const keyAt = (c: number): HTMLInputElement | null => head.querySelector<HTMLInputElement>('.lrg-key[data-c="' + c + '"]');

    // settable reports a column whose type the person sets: a key they
    // added, whose values the schema leaves open.
    const settable = (col: Column): boolean => !!col.free && !!spec.extra && !spec.extra.type;

    function where(input: HTMLElement): [number, number] {
      return [Number(input.dataset.r), Number(input.dataset.c)];
    }

    function colName(c: number): string {
      const col = cols[c];
      return col ? col.title || col.name : '';
    }

    function cellLabel(r: number, c: number): string {
      const name = colName(c);
      return 'Item ' + (r + 1) + (name ? ', ' + name : '');
    }

    function drawHead(): void {
      const tr = el('tr');
      tr.append(el('th', 'lrg-n', '#'));
      cols.forEach((col, c) => {
        const th = el('th', 'lrg-th');
        th.scope = 'col';
        const n = String(c + 1);
        if (col.free) {
          const key = el('input', 'lrg-key');
          key.type = 'text';
          key.value = col.name;
          key.placeholder = 'key';
          key.dataset.c = String(c);
          key.autocomplete = 'off';
          key.spellcheck = false;
          key.setAttribute('aria-label', 'Key of column ' + n);
          th.append(key);
        } else if (col.name) th.append(el('span', 'lrg-cname', col.title || col.name));
        if (settable(col)) {
          const sel = el('select', 'lrg-type');
          sel.dataset.c = String(c);
          sel.setAttribute('aria-label', 'Type of column ' + n);
          for (const [k, words] of kinds) {
            const o = el('option', '', words);
            o.value = k;
            sel.append(o);
          }
          sel.value = kindOf(col);
          th.append(sel);
          if (col.enum) {
            const vals = el('input', 'lrg-vals');
            vals.type = 'text';
            vals.value = col.enum.join(', ');
            vals.placeholder = 'allowed values: a, b';
            vals.dataset.c = String(c);
            vals.autocomplete = 'off';
            vals.spellcheck = false;
            vals.setAttribute('aria-label', 'Allowed values of column ' + n + ', separated by commas');
            th.append(vals);
          }
        } else th.append(el('span', 'lrg-ctype', typeOf(col)));
        if (col.required) th.append(el('span', 'lrg-creq', 'required'));
        if (col.free) {
          const del = btn('×', 'lrg-delcol');
          del.dataset.c = String(c);
          del.setAttribute('aria-label', 'Remove column ' + n);
          th.append(del);
        }
        tr.append(th);
      });
      const actTh = el('th', 'lrg-act');
      actTh.append(el('span', 'lrg-sr', 'Remove'));
      tr.append(actTh);
      head.replaceChildren(tr);
    }

    // dress gives a cell the keyboard and the role of its column's type.
    function dress(input: HTMLInputElement, col: Column): void {
      input.inputMode = col.type === 'number' ? 'decimal' : col.type === 'integer' ? 'numeric' : 'text';
      const choice = choices(col).length > 0;
      if (choice) {
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        if (!input.hasAttribute('aria-expanded')) input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-controls', pop.id);
      } else {
        for (const a of ['role', 'aria-autocomplete', 'aria-expanded', 'aria-controls']) input.removeAttribute(a);
      }
      input.parentElement?.classList.toggle('lrg-choice', choice);
    }

    function drawRows(): void {
      closePop();
      closeCell();
      drawHead();
      if (!rows.length) rows.push(blank());
      const trs: HTMLElement[] = [];
      rows.forEach((row, r) => {
        const tr = el('tr');
        const n = el('th', 'lrg-n', String(r + 1));
        n.scope = 'row';
        tr.append(n);
        cols.forEach((col, c) => {
          const td = el('td', 'lrg-cell');
          const input = el('input', 'lrg-in');
          input.type = 'text';
          input.value = row[c] || '';
          input.dataset.r = String(r);
          input.dataset.c = String(c);
          input.setAttribute('aria-label', cellLabel(r, c));
          input.autocomplete = 'off';
          input.spellcheck = false;
          td.append(input);
          if (col.type === 'json') {
            td.classList.add('lrg-jsoncell');
            input.setAttribute('aria-keyshortcuts', 'Alt+ArrowDown');
            const edit = btn('{ }', 'lrg-jsonbtn');
            edit.tabIndex = -1;
            edit.dataset.r = String(r);
            edit.dataset.c = String(c);
            edit.setAttribute('aria-label', 'Edit ' + cellLabel(r, c) + ' as JSON');
            td.append(edit);
          }
          tr.append(td);
        });
        const act = el('td', 'lrg-act');
        const del = btn('×', 'lrg-del');
        del.dataset.r = String(r);
        del.setAttribute('aria-label', 'Remove item ' + (r + 1));
        act.append(del);
        tr.append(act);
        trs.push(tr);
      });
      body.replaceChildren(...trs);
      paint();
    }

    function result(): Result {
      if (editor) {
        const t = editor.area.value;
        if (!t.trim()) return { value: undefined, problems: [] };
        const p = editor.problem();
        if (p) return { value: undefined, problems: [{ row: -1, col: -1, msg: 'is not valid JSON: line ' + p.line + ', column ' + p.col + ': ' + p.msg }] };
        const v: unknown = JSON.parse(t);
        const problems = checkList(spec, v);
        return { value: Array.isArray(v) && v.length ? v : undefined, problems };
      }
      return read(spec, rows, cols);
    }

    function problemWords(p: Problem): string {
      if (p.row < 0 && p.col < 0) return 'The list ' + p.msg;
      if (p.row < 0) return 'Column ' + (p.col + 1) + (cols[p.col] && cols[p.col].name ? ' (' + cols[p.col].name + ')' : '') + ': ' + p.msg;
      const name = !editor && p.col >= 0 ? colName(p.col) : '';
      return 'Item ' + (p.row + 1) + (name ? ', ' + name : '') + ': ' + p.msg;
    }

    function flag(t: HTMLInputElement | null, p: Problem, li: HTMLElement): void {
      if (!t) return;
      t.setAttribute('aria-invalid', 'true');
      t.title = p.msg;
      const d = t.getAttribute('aria-describedby');
      t.setAttribute('aria-describedby', (d ? d + ' ' : '') + li.id);
    }

    // paint flags each problem on its cell, its row or its column's key,
    // and lists them, and shows the list's JSON.
    function paint(): void {
      const res = result();
      const all = res.problems.concat(server);
      root.querySelectorAll('.lrg-in, .lrg-key').forEach((i) => {
        i.removeAttribute('aria-invalid');
        i.removeAttribute('title');
        i.removeAttribute('aria-describedby');
      });
      body.querySelectorAll<HTMLInputElement>('.lrg-in').forEach((i) => {
        const col = cols[Number(i.dataset.c)];
        if (col) dress(i, col);
      });
      body.querySelectorAll('tr.is-bad').forEach((tr) => tr.classList.remove('is-bad'));
      const items: HTMLElement[] = [];
      all.forEach((p, i) => {
        const li = el('li', '', problemWords(p));
        li.id = id + '-p' + i;
        items.push(li);
        if (editor) return;
        if (p.row < 0) {
          if (p.col >= 0) flag(keyAt(p.col), p, li);
          return;
        }
        const targets = p.col >= 0 ? [inputAt(p.row, p.col)] : cols.map((_, c) => inputAt(p.row, c));
        for (const t of targets) flag(t, p, li);
        if (p.col < 0) inputAt(p.row, 0)?.closest('tr')?.classList.add('is-bad');
      });
      problemsList.replaceChildren(...items);
      problemsList.hidden = !items.length;
      root.classList.toggle('is-bad', items.length > 0);
      if (editor) {
        out.hidden = true;
        return;
      }
      out.hidden = false;
      const shown = res.value === undefined ? '[]' : JSON.stringify(res.value);
      looprail.jsonedit.paint(outCode, shown);
    }

    function changed(): void {
      server = [];
      paint();
      root.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function focusCell(r: number, c: number, select: boolean): void {
      const input = inputAt(r, c);
      if (!input) return;
      input.focus();
      if (select) input.select();
    }

    function addRow(after: number, focusCol: number): void {
      rows.splice(after + 1, 0, blank());
      drawRows();
      focusCell(after + 1, focusCol, true);
      changed();
    }

    function removeRow(r: number, focusCol: number): void {
      rows.splice(r, 1);
      drawRows();
      focusCell(Math.min(r, rows.length - 1), focusCol, true);
      changed();
    }

    // The columns the person adds.

    function addColumn(): void {
      cols.push(freeColumn(spec, ''));
      rows.forEach((row) => row.push(''));
      drawRows();
      keyAt(cols.length - 1)?.focus();
      say('Added column ' + cols.length + ': name its key.');
      changed();
    }

    function removeColumn(c: number): void {
      const name = cols[c].name;
      cols.splice(c, 1);
      rows.forEach((row) => row.splice(c, 1));
      if (!cols.length) {
        cols.push(freeColumn(spec, ''));
        rows = rows.map(() => ['']);
      }
      drawRows();
      (keyAt(Math.min(c, cols.length - 1)) || inputAt(0, 0))?.focus();
      say('Removed column ' + (c + 1) + (name ? ' (' + name + ').' : '.'));
      changed();
    }

    // setKind gives column c the type kind; Choice starts with the values
    // the column holds.
    function setKind(c: number, kind: string): void {
      const col = cols[c];
      if (kind === 'choice') {
        const seen: string[] = [];
        for (const row of rows) {
          const t = (row[c] || '').trim();
          if (t && seen.indexOf(t) < 0) seen.push(t);
        }
        col.type = 'string';
        col.enum = seen;
      } else {
        col.type = kind;
        delete col.enum;
      }
      drawRows();
      head.querySelector<HTMLSelectElement>('.lrg-type[data-c="' + c + '"]')?.focus();
      say('Column ' + (c + 1) + ' is now ' + typeOf(col) + '.');
      changed();
    }

    head.addEventListener('input', (e) => {
      const t = e.target;
      if (!(t instanceof HTMLInputElement)) return;
      const col = cols[Number(t.dataset.c)];
      if (!col) return;
      if (t.classList.contains('lrg-key')) col.name = t.value;
      else if (t.classList.contains('lrg-vals'))
        col.enum = t.value
          .split(',')
          .map((v) => v.trim())
          .filter((v, i, all) => v && all.indexOf(v) === i);
      else return;
      changed();
    });

    head.addEventListener('change', (e) => {
      const t = e.target;
      if (t instanceof HTMLSelectElement && t.classList.contains('lrg-type')) setKind(Number(t.dataset.c), t.value);
    });

    head.addEventListener('click', (e) => {
      const del = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.lrg-delcol') : null;
      if (del) {
        e.preventDefault();
        removeColumn(Number(del.dataset.c));
      }
    });

    head.addEventListener('keydown', (e) => {
      const t = e.target;
      if (!(t instanceof HTMLInputElement) || !t.classList.contains('lrg-key') || e.isComposing) return;
      if (e.key === 'ArrowDown' || (e.key === 'Enter' && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        focusCell(0, Number(t.dataset.c), true);
      }
    });

    // The editor of a JSON cell.

    function closeCell(): void {
      if (!cellPanel) return;
      cellPanel.remove();
      cellPanel = null;
    }

    function openCell(r: number, c: number): void {
      closePop();
      closeCell();
      const words = cellLabel(r, c);
      const panel = el('div', 'lrg-celled');
      const title = el('p', 'lrg-celltitle', words + ' as JSON');
      title.id = id + '-cell';
      panel.setAttribute('role', 'group');
      panel.setAttribute('aria-labelledby', title.id);
      const was = rows[r][c] || '';
      const ed = looprail.jsonedit.make(was.trim() ? (looprail.jsonedit.format(was) ?? was) : '', words);
      ed.area.setAttribute('aria-labelledby', title.id);
      const acts = el('div', 'lrg-pickacts');
      const ok = btn('Done', 'primary lrg-cellok');
      const cancel = btn('Cancel', 'lrg-cellno');
      acts.append(ok, cancel);
      panel.append(title, ed.root, acts);
      const sync = (): void => {
        ok.disabled = !!ed.problem();
      };
      const done = (): void => {
        const t = ed.area.value.trim();
        if (t && ed.problem()) return;
        rows[r][c] = t ? JSON.stringify(JSON.parse(t)) : '';
        closeCell();
        drawRows();
        focusCell(r, c, true);
        changed();
      };
      const leave = (): void => {
        closeCell();
        focusCell(r, c, true);
      };
      ed.area.addEventListener('input', (e) => {
        // The cell changes only on Done.
        e.stopPropagation();
        sync();
      });
      ok.addEventListener('click', done);
      cancel.addEventListener('click', leave);
      panel.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          leave();
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          e.stopPropagation();
          done();
        }
      });
      cellPanel = panel;
      wrap.after(panel);
      sync();
      ed.area.focus();
    }

    // The list of a Choice or Yes/No cell.

    function closePop(): void {
      if (!open) return;
      open.input.setAttribute('aria-expanded', 'false');
      open.input.removeAttribute('aria-activedescendant');
      open = null;
      pop.hidden = true;
      pop.replaceChildren();
    }

    function showActive(): void {
      if (!open) return;
      const opts = Array.from(pop.children);
      opts.forEach((o, i) => o.setAttribute('aria-selected', i === open?.at ? 'true' : 'false'));
      const active = opts[open.at];
      if (active) {
        open.input.setAttribute('aria-activedescendant', active.id);
        active.scrollIntoView({ block: 'nearest' });
      } else open.input.removeAttribute('aria-activedescendant');
    }

    function openPop(input: HTMLInputElement, all: boolean): void {
      const [, c] = where(input);
      const col = cols[c];
      const values = choices(col);
      if (!values.length) return;
      const typed = input.value.trim().toLowerCase();
      const items = all || !typed ? values : values.filter((v) => v.toLowerCase().indexOf(typed) >= 0);
      if (!items.length) {
        closePop();
        return;
      }
      open = { input, col, at: Math.max(0, items.indexOf(input.value)), items };
      pop.replaceChildren(
        ...items.map((v, i) => {
          const li = el('li', 'lrg-opt', v);
          li.id = pop.id + '-' + i;
          li.setAttribute('role', 'option');
          li.dataset.value = v;
          return li;
        }),
      );
      pop.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      place(input);
      showActive();
    }

    // place puts the list under its cell, or above it when there is more
    // room above in the box that clips the modal's body.
    function place(input: HTMLInputElement): void {
      const cellBox = input.getBoundingClientRect();
      const rootBox = root.getBoundingClientRect();
      const clip = scroller(root);
      const bottom = clip ? Math.min(clip.getBoundingClientRect().bottom, window.innerHeight) : window.innerHeight;
      const top = clip ? Math.max(clip.getBoundingClientRect().top, 0) : 0;
      const height = Math.min(pop.scrollHeight, 192);
      const below = bottom - cellBox.bottom;
      const above = cellBox.top - top;
      const up = below < height && above > below;
      pop.classList.toggle('is-up', up);
      pop.style.left = cellBox.left - rootBox.left + 'px';
      pop.style.minWidth = cellBox.width + 'px';
      pop.style.top = (up ? cellBox.top - rootBox.top - height - 2 : cellBox.bottom - rootBox.top + 2) + 'px';
      pop.style.maxHeight = Math.max(Math.min(up ? above : below, 192) - 4, 64) + 'px';
    }

    function pick(value: string): void {
      if (!open) return;
      const input = open.input;
      const [r, c] = where(input);
      input.value = value;
      rows[r][c] = value;
      closePop();
      input.focus();
      input.select();
      changed();
    }

    pop.addEventListener('mousedown', (e) => {
      // A click on the list keeps focus in the cell.
      e.preventDefault();
      const li = e.target instanceof Element ? e.target.closest<HTMLElement>('.lrg-opt') : null;
      if (li && li.dataset.value !== undefined) pick(li.dataset.value);
    });

    // Typing, keys and paste in a cell.

    body.addEventListener('input', (e) => {
      const input = e.target;
      if (!(input instanceof HTMLInputElement)) return;
      const [r, c] = where(input);
      rows[r][c] = input.value;
      if (choices(cols[c]).length) openPop(input, false);
      changed();
    });

    body.addEventListener('focusout', (e) => {
      if (open && e.target === open.input) closePop();
    });

    body.addEventListener('click', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      const del = t ? t.closest<HTMLButtonElement>('.lrg-del') : null;
      if (del) {
        e.preventDefault();
        removeRow(Number(del.dataset.r), 0);
        return;
      }
      const json = t ? t.closest<HTMLButtonElement>('.lrg-jsonbtn') : null;
      if (json) {
        e.preventDefault();
        const [r, c] = where(json);
        openCell(r, c);
        return;
      }
      if (t instanceof HTMLInputElement && t.classList.contains('lrg-in') && !open && choices(cols[where(t)[1]]).length) openPop(t, true);
    });

    function atStart(i: HTMLInputElement): boolean {
      return (i.selectionStart === 0 && i.selectionEnd === 0) || whole(i);
    }

    function atEnd(i: HTMLInputElement): boolean {
      const n = i.value.length;
      return (i.selectionStart === n && i.selectionEnd === n) || whole(i);
    }

    function whole(i: HTMLInputElement): boolean {
      return i.value.length > 0 && i.selectionStart === 0 && i.selectionEnd === i.value.length;
    }

    body.addEventListener('keydown', (e) => {
      const input = e.target;
      if (!(input instanceof HTMLInputElement) || !input.classList.contains('lrg-in') || e.isComposing) return;
      const [r, c] = where(input);
      const mod = e.ctrlKey || e.metaKey;
      const stop = (): void => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (open && open.input === input) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          stop();
          const n = open.items.length;
          open.at = (open.at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
          showActive();
          return;
        }
        if (e.key === 'Enter' && !mod) {
          stop();
          pick(open.items[open.at]);
          return;
        }
        if (e.key === 'Escape') {
          stop();
          closePop();
          return;
        }
        if (e.key === 'Tab') closePop();
      }
      if (mod) return;
      if (e.key === 'ArrowDown' && e.altKey && cols[c].type === 'json') {
        stop();
        openCell(r, c);
      } else if (e.key === 'ArrowDown' && e.altKey && choices(cols[c]).length) {
        stop();
        openPop(input, true);
      } else if (e.key === 'ArrowDown' && r < rows.length - 1) {
        stop();
        focusCell(r + 1, c, true);
      } else if (e.key === 'ArrowUp' && r > 0) {
        stop();
        focusCell(r - 1, c, true);
      } else if (e.key === 'ArrowUp' && keyAt(c)) {
        stop();
        keyAt(c)?.focus();
      } else if (e.key === 'ArrowLeft' && c > 0 && atStart(input)) {
        stop();
        focusCell(r, c - 1, true);
      } else if (e.key === 'ArrowRight' && c < cols.length - 1 && atEnd(input)) {
        stop();
        focusCell(r, c + 1, true);
      } else if (e.key === 'Enter' && !e.altKey && !e.shiftKey) {
        stop();
        if (r < rows.length - 1) focusCell(r + 1, c, true);
        else if (!blankRow(rows[r])) addRow(r, c);
      } else if (e.key === 'Delete' && (whole(input) || (!input.value && blankRow(rows[r])))) {
        // Delete removes the item when the cell's text is selected, or in
        // an empty cell of an item that holds nothing else; in an empty
        // cell beside other values it does nothing, so no data is lost.
        stop();
        if (rows.length === 1) {
          rows[0] = blank();
          drawRows();
          focusCell(0, c, true);
          changed();
        } else removeRow(r, c);
      }
    });

    body.addEventListener('paste', (e) => {
      const input = e.target;
      if (!(input instanceof HTMLInputElement) || !e.clipboardData) return;
      const t = e.clipboardData.getData('text/plain');
      if (!/[\t\n]/.test(t.replace(/\r?\n$/, ''))) return;
      e.preventDefault();
      const [r, c] = where(input);
      let block = pasted(t);
      if (spec.type !== 'object') block = block.flatMap((row) => row.map((x) => [x]));
      block.forEach((cells, i) => {
        const at = r + i;
        while (rows.length <= at) rows.push(blank());
        cells.forEach((x, j) => {
          if (c + j < cols.length) rows[at][c + j] = x.trim();
        });
      });
      drawRows();
      focusCell(Math.min(r + block.length - 1, rows.length - 1), c, true);
      say('Pasted ' + block.length + (block.length === 1 ? ' row.' : ' rows.'));
      changed();
    });

    function say(words: string): void {
      note.textContent = words;
    }

    // The tools under the grid.

    add.addEventListener('click', () => {
      const last = rows.length - 1;
      if (blankRow(rows[last])) focusCell(last, 0, true);
      else addRow(last, 0);
    });

    addCol?.addEventListener('click', addColumn);

    function drawPicker(): void {
      const values = spec.enum || [];
      const have = new Set(read(spec, rows, cols).value || []);
      const set = el('fieldset', 'lrg-pickset');
      set.append(el('legend', '', 'Add from the allowed values'));
      values.forEach((v, i) => {
        const lab = el('label', 'lra-opt');
        const box = el('input');
        box.type = 'checkbox';
        box.value = v;
        box.id = id + '-pick-' + i;
        box.disabled = !!spec.unique && have.has(v);
        lab.htmlFor = box.id;
        lab.append(box, el('span', 'lra-olabel', v));
        set.append(lab);
      });
      const acts = el('div', 'lrg-pickacts');
      const ok = btn('Add the ticked', 'primary lrg-pickok');
      const cancel = btn('Cancel', 'lrg-pickno');
      acts.append(ok, cancel);
      picker.replaceChildren(set, acts);
      ok.addEventListener('click', () => {
        const ticked = Array.from(set.querySelectorAll<HTMLInputElement>('input:checked')).map((b) => b.value);
        rows = rows.filter((row) => !blankRow(row)).concat(ticked.map((v) => [v]));
        closePicker();
        drawRows();
        say(ticked.length ? 'Added ' + ticked.length + (ticked.length === 1 ? ' item.' : ' items.') : 'Added nothing.');
        changed();
        focusCell(rows.length - 1, 0, false);
      });
      cancel.addEventListener('click', () => {
        closePicker();
        fromList?.focus();
      });
      picker.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closePicker();
          fromList?.focus();
        }
      });
    }

    function closePicker(): void {
      picker.hidden = true;
      picker.replaceChildren();
      fromList?.setAttribute('aria-expanded', 'false');
    }

    if (fromList) {
      fromList.setAttribute('aria-expanded', 'false');
      fromList.addEventListener('click', () => {
        if (!picker.hidden) {
          closePicker();
          return;
        }
        drawPicker();
        picker.hidden = false;
        fromList.setAttribute('aria-expanded', 'true');
        picker.querySelector<HTMLInputElement>('input:not([disabled])')?.focus();
      });
    }

    function toJSON(text: string): looprail.jsonedit.Editor {
      closePicker();
      closePop();
      closeCell();
      const ed = looprail.jsonedit.make(text, 'the list as JSON');
      ed.area.setAttribute('aria-labelledby', labelId);
      ed.area.classList.add('lrg-json');
      ed.area.addEventListener('input', changed);
      editor = ed;
      wrap.hidden = true;
      add.hidden = true;
      if (addCol) addCol.hidden = true;
      if (fromList) fromList.hidden = true;
      hint.hidden = true;
      wrap.after(ed.root);
      mode.textContent = 'Edit as a grid';
      paint();
      return ed;
    }

    // showGrid leaves the JSON editor for the grid of back.
    function showGrid(back: Layout): void {
      if (editor) editor.root.remove();
      editor = null;
      cols = back.cols;
      rows = back.rows;
      wrap.hidden = false;
      add.hidden = false;
      if (addCol) addCol.hidden = false;
      if (fromList) fromList.hidden = false;
      hint.hidden = false;
      mode.textContent = 'Edit as JSON';
      drawRows();
    }

    function toGrid(): boolean {
      if (!editor) return true;
      const t = editor.area.value;
      let back: Layout | null = layout(spec, undefined, cols);
      if (t.trim()) {
        if (editor.problem()) {
          say('Fix the JSON first: the grid shows only a valid list.');
          return false;
        }
        back = layout(spec, JSON.parse(t), cols);
        if (!back) {
          say('The grid cannot show this JSON: keep editing it as JSON.');
          return false;
        }
      }
      if (back) showGrid(back);
      return true;
    }

    mode.addEventListener('click', () => {
      say('');
      if (editor) {
        if (toGrid()) {
          focusCell(0, 0, true);
          changed();
        }
        return;
      }
      const res = read(spec, rows, cols);
      const shown = res.value === undefined ? '' : JSON.stringify(res.value, null, 2);
      toJSON(shown).area.focus();
      changed();
    });

    const start = layout(spec, value);
    if (start) {
      cols = start.cols;
      rows = start.rows;
      drawRows();
    } else {
      rows = [];
      drawRows();
      toJSON(JSON.stringify(value, null, 2));
    }

    return {
      root,
      result,
      state: () => ({ cols: cols.map((c) => ({ ...c, enum: c.enum && c.enum.slice() })), rows: rows.map((r) => r.slice()), json: editor ? editor.area.value : null }),
      restore: (s: State) => {
        if (s.cols && s.cols.length) cols = s.cols.map((c) => ({ ...c }));
        if (s.json !== null) {
          if (editor) editor.area.value = s.json;
          else {
            rows = [];
            drawRows();
            toJSON(s.json);
          }
        } else showGrid({ cols, rows: s.rows.map((r) => cols.map((_, c) => r[c] || '')) });
        paint();
      },
      mark: (problems: Problem[]) => {
        // The server counts the items it got, which leave out blank rows,
        // and names a column by its key.
        const rowOf: number[] = [];
        if (!editor) rows.forEach((row, r) => !blankRow(row) && rowOf.push(r));
        server = problems.map((p) => {
          let col = p.col;
          let msg = p.msg;
          if (p.key !== undefined) {
            col = spec.type === 'object' ? (p.key ? cols.findIndex((k) => k.name === p.key) : -1) : 0;
            if (col < 0 && p.key) msg = quoted(p.key) + ': ' + msg;
          }
          return { row: p.row < 0 || editor ? p.row : (rowOf[p.row] ?? p.row), col, msg };
        });
        paint();
      },
      first: () => (editor ? editor.area : inputAt(0, 0) || keyAt(0)),
    };
  }
}
