// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Bullet-list marker characters — single source of truth for bulletList.ts (the
// `bulletChar` attr), Toolbar.svelte, editor.css, and the ODT/DOCX import/export.
// All chars here are XML-attribute-safe (no " < > &).

import { isSymbolFont, symbolFontText } from './symbolFonts';

// Default marker per nesting depth (0-based); matches odf-kit's BULLET_CHARS, so a
// default list needs no rewrite on export.
export const DEFAULT_BULLET_CYCLE = ['•', '◦', '▪', '▸', '–', '·'];

export function defaultBulletChar(depth0: number): string {
  return DEFAULT_BULLET_CYCLE[depth0 % DEFAULT_BULLET_CYCLE.length];
}

export interface BulletTypeDef {
  char: string;
  label: string; // tooltip in the picker grid
}

// Curated picker set (Word's bullet library), in menu order.
export const BULLET_TYPES: BulletTypeDef[] = [
  { char: '•', label: 'Disc' },
  { char: '◦', label: 'Circle' },
  { char: '▪', label: 'Square' },
  { char: '❖', label: 'Diamond' },
  { char: '➢', label: 'Arrowhead' },
  { char: '⇨', label: 'Arrow' },
  { char: '✓', label: 'Check' },
  { char: '–', label: 'Dash' },
  { char: '>', label: 'Chevron' },
];

// Attr helper: null (= inherit the default cycle) when the char is empty or equals
// the default for its depth, so round trips don't accrete explicit attrs.
export function bulletCharAttr(char: string | null | undefined, depth0: number): string | null {
  if (!char) return null;
  return char === defaultBulletChar(depth0) ? null : char;
}

// Word bullets are private-use codepoints (U+F0xx) in a symbol font; low byte =
// the glyph index. Unicode equivalents for the common Wingdings/Symbol bullets.
const WINGDINGS_MAP: Record<number, string> = {
  0x6c: '●',
  0x6e: '■',
  0x6f: '□',
  0x71: '❑',
  0x75: '◆',
  0x76: '❖',
  0x9e: '·',
  0x9f: '•',
  0xa1: '○',
  0xa4: '◉',
  0xa7: '▪',
  0xa8: '□',
  0xd8: '➢',
  // The arrows Word's bullet library draws as Wingdings 0xDF–0xE2 and 0xE8.
  0xdf: '←',
  0xe0: '→',
  0xe1: '↑',
  0xe2: '↓',
  0xe8: '➔',
  0xf0: '⇨',
  0xfc: '✓',
};

// Pieces of a tall bracket or integral are no label; the level keeps the default one.
const PIECE = /[\u2320\u2321\u239b-\u23af\u23d0]/;

// Wingdings as the picker's own characters above, any other symbol font by its table.
function symbolMapFor(font: string | null | undefined): Record<number, string> | null {
  if (!isSymbolFont(font)) return null;
  if (/^["']?wingdings["']?$/i.test(font!.trim())) return WINGDINGS_MAP;
  const map: Record<number, string> = {};
  for (let c = 0x21; c <= 0xff; c++) {
    const char = symbolFontText(font, c);
    if (char && !PIECE.test(char)) map[c] = char;
  }
  return map;
}

// A stored bullet back to the private-use code its symbol font addresses it by, as Word and
// LibreOffice write it; null when that font has no glyph mapped to the char.
export function symbolFontChar(char: string, font: string | null | undefined): string | null {
  const map = symbolMapFor(font);
  const code = map && Object.keys(map).find((k) => map[+k] === char);
  return code ? String.fromCharCode(0xf000 | +code) : null;
}

// One marker char (+ its declared font) → the Unicode char to store, or null when
// it can't be represented (unknown symbol glyph → default cycle).
function mapSymbolChar(char: string, font: string | null | undefined): string | null {
  const code = char.charCodeAt(0);
  const isPua = code >= 0xf000 && code <= 0xf0ff;
  const map = symbolMapFor(font);
  // Symbol fonts address glyphs by low byte whether or not the PUA offset is used;
  // a character past that byte is already Unicode.
  if (map && (isPua || code <= 0xff)) return map[code & 0xff] ?? null;
  if (map) return char;
  if (isPua) return null;
  // A soft hyphen as the label is drawn as the hyphen it stands for, never hidden.
  return char === '\u00ad' ? '-' : char;
}

// The first character, with the selector that makes it a coloured emoji.
function firstSign(text: string, font: string | null | undefined): string | null {
  const [, char, emoji] = /^(.)(\ufe0f?)/su.exec(text)!;
  const sign = mapSymbolChar(char, font);
  return sign && sign + emoji;
}

// DOCX w:lvlText + the level's w:rFonts font → Unicode char (null = default).
export function bulletCharFromDocx(lvlText: string | undefined, font: string | undefined): string | null {
  if (!lvlText) return null;
  return firstSign(lvlText, font);
}

/** A whole label's text in its declared font as Unicode; null where a sign has none. */
export function labelTextFromDocx(lvlText: string, font: string | undefined): string | null {
  const chars = [...lvlText].map((c) => mapSymbolChar(c, font));
  return chars.includes(null) ? null : chars.join('');
}

// ODT text:bullet-char + the level def's font name → Unicode char (null = default).
// LibreOffice writes real Unicode chars (pass through); Word-written .odt keeps the
// PUA-plus-symbol-font pattern, which the maps resolve.
export function bulletCharFromOdf(ch: string | null, fontName: string | null): string | null {
  if (!ch) return null;
  return firstSign(ch, fontName);
}
