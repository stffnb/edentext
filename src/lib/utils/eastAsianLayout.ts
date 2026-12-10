// Run properties from East Asian typesetting and text animation, shared by the editor, the
// importers and both exports: two lines in one (DOCX w:eastAsianLayout w:combine, ODF
// style:text-combine="lines"), rotated text (w:vert, style:text-rotation-angle) and
// animated text (DOCX w:effect, ODF's yes/no style:text-blinking).

export type TextCombine = 'none' | 'round' | 'square' | 'angle' | 'curly';
const BRACKETS: Record<Exclude<TextCombine, 'none'>, [string, string]> = {
  round: ['(', ')'], square: ['[', ']'], angle: ['<', '>'], curly: ['{', '}'],
};

export function isTextCombine(v: unknown): v is TextCombine {
  return v === 'none' || (typeof v === 'string' && Object.hasOwn(BRACKETS, v));
}

// The bracket pair round combined lines, empty for none.
export function combineChars(v: TextCombine): [string, string] {
  return v === 'none' ? ['', ''] : BRACKETS[v];
}

// ODF names any characters; DOCX has four pairs. A pair of the four keeps its kind, any
// other bracket reads as round, as LibreOffice exports it.
export function combineFromChars(open: string | undefined | null, close: string | undefined | null): TextCombine {
  if (!open && !close) return 'none';
  for (const [k, [o, c]] of Object.entries(BRACKETS)) if (open === o || (!open && close === c)) return k as TextCombine;
  return 'round';
}

// Rotation in degrees counter-clockwise, as ODF counts it; 0 is none.
export function normalizeTextRotation(v: unknown): 90 | 270 | null {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return n === 90 || n === 270 ? n : null;
}

export const TEXT_ANIMATIONS = ['blinkBackground', 'lights', 'antsBlack', 'antsRed', 'shimmer', 'sparkle', 'none'] as const;
export type TextAnimation = (typeof TEXT_ANIMATIONS)[number];
export function isTextAnimation(v: unknown): v is TextAnimation {
  return typeof v === 'string' && (TEXT_ANIMATIONS as readonly string[]).includes(v);
}
