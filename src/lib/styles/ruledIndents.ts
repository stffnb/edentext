// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A document that keeps its side rules inside the indents, written in a format that draws
// them outside (storage/rulesOutside.ts): the indents take the rule and its space, so rule
// and text stay where they are.

import { padOn, parseBorderAttr } from '../editor/extensions/tableCellBorders';
import { outlineLevelAt } from './outlineNumbering';
import { drawnNoteHang } from '../utils/noteParagraph';
import { headingStyleName, resolveStyle, type StyleSheet } from './styleSheet';

type Box = Record<string, unknown>;
type JsonNode = { type?: string; attrs?: Box; content?: JsonNode[] };

const SIDES = [['Left', 'indent'], ['Right', 'indentRight']] as const;
const BLOCKS = new Set(['paragraph', 'heading', 'note']);
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;

/** What a box's rule on one side takes with its space, in cm. */
function ruleCm(box: Box, side: 'Left' | 'Right'): number {
  const rule = parseBorderAttr(box[`border${side}`] as string | null);
  return rule && rule !== 'none' ? ((rule.widthPt + padOn(box.borderPadding, `border${side}`)) * 2.54) / 72 : 0;
}

// `own` over what it inherits, null and undefined standing for "not set here".
const over = (base: Box, own: Box): Box => ({ ...base, ...Object.fromEntries(Object.entries(own).filter(([, v]) => v != null)) });

// The indents `own` needs so that it lands where the old ones put it, over the moved `after`.
function moved(own: Box, before: Box, after: Box, rtl: boolean): Box | null {
  const full = over(before, own);
  let out: Box | null = null;
  for (const [side, key] of SIDES) {
    const edge = rtl ? (side === 'Left' ? 'Right' : 'Left') : side;
    const by = ruleCm(full, edge);
    if ((!by && !ruleCm(before, edge)) || full[`${key}Chars`] != null) continue;
    const want = Math.round(((Number(full[key]) || 0) + by) * 1e4) / 1e4;
    if (own[key] == null && Math.abs(want - (Number(after[key]) || 0)) < 1e-4) continue;
    (out ??= {})[key] = want;
  }
  return out;
}

/** The parts of a document (body, zones) and its styles with every ruled block's indents moved:
 *  for a format that draws the rules outside. */
export function moveRuledIndents<T extends unknown[]>(parts: T, sheet: StyleSheet, rtl = false): [T, StyleSheet] {
  const paragraph = { ...sheet.paragraph };
  const next: StyleSheet = { ...sheet, paragraph };
  const done = new Set<string>();
  const move = (name: string) => {
    const style = sheet.paragraph[name];
    if (!style || done.has(name)) return;
    done.add(name);
    const parent = style.parent && sheet.paragraph[style.parent] ? style.parent : null;
    if (parent) move(parent);
    // A numbered heading's indent is its level's.
    if (style.para.indent == null && style.outlineLevel && outlineLevelAt(sheet.outline, style.outlineLevel)?.indentCm) return;
    const patch = moved(style.para, parent ? resolveStyle(sheet, parent).para : {}, parent ? resolveStyle(next, parent).para : {}, rtl);
    if (patch) paragraph[name] = { ...style, para: { ...style.para, ...patch } };
  };
  Object.keys(sheet.paragraph).forEach(move);

  const walk = (v: unknown, listed = false): unknown => {
    if (Array.isArray(v)) {
      const items = v.map((x) => walk(x, listed));
      return items.some((x, i) => x !== v[i]) ? items : v;
    }
    if (!isRecord(v)) return v;
    const node = v as JsonNode;
    let result: Record<string, unknown> = v;
    for (const [k, child] of Object.entries(v)) {
      if (k === 'attrs' || !child || typeof child !== 'object') continue;
      const to = walk(child, node.type === 'listItem' || (listed && !/^(tableCell|tableHeader|textBox)$/.test(node.type ?? '')));
      if (to !== child) result = { ...result, [k]: to };
    }
    if (!BLOCKS.has(node.type ?? '') || !node.attrs) return result;
    // A list item's indent belongs to its list.
    if (listed && node.attrs.indent == null) return result;
    const name = (node.attrs.styleName as string | null) || (node.type === 'heading' ? headingStyleName(Number(node.attrs.level) || 1) : null);
    const style = resolveStyle(sheet, name).para;
    // A note's drawn hang counts as its own, else the moved indent would stand in its place.
    const hang = node.type === 'note' ? drawnNoteHang(node.attrs, style) : {};
    const patch = moved({ ...node.attrs, ...hang }, style, resolveStyle(next, name).para, node.attrs.dir ? node.attrs.dir === 'rtl' : rtl);
    return patch ? { ...result, attrs: { ...node.attrs, ...hang, ...patch } } : result;
  };
  return [parts.map((p) => walk(p)) as T, next];
}
