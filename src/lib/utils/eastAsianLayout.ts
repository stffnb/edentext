// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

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

// The three as a style or run states them: false, 0 and 'none' switch a style's off, null
// leaves the style's in force (styleSheet.ts TextProps, the TextStyle attrs).
// textCombineId names the combined group a run belongs to (DOCX w:id), so adjacent runs a
// file keeps apart stay two groups; without one, adjacent runs combined alike are one.
export type EastAsianProps = { textCombine?: TextCombine | false | null; textCombineId?: number | null; textRotation?: 0 | 90 | 270 | null; textRotationFit?: boolean | null; textAnimation?: TextAnimation | null };

export function textCombineIdOf(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) ? n : null;
}

export function textCombineOf(v: unknown): TextCombine | false | null {
  return v === false || v === 'false' ? false : isTextCombine(v) ? v : null;
}

export function textRotationOf(v: unknown): 0 | 90 | 270 | null {
  const n = typeof v === 'string' && v.trim() !== '' ? parseFloat(v) : v;
  return n === 0 ? 0 : normalizeTextRotation(n);
}

// ODF's attributes for them; an off value is written so it overrules a style.
export function eastAsianToOdf(t: EastAsianProps): Record<string, string> {
  const out: Record<string, string> = {};
  const combine = textCombineOf(t.textCombine);
  if (combine === false) out['style:text-combine'] = 'none';
  else if (combine) {
    out['style:text-combine'] = 'lines';
    const [open, close] = combineChars(combine);
    if (open) Object.assign(out, { 'style:text-combine-start-char': open, 'style:text-combine-end-char': close });
    // ODF has no group id: it rides this editor's own attribute, which LibreOffice ignores.
    const id = textCombineIdOf(t.textCombineId);
    if (id != null) out['edentext:text-combine-id'] = String(id);
  }
  const rot = textRotationOf(t.textRotation);
  if (rot === 0) out['style:text-rotation-angle'] = '0';
  else if (rot) Object.assign(out, { 'style:text-rotation-angle': String(rot), 'style:text-rotation-scale': t.textRotationFit ? 'line-height' : 'fixed' });
  if (isTextAnimation(t.textAnimation)) {
    out['style:text-blinking'] = String(t.textAnimation !== 'none');
    if (t.textAnimation !== 'none' && t.textAnimation !== 'blinkBackground') out['edentext:text-animation'] = t.textAnimation;
  }
  return out;
}

// What ODF properties state of them, null where they leave one open.
export function eastAsianFromOdf(props: Record<string, string | undefined>): EastAsianProps {
  const out: EastAsianProps = {};
  const c = props['style:text-combine'];
  if (c === 'lines') {
    out.textCombine = combineFromChars(props['style:text-combine-start-char'], props['style:text-combine-end-char']);
    const id = textCombineIdOf(props['edentext:text-combine-id']);
    if (id != null) out.textCombineId = id;
  } else if (c === 'none') out.textCombine = false;
  const rot = textRotationOf(props['style:text-rotation-angle']);
  if (rot != null) {
    out.textRotation = rot;
    if (rot) out.textRotationFit = props['style:text-rotation-scale'] !== 'fixed';
  }
  const blink = props['style:text-blinking'];
  if (blink === 'true') {
    const kind = props['edentext:text-animation'];
    out.textAnimation = isTextAnimation(kind) && kind !== 'none' ? kind : 'blinkBackground';
  } else if (blink === 'false') out.textAnimation = 'none';
  return out;
}

// DOCX's two elements for them: w:eastAsianLayout states combine and rotation together, as
// one property, so either being stated writes both; DOCX has one rotation, 270° goes as it.
export function eastAsianToDocx(t: EastAsianProps): { n: string; a: Record<string, string> }[] {
  const out: { n: string; a: Record<string, string> }[] = [];
  if (isTextAnimation(t.textAnimation)) out.push({ n: 'effect', a: { val: t.textAnimation } });
  const combine = textCombineOf(t.textCombine);
  const rot = textRotationOf(t.textRotation);
  if (combine != null || rot != null) {
    out.push({ n: 'eastAsianLayout', a: {
      ...(combine ? { combine: '1', ...(combine !== 'none' ? { combineBrackets: combine } : {}) } : combine === false ? { combine: '0' } : {}),
      ...(combine && textCombineIdOf(t.textCombineId) != null ? { id: String(t.textCombineId) } : {}),
      ...(rot ? { vert: '1', ...(t.textRotationFit ? { vertCompress: '1' } : {}) } : rot === 0 ? { vert: '0' } : {}),
    } });
  }
  return out;
}

type Halves = { combine: TextCombine | null; rot: 90 | 270 | null; fit: boolean };
const halvesKey = (h: Halves) => `${h.combine}|${h.rot}|${h.rot ? h.fit : ''}`;

// What a layer writes to DOCX, given the layers under it nearest first (a run's character
// and paragraph style; a style's parent): the model takes each half from its nearest layer,
// DOCX the whole w:eastAsianLayout of the nearest stating either, so a layer stating one
// half, or any whose DOCX reading would differ, writes the other half resolved from below.
export function eastAsianForDocx<T extends EastAsianProps>(own: T, below: EastAsianProps[]): T {
  const layers = [own, ...below];
  const states = (l: EastAsianProps) => textCombineOf(l.textCombine) != null || textRotationOf(l.textRotation) != null;
  const rotLayer = layers.find((l) => textRotationOf(l.textRotation) != null);
  const model: Halves = {
    combine: layers.map((l) => textCombineOf(l.textCombine)).find((v) => v != null) || null,
    rot: normalizeTextRotation(rotLayer?.textRotation), fit: !!rotLayer?.textRotationFit,
  };
  const docx = layers.find(states);
  const docxHalves: Halves = { combine: textCombineOf(docx?.textCombine) || null, rot: normalizeTextRotation(docx?.textRotation), fit: !!docx?.textRotationFit };
  if (!states(own) && halvesKey(model) === halvesKey(docxHalves)) return own;
  // The element switches off what it leaves out; with both off it still overrules below.
  const out: T = { ...own, textCombine: model.combine, textRotation: model.rot, textRotationFit: model.rot ? model.fit : null };
  if (!model.combine && !model.rot && below.some(states)) out.textCombine = false;
  return out;
}
