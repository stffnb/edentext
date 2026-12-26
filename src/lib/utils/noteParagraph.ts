// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The paragraph properties a note's paragraph (`note`, extensions/notes.ts) carries of its
// own, beside its style: what the importers read onto it and the exporters write back.
export const NOTE_PARA_ATTRS = [
  'textAlign', 'spaceBefore', 'spaceAfter', 'lineHeight', 'contextualSpacing', 'indent', 'indentFirst', 'indentRight',
  'tabStops', 'keepNext', 'keepLines', 'widowControl', 'dir',
  'backgroundColor', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft', 'borderPadding', 'borderJoin', 'docxParaRaw',
] as const;

type Attrs = Record<string, unknown>;

/** The hang the editor draws for a note with no indent of its own or its style's. */
export const NOTE_HANG_CM = 0.6;

/** Whether the note states its own left and first-line indent, which come as a pair. */
export const ownNoteIndent = (a: Attrs | undefined): boolean => a?.indent != null || a?.indentFirst != null;

/** The hang a note is drawn with where neither it nor its style (`para`) names an indent; a file states it. */
export const drawnNoteHang = (a: Attrs | undefined, para: { indent?: unknown; indentFirst?: unknown } | null | undefined): Attrs =>
  para && !para.indent && !para.indentFirst && !ownNoteIndent(a) ? { indent: NOTE_HANG_CM, indentFirst: -NOTE_HANG_CM } : {};

/** Whether the note's mark hangs in its indent: the editor then draws the gap after it, else the text's own tab does. */
export const noteMarkHangs = (a: Attrs | undefined): boolean => !ownNoteIndent(a) || Number(a?.indentFirst ?? 0) < 0;

/** The note's own properties, empty where it has none. Both halves of the indent are stated: 0 overrides the style's hang. */
export function noteParaAttrs(a: Attrs | undefined): Attrs {
  const out: Attrs = {};
  for (const k of NOTE_PARA_ATTRS) if (a?.[k] != null) out[k] = a[k];
  if (ownNoteIndent(a)) { out.indent ??= 0; out.indentFirst ??= 0; }
  return out;
}

/** A left and first-line indent in cm as a note's attrs; none where they are what its style gives.
 *  A note at the margin always says so, or it would be drawn with the stock hang. */
export function noteIndentPair(own: { left: number; first: number }, style: { left: number; first: number }): Attrs {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.02;
  const cm = (v: number) => Math.round(v * 100) / 100;
  if (near(own.left, 0) && near(own.first, 0)) return { indent: 0, indentFirst: 0 };
  return near(own.left, style.left) && near(own.first, style.first) ? {} : { indent: cm(own.left), indentFirst: cm(own.first) };
}
