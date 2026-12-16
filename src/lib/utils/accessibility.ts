// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PmNode, Mark } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { normalizeColor } from './color';
import { headerRowCount } from './headerRows';
import { resolveStyle, type StyleSheet } from '../styles/styleSheet';

// The accessibility check (Tools ▸ Check Accessibility, Review ▸ Check Accessibility):
// a pure walk over the body that lists what keeps a document from reading well with a
// screen reader or at low vision. Each finding names its range, so the pane can jump to
// it, and the simple ones name a fix `fixTransaction` builds.

export type A11yKind =
  | 'noTitle' | 'noLanguage' | 'altText' | 'floating'
  | 'headingSkip' | 'emptyHeading' | 'noHeadings'
  | 'tableNoHeader' | 'mergedCells'
  | 'lowContrast' | 'urlLinkText' | 'smallText' | 'blankParagraphs';

export type A11ySeverity = 'error' | 'warning' | 'hint';
export type A11yFix = 'title' | 'altText' | 'emptyHeading' | 'headerRow' | 'blankParagraphs';
export type A11yObject = 'picture' | 'chart' | 'shape' | 'textBox' | 'group';

export interface A11yFinding {
  kind: A11yKind;
  severity: A11ySeverity;
  /** The range to select; 0..0 for a document-wide finding. */
  from: number;
  to: number;
  /** A short quote of the text concerned, for the row. */
  excerpt?: string;
  object?: A11yObject;
  /** Heading levels for a skip (from, to); a contrast ratio; a size in pt; a count. */
  levels?: [number, number];
  ratio?: number;
  sizePt?: number;
  count?: number;
  fix?: A11yFix;
}

export interface A11yContext {
  title: string;
  /** The document language, `none` or empty for no language. */
  language: string;
  sheet?: StyleSheet;
  /** The page colour behind text without a background of its own. */
  pageColor?: string;
}

export const SEVERITY_ORDER: A11ySeverity[] = ['error', 'warning', 'hint'];
/** Words before a document without headings is long enough to need them. */
export const LONG_DOCUMENT_WORDS = 500;
/** Empty paragraphs in a row that read as spacing made by hand. */
export const BLANK_RUN = 3;
export const MIN_FONT_PT = 9;
const FRAMES = new Set(['image', 'textBox', 'frameGroup']);
const URL_TEXT = /^(?:(?:https?|ftp):\/\/|www\.)\S+$|^mailto:\S+$/i;

// ---- colour contrast (WCAG 2) ----

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two colours (1–21); null where one is no colour we can read. */
export function contrastRatio(fg: unknown, bg: unknown): number | null {
  const a = normalizeColor(fg), b = normalizeColor(bg);
  if (!a?.startsWith('#') || !b?.startsWith('#')) return null;
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

function ptOf(v: unknown): number | null {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return null;
  const m = v.trim().match(/^(\d+(?:\.\d+)?)(pt|px)?$/i);
  if (!m) return null;
  return m[2]?.toLowerCase() === 'px' ? Number(m[1]) * 0.75 : Number(m[1]);
}

const quote = (s: string) => (s.length > 60 ? `${s.slice(0, 57).trimEnd()}…` : s);

export function objectOf(node: PmNode): A11yObject {
  if (node.type.name === 'frameGroup') return 'group';
  if (node.type.name === 'textBox') return node.attrs.shapeKind ? 'shape' : 'textBox';
  return node.attrs.chart ? 'chart' : 'picture';
}

/** Every finding in the document, document-wide ones first, the rest in document order. */
export function checkAccessibility(doc: PmNode, ctx: A11yContext): A11yFinding[] {
  const out: A11yFinding[] = [];
  if (!ctx.title.trim()) out.push({ kind: 'noTitle', severity: 'warning', from: 0, to: 0, fix: 'title' });
  if (!ctx.language || ctx.language === 'none') out.push({ kind: 'noLanguage', severity: 'warning', from: 0, to: 0 });

  const sheet = ctx.sheet;
  const page = normalizeColor(ctx.pageColor) ?? '#FFFFFF';
  let lastLevel = 0, headings = 0, words = 0;
  let blank: { from: number; to: number; count: number } | null = null;
  const endBlank = () => {
    if (blank && blank.count >= BLANK_RUN) out.push({ kind: 'blankParagraphs', severity: 'hint', from: blank.from, to: blank.to, count: blank.count, fix: 'blankParagraphs' });
    blank = null;
  };

  doc.descendants((node, pos, parent) => {
    const name = node.type.name;
    if (FRAMES.has(name)) {
      endBlank();
      const object = objectOf(node);
      const hasText = name === 'textBox' && !!node.textContent.trim();
      // A text box's own text is read out; a picture, chart, shape or group needs words.
      if (!String(node.attrs.alt ?? '').trim() && !hasText) {
        out.push({ kind: 'altText', severity: 'error', from: pos, to: pos + node.nodeSize, object, fix: 'altText' });
      }
      if (node.attrs.wrap && node.attrs.wrap !== 'inline') {
        out.push({ kind: 'floating', severity: 'hint', from: pos, to: pos + node.nodeSize, object });
      }
      return name === 'textBox';
    }
    if (name === 'table') {
      endBlank();
      checkTable(node, pos, out);
      return true;
    }
    if (!node.isTextblock) return true;

    const text = node.textContent;
    const empty = node.childCount === 0;
    // Only top-level runs: inside a cell, a frame or a note an empty line is the content's.
    if (empty && name === 'paragraph' && parent === doc) {
      if (blank) { blank.to = pos + node.nodeSize; blank.count++; }
      else blank = { from: pos, to: pos + node.nodeSize, count: 1 };
    } else endBlank();

    if (name === 'heading') {
      const level = Number(node.attrs.level) || 1;
      headings++;
      if (!text.trim()) out.push({ kind: 'emptyHeading', severity: 'warning', from: pos, to: pos + node.nodeSize, levels: [level, level], fix: 'emptyHeading' });
      else if (level > lastLevel + 1) out.push({ kind: 'headingSkip', severity: 'warning', from: pos, to: pos + node.nodeSize, excerpt: quote(text.trim()), levels: [lastLevel, level] });
      if (text.trim()) lastLevel = level;
    }
    words += text.match(/\S+/g)?.length ?? 0;
    if (text.trim()) checkRuns(node, pos, parent, sheet, page, out);
    return true; // into its frames
  });
  endBlank();

  if (!headings && words >= LONG_DOCUMENT_WORDS) out.push({ kind: 'noHeadings', severity: 'warning', from: 0, to: 0, count: words });
  return out;
}

function checkTable(table: PmNode, pos: number, out: A11yFinding[]): void {
  const first = table.firstChild;
  if (!first) return;
  const end = pos + table.nodeSize;
  const head = quote(Array.from({ length: first.childCount }, (_, i) => first.child(i).textContent.trim()).filter(Boolean).join(' · '));
  const headerCells = first.childCount > 0 && Array.from({ length: first.childCount }, (_, i) => first.child(i)).every((c) => c.type.name === 'tableHeader');
  // One-row tables are mostly layout; a header is asked of data tables.
  if (table.childCount > 1 && !headerRowCount(table.attrs.repeatHeader) && !headerCells) {
    out.push({ kind: 'tableNoHeader', severity: 'warning', from: pos, to: end, excerpt: head, fix: 'headerRow' });
  }
  let merged = 0;
  table.descendants((n) => {
    if (n.type.spec.tableRole === 'cell' || n.type.spec.tableRole === 'header_cell') {
      if ((n.attrs.colspan ?? 1) > 1 || (n.attrs.rowspan ?? 1) > 1) merged++;
      return false;
    }
    return true;
  });
  if (merged) out.push({ kind: 'mergedCells', severity: 'warning', from: pos, to: end, count: merged, excerpt: head });
}

/** The background behind a paragraph: its shading, else its cell's, else the page. */
function backgroundAt(node: PmNode, parent: PmNode | null, page: string, para: string | undefined): string {
  return normalizeColor(node.attrs.backgroundColor) ?? normalizeColor(para)
    ?? (parent && /cell/.test(parent.type.spec.tableRole ?? '') ? normalizeColor(parent.attrs.backgroundColor) : undefined) ?? page;
}

function checkRuns(block: PmNode, pos: number, parent: PmNode | null, sheet: StyleSheet | undefined, page: string, out: A11yFinding[]): void {
  const style = sheet ? resolveStyle(sheet, block.attrs.styleName) : null;
  const blockPt = ptOf(block.attrs.fontSize) ?? style?.text.fontSizePt ?? null;
  const blockColor = normalizeColor(style?.text.color);
  const blockBold = style?.text.bold === true || block.type.name === 'heading';
  const bg = backgroundAt(block, parent, page, style?.para.backgroundColor);
  let small: A11yFinding | null = null;
  let contrast: A11yFinding | null = null;
  let link: { href: string; from: number; to: number; text: string } | null = null;
  const endLink = () => {
    if (link && URL_TEXT.test(link.text.trim())) out.push({ kind: 'urlLinkText', severity: 'warning', from: link.from, to: link.to, excerpt: quote(link.text.trim()) });
    link = null;
  };

  block.forEach((child, offset) => {
    const from = pos + 1 + offset, to = from + child.nodeSize;
    const linkMark = child.marks.find((m) => m.type.name === 'link');
    if (!linkMark || !child.isText) endLink();
    if (!child.isText || !child.text!.trim()) return;
    if (linkMark) {
      const href = String(linkMark.attrs.href ?? '');
      if (link && link.href === href && link.to === from) { link.to = to; link.text += child.text; }
      else { endLink(); link = { href, from, to, text: child.text! }; }
    }
    if (child.marks.some((m) => m.type.name === 'deletion' || m.type.name === 'superscript' || m.type.name === 'subscript')) return;
    const ts = child.marks.find((m) => m.type.name === 'textStyle')?.attrs;
    const pt = ptOf(ts?.fontSize) ?? blockPt;
    if (pt != null && pt < MIN_FONT_PT) {
      if (small) small.to = to;
      else out.push((small = { kind: 'smallText', severity: 'warning', from, to, sizePt: pt, excerpt: quote(block.textContent.trim()) }));
    }
    const fg = normalizeColor(ts?.color) ?? blockColor;
    const hl = highlightOf(child.marks);
    // Only colours someone chose: the theme's text on the page needs no check.
    if (!fg && !hl && bg === page) return;
    const back = hl ?? bg;
    const ratio = contrastRatio(!fg || fg === 'auto' ? autoText(back) : fg, back);
    const bold = blockBold || child.marks.some((m) => m.type.name === 'bold') || /^(bold|[6-9]00)$/.test(String(ts?.fontWeight ?? ''));
    const large = (pt ?? 12) >= 18 || (bold && (pt ?? 12) >= 14);
    if (ratio != null && ratio < (large ? 3 : 4.5)) {
      if (contrast && contrast.to === from) contrast.to = to;
      else out.push((contrast = { kind: 'lowContrast', severity: 'error', from, to, ratio: Math.round(ratio * 100) / 100, excerpt: quote(child.text!.trim()) }));
    }
  });
  endLink();
}

function highlightOf(marks: readonly Mark[]): string | undefined {
  const m = marks.find((x) => x.type.name === 'highlight');
  return m ? normalizeColor(m.attrs.color ?? 'yellow') : undefined;
}

// Automatic text colour turns white on a dark background, as both word processors draw it.
const autoText = (bg: string) => (luminance(bg) < 0.18 ? '#FFFFFF' : '#000000');

/** The transaction a simple fix makes, or null where it needs the user (title, language). */
export function fixTransaction(state: EditorState, f: A11yFinding, value?: string): Transaction | null {
  const node = state.doc.nodeAt(f.from);
  switch (f.fix) {
    case 'altText':
      if (!node || !FRAMES.has(node.type.name) || !value?.trim()) return null;
      return state.tr.setNodeMarkup(f.from, undefined, { ...node.attrs, alt: value.trim() });
    case 'headerRow':
      if (!node || node.type.name !== 'table') return null;
      return state.tr.setNodeMarkup(f.from, undefined, { ...node.attrs, repeatHeader: true });
    case 'emptyHeading': {
      if (!node || node.type.name !== 'heading' || node.textContent.trim()) return null;
      const para = state.schema.nodes.paragraph;
      const { level: _l, ...attrs } = node.attrs;
      return state.tr.setNodeMarkup(f.from, para, { ...attrs, styleName: null });
    }
    case 'blankParagraphs': {
      // One empty paragraph stays; a run carrying a page or section break keeps those.
      const tr = state.tr;
      let kept = false;
      const ranges: [number, number][] = [];
      state.doc.nodesBetween(f.from, f.to, (n, p) => {
        if (n.type.name !== 'paragraph' || n.childCount) return false;
        if (!kept || n.attrs.sectionBreak || n.attrs.breakBefore) kept = true;
        else ranges.push([p, p + n.nodeSize]);
        return false;
      });
      if (!ranges.length) return null;
      for (const [a, b] of ranges.reverse()) tr.delete(a, b);
      return tr;
    }
    default:
      return null;
  }
}
