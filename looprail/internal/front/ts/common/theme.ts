// The Theme button opens a dialog of three choices: the mode (the device's,
// light or dark), the style (one of eleven palettes) and the colour vision
// the kinds and states are moved apart for. A change shows at once, as the
// three attributes of <html> theme.css reads, and is saved at once, with no
// Apply: on a page the server serves, which prints the attributes itself,
// to ~/.looprail/config.toml through a theme reply; on any other, such as
// the line map looprail render writes, in the browser's localStorage, which
// theme-head.js applies before the next load paints.
namespace looprail.theme {
  export interface Look {
    mode: string;
    style: string;
    vision: string;
  }

  export type Choice = keyof Look;

  export const choices: Choice[] = ['mode', 'style', 'vision'];

  export const defaults: Look = { mode: 'auto', style: 'autumn', vision: 'none' };

  // The values each choice takes, in the dialog's order.
  export const values: Record<Choice, string[]> = {
    mode: ['auto', 'light', 'dark'],
    style: ['autumn', 'hearth', 'oat', 'ink-and-cream', 'clay', 'moss', 'plum', 'harbour', 'tidewater', 'kingfisher', 'letterpress'],
    vision: ['none', 'protanopia', 'deuteranopia', 'tritanopia'],
  };

  // The words of each value in the dialog.
  const names: Record<Choice, Record<string, string>> = {
    mode: { auto: 'Auto — follow this device', light: 'Light', dark: 'Dark' },
    style: {
      autumn: 'Autumn — the default',
      hearth: 'Hearth — autumn, warmer',
      oat: 'Oat — autumn, softer',
      'ink-and-cream': 'Ink & Cream — higher contrast',
      clay: 'Clay — terracotta',
      moss: 'Moss — olive',
      plum: 'Plum — dusty plum',
      harbour: 'Harbour — slate blue',
      tidewater: 'Tidewater — sea green',
      kingfisher: 'Kingfisher — warm page, cool controls',
      letterpress: 'Letterpress — neutral paper',
    },
    vision: { none: 'Standard colours', protanopia: 'Protanopia — red-weak', deuteranopia: 'Deuteranopia — green-weak', tritanopia: 'Tritanopia — blue-weak' },
  };

  // The kinds whose colours the Style row shows, after the page's own.
  const swatches = ['shell', 'shell-gate', 'agent', 'agent-gate', 'decision-model', 'human', 'api', 'mcp', 'looprail', 'wait', 'inputs', 'script'];

  // The dataset key of <html> each choice sets; its default sets none.
  const attrs: Record<Choice, 'theme' | 'palette' | 'vision'> = { mode: 'theme', style: 'palette', vision: 'vision' };

  // The localStorage keys of a page the server does not serve. The mode
  // keeps looprail-theme, the key of the sun and moon button before it.
  export const stores: Record<Choice, string> = { mode: 'looprail-theme', style: 'looprail-theme-style', vision: 'looprail-color-vision' };

  // normal is look with each value it does not know as its default.
  export function normal(look: Partial<Record<Choice, unknown>>): Look {
    const out = { ...defaults };
    for (const c of choices) {
      const v = look[c];
      if (typeof v === 'string' && values[c].includes(v)) out[c] = v;
    }
    return out;
  }

  // hint is the line under Mode: what the device shows now under auto,
  // else that the mode stays.
  export function hint(mode: string, deviceDark: boolean): string {
    if (mode === 'auto') return 'This device is in ' + (deviceDark ? 'dark' : 'light') + ' mode now.';
    return 'Stays ' + mode + ', whatever the device does.';
  }

  // refused is the status line of a save that failed, with the reason it
  // was given.
  export function refused(reason: string): string {
    const why = reason.trim().replace(/[.\s]+$/, '') || 'the save failed';
    return 'Not saved: ' + why + '. This tab keeps your choice.';
  }

  // read is the look <html> shows.
  export function read(root: HTMLElement): Look {
    return normal({ mode: root.dataset.theme, style: root.dataset.palette, vision: root.dataset.vision });
  }

  // apply shows look on <html>, each default as no attribute.
  export function apply(root: HTMLElement, look: Look): void {
    for (const c of choices) {
      if (look[c] === defaults[c]) delete root.dataset[attrs[c]];
      else root.dataset[attrs[c]] = look[c];
    }
  }

  // served says the server serves the page and keeps its look in the
  // config file: it marks <html> so, and a copy of the page saved to a
  // file and opened from it is not served.
  export function served(root: HTMLElement): boolean {
    return root.dataset.themeStore === 'config' && /^https?:$/.test(location.protocol);
  }

  // start wires the page's Theme button, when it has one, to a dialog it
  // adds to the body.
  function start(): void {
    const root = document.documentElement;
    const opener = document.getElementById('theme-open');
    if (!opener) return;
    const { el } = looprail.dom;
    // Its options are the values above, in the same order.
    const options = (c: Choice): HTMLOptionElement[] => values[c].map((v) => el('option', { value: v }, names[c][v]));
    const select = (c: Choice, describedBy?: string): HTMLSelectElement =>
      el('select', { id: 'thm-' + c, dataset: { thm: c }, attrs: { 'aria-describedby': describedBy } }, options(c));
    const sw = (v: string, k?: boolean): HTMLElement => el('i', { class: k ? 'k' : undefined, style: { background: 'var(--' + v + ')' } });
    const sel: Record<Choice, HTMLSelectElement> = {
      mode: select('mode', 'thm-mode-hint'),
      style: select('style'),
      vision: select('vision', 'thm-vision-hint'),
    };
    const deviceHint = el('p', { class: 'thm-hint', id: 'thm-mode-hint', dataset: { thmDevice: true } });
    const status = el('p', { class: 'thm-status', dataset: { thmStatus: true }, attrs: { role: 'status' } });
    const reset = el('button', { type: 'button', dataset: { thmReset: true } }, 'Reset');
    const closers = [
      el('button', { class: 'thm-x', type: 'button', dataset: { thmClose: true }, attrs: { 'aria-label': 'Close' } }, '×'),
      el('button', { type: 'button', dataset: { thmClose: true } }, 'Done'),
    ];
    const dlg = el(
      'dialog',
      { class: 'thm', id: 'theme-dialog', attrs: { 'aria-labelledby': 'thm-title' } },
      el('div', { class: 'thm-head' }, el('h2', { id: 'thm-title' }, 'Theme'), closers[0]),
      el(
        'div',
        { class: 'thm-body' },
        el('div', { class: 'thm-row' }, el('label', { htmlFor: 'thm-mode' }, 'Mode'), sel.mode, deviceHint),
        el(
          'div',
          { class: 'thm-row' },
          el('label', { htmlFor: 'thm-style' }, 'Style'),
          sel.style,
          el(
            'div',
            { class: 'thm-sw', attrs: { 'aria-hidden': 'true' } },
            ['bg', 'panel', 'card', 'accent', 'fg'].map((v) => sw(v)),
            el('span', { class: 'gap' }),
            swatches.map((v) => sw('f-' + v, true)),
          ),
        ),
        el(
          'div',
          { class: 'thm-row' },
          el('label', { htmlFor: 'thm-vision' }, 'Colour vision'),
          sel.vision,
          el('p', { class: 'thm-hint', id: 'thm-vision-hint' }, 'Moves the step-kind and state colours further apart. The page, text and buttons keep the style.'),
        ),
      ),
      el('div', { class: 'thm-foot' }, status, reset, closers[1]),
    );
    document.body.appendChild(dlg);
    const device = window.matchMedia('(prefers-color-scheme: dark)');
    const server = served(root);
    let look = read(root);
    // Each save waits for the one before it, so the last change is the one
    // that stays.
    let saving: Promise<void> = Promise.resolve();

    const paint = (): void => {
      apply(root, look);
      for (const c of choices) sel[c].value = look[c];
      deviceHint.textContent = hint(look.mode, device.matches);
    };
    const say = (state: string, text: string): void => {
      status.dataset.state = state;
      status.textContent = text;
    };
    const savedSay = (): void => {
      if (server) say('saved', 'Saved to ~/.looprail/config.toml');
      else say('saved', 'Saved in this browser');
    };
    const keep = (): void => {
      try {
        for (const c of choices) {
          if (look[c] === defaults[c]) localStorage.removeItem(stores[c]);
          else localStorage.setItem(stores[c], look[c]);
        }
        savedSay();
      } catch {
        say('error', refused('this browser keeps no storage for the page'));
      }
    };
    const post = async (sent: Look): Promise<void> => {
      try {
        const res = await fetch('reply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reply: 'theme', set: sent }) });
        const body: unknown = await res.json().catch(() => ({}));
        const error = looprail.dom.isRecord(body) && typeof body.error === 'string' ? body.error : '';
        if (res.ok) savedSay();
        else say('error', refused(error || 'the server answered ' + res.status));
      } catch {
        say('error', refused('the run’s server did not answer'));
      }
    };
    const save = (): void => {
      if (!server) return keep();
      say('saving', 'Saving…');
      const sent = { ...look };
      saving = saving.then(() => post(sent));
    };
    const place = (): void => {
      const r = opener.getBoundingClientRect();
      dlg.style.setProperty('--thm-top', Math.round(r.bottom + 8) + 'px');
      dlg.style.setProperty('--thm-right', Math.max(12, Math.round(document.documentElement.clientWidth - r.right)) + 'px');
    };
    const dialog = looprail.kit.headerDialog(opener, dlg);
    opener.addEventListener('click', () => {
      look = read(root);
      paint();
      place();
      dialog.open();
      sel.mode.focus();
    });
    for (const button of closers) button.addEventListener('click', dialog.close);
    reset.addEventListener('click', () => {
      look = { ...defaults };
      paint();
      save();
    });
    for (const c of choices) {
      sel[c].addEventListener('change', () => {
        look = normal({ ...look, [c]: sel[c].value });
        paint();
        save();
      });
    }
    device.addEventListener('change', () => {
      deviceHint.textContent = hint(look.mode, device.matches);
    });
    window.addEventListener('resize', () => {
      if (dlg.open) place();
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  }
}
