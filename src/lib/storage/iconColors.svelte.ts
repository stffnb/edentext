// How the glyphs' accent parts are coloured (TINTS in ribbon/icons.ts): the Office-like
// palette, the user's accent colour, or none. 'colorful' is stored as nothing; the choice
// is an attribute on <html> that global.css keys off, so every chrome and popover follows.

const KEY = 'edentext-icon-colors';
export const ICON_COLOR_MODES = ['colorful', 'monochrome', 'accent'] as const;
export type IconColorMode = (typeof ICON_COLOR_MODES)[number];

function load(): IconColorMode {
  const saved = localStorage.getItem(KEY);
  return (ICON_COLOR_MODES as readonly string[]).includes(saved ?? '') ? (saved as IconColorMode) : 'colorful';
}

let current = $state(load());

export function iconColors(): IconColorMode { return current; }

export function setIconColors(mode: IconColorMode): void {
  current = mode;
  if (mode === 'colorful') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, mode);
  applyIconColors();
}

export function applyIconColors(): void {
  const root = document.documentElement;
  if (current === 'colorful') root.removeAttribute('data-icon-colors');
  else root.setAttribute('data-icon-colors', current);
}
