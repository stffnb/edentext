// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// How the glyphs' accent parts are coloured (TINTS in ribbon/icons.ts): the Office-like
// palette, the user's accent colour, or none. 'colorful' is stored as nothing; the choice
// is an attribute on <html> that global.css keys off, so every chrome and popover follows.

import { featureOn } from '../features';
import { prefs, onRestored } from './prefs';

const KEY = 'edentext-icon-colors';
export const ICON_COLOR_MODES = ['colorful', 'monochrome', 'accent'] as const;
export type IconColorMode = (typeof ICON_COLOR_MODES)[number];

function load(): IconColorMode {
  const saved = prefs.getItem(KEY);
  return (ICON_COLOR_MODES as readonly string[]).includes(saved ?? '') ? (saved as IconColorMode) : 'colorful';
}

let current = $state(load());

/** The mode in effect: plain glyphs while the `iconAccents` feature is off, whatever is stored. */
export function iconColors(): IconColorMode { return featureOn('iconAccents') ? current : 'monochrome'; }

export function setIconColors(mode: IconColorMode): void {
  current = mode;
  if (mode === 'colorful') prefs.removeItem(KEY);
  else prefs.setItem(KEY, mode);
  applyIconColors();
}

export function applyIconColors(): void {
  const root = document.documentElement;
  // 'plain' is the look before the accents: plain glyphs, the text-effects letter in the accent.
  const mode = featureOn('iconAccents') ? current : 'plain';
  if (mode === 'colorful') root.removeAttribute('data-icon-colors');
  else root.setAttribute('data-icon-colors', mode);
}

onRestored(KEY, () => { current = load(); applyIconColors(); });
