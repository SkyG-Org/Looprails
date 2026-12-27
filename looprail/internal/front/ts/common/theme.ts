// The Theme button opens a dialog of three choices: the mode (the device's,
// light or dark), the style (one of eleven palettes) and the colour vision
// the kinds and states are moved apart for. A change shows at once, as the
// three attributes of <html> theme.css reads, and is saved at once, with no
// Apply: on a page the server serves, which prints the attributes itself,
// to ~/.looprail/config.toml through a theme reply; on any other, such as a
// page looprail render wrote, in the browser's localStorage, which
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


  // Labels for each choice option, in the same order as values.
  const modeOptions: readonly [string, string][] = [
    ['auto', 'Auto — follow this device'],
    ['light', 'Light'],
    ['dark', 'Dark'],
  ];
  const styleOptions: readonly [string, string][] = [
    ['autumn', 'Autumn — the default'],
    ['hearth', 'Hearth — autumn, warmer'],
    ['oat', 'Oat — autumn, softer'],
    ['ink-and-cream', 'Ink & Cream — higher contrast'],
    ['clay', 'Clay — terracotta'],
    ['moss', 'Moss — olive'],
    ['plum', 'Plum — dusty plum'],
    ['harbour', 'Harbour — slate blue'],
    ['tidewater', 'Tidewater — sea green'],
    ['kingfisher', 'Kingfisher — warm page, cool controls'],
    ['letterpress', 'Letterpress — neutral paper'],
  ];
  const visionOptions: readonly [string, string][] = [
    ['none', 'Standard colours'],
    ['protanopia', 'Protanopia — red-weak'],
    ['deuteranopia', 'Deuteranopia — green-weak'],
    ['tritanopia', 'Tritanopia — blue-weak'],
  ];
  const pageSwatches = ['--bg', '--panel', '--card', '--accent', '--fg'];
  const kindSwatches = [
    '--f-shell',
    '--f-shell-gate',
    '--f-agent',
    '--f-agent-gate',
    '--f-decision-model',
    '--f-human',
    '--f-api',
    '--f-mcp',
    '--f-looprail',
    '--f-wait',
    '--f-inputs',
    '--f-script',
  ];

  // start wires the page's Theme button, when it has one, to a dialog it
  // adds to the body.
  function start(): void {
    const D = looprail.dom;
    const root = document.documentElement;
    const opener = document.getElementById('theme-open');
    if (!opener) return;
    const options = (list: readonly [string, string][]): HTMLOptionElement[] => list.map(([value, label]) => D.el('option', { value }, label));
    const closeX = D.el('button', { class: 'thm-x', type: 'button', 'data-thm-close': true, 'aria-label': 'Close' }, '×');
    const modeSel = D.el('select', { id: 'thm-mode', 'data-thm': 'mode', 'aria-describedby': 'thm-mode-hint' }, options(modeOptions));
    const deviceHint = D.el('p', { class: 'thm-hint', id: 'thm-mode-hint', 'data-thm-device': true });
    const styleSel = D.el('select', { id: 'thm-style', 'data-thm': 'style' }, options(styleOptions));
    const swatches = D.el(
      'div',
      { class: 'thm-sw', 'aria-hidden': 'true' },
      pageSwatches.map((v) => D.el('i', { style: 'background:var(' + v + ')' })),
      D.el('span', { class: 'gap' }),
      kindSwatches.map((v) => D.el('i', { class: 'k', style: 'background:var(' + v + ')' })),
    );
    const visionSel = D.el('select', { id: 'thm-vision', 'data-thm': 'vision', 'aria-describedby': 'thm-vision-hint' }, options(visionOptions));
    const status = D.el('p', { class: 'thm-status', role: 'status', 'data-thm-status': true });
    const resetBtn = D.el('button', { type: 'button', 'data-thm-reset': true }, 'Reset');
    const doneBtn = D.el('button', { type: 'button', 'data-thm-close': true }, 'Done');
    const dlg = D.el(
      'dialog',
      { class: 'thm', id: 'theme-dialog', 'aria-labelledby': 'thm-title' },
      D.frag(
        D.el('div', { class: 'thm-head' }, D.el('h2', { id: 'thm-title' }, 'Theme'), closeX),
        D.el(
          'div',
          { class: 'thm-body' },
          D.el('div', { class: 'thm-row' }, D.el('label', { for: 'thm-mode' }, 'Mode'), modeSel, deviceHint),
          D.el('div', { class: 'thm-row' }, D.el('label', { for: 'thm-style' }, 'Style'), styleSel, swatches),
          D.el(
            'div',
            { class: 'thm-row' },
            D.el('label', { for: 'thm-vision' }, 'Colour vision'),
            visionSel,
            D.el('p', { class: 'thm-hint', id: 'thm-vision-hint' }, 'Moves the step-kind and state colours further apart. The page, text and buttons keep the style.'),
          ),
        ),
        D.el('div', { class: 'thm-foot' }, status, resetBtn, doneBtn),
      ),
    );
    document.body.appendChild(dlg);
    const sel: Record<Choice, HTMLSelectElement> = { mode: modeSel, style: styleSel, vision: visionSel };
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
        const raw: unknown = await res.json().catch(() => ({}));
        const errText = D.isRecord(raw) && typeof raw.error === 'string' ? raw.error : '';
        if (res.ok) savedSay();
        else say('error', refused(errText || 'the server answered ' + res.status));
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
    for (const button of [closeX, doneBtn]) button.addEventListener('click', dialog.close);
    resetBtn.addEventListener('click', () => {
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
