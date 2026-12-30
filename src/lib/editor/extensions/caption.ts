// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { takeBreak } from './pageBreak';
import { Node, mergeAttributes } from '@tiptap/core';
import { pageRoomExtra } from './webColumn';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { blockText, headingNumbers, inListItem } from './outline';
import { styleSheet } from '../../styles/sheet.svelte';
import { listBase, numberingLevel, type OutlineNumbering } from '../../styles/outlineNumbering';
import { formatOrdinal } from '../../utils/orderedListTypes';
import { PX_PER_CM } from '../../storage/pageMargins';
import type { NoteNumFormat } from '../../storage/noteSettings';
import { formatTabStops } from './tabStops';

// A caption is an ordinary paragraph in the `Caption` style carrying one inline atom:
// its running number (LibreOffice's sequence variable, Word's SEQ field). One counter
// per category, in document order — the same rule both word processors apply, and the
// only thing an index needs to find its entries.

// LibreOffice's own paragraph style for a caption, and the parent of its per-category
// ones (Figure/Table/Illustration/Drawing) — 10pt italic, 0.212cm above and below.
export const CAPTION_STYLE = 'Caption';

// Fired by the context menu; EventDialogs.svelte opens the caption dialog.
export const OPEN_CAPTION_DIALOG_EVENT = 'odf-open-caption-dialog';

// The built-in categories, by a key the UI names in its own language; any other value is
// a user-defined counter whose name is the label typed in the caption dialog.
export type SeqCategory = string;
export const SEQ_CATEGORIES: SeqCategory[] = ['figure', 'table', 'equation', 'listing'];

// The counter's name in each format. ODF keeps LibreOffice's own "Illustration"; Word
// names it after the label, and an index that asks for another name finds nothing.
const ODF_BUILTIN: Record<string, string> = { figure: 'Illustration', table: 'Table', equation: 'Equation', listing: 'Listing' };
const DOCX_BUILTIN: Record<string, string> = { figure: 'Figure', table: 'Table', equation: 'Equation', listing: 'Listing' };
// `own` is the name the file gave a built-in counter (`stampSeqNames`), which wins.
const ownName = (own: unknown) => (typeof own === 'string' && own.trim() ? own.trim() : '');
export const odfSeqName = (category: string, own?: unknown): string =>
  ownName(own) || ODF_BUILTIN[category] || category || 'Illustration';
// A Word SEQ identifier is one word: spaces in a user label become underscores.
export const docxSeqName = (category: string, own?: unknown): string =>
  (ownName(own) || DOCX_BUILTIN[category] || category).replace(/\s+/g, '_') || 'Figure';

// A file's counter name → the category the editor counts. Both spellings of the picture
// counter turn up: LibreOffice writes "Illustration", Word "Figure", and each keeps the
// other's name when it converts. Any other name is a user's own category.
const BUILTIN_OF: Record<string, SeqCategory> = {
  Illustration: 'figure', Figure: 'figure', Table: 'table', Equation: 'equation', Listing: 'listing',
};
export function seqCategoryFromName(name: string): SeqCategory | null {
  const n = name.trim();
  if (!n || !/^[\p{L}\p{N}_ -]+$/u.test(n)) return null;
  return BUILTIN_OF[n] ?? n;
}

// The name a reader keeps on a field: a built-in counter's spelling in the file, where it
// is not the one this format writes anyway.
export function seqOwnName(name: string, format: 'odf' | 'docx'): string | null {
  const n = name.trim(), cat = BUILTIN_OF[n];
  return cat && n !== (format === 'odf' ? ODF_BUILTIN : DOCX_BUILTIN)[cat] ? n : null;
}

export function seqCategoryOf(value: string | null | undefined): SeqCategory {
  return value ? String(value) : 'figure';
}

// `chapter` is the chapter-number part ("3" of "Figure 3.2"): the outline number of the
// heading in force at the field's level, as both word processors show it.
export type SequenceInfo = { pos: number; node: PMNode; number: number; chapter: string };

// Every sequence field in document order, per category — what the numbering and the
// indexes both read. The number is the field's 1-based rank within its own category,
// counted afresh in each chapter where a field shows its chapter number.
export function sequenceFields(doc: PMNode, numbering?: OutlineNumbering | null): SequenceInfo[] {
  const out: SequenceInfo[] = [];
  const counts = new Map<string, number>();
  const chapters = new Map<string, string>();
  const numbers = numbering === undefined ? null : headingNumbers(doc, numbering);
  // Headings met so far per level, and the latest one's number parts per level.
  const seen: number[] = [];
  const parts: (string[] | undefined)[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      if (inListItem(doc, pos)) return false;
      // An unnumbered chapter counts its captions afresh, without a number of its own.
      const counts = numberingLevel(node.attrs), level = counts ? counts - listBase(counts) : Number(node.attrs.level) || 1;
      seen[level - 1] = (seen[level - 1] ?? 0) + 1;
      seen.length = level;
      parts[level - 1] = counts ? numbers?.get(pos)?.parts : [];
      parts.length = level;
      return false;
    }
    if (node.type.name !== 'sequenceField') return true;
    const cat = seqCategoryOf(node.attrs.category as string);
    const level = Math.max(0, Number(node.attrs.chapterLevel) || 0);
    // One counter per category, reset where a field's chapter differs from the one the
    // counter last counted in — Word's `SEQ \s`, LibreOffice's display-outline-level.
    const chapterKey = Array.from({ length: level }, (_, i) => seen[i] ?? 0).join('.');
    if (level && chapters.get(cat) !== `${level}:${chapterKey}`) counts.set(cat, 0);
    if (level) chapters.set(cat, `${level}:${chapterKey}`);
    const number = (counts.get(cat) ?? 0) + 1;
    counts.set(cat, number);
    let chapter = String(node.attrs.chapter ?? '');
    if (numbers) {
      // The deepest heading at or above the level gives the chapter number. Where the
      // editor numbers no heading there, the number the file cached stands.
      let at: string[] | undefined;
      for (let l = Math.min(level, parts.length); l >= 1 && !at; l--) at = parts[l - 1];
      if (!level) chapter = '';
      else if (at) chapter = at.slice(0, level).join('.');
    }
    out.push({ pos, node, number, chapter });
    return false;
  });
  return out;
}

// The counter a caption index lists: its own `seqCategory`, else its family's.
export function indexSeqCategory(kind: unknown, category: unknown): SeqCategory {
  return typeof category === 'string' && category ? category : kind === 'tables' ? 'table' : 'figure';
}

type JsonNode = { type?: string; text?: string; attrs?: Record<string, unknown> | null; content?: JsonNode[] };

// For the exporters: every caption number and caption index carries as `seqName` the
// counter name the file's first field of its category came with, so a "Figure" counter
// stays "Figure" in both formats and a caption added later joins it (a reference reads it).
export function stampSeqNames<T extends JsonNode>(doc: T): T {
  // Without a name of its own, a built-in spelling of the category as the label before the
  // number is the name: the reference that shows label and number looks for it.
  const names = new Map<string, string>(), labels = new Map<string, string>();
  const scan = (n: JsonNode, prev?: JsonNode) => {
    const cat = seqCategoryOf(n.attrs?.category as string);
    const own = n.type === 'sequenceField' ? ownName(n.attrs?.name) : '';
    if (own && !names.has(cat)) names.set(cat, own);
    const label = n.type === 'sequenceField' && prev?.type === 'text' ? (prev.text ?? '').trim() : '';
    if (label && BUILTIN_OF[label] === cat && !labels.has(cat)) labels.set(cat, label);
    n.content?.forEach((c, i) => scan(c, n.content![i - 1]));
  };
  scan(doc);
  for (const [cat, label] of labels) if (!names.has(cat)) names.set(cat, label);
  if (!names.size) return doc;
  const stamp = (n: JsonNode): JsonNode => {
    const cat = n.type === 'sequenceField' ? seqCategoryOf(n.attrs?.category as string)
      : n.type === 'tableOfContents' ? indexSeqCategory(n.attrs?.index, n.attrs?.seqCategory) : null;
    const seqName = cat == null ? undefined : names.get(cat);
    const out = seqName ? { ...n, attrs: { ...n.attrs, seqName } } : n;
    return n.content ? { ...out, content: n.content.map(stamp) } : out;
  };
  return stamp(doc) as T;
}

// Word writes a chapter caption as `STYLEREF 1 \s`, the separator and `SEQ … \s 1`; an
// imported body folds the first two into the sequence field that restarts per chapter.
export function foldSeqChapters<T extends JsonNode>(node: T): T {
  const list = node.content;
  if (!list?.length) return node;
  const out: JsonNode[] = [];
  for (const child of list) {
    const seq = child.type === 'sequenceField' && Number(child.attrs?.chapterLevel) > 0;
    if (seq) {
      const last = out[out.length - 1];
      const sepNode = last?.type === 'text' && (last.text ?? '').length <= 3 ? last : null;
      const ref = out[out.length - (sepNode ? 2 : 1)];
      if (ref?.type === 'foreignField' && /^\s*STYLEREF\b/i.test(String(ref.attrs?.code ?? ''))) {
        out.length -= sepNode ? 2 : 1;
        out.push({ ...child, attrs: { ...child.attrs, chapter: String(ref.attrs?.text ?? ''), chapterSep: sepNode?.text ?? '' } });
        continue;
      }
    }
    out.push(foldSeqChapters(child));
  }
  return { ...node, content: out };
}

// The categories the document counts, built-ins first, in their order.
export function docSeqCategories(doc: PMNode): SeqCategory[] {
  const own = new Set<string>();
  doc.descendants((node) => {
    if (node.type.name === 'sequenceField') own.add(seqCategoryOf(node.attrs.category as string));
    return node.type.name !== 'sequenceField';
  });
  return [...SEQ_CATEGORIES.filter((c) => own.has(c)), ...[...own].filter((c) => !SEQ_CATEGORIES.includes(c))];
}

const key = new PluginKey('sequenceFieldNumbers');

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    caption: {
      /** A caption paragraph above or below the block the caret is in. */
      insertCaption: (opts: {
        category: SeqCategory; label: string; separator: string; text: string; above: boolean;
        format?: NoteNumFormat; chapterLevel?: number; chapterSep?: string;
      }) => ReturnType;
      /** Numbers the formula alone in the caret's paragraph: centred on a tab, its number
       *  `(n)` at the right edge, counted in the equation sequence. */
      numberEquation: () => ReturnType;
    };
  }
}

// The paragraph at the caret holding one formula and nothing else but spaces, unnumbered.
function equationParagraph(state: EditorState): { pos: number; node: PMNode; formula: PMNode } | null {
  const $from = state.selection instanceof NodeSelection ? state.doc.resolve(state.selection.from + 1) : state.selection.$from;
  const node = $from.parent;
  if (!node.isTextblock || !('tabStops' in node.attrs) || $from.depth < 1) return null;
  let formula: PMNode | null = null;
  let other = false;
  node.forEach((child) => {
    if (child.type.name === 'formula' && !formula) formula = child;
    else if (!(child.isText && !child.text!.trim())) other = true;
  });
  return formula && !other ? { pos: $from.before(), node, formula } : null;
}

export type CaptionPlacement = { textAlign: string | null; indent: number | null; indentRight: number | null };

// LibreOffice frames picture and caption together, so the caption is exactly as wide as
// the picture and sits under it whatever the frame's wrap. A loose paragraph carries
// that over as its own box: indented to the frame's span, which also lifts it clear of a
// side-wrapped frame — a line with no room beside a float drops below it.
export function captionPlacement(leftCm: number, rightCm: number): CaptionPlacement {
  const gap = (v: number) => (v > 0.05 ? Math.round(v * 100) / 100 : null);
  return {
    indent: gap(leftCm),
    indentRight: gap(rightCm),
    // Centred in its box under a frame that is itself centred, left-flush under one set
    // against an edge — which is how LibreOffice's own frame reads.
    textAlign: gap(leftCm) && Math.abs(leftCm - rightCm) < 0.05 ? 'center' : null,
  };
}

// The text column in the host's layout px, from its padding edge: where pages differ in width
// a narrower section's blocks stand in from it (`--sec-inset-*`, set per top-level block).
function columnOf(host: HTMLElement, block: Element): { left: number; width: number } {
  const cs = getComputedStyle(host), own = getComputedStyle(block);
  const px = (style: CSSStyleDeclaration, name: string) => parseFloat(style.getPropertyValue(name)) || 0;
  const inset = px(own, '--sec-inset-left'), padding = px(cs, 'padding-left');
  return { left: padding + inset, width: host.clientWidth - padding - px(cs, 'padding-right') - inset - px(own, '--sec-inset-right') };
}

// The frame's span in the text column, in cm from each edge — measured, since a frame's
// place comes from its wrap, its offset and the column it is in, not from one attr.
function frameSpanCm(view: EditorView, block: PMNode, blockPos: number): { left: number; right: number } | null {
  const host = view.dom as HTMLElement;
  if (typeof getComputedStyle !== 'function' || !host.offsetWidth) return null;
  // Every frame is inline — a picture or a text box in the block's own content.
  let framePos: number | null = null;
  if (block.inlineContent) {
    block.descendants((node, pos) => {
      if (framePos === null && node.attrs.wrap) framePos = blockPos + 1 + pos;
      return framePos === null;
    });
  }
  if (framePos === null) return null;
  const dom = view.nodeDOM(framePos);
  const frame = dom instanceof HTMLElement ? dom.querySelector('.image-rotor, .textbox-rotor') ?? dom : null;
  if (!frame) return null;
  const blockDom = view.nodeDOM(blockPos);
  const column = columnOf(host, blockDom instanceof Element ? blockDom : host);
  const hostRect = host.getBoundingClientRect();
  // The zoom transform scales the rects but not the layout, so take it back out.
  const scale = hostRect.width / host.offsetWidth;
  const columnLeft = hostRect.left + column.left * scale;
  const columnWidth = column.width;
  const rect = frame.getBoundingClientRect();
  const left = (rect.left - columnLeft) / scale;
  const right = columnWidth - (rect.right - columnLeft) / scale;
  // In web view the page's column is another width: the side the frame stands off grows.
  const own = (frame as HTMLElement).offsetWidth, free = Math.max(0, columnWidth + pageRoomExtra(host) - own);
  if (host.closest('.paper[data-view="web"]')) {
    const share = Math.abs(left - right) < 2 ? 0.5 : left < right ? Math.min(1, left / (free || 1)) : 1 - Math.min(1, right / (free || 1));
    return { left: (free * share) / PX_PER_CM, right: (free * (1 - share)) / PX_PER_CM };
  }
  return { left: left / PX_PER_CM, right: right / PX_PER_CM };
}

// The frame attrs a floating picture hands to the box that frames it with its caption.
const FRAME_KEYS = ['wrap', 'wrapOffset', 'wrapOffsetY', 'wrapSide', 'wrapDist', 'wrapAlign', 'inFront', 'zIndex', 'wrapFromPage', 'wrapFromBody'] as const;

// A selected floating picture and its caption go into one borderless box that takes the
// picture's place and wrap, as LibreOffice frames a figure (Word puts the caption in a box
// beside it): the two then move and wrap together. Not for a picture already in a box,
// a page-anchored or a turned one.
function figureFrame(state: EditorState, category: SeqCategory, caption: Record<string, unknown>[], above: boolean): { from: number; to: number; box: PMNode } | null {
  const sel = state.selection;
  const pic = sel instanceof NodeSelection ? sel.node : null;
  const { textBox, paragraph, image } = state.schema.nodes;
  if (!pic || pic.type !== image || !textBox || category !== 'figure') return null;
  const a = pic.attrs;
  if (!a.wrap || a.wrap === 'inline' || a.anchorPage || a.rotation || typeof a.width !== 'number') return null;
  for (let d = sel.$from.depth; d > 0; d--) if (sel.$from.node(d).type === textBox) return null;
  const inner = image.create({ ...a, ...Object.fromEntries(FRAME_KEYS.map((k) => [k, image.spec.attrs?.[k]?.default ?? null])), wrap: 'inline' }, null, pic.marks);
  const capPara = paragraph.create({ styleName: CAPTION_STYLE }, caption.map((n) => state.schema.nodeFromJSON(n)));
  const picPara = paragraph.create(null, inner);
  const box = textBox.create({
    ...Object.fromEntries(FRAME_KEYS.map((k) => [k, a[k]])),
    width: a.width, height: null, paddingCm: 0, fillColor: null, strokeColor: null,
  }, above ? [capPara, picPara] : [picPara, capPara], pic.marks);
  return { from: sel.from, to: sel.to, box };
}

export const SequenceField = Node.create({
  name: 'sequenceField',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      category: {
        default: 'figure' as SeqCategory,
        parseHTML: (el: HTMLElement) => seqCategoryOf(el.getAttribute('data-seq')),
        renderHTML: (attrs) => ({ 'data-seq': String(attrs.category ?? 'figure') }),
      },
      format: {
        default: '1' as NoteNumFormat,
        parseHTML: (el: HTMLElement) => (el.getAttribute('data-seq-format') || '1') as NoteNumFormat,
        renderHTML: (attrs) => ({ 'data-seq-format': String(attrs.format ?? '1') }),
      },
      // The rank the field last resolved to. Both formats cache their field's result the
      // same way, so it is what an export writes and what a reader sees before the
      // numbering plugin has run.
      number: {
        default: 1,
        parseHTML: (el: HTMLElement) => Number(el.getAttribute('data-seq-number')) || 1,
        renderHTML: (attrs) => ({ 'data-seq-number': String(attrs.number ?? 1) }),
      },
      // The outline level whose chapter number leads the number ("3.2"), 0 for none, and
      // what stands between them. Counting restarts in each such chapter.
      chapterLevel: {
        default: 0,
        parseHTML: (el: HTMLElement) => Number(el.getAttribute('data-seq-chapter-level')) || 0,
        renderHTML: (attrs) => (attrs.chapterLevel ? { 'data-seq-chapter-level': String(attrs.chapterLevel) } : {}),
      },
      chapterSep: {
        default: '.',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-seq-chapter-sep') ?? '.',
        renderHTML: (attrs) => (attrs.chapterSep !== '.' ? { 'data-seq-chapter-sep': String(attrs.chapterSep ?? '') } : {}),
      },
      // The file's own name for a built-in counter ("Figure" in an ODF file), kept on export.
      name: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-seq-name') || null,
        renderHTML: (attrs) => (attrs.name ? { 'data-seq-name': String(attrs.name) } : {}),
      },
      // The chapter number last resolved, cached like `number`.
      chapter: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-seq-chapter') ?? '',
        renderHTML: (attrs) => (attrs.chapter ? { 'data-seq-chapter': String(attrs.chapter) } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-seq]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), sequenceFieldText(node)];
  },

  renderText({ node }) {
    return sequenceFieldText(node);
  },

  addCommands() {
    return {
      insertCaption:
        ({ category, label, separator, text, above, format = '1', chapterLevel = 0, chapterSep = '.' }) =>
        ({ state, chain }) => {
          const { $from } = state.selection;
          const seqAttrs = { category, format, number: 1, chapterLevel, chapterSep };
          const framed = figureFrame(state, category, content(), above);
          if (framed) return chain().command(({ tr }) => { tr.replaceWith(framed.from, framed.to, framed.box); return true; }).focus().run();
          // A top-level block selected whole (a table by its move handle) is that block.
          const whole = $from.depth < 1 && state.selection instanceof NodeSelection ? state.selection : null;
          if ($from.depth < 1 && !whole) return false;
          // The caption goes beside the whole top-level block — the picture's paragraph
          // or the table — never inside it.
          const start = whole ? whole.from : $from.before(1);
          const at = above ? start : whole ? whole.to : $from.after(1);
          function content(): Record<string, unknown>[] {
            const out: Record<string, unknown>[] = [];
            if (label) out.push({ type: 'text', text: `${label} ` });
            out.push({ type: 'sequenceField', attrs: seqAttrs });
            const tail = `${separator}${text}`;
            if (tail) out.push({ type: 'text', text: tail });
            return out;
          }
          // A caption stands under its picture, not at the margin. A frame's own span in
          // the column is the caption's box; a block without one only has its alignment.
          const block = whole ? whole.node : $from.node(1);
          const span = frameSpanCm(this.editor.view, block, start);
          const place: CaptionPlacement = span
            ? captionPlacement(span.left, span.right)
            : { textAlign: block.attrs.textAlign ?? null, indent: null, indentRight: null };
          return chain()
            .insertContentAt(at, {
              type: 'paragraph',
              attrs: {
                styleName: CAPTION_STYLE,
                textAlign: place.textAlign,
                indent: place.indent,
                indentRight: place.indentRight,
              },
              content: content(),
            })
            .command(({ tr }) => { if (above) takeBreak(tr, at); return true; })
            .focus()
            .run();
        },

      numberEquation:
        () =>
        ({ state, dispatch }) => {
          const at = equationParagraph(state);
          if (!at) return false;
          if (dispatch) {
            const { schema } = state;
            const dom = this.editor.view.nodeDOM(at.pos);
            const px = dom instanceof HTMLElement ? dom.clientWidth + pageRoomExtra(dom) : 0;
            // The text column's width; a view that measures nothing gets A4's 17 cm.
            const width = px > 0 ? Math.round((px / PX_PER_CM) * 100) / 100 : 17;
            const content = [
              schema.text('\t'),
              schema.nodes.formula.create({ ...at.formula.attrs, display: false }),
              schema.text('\t('),
              schema.nodes.sequenceField.create({ category: 'equation', format: '1', number: 1, chapterLevel: 0, chapterSep: '.' }),
              schema.text(')'),
            ];
            const attrs = { ...at.node.attrs, textAlign: null, tabStops: formatTabStops([{ pos: width / 2, align: 'center' }, { pos: width, align: 'right' }]) };
            dispatch(state.tr.replaceWith(at.pos, at.pos + at.node.nodeSize, at.node.type.create(attrs, content)).scrollIntoView());
          }
          return true;
        },
    };
  },

  // Renumber whenever an edit moved the fields around. Off the undo stack: the numbers
  // are derived, so undoing an edit must not step back through their recount.
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        appendTransaction: (transactions, _oldState, newState) =>
          transactions.some((t) => t.docChanged) ? renumberTr(newState) : null,
      }),
    ];
  },

  // An opened file carries whatever numbers its producer cached — wrong wherever the
  // format is not arabic, since neither field reads its own letters back.
  onCreate() {
    const tr = renumberTr(this.editor.state);
    if (tr) this.editor.view.dispatch(tr);
  },
});

// The transaction that brings every field's cached rank up to date, or null when they
// all already agree.
function renumberTr(state: EditorState): Transaction | null {
  const stale = sequenceFields(state.doc, styleSheet().outline ?? null)
    .filter((f) => f.node.attrs.number !== f.number || (f.node.attrs.chapter ?? '') !== f.chapter);
  if (!stale.length) return null;
  const tr = state.tr;
  for (const f of stale) tr.setNodeMarkup(f.pos, null, { ...f.node.attrs, number: f.number, chapter: f.chapter });
  return tr.setMeta('addToHistory', false);
}

export function sequenceFieldText(node: PMNode | { attrs?: Record<string, unknown> | null }): string {
  const a = node.attrs ?? {};
  const n = formatOrdinal(Number(a.number) || 1, ((a.format as NoteNumFormat) || '1'));
  const chapter = Number(a.chapterLevel) > 0 ? String(a.chapter ?? '') : '';
  return chapter ? `${chapter}${String(a.chapterSep ?? '.')}${n}` : n;
}

// Renumber every caption: what F9 and a changed chapter numbering ask for, which no edit
// of the fields themselves announces.
export function renumberCaptions(view: EditorView): void {
  const tr = renumberTr(view.state);
  if (tr) view.dispatch(tr);
}


export type FrameDebugEntry = {
  pos: number;
  /** Every attr but `src` — a data URI is the whole file. */
  attrs: Record<string, unknown>;
  /** Doc px from the text column's left edge, so the two spans compare directly. */
  columnWidth: number;
  frame: [number, number] | null;
  caption: { text: string; span: [number, number]; textAlign: string; indent: unknown; indentRight: unknown } | null;
};

// A frame's place in the column beside the caption's — "the caption is not under the
// picture" is a horizontal question, and every other section of the dump is vertical.
export function getFrameDebug(view: EditorView): FrameDebugEntry[] {
  const host = view.dom as HTMLElement;
  if (typeof getComputedStyle !== 'function' || !host.offsetWidth) return [];
  const hostLeft = host.getBoundingClientRect().left;
  const scale = host.getBoundingClientRect().width / host.offsetWidth;
  const textSpan = (el: HTMLElement): DOMRect => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect();
  };

  const out: FrameDebugEntry[] = [];
  view.state.doc.descendants((node, pos) => {
    if (!node.attrs.wrap && node.type.name !== 'image') return true;
    const dom = view.nodeDOM(pos);
    const rotor = dom instanceof HTMLElement ? dom.querySelector('.image-rotor, .textbox-rotor') : null;
    const { src: _src, ...attrs } = node.attrs as Record<string, unknown>;
    const top = view.nodeDOM(view.state.doc.resolve(pos).before(1));
    const column = columnOf(host, top instanceof Element ? top : host);
    const originX = hostLeft + column.left * scale;
    const span = (r: DOMRect): [number, number] =>
      [Math.round((r.left - originX) / scale), Math.round((r.right - originX) / scale)];
    // The block after the picture's own, which is where a caption below it lands.
    const after = view.state.doc.resolve(pos).after(1);
    const next = after <= view.state.doc.content.size ? view.state.doc.nodeAt(after) : null;
    const nextDOM = next ? view.nodeDOM(after) : null;
    out.push({
      pos,
      attrs,
      columnWidth: Math.round(column.width),
      frame: rotor ? span(rotor.getBoundingClientRect()) : null,
      caption: next && nextDOM instanceof HTMLElement && next.attrs.styleName === CAPTION_STYLE
        ? {
            // The running number is an atom, so plain textContent leaves a gap where
            // the reader sees "Figure 1".
            text: blockText(next).slice(0, 80),
            span: span(textSpan(nextDOM)),
            textAlign: getComputedStyle(nextDOM).textAlign,
            indent: next.attrs.indent,
            indentRight: next.attrs.indentRight,
          }
        : null,
    });
    return false;
  });
  return out;
}
