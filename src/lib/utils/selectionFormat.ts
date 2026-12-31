// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What the selection formats uniformly. Each reader returns the shared value, or its
// own word for a mixed selection ('', undefined for the paragraph properties).
// Framework-free, so a toolbar reads them inside its own reactive wrapper.

import { NodeSelection, type EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { Mark, Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { blockFontSize, DEFAULT_FONT_SIZE } from './fontSize';
import { resolveStyle, type ParaProps, type TextProps } from '../styles/styleSheet';
import { styleSheet } from '../styles/sheet.svelte';
import { blockLangs, blockStyleName, runLangs } from '../editor/extensions/paragraphStyle';
import { styleLayers } from '../editor/styleToggle';
import { ASIAN_SCRIPT_RE } from './script';
import { asianLang, westLang } from '../storage/documentLanguage';
import { emptyPieces } from '../editor/emptyMark';
import { placeIn, selectedBlocks } from '../editor/selectedBlocks';

export const DEFAULT_EDITOR_FONT = 'Liberation Serif';

type MarkedNode = {
  isText: boolean;
  isInline: boolean;
  isAtom: boolean;
  attrs: Record<string, unknown>;
  marks: readonly { type: { name: string }; attrs: Record<string, string> }[];
};

// A node that carries text formatting: a text node, or an inline atom (a date
// field, say) bearing the mark. Selecting such an atom makes a NodeSelection, so
// without this its font, size and colour would all read as the default.
export function bearsMark(node: MarkedNode, markName: string): boolean {
  return node.isText || (node.isInline && node.isAtom && node.marks.some((m) => m.type.name === markName));
}

// What a run's styles give it, in the order the text takes them: its character style, then
// its block's own attrs (`block`), then its paragraph style and table region.
function runSource(marks: readonly Mark[], $pos: ResolvedPos) {
  const { layers, char } = styleLayers(marks, $pos);
  const below = char ? layers.slice(1) : layers;
  const pick = (read: (t: TextProps) => string | undefined) => below.map(read).find(Boolean);
  return { run: marks.find((m) => m.type.name === 'textStyle')?.attrs, char, block: $pos.parent.attrs, pick };
}

// The font the box shows: Chinese, Japanese or Korean text reads its asian font, other
// text the western one, so a selection over both shows a font only where the two agree.
// A run without one shows its character style's, its block's, else the block style's or its
// table region's. At a bare caret the character before it decides.
export function uniformFont(state: EditorState): string {
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  type Src = ReturnType<typeof runSource>;
  const west = ({ run, char, block, pick }: Src) =>
    str(run?.fontFamily) ?? str(char?.fontFamily) ?? str(block.fontFamily) ?? pick((t) => t.fontFamily) ?? DEFAULT_EDITOR_FONT;
  const asian = ({ run, char, block, pick }: Src) =>
    str(run?.fontFamilyAsian) ?? str(run?.fontFamily) ?? str(char?.fontFamilyAsian) ?? str(char?.fontFamily)
    ?? str(block.fontFamilyAsian) ?? str(block.fontFamily) ?? pick((t) => t.fontFamilyAsian ?? t.fontFamily) ?? DEFAULT_EDITOR_FONT;
  const { empty, $head } = state.selection;
  if (empty) {
    const src = runSource(state.storedMarks ?? $head.marks(), $head);
    return ASIAN_SCRIPT_RE.test($head.nodeBefore?.text?.slice(-1) ?? '') ? asian(src) : west(src);
  }
  const fonts = new Set<string>();
  for (const { $from: { pos: from }, $to: { pos: to } } of state.selection.ranges) {
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!bearsMark(node as unknown as MarkedNode, 'textStyle')) return;
      const src = runSource(node.marks, placeIn(state.doc, Math.max(pos, from)));
      const text = node.text?.slice(Math.max(0, from - pos), to - pos) ?? '';
      if (!node.isText || /[^\s]/u.test(text.replace(new RegExp(ASIAN_SCRIPT_RE.source, 'gu'), ''))) fonts.add(west(src));
      if (ASIAN_SCRIPT_RE.test(text)) fonts.add(asian(src));
    });
  }
  // An empty block's paragraph mark is a run of the selection too.
  for (const p of emptyPieces(state)) fonts.add(west(runSource([], p.$pos)));
  return fonts.size > 1 ? '' : [...fonts][0] ?? DEFAULT_EDITOR_FONT;
}

// The size the text shows: the run's, its character style's, its block's own, else its
// paragraph style's or table region's.
export function sizeOf(marks: readonly Mark[], $pos: ResolvedPos): string {
  const { run, char, block, pick } = runSource(marks, $pos);
  const own = run?.fontSize;
  if (typeof own === 'string' && own) return own;
  if (char?.fontSizePt != null) return `${char.fontSizePt}pt`;
  if (typeof block.fontSize === 'string' && block.fontSize) return block.fontSize;
  return pick((t) => (t.fontSizePt != null ? `${t.fontSizePt}pt` : undefined)) ?? DEFAULT_FONT_SIZE;
}

export function uniformFontSize(state: EditorState): string {
  const { empty, $head } = state.selection;
  if (empty) return sizeOf(state.storedMarks ?? $head.marks(), $head);
  const sizes = new Set<string>();
  for (const { $from: { pos: from }, $to: { pos: to } } of state.selection.ranges) {
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (bearsMark(node as unknown as MarkedNode, 'textStyle')) sizes.add(sizeOf(node.marks, placeIn(state.doc, Math.max(pos, from))));
    });
  }
  for (const p of emptyPieces(state)) sizes.add(sizeOf([], p.$pos));
  return sizes.size > 1 ? '' : [...sizes][0] ?? DEFAULT_FONT_SIZE;
}

/** What the readers below need of an editor: its view, or a dialog's draft of it (editor/draft.ts). */
export type ShownView = Pick<EditorView, 'dom' | 'nodeDOM'> & { state: Pick<EditorState, 'doc' | 'selection'> };

/** What a block's style lends its paragraph format. A header or footer zone draws its unnamed
 *  paragraphs without the default style's half of it (styleSheet.ts). */
function lentPara(view: ShownView, node: PMNode): ParaProps {
  if (!node.attrs.styleName && (node.type.name === 'note' || (node.type.name === 'paragraph' && view.dom.closest('.hf-zone')))) return {};
  return resolveStyle(styleSheet(), blockStyleName(node)).para;
}

/** The value every selected block is drawn with, undefined where they differ. `read` gets the
 *  block and what its style lends it; `none` answers for a selection without text. */
export function shownBlocks<T>(view: ShownView, read: (node: PMNode, lent: ParaProps) => T, none: T): T | undefined {
  const lent = new Map<string, ParaProps>();
  const values = new Set<T>();
  for (const { node } of selectedBlocks(view.state)) {
    const key = `${node.type.name}:${node.attrs.level}:${node.attrs.styleName}`;
    if (!lent.has(key)) lent.set(key, lentPara(view, node));
    values.add(read(node, lent.get(key)!));
    if (values.size > 1) return undefined;
  }
  return values.size ? [...values][0] : none;
}

/** A paragraph property the selection shows: the block's own, else its style's, else `none`. */
export const shownPara = <K extends keyof ParaProps, T>(view: ShownView, key: K, none: T): NonNullable<ParaProps[K]> | T | undefined =>
  shownBlocks<NonNullable<ParaProps[K]> | T>(view, (node, lent) => (node.attrs[key] ?? lent[key] ?? none) as NonNullable<ParaProps[K]> | T, none);

export type IndentKey = 'indent' | 'indentRight' | 'indentFirst';
/** An indent the selection shows, in cm or in characters of each block's size. */
export function shownIndent(view: ShownView, key: IndentKey, unit: 'cm' | 'chars' = 'cm'): number | undefined {
  return shownBlocks(view, (node, lent) => {
    const cmPerChar = parseFloat(blockFontSize(node)) / 72 * 2.54;
    const chars = node.attrs[`${key}Chars`] as number | null | undefined;
    const cm = chars != null ? chars * cmPerChar : (node.attrs[key] as number | null) ?? lent[key] ?? 0;
    return unit === 'cm' ? Math.round(cm * 1000) / 1000 : chars ?? Math.round(cm / cmPerChar * 1000) / 1000;
  }, 0);
}

/** A block's fill as the shading button shows it: 'transparent' (its style's taken away) is none. */
export const shownFill = (fill: string | null | undefined): string | null => (fill === 'transparent' ? null : fill || null);

// The edge each selected paragraph is drawn at: its own alignment, else its style's, else
// the side its direction starts at (read off the rendered block, which knows the page's,
// a table's and its own direction). '' where the paragraphs differ.
export function shownAlign(view: ShownView): string {
  const sel = view.state.selection;
  // A table selected whole shows its own alignment, which the buttons then set; one filling
  // its column shows its cells' text, which they set there.
  if (sel instanceof NodeSelection && sel.node.type.name === 'table'
    && Math.abs((Number(sel.node.attrs.marginLeft) || 0) + (Number(sel.node.attrs.marginRight) || 0)) >= 0.05) {
    return (sel.node.attrs.align as string | null) ?? 'left';
  }
  let value: string | undefined;
  let mixed = false;
  for (const { node, pos } of selectedBlocks(view.state)) {
    // A note has no alignment of its own: it shows the one it renders with.
    const own = node.type.name === 'paragraph' || node.type.name === 'heading';
    let v = own ? (node.attrs.textAlign as string | null) ?? lentPara(view, node).textAlign : null;
    if (!v) {
      const el = view.nodeDOM(pos);
      const cs = el instanceof Element ? getComputedStyle(el) : null;
      const ta = own ? 'start' : (cs?.textAlign ?? 'start').replace(/^-webkit-|^auto$/, (m) => (m === 'auto' ? 'start' : ''));
      // The block's own direction off the node: a draft's is not rendered yet.
      const dir = node.attrs.dir ?? (el?.parentElement ? getComputedStyle(el.parentElement).direction : cs?.direction);
      v = ta === 'start' || ta === 'end' ? ((ta === 'end') !== (dir === 'rtl') ? 'right' : 'left') : ta;
    }
    if (value === undefined) value = v;
    else if (value !== v) mixed = true;
  }
  return mixed ? '' : (value ?? 'left');
}

// The direction each selected paragraph runs, its own or the one it inherits (page, table),
// read off the rendered block. '' where the paragraphs differ.
export function shownDir(view: EditorView): 'ltr' | 'rtl' | '' {
  let value: 'ltr' | 'rtl' | undefined;
  let mixed = false;
  for (const { node, pos } of selectedBlocks(view.state)) {
    const el = view.nodeDOM(pos);
    const v = (node.attrs.dir as 'ltr' | 'rtl' | null | undefined) ?? (el instanceof Element && getComputedStyle(el).direction === 'rtl' ? 'rtl' : 'ltr');
    if (value === undefined) value = v;
    else if (value !== v) mixed = true;
  }
  return mixed ? '' : (value ?? 'ltr');
}

// The language in force across the selection, read like the font: East Asian text its
// asian language, other text its western one, each from the run, else its character style,
// else its block, else the document's pair. '' where the selection mixes two.
export function uniformLanguage(state: EditorState, doc: { west: string | null; asian: string | null } = { west: null, asian: null }): string | null | '' {
  type Attrs = Record<string, unknown> | undefined;
  const langsOf = (marks: readonly Mark[], block: Attrs): Attrs[] => [runLangs(marks), block];
  const west = (src: Attrs[]) => src.map((a) => westLang(a?.lang)).find(Boolean) ?? doc.west;
  const asian = (src: Attrs[]) => src.map((a) => (a?.langAsian as string | null) || asianLang(a?.lang)).find(Boolean) || doc.asian;
  const { from, to, empty, $head } = state.selection;
  if (empty) {
    const src = langsOf(state.storedMarks ?? $head.marks(), blockLangs($head.parent));
    return ASIAN_SCRIPT_RE.test($head.nodeBefore?.text?.slice(-1) ?? '') ? asian(src) : west(src);
  }
  const langs = new Set<string | null>();
  state.doc.nodesBetween(from, to, (node, pos, parent) => {
    if (!bearsMark(node as unknown as MarkedNode, 'textStyle')) return;
    const src = langsOf(node.marks, parent ? blockLangs(parent) : undefined);
    const text = node.text?.slice(Math.max(0, from - pos), to - pos) ?? '';
    if (!node.isText || /[^\s]/u.test(text.replace(new RegExp(ASIAN_SCRIPT_RE.source, 'gu'), ''))) langs.add(west(src));
    if (ASIAN_SCRIPT_RE.test(text)) langs.add(asian(src));
  });
  return langs.size > 1 ? '' : langs.size ? [...langs][0] : doc.west;
}

// Whether an East Asian language is set anywhere in the selection, on a run, its character
// style or its block.
export function hasAsianLanguage(state: EditorState): boolean {
  const asian = (attrs?: Record<string, unknown>) => !!(attrs?.langAsian || asianLang(attrs?.lang));
  const { from, to, empty, $head } = state.selection;
  if (empty) return asian(runLangs(state.storedMarks ?? $head.marks())) || asian($head.parent.attrs);
  let found = false;
  state.doc.nodesBetween(from, to, (node) => {
    if (found) return false;
    found = asian(node.attrs) || (node.isText && asian(runLangs(node.marks)));
  });
  return found;
}
