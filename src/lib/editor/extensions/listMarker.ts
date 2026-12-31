// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { cssFontFamily, resolveStyle, screenFontName, type StyleSheet, type TextProps } from '../../styles/styleSheet';
import { blockStyleName } from './paragraphStyle';
import type { ListStyle } from '../../styles/listStyles';
import { embeddedFontLacks, embeddedFonts } from '../../fonts/embeddedFonts';
import { emptyMarkRun, type MarkJson } from '../../utils/markRun';

// A list marker's direct formatting. CSS values, since that is what two of the three
// consumers want; the DOCX exporter converts. The family is the plain name, not a CSS
// stack — the exporters need it that way, and markerStyle builds the stack.
export interface MarkerFormat {
  fontFamily: string | null;
  fontWeight: string | null;
  fontStyle: string | null;
  fontSize: string | null;
  color: string | null;
}

type MarkLike = { type: string; attrs?: Record<string, unknown> | null };
type JsonNode = { type?: string; attrs?: Record<string, unknown> | null; marks?: MarkLike[] | null; content?: JsonNode[] };

// A named character style on the portion resolves through the registry, which neither
// the plugin nor an exporter owns — both hand in the lookup (`charProps` below).
export type CharStyleProps = (name: string) => TextProps;

export const charStyleProps = (sheet: StyleSheet): CharStyleProps =>
  (name) => resolveStyle(sheet, name, 'character').text;

// The formatting a marker takes from the item's **first text portion** — the rule
// LibreOffice numbering uses (Word takes the paragraph mark instead). Verified by
// probe: bold-then-plain gets a bold number, plain-then-bold does not.
// `para` is the block's paragraph style text, under everything else: LibreOffice and Word
// both draw the label in it (a Heading 1 item's number is bold). The exporters leave it
// out — the reader applies the style itself — while the editor and the import's pruning
// pass it (blockTextProps), so all of them read one rule.
export function markerFormat(marks: MarkLike[], blockFontSize: unknown, charProps?: CharStyleProps, para: TextProps = {}): MarkerFormat | null {
  const ts = marks.find((m) => m.type === 'textStyle')?.attrs ?? {};
  // The portion's character style is the base; its own marks stay on top (as in applyRuns).
  const name = marks.find((m) => m.type === 'charStyle')?.attrs?.name;
  const cs: TextProps = charProps && typeof name === 'string' && name ? charProps(name) : {};
  const pt = (n: number | undefined) => (n != null ? `${n}pt` : null);
  const size = ts.fontSize ?? pt(cs.fontSizePt) ?? blockFontSize ?? pt(para.fontSizePt);
  const has = (type: string) => marks.some((m) => m.type === type);
  const bold = has('bold') || (cs.bold ?? para.bold);
  const italic = has('italic') || (cs.italic ?? para.italic);
  const format: MarkerFormat = {
    fontFamily: str(ts.fontFamily) ?? cs.fontFamily ?? para.fontFamily ?? null,
    // An explicit fontWeight is the un-bold channel, so it outranks the bold mark.
    fontWeight: ts.fontWeight != null ? String(ts.fontWeight) : bold ? 'bold' : cs.bold === false && para.bold ? 'normal' : null,
    fontStyle: ts.fontStyle === 'normal' ? 'normal' : italic ? 'italic' : cs.italic === false && para.italic ? 'normal' : null,
    fontSize: str(size),
    color: str(ts.color) ?? cs.color ?? para.color ?? null,
  };
  return KEYS.some((key) => format[key]) ? format : null;
}

// The text a block's paragraph style gives (the label's base, see markerFormat).
export function blockTextProps(sheet: StyleSheet | undefined, block: { type?: unknown; attrs?: Record<string, unknown> | null } | null | undefined): TextProps {
  if (!sheet || !block) return {};
  const type = typeof block.type === 'string' ? block.type : (block.type as { name?: string } | undefined)?.name;
  return resolveStyle(sheet, blockStyleName({ type: { name: String(type) }, attrs: block.attrs ?? undefined })).text;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

const KEYS = ['fontFamily', 'fontWeight', 'fontStyle', 'fontSize', 'color'] as const;

// The level's own label formatting (Word's w:lvl/w:rPr, ODF's text style on the level),
// stored on the list as `markerFormat`: each field it sets outranks the first portion's.
export function withOwnMarker(own: unknown, portion: MarkerFormat | null): MarkerFormat | null {
  const o = own && typeof own === 'object' ? own as Partial<MarkerFormat> : null;
  if (!o) return portion;
  const out = Object.fromEntries(KEYS.map((key) => [key, str(o[key]) ?? portion?.[key] ?? null])) as unknown as MarkerFormat;
  return KEYS.some((key) => out[key]) ? out : null;
}

// A level's text formatting as a marker's. A symbol font's glyph is stored as its Unicode
// character but the family stays: the label is drawn in it, and its height counts in the line.
export function markerFormatFromText(t: TextProps): Partial<MarkerFormat> | null {
  const out: Partial<MarkerFormat> = {};
  if (t.fontFamily) out.fontFamily = t.fontFamily;
  if (t.bold != null) out.fontWeight = t.bold ? 'bold' : 'normal';
  if (t.italic) out.fontStyle = 'italic';
  if (t.fontSizePt != null) out.fontSize = `${t.fontSizePt}pt`;
  if (t.color) out.color = t.color;
  return Object.keys(out).length ? out : null;
}

// Drops from every list's `markerFormat` what its items' first portions give anyway, so
// a file's own markers stay put and a round trip adds nothing.
// A field the list's named style states stays, or that style's would show again.
export function pruneMarkerFormats(nodes: JsonNode[] | undefined, charProps?: CharStyleProps, sheet?: StyleSheet, style: ListStyle | null = null, depth = 0): void {
  for (const n of nodes ?? []) {
    const list = n.type === 'bulletList' || n.type === 'orderedList';
    const named = list && !depth ? sheet?.list[n.attrs?.listStyleName as string] ?? null : list || n.type === 'listItem' ? style : null;
    const at = list ? depth + 1 : n.type === 'listItem' ? depth : 0;
    const own = n.attrs?.markerFormat as Partial<MarkerFormat> | null | undefined;
    if (own && typeof own === 'object') {
      // What the label shows anyway, paragraph style included: a style-equal look is no
      // direct formatting (a Heading 1 item's bold number), so a round trip adds none.
      // Held item by item and field by field: items of one size but two fonts give the size.
      const portions = portionFormats(n, charProps, sheet);
      const same = (key: typeof KEYS[number]) => portions.every((portion) => {
        const text = portion?.[key];
        if (key === 'fontFamily') return screenFontName(own[key]!) === (text && screenFontName(text));
        return own[key] === (text ?? (key === 'fontWeight' || key === 'fontStyle' ? 'normal' : undefined));
      });
      const level = styleLevelMarker(n, named, at);
      const kept = Object.fromEntries(KEYS.filter((key) => own[key] && (level?.[key] ? own[key] !== level[key] : !same(key))).map((key) => [key, own[key]]));
      n.attrs!.markerFormat = Object.keys(kept).length ? kept : null;
      if (!n.attrs!.markerFormat) delete n.attrs!.markerFormat;
    }
    pruneMarkerFormats(n.content, charProps, sheet, named, at);
  }
}

// The pruning over a whole import: the body and every header/footer zone, against the
// imported character styles a first portion may name.
export function pruneImportedMarkers(result: { content: unknown; styles: StyleSheet; hfSections?: unknown[] } & Record<string, unknown>): void {
  const charProps = charStyleProps(result.styles);
  const zones = [result, ...(result.hfSections ?? [])].flatMap((set) =>
    Object.values(set as Record<string, unknown>).filter((v): v is JsonNode => !!v && typeof v === 'object' && (v as JsonNode).type === 'doc'));
  for (const doc of zones) pruneMarkerFormats(doc.content, charProps, result.styles);
}

// The format the whole list agrees on (TipTap JSON), else null — a file carries
// marker formatting per level, so only a uniform list can carry it. Left out, both
// LibreOffice (first portion) and Word (paragraph mark) fall back to their own rule.
// The list's own `markerFormat` goes over it.
// With `sheet` the paragraph style counts too: the label as drawn, not as a file writes it.
export function listMarkerFormat(list: JsonNode, charProps?: CharStyleProps, level?: Partial<MarkerFormat> | null, sheet?: StyleSheet): MarkerFormat | null {
  return withOwnMarker(list.attrs?.markerFormat, withOwnMarker(level, portionMarkerFormat(list, charProps, sheet)));
}

// The label format a named list style's level gives a list at `depth` (1-based), where
// that level governs it: a list's own bullet or numbering type takes the depth over.
export function styleLevelMarker(list: { type?: string | { name: string }; attrs?: Record<string, unknown> | null }, style: ListStyle | null | undefined, depth: number): Partial<MarkerFormat> | null {
  const type = typeof list.type === 'string' ? list.type : list.type?.name;
  if (type === 'orderedList' ? list.attrs?.listStyleType : list.attrs?.bulletChar) return null;
  return style?.levels[depth - 1]?.marker ?? null;
}

// A frame anchored at the paragraph floats outside its text, so it is no portion.
export const floats = (type: string, attrs: Record<string, unknown> | null | undefined): boolean =>
  (type === 'image' || type === 'textBox' || type === 'frameGroup') && (attrs?.wrap ?? 'inline') !== 'inline';

// An item without content has only its paragraph mark to give the label its format, which
// is what LibreOffice and Word draw it in.
const emptyMarks = (attrs: Record<string, unknown> | null | undefined): MarkLike[] | null =>
  emptyMarkRun(attrs?.markRun as MarkJson[] | null);

// Whether an item opens with something else than text (a field, a note, a formula), which
// gives its label no format. The ODT export asks while those are still nodes and hands the
// answer on as the list's `atomLead`.
export const opensWithAtom = (list: JsonNode): boolean => (list.content ?? []).some((item) => {
  const first = item.content?.[0]?.content?.find((c) => !floats(String(c.type), c.attrs));
  return item.type === 'listItem' && !!first && first.type !== 'text';
});

// What each item's first portion gives its label; null where it gives none.
function portionFormats(list: JsonNode, charProps?: CharStyleProps, sheet?: StyleSheet): (MarkerFormat | null)[] {
  if (list.attrs?.atomLead) return [null];
  return (list.content ?? []).filter((item) => item.type === 'listItem').map((item) => {
    const block = item.content?.[0];
    const first = block?.content?.find((c) => !floats(String(c.type), c.attrs));
    const marks = first?.type === 'text' ? first.marks ?? [] : block?.content?.length ? null : emptyMarks(block?.attrs);
    return block && marks ? markerFormat(marks, block.attrs?.fontSize, charProps, blockTextProps(sheet, block)) : null;
  });
}

function portionMarkerFormat(list: JsonNode, charProps?: CharStyleProps, sheet?: StyleSheet): MarkerFormat | null {
  const [first, ...rest] = portionFormats(list, charProps, sheet);
  return first && rest.every((format) => format && sameFormat(first, format)) ? first : null;
}

function sameFormat(a: MarkerFormat, b: MarkerFormat): boolean {
  return KEYS.every((key) => a[key] === b[key]);
}

// Every item is decorated, resets included: the properties inherit, so a nested item
// would take its parent's. The reset is `initial` — guaranteed-invalid on a custom
// property, so editor.css's var() falls back; `inherit` would pull the parent's in.
function markerStyle(format: MarkerFormat | null): string {
  const family = format?.fontFamily ? cssFontFamily(format.fontFamily) : 'initial';
  return `--marker-family:${family};--marker-weight:${format?.fontWeight ?? 'initial'};`
    + `--marker-style:${format?.fontStyle ?? 'initial'};--marker-size:${format?.fontSize ?? 'initial'};`
    + `--marker-color:${format?.color ?? 'initial'}`;
}

export function listMarkerDecos(doc: ProseMirrorNode, charProps?: CharStyleProps, sheet?: StyleSheet): DecorationSet {
  return DecorationSet.create(doc, listMarkerAttrs(doc, charProps, sheet).map(({ pos, node, attrs }) => Decoration.node(pos, pos + node.nodeSize, attrs)));
}

/** What `listMarkerDecos` puts on each list item, in document order (the static print page
 *  applies the same). */
export function listMarkerAttrs(doc: ProseMirrorNode, charProps?: CharStyleProps, sheet?: StyleSheet): { pos: number; node: ProseMirrorNode; attrs: Record<string, string> }[] {
  const items: { pos: number; node: ProseMirrorNode; attrs: Record<string, string> }[] = [];
  // Each list's named style and depth, as listStyle.ts resolves them: the outermost list's
  // style, one level per list nested in an item.
  const lists = new Map<number, { style: ListStyle | null; depth: number }>();
  doc.descendants((node, pos, parent) => {
    const name = node.type.name;
    if (name === 'bulletList' || name === 'orderedList') {
      const $pos = doc.resolve(pos);
      const up = parent?.type.name === 'listItem' && $pos.depth > 1 ? lists.get($pos.before($pos.depth - 1)) : undefined;
      lists.set(pos, up ? { style: up.style, depth: up.depth + 1 } : { style: sheet?.list[node.attrs.listStyleName as string] ?? null, depth: 1 });
      return;
    }
    if (name !== 'listItem' || !parent) return;
    const $pos = doc.resolve(pos);
    const list = $pos.depth ? lists.get($pos.before($pos.depth)) : undefined;
    const level = list ? styleLevelMarker(parent, list.style, list.depth) : null;
    const own = withOwnMarker(parent.attrs.markerFormat, withOwnMarker(level, null));
    const format = withOwnMarker(own, itemMarkerFormat(node, charProps, sheet));
    // A level sized or set in a font apart from its text counts in the item's first line,
    // as both word processors set it; editor.css puts that marker in the line, not floated.
    // So does the label of an item holding a frame in its line: a floated label stands at
    // the top of a line the frame makes tall, where both set it on the text's baseline.
    let framed = false;
    node.firstChild?.forEach((c) => {
      if ((c.type.name === 'image' || c.type.name === 'textBox' || c.type.name === 'frameGroup') && (c.attrs.wrap ?? 'inline') === 'inline') framed = true;
    });
    // A label its font has no glyph for is drawn in another, whose height is no more than the text's.
    const label = parent.type.name === 'orderedList' ? '1' : (parent.attrs.bulletChar as string | null) ?? list?.style?.levels[list.depth - 1]?.bulletChar ?? '•';
    const cls = [own?.fontSize && 'marker-sized', own?.fontFamily && !embeddedFontLacks(own.fontFamily, label) && 'marker-font', framed && 'marker-inline'].filter(Boolean).join(' ');
    items.push({ pos, node, attrs: { style: markerStyle(format), ...(cls ? { class: cls } : {}) } });
  });
  return items;
}

// Set on the transaction Editor.svelte's stylesheet effect dispatches: an edited registry
// changes what a character or list style means, which no document change shows.
export const SHEET_CHANGED = 'sheetChanged';

const LIST_TYPES = new Set(['bulletList', 'orderedList', 'listItem']);

// Whether a transaction's changes reach into a list. A step is taken by its own range
// (`from`/`to` or `pos`, which is all a mark step has — its position map is empty) and
// by what its map moved, in the document before and after it. Anything else leaves every
// marker as it was, so the old decorations are mapped instead of rebuilt.
export function touchesList(tr: Transaction, types = LIST_TYPES): boolean {
  for (let i = 0; i < tr.steps.length; i++) {
    const step = tr.steps[i] as unknown as { from?: number; to?: number; pos?: number };
    const before = tr.docs[i];
    const after = tr.docs[i + 1] ?? tr.doc;
    if (typeof step.from === 'number' && inList(before, step.from, step.to ?? step.from, types)) return true;
    if (typeof step.pos === 'number' && inList(before, step.pos, step.pos + 1, types)) return true;
    let hit = false;
    tr.steps[i].getMap().forEach((oldStart, oldEnd, newStart, newEnd) => {
      hit ||= inList(before, oldStart, oldEnd, types) || inList(after, newStart, newEnd, types);
    });
    if (hit) return true;
  }
  return false;
}

// A list node in the range, or one around it — a marker's format is read from the item's
// first text portion, so a change inside an item counts as much as one to the list.
function inList(doc: ProseMirrorNode, from: number, to: number, types: Set<string>): boolean {
  if (from > doc.content.size) return true; // out of this document: rebuild rather than miss
  const $from = doc.resolve(from);
  for (let d = $from.depth; d > 0; d--) if (types.has($from.node(d).type.name)) return true;
  let hit = false;
  doc.nodesBetween(from, Math.min(to, doc.content.size), (node) => { hit ||= types.has(node.type.name); return !hit; });
  return hit;
}

function itemMarkerFormat(item: ProseMirrorNode, charProps?: CharStyleProps, sheet?: StyleSheet): MarkerFormat | null {
  const block = item.firstChild;
  const first = block?.children.find((c) => !floats(c.type.name, c.attrs));
  if (!block) return null;
  const para = blockTextProps(sheet, block);
  // An empty item's label still takes its paragraph style, under its mark's own format.
  if (!first) return markerFormat((block.childCount ? null : emptyMarks(block.attrs)) ?? [], block.attrs.fontSize, charProps, para);
  if (!first.isText) return null;
  return markerFormat(first.marks.map((m) => ({ type: m.type.name, attrs: m.attrs })), block.attrs.fontSize, charProps, para);
}

const listMarkerKey = new PluginKey<{ set: DecorationSet; fonts: unknown }>('listMarkerFormat');

export const ListMarker = Extension.create<{ sheet: () => StyleSheet }>({
  name: 'listMarker',

  addOptions() {
    return { sheet: () => ({ paragraph: {}, character: {}, table: {}, list: {} }) };
  },

  // Which end of the hanging indent the label is set against (Word's w:lvlJc, ODF's
  // fo:text-align on the level properties). `right` keeps a wide number — Roman
  // numerals — out of the text, which is what the built-in numberings use it for.
  addGlobalAttributes() {
    return [
      {
        types: ['bulletList', 'orderedList'],
        attributes: {
          markerAlign: {
            default: null,
            parseHTML: (el: HTMLElement) => (el.getAttribute('data-marker-align') === 'right' ? 'right' : null),
            renderHTML: (attrs: Record<string, unknown>) =>
              attrs.markerAlign === 'right' ? { 'data-marker-align': 'right' } : {},
          },
          // How far the label hangs left of the text (cm; w:hanging, ODF's negated
          // fo:text-indent); negative is a first-line indent. null = LIST_HANGING_CM.
          hanging: {
            default: null,
            parseHTML: (el: HTMLElement) => {
              const v = parseFloat(el.getAttribute('data-hanging') ?? '');
              return Number.isFinite(v) ? v : null;
            },
            renderHTML: (attrs: Record<string, unknown>) =>
              typeof attrs.hanging === 'number' ? { 'data-hanging': String(attrs.hanging), style: `--list-hang: ${attrs.hanging}cm` } : {},
          },
          // The level's own label formatting, over the first portion's (withOwnMarker).
          markerFormat: {
            default: null,
            parseHTML: (el: HTMLElement) => {
              try { return JSON.parse(el.getAttribute('data-marker-format') ?? 'null'); } catch { return null; }
            },
            renderHTML: (attrs: Record<string, unknown>) =>
              attrs.markerFormat ? { 'data-marker-format': JSON.stringify(attrs.markerFormat) } : {},
          },
          // What follows the label: a space or nothing (w:suff, ODF's label-followed-by)
          // instead of the tab to the text. null = the tab.
          markerSuffix: {
            default: null,
            parseHTML: (el: HTMLElement) => {
              const v = el.getAttribute('data-marker-suffix');
              return v === 'space' || v === 'nothing' ? v : null;
            },
            renderHTML: (attrs: Record<string, unknown>) =>
              attrs.markerSuffix ? { 'data-marker-suffix': String(attrs.markerSuffix) } : {},
          },
          // What a DOCX level said that nothing here shows, for the next DOCX (docxLevel.ts).
          docxLevel: {
            default: null,
            parseHTML: (el: HTMLElement) => el.getAttribute('data-docx-level') || null,
            renderHTML: (attrs: Record<string, unknown>) => (attrs.docxLevel ? { 'data-docx-level': String(attrs.docxLevel) } : {}),
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    const props = () => charStyleProps(this.options.sheet());
    // `fonts`: the embedded ones the labels were read against; a set arriving reads them again.
    const decos = (doc: ProseMirrorNode) => ({ set: listMarkerDecos(doc, props(), this.options.sheet()), fonts: embeddedFonts() });
    return [
      new Plugin({
        key: listMarkerKey,
        state: {
          init: (_, state) => decos(state.doc),
          apply: (tr, old) =>
            tr.getMeta(SHEET_CHANGED) || old.fonts !== embeddedFonts() || (tr.docChanged && touchesList(tr)) ? decos(tr.doc)
            : tr.docChanged ? { ...old, set: old.set.map(tr.mapping, tr.doc) } : old,
        },
        props: {
          decorations(state) {
            return listMarkerKey.getState(state)?.set;
          },
        },
      }),
    ];
  },
});
