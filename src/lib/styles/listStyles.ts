// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Named list styles, the fourth family — LibreOffice's Listenformatvorlagen / Word's
// numbering styles. A style defines up to MAX_LIST_LEVELS levels; a list node's own
// attrs (bulletChar, listStyleType, indent, markerAlign, hanging, markerSuffix) still
// override its level.

import { defaultBulletChar } from '../utils/bulletListTypes';
import { chainFormatKey, chainLevels, chainNumFormat, chainOf, chainTopKey, formatOrdinal, NO_NUMBER, numAffixes, orderedTypeDef, ownChain, type OrderedListType } from '../utils/orderedListTypes';
import type { MarkerFormat } from '../editor/extensions/listMarker';

// One level. `indentCm` is this level's extra step past the level above (signed),
// the same relative model the node attr uses; absolute margins are derived.
export type ListLevelStyle = {
  kind: 'bullet' | 'number';
  bulletChar?: string;
  numType?: Exclude<OrderedListType, 'multilevel'>;
  indentCm?: number;
  markerAlign?: 'right';
  // The label's hang left of the text (cm) and what follows it, as on a list node.
  hanging?: number;
  markerSuffix?: 'space' | 'nothing';
  startAt?: number;
  /** What the DOCX level said that nothing here shows (utils/docxLevel.ts). */
  docx?: string;
  // A number level's own label text around the number ("Step 1:"); a suffix only where it
  // is not the type's own (a chain's is "."), as on a list node.
  numPrefix?: string;
  numSuffix?: string;
  // The levels a chain's label shows where not all (ownChain); its own alone counts in `numType`.
  numChain?: string;
  // What the level shows on top of a chain, and in a chain's labels, where not digits.
  chainTop?: OrderedListType;
  chainFormat?: OrderedListType;
  // The label's own font, size, weight, slant and colour (ODF's text style and text
  // properties on the level), over the item's first portion as a list's `markerFormat` is.
  marker?: Partial<MarkerFormat>;
};

export type ListStyle = {
  name: string;
  builtin?: boolean;
  // Every number level shows the parent chain (ODF text:display-levels, DOCX "%1.%2.").
  multilevel?: boolean;
  levels: ListLevelStyle[]; // levels[0] = depth 1
};

/** The label one item of a level (1-based depth) shows: the previews' and pickers' text,
 *  with the level's own text around the number. */
export function listLevelMarker(s: ListStyle, depth: number): string {
  const def = s.levels[depth - 1];
  if (def?.kind === 'bullet') return def.bulletChar ?? '\u2022';
  if (levelInChain(s, depth)) {
    const top = depth === 1 ? def?.chainTop : undefined;
    const { prefix, suffix } = numAffixes(def, orderedTypeDef(top ?? 'decimal'));
    return prefix + (ownChain(def?.numChain, depth) ?? chainOf(1, depth))
      .replace(/%(\d+)%/g, (_, l) => formatOrdinal(1, chainNumFormat(top ?? s.levels[l - 1]?.chainFormat))) + suffix;
  }
  const type = orderedTypeDef(def?.numType ?? 'decimal');
  const { prefix, suffix } = numAffixes(def, type);
  return prefix + formatOrdinal(def?.startAt ?? 1, type.numFormat) + suffix;
}

export const MAX_LIST_LEVELS = 10; // ODF's ceiling; the DOCX writer emits the first 9
// The deepest level a .docx numbers (w:ilvl 0–8), and so the deepest the editor indents to.
export const DOCX_LIST_LEVELS = 9;

type ListJson = { type: string; content?: ListJson[] };
const isListJson = (n: ListJson) => n.type === 'bulletList' || n.type === 'orderedList';

// An item at the last level, its sub-lists' items lifted to follow it on that level.
function flatItems(item: ListJson, max: number): ListJson[] {
  const out: ListJson[] = [{ ...item, content: [] }];
  for (const b of item.content ?? []) {
    if (isListJson(b)) out.push(...(b.content ?? []).flatMap((i) => flatItems(i, max)));
    else out[out.length - 1].content!.push(clampListLevels(b, max));
  }
  return out.filter((i) => i.content!.length);
}

/** The document with every list nested past `max` levels moved up onto the last one,
 *  as a format with `max` levels shows it; a box's or a cell's lists count from 1 again. */
export function clampListLevels<T extends ListJson>(node: T, max: number, level = 0): T {
  if (!node.content?.length) return node;
  if (!isListJson(node)) return { ...node, content: node.content.map((c) => clampListLevels(c, max, node.type === 'listItem' ? level : 0)) };
  return { ...node, content: level + 1 < max ? node.content.map((item) => clampListLevels(item, max, level + 1)) : node.content.flatMap((item) => flatItems(item, max)) };
}

// A depth past the defined levels falls back to the depth-cycle default, like the
// exporters' modulo geometry; depth is 1-based.
export function listLevelOf(style: ListStyle | null | undefined, depth: number): ListLevelStyle | null {
  return style?.levels[depth - 1] ?? null;
}

/** Whether a style's level shows its chain: one of a multilevel style, but for a level
 *  without a number or with its own number alone. */
export function levelInChain(style: ListStyle, depth: number): boolean {
  const def = listLevelOf(style, depth);
  const chain = ownChain(def?.numChain, depth);
  return !!style.multilevel && def?.numType !== NO_NUMBER && !(depth > 1 && chain && chainLevels(chain).length === 1);
}

// What a list node at `depth` renders under `style` after its own attrs: node attr ??
// style level ?? null (= the depth-cycle default the walk resolves). Single source of
// truth for the decoration walk, both exporters and both importers' suppression.
export type EffectiveListLevel = {
  // What this depth renders. The node's own marker attr keeps its species; otherwise a
  // defined style level decides — in ODF the list style alone says what a depth shows,
  // whichever element the editor holds. Past the levels, the species' own cycle.
  kind: 'bullet' | 'number';
  bulletChar: string | null; // set only for kind 'bullet'; null = the depth-cycle char
  listStyleType: OrderedListType | null; // set only for kind 'number'; null = cycle
  indent: number;
  markerAlign: 'right' | null;
  // The node's own label geometry (cm, signed) and suffix; null = the tab past 0.635cm.
  hanging: number | null;
  markerSuffix: 'space' | 'nothing' | null;
  startAt: number | null;
  // The label text around the number: the node's own, else the style level's; null = the type's.
  numPrefix: string | null;
  numSuffix: string | null;
  // The levels the label shows where not the default ones: the node's own, else the style level's.
  numChain: string | null;
  // What the level itself shows on top of a chain, and what a chain's labels show of it (null = digits).
  chainTop: OrderedListType | null;
  chainFormat: OrderedListType | null;
  // What the level carries from a DOCX (utils/docxLevel.ts): its label's own tab stop.
  docx: string | null;
};

export function effectiveListLevel(
  attrs: Record<string, unknown> | null | undefined,
  ordered: boolean,
  style: ListStyle | null | undefined,
  depth: number,
): EffectiveListLevel {
  const level = listLevelOf(style, depth);
  const a = attrs ?? {};
  // A list saying which levels it shows is a chain's, whatever is around it.
  const nodeChain = ordered && (!a.listStyleType || a.listStyleType === 'multilevel') ? ownChain(a.numChain, depth) : null;
  const own = (ordered ? a.listStyleType ?? (nodeChain && 'multilevel') : a.bulletChar) as string | null | undefined;
  const kind: 'bullet' | 'number' = own || !level ? (ordered ? 'number' : 'bullet') : level.kind;
  const styled = !own && level != null; // the style level governs this depth
  let bulletChar: string | null = null;
  let listStyleType: OrderedListType | null = null;
  if (kind === 'bullet') {
    bulletChar = own ? (own as string) : styled ? level?.bulletChar ?? '•' : null;
  } else if (own) {
    listStyleType = own as OrderedListType;
  } else if (style && levelInChain(style, depth)) {
    listStyleType = 'multilevel';
  } else if (styled) {
    listStyleType = level?.numType ?? 'decimal';
  }
  return {
    kind,
    bulletChar,
    listStyleType,
    indent: typeof a.indent === 'number' ? a.indent : (level?.indentCm ?? 0),
    markerAlign: (a.markerAlign as 'right' | null) ?? (level?.markerAlign ?? null),
    hanging: typeof a.hanging === 'number' ? a.hanging : (level?.hanging ?? null),
    markerSuffix: a.markerSuffix === 'space' || a.markerSuffix === 'nothing' ? a.markerSuffix : (level?.markerSuffix ?? null),
    startAt: kind === 'number' && styled ? level?.startAt ?? null : null,
    numChain: listStyleType === 'multilevel' ? nodeChain ?? (styled ? ownChain(level?.numChain, depth) : null) : null,
    chainTop: listStyleType !== 'multilevel' ? null : styled ? (depth === 1 && level?.chainTop) || null : chainTopKey(a),
    chainFormat: kind !== 'number' ? null : chainFormatKey(a.chainFormat) ?? (styled ? level?.chainFormat ?? null : null),
    docx: (a.docxLevel as string | null) ?? level?.docx ?? null,
    ...affixesOf(a, kind === 'number' && styled ? level : null),
  };
}

// A node's own affixes go as a pair, the one it leaves unset being the type's.
function affixesOf(a: Record<string, unknown>, level: ListLevelStyle | null): { numPrefix: string | null; numSuffix: string | null } {
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  if (str(a.numPrefix) != null || str(a.numSuffix) != null) return { numPrefix: str(a.numPrefix), numSuffix: str(a.numSuffix) };
  return { numPrefix: level?.numPrefix ?? null, numSuffix: level?.numSuffix ?? null };
}

// Absolute left margin of a level (1-based): one 1.27cm step per level plus each
// level's own extra, the sum both file formats store.
export const LIST_LEVEL_STEP_CM = 1.27;

export function listStyleMarginCm(style: ListStyle, depth: number): number {
  let cm = 0;
  for (let d = 1; d <= depth; d++) cm += LIST_LEVEL_STEP_CM + (listLevelOf(style, d)?.indentCm ?? 0);
  return cm;
}

type JsonNode = { type?: string; attrs?: Record<string, unknown> | null; content?: JsonNode[] };

// Whether any list node in the subtree carries direct formatting over the style —
// then the export keeps the fully resolved automatic style and drops the name (ODF
// list styles have no parent chain to hang an override on). `start` is content, not
// formatting: a split list's continuation must not count.
export function listStyleOverridden(list: JsonNode): boolean {
  if (list.type === 'bulletList' || list.type === 'orderedList') {
    const a = list.attrs ?? {};
    if (a.bulletChar || a.bulletImage || a.markerFormat || a.listStyleType || a.markerAlign || a.markerSuffix || typeof a.numPrefix === 'string' || typeof a.numSuffix === 'string' || a.numChain || a.chainFormat || typeof a.hanging === 'number' || (typeof a.indent === 'number' && a.indent !== 0)) return true;
  }
  return (list.content ?? []).some(listStyleOverridden);
}

// The default marker a style level would need to differ from before it must be written
// out — mirrors bulletCharAttr/orderedTypeAttr for the per-depth cycles.
export function defaultLevelBullet(depth: number): string {
  return defaultBulletChar(depth - 1);
}

export function builtinListStyles(): Record<string, ListStyle> {
  const out: Record<string, ListStyle> = {};
  for (const s of LIST_BUILTINS) out[s.name] = structuredClone(s);
  return out;
}

const num = (numType: Exclude<OrderedListType, 'multilevel'>, markerAlign?: 'right'): ListLevelStyle =>
  markerAlign ? { kind: 'number', numType, markerAlign } : { kind: 'number', numType };
const bul = (bulletChar: string): ListLevelStyle => ({ kind: 'bullet', bulletChar });

// `head` levels first, then `tail` repeated until MAX_LIST_LEVELS are filled.
const ladder = (head: ListLevelStyle[], tail: ListLevelStyle[]): ListLevelStyle[] =>
  Array.from({ length: MAX_LIST_LEVELS }, (_, i) =>
    structuredClone(i < head.length ? head[i] : tail[(i - head.length) % tail.length]));

// The gallery: outline chains, kind mixes and a bullet ladder the depth cycle can't
// produce — plus that cycle itself as Numbering 1.a.i, the way back after a switch.
// All keep the plain 1.27cm step per level (no indentCm), like an unstyled list.
const LIST_BUILTINS: ListStyle[] = [
  { name: 'Outline I.A.1', builtin: true,
    levels: ladder([num('upper-roman', 'right'), num('upper-alpha')],
      [num('decimal'), num('lower-alpha-paren'), num('lower-roman-paren')]) },
  { name: 'Outline A.I.1', builtin: true,
    levels: ladder([num('upper-alpha'), num('upper-roman', 'right')],
      [num('decimal'), num('lower-alpha-paren'), num('lower-roman-paren')]) },
  { name: 'Numbering 1.a.i', builtin: true,
    levels: ladder([], [num('decimal'), num('lower-alpha'), num('lower-roman')]) },
  { name: 'Numbering with Bullets', builtin: true,
    levels: ladder([num('decimal')], [bul('–'), bul('◦'), bul('▪')]) },
  { name: 'Diamond Bullets', builtin: true,
    levels: ladder([], [bul('❖'), bul('➢'), bul('▪')]) },
  { name: 'Checklist', builtin: true,
    levels: ladder([bul('✓')], [bul('–'), bul('◦')]) },
];
