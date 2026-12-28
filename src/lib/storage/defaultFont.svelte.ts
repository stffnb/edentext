// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The font a new document's default paragraph style starts with (Word's "Set As Default",
// LibreOffice's Options ▸ Writer ▸ Basic Fonts). An app setting, not a document's: it is
// written into the new document's style, so the file carries it like any style font.

import { DEFAULT_STYLE, builtinStyleSheet, type StyleSheet } from '../styles/styleSheet';
import { prefs, onRestored } from './prefs';

const KEY = 'edentext-default-font';

export type DefaultFont = { fontFamily?: string; fontSizePt?: number };

export function loadDefaultFont(): DefaultFont {
  try {
    const v = JSON.parse(prefs.getItem(KEY) ?? '{}') as DefaultFont;
    return {
      ...(typeof v.fontFamily === 'string' && v.fontFamily.trim() ? { fontFamily: v.fontFamily.trim() } : {}),
      ...(typeof v.fontSizePt === 'number' && v.fontSizePt >= 1 && v.fontSizePt <= 400 ? { fontSizePt: v.fontSizePt } : {}),
    };
  } catch {
    return {};
  }
}

let current = $state(loadDefaultFont());

export function defaultFont(): DefaultFont {
  return current;
}

// An empty name or size goes back to the built-in one.
export function setDefaultFont(next: DefaultFont): void {
  const family = next.fontFamily?.trim();
  const size = next.fontSizePt && next.fontSizePt >= 1 && next.fontSizePt <= 400 ? Math.round(next.fontSizePt * 2) / 2 : undefined;
  current = { ...(family ? { fontFamily: family } : {}), ...(size ? { fontSizePt: size } : {}) };
  try {
    if (family || size) prefs.setItem(KEY, JSON.stringify(current));
    else prefs.removeItem(KEY);
  } catch { /* quota or disabled */ }
}

// The built-in sheet a new document starts from, its default style in the chosen font.
export function newDocumentStyleSheet(): StyleSheet {
  const sheet = builtinStyleSheet();
  const std = sheet.paragraph[DEFAULT_STYLE];
  if (std) std.text = { ...std.text, ...current };
  return sheet;
}

onRestored(KEY, () => { current = loadDefaultFont(); });
