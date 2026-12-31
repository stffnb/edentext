// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The document as plain text, Markdown and self-contained HTML: File ▸ Export and the
// clipboard's text and HTML parts share these, so a copy pasted elsewhere reads as the
// exported file does.

import { dropCapChars, dropCapSize, normalizeDropCap, type DropCap } from '../editor/extensions/dropCap';
import { sameColumnsAttrs } from '../editor/extensions/columns';
import { mergeJoinedBlocks } from '../editor/joinParts';
import { isLabelless, listStarts } from '../editor/extensions/listStyle';
import { Transform } from '@tiptap/pm/transform';
import { CELL_PAD_VARS, DEFAULT_CELL_PADDING } from '../editor/extensions/tableCellPadding';
import { linkIndexRows } from './indexLinks';
import { headingNumbers } from '../editor/extensions/outline';
import { levelFormats, tocTitle, type TocEntry } from '../editor/extensions/tableOfContents';
import { MAX_OUTLINE_LEVELS, numberingLevel, outlineLevelAt, type OutlineNumbering } from '../styles/outlineNumbering';
import { DOMSerializer, Fragment, type Mark, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import { defaultBulletChar } from '../utils/bulletListTypes';
import { chainNumFormat, chainParts, childCycle, effectiveOrderedDefAt, formatOrdinal, listStart, NO_NUMBER, ROOT_ORDERED_CYCLE, type OrderedCycle } from '../utils/orderedListTypes';
import { dropKeysIn } from '../storage/imageStore';
import { withDroppedSpace } from '../editor/extensions/paragraphStyle';
import { HEADING_LEVELS, HEADING_TAGS } from '../styles/headings';
import { DEFAULT_STYLE, styleDeclarations, textDeclarations, type StyleSheet, type TextProps, resolveStyle } from '../styles/styleSheet';
import { styleSheet } from '../styles/sheet.svelte';
import { parseLatex } from '../math/latex';
import { mathmlDocument } from '../math/mathml';
import { effectiveListLevel, LIST_LEVEL_STEP_CM, type ListStyle } from '../styles/listStyles';

const isList = (n: PMNode) => n.type.name === 'bulletList' || n.type.name === 'orderedList';

/** What a list level shows: its text margin (from the page's), hang, label and start.
 *  `parents`: the outer levels' numbers its label opens with; `chain`: the levels below show theirs;
 *  `numChain`: the levels it shows where not all, `outer` their numbers;
 *  `formatBelow`: what a chain's labels count this level in. */
export interface ListLevelLook {
  marginCm: number; hangCm: number; bullet: string | null; numFormat: Parameters<typeof formatOrdinal>[1]; prefix: string; suffix: string; start: number;
  parents: string[]; chain: boolean; numChain: string | null; outer: (string | null)[]; formatBelow: Parameters<typeof formatOrdinal>[1];
}

/** Where a list stands: the outermost list's named style, its depth (0-based), the text margin
 *  around it, its place in the default numbering and the numbers of the items it is in. */
export interface ListPlace { style: ListStyle | null; depth: number; outerCm: number; cycle: OrderedCycle; chain: boolean; numbers: (string | null)[] }

export const topListPlace = (list: PMNode, sheet: Pick<StyleSheet, 'list'> | undefined): ListPlace =>
  ({ style: sheet?.list?.[String(list.attrs.listStyleName ?? '')] ?? null, depth: 0, outerCm: 0, cycle: ROOT_ORDERED_CYCLE, chain: false, numbers: [] });

/** The blocks with every ordered list that counts on from another naming its start itself:
 *  the page derives those (`listStarts`), a walk list by list cannot. */
export function countedLists(content: Fragment, sheet: StyleSheet | undefined): Fragment {
  const { fixes, implicit } = listStarts(content, sheet ?? { paragraph: {}, character: {}, table: {}, list: {} });
  for (const { pos, start } of fixes) implicit.set(pos, start);
  if (!implicit.size) return content;
  const walk = (nodes: Fragment, base: number): Fragment => {
    const out: PMNode[] = [];
    nodes.forEach((n, offset) => {
      const pos = base + offset, start = implicit.get(pos);
      const inner = n.isLeaf || n.isTextblock ? n.content : walk(n.content, pos + 1);
      out.push(start == null ? n.copy(inner) : n.type.create({ ...n.attrs, start }, inner, n.marks));
    });
    return Fragment.from(out);
  };
  return walk(content, 0);
}

/** Each item's place in its list's count; one that opens with a sub-list has no label, counts
 *  nothing and stands at the item before it. */
export function itemPlaces(list: PMNode): { index: number; labelled: boolean }[] {
  let count = 0;
  return Array.from({ length: list.childCount }, (_, i) => (isLabelless(list.child(i)) ? { index: count - 1, labelled: false } : { index: count++, labelled: true }));
}

/** The place of a list inside the item of `list` at `index` of its count. */
export function innerListPlace(list: PMNode, at: ListPlace, index: number): ListPlace {
  const level = listLevelLook(list, at);
  const numbered = level.bullet == null;
  const { listStyleType } = effectiveListLevel(list.attrs, list.type.name === 'orderedList', at.style, at.depth + 1);
  return { style: at.style, depth: at.depth + 1, outerCm: level.marginCm, cycle: childCycle(at.cycle, listStyleType, numbered), chain: level.chain,
    numbers: [...at.numbers, numbered ? formatOrdinal(level.start + index, level.formatBelow) : null] };
}

/** What a list node shows at its place, as the editor draws it. */
export function listLevelLook(list: PMNode, at: ListPlace): ListLevelLook {
  const { style, depth } = at;
  const eff = effectiveListLevel(list.attrs, list.type.name === 'orderedList', style, depth + 1);
  const marginCm = at.outerCm + LIST_LEVEL_STEP_CM + eff.indent;
  const hangCm = eff.hanging ?? 0.635;
  if (eff.kind === 'bullet') return { marginCm, hangCm, bullet: eff.bulletChar || defaultBulletChar(depth), numFormat: '1', prefix: '', suffix: '', start: 1, parents: [], chain: false, numChain: null, outer: [], formatBelow: '1' };
  const type = eff.listStyleType ?? (at.chain ? 'multilevel' : null);
  const top = eff.chainTop;
  const formatBelow = chainNumFormat(eff.chainFormat);
  const def = effectiveOrderedDefAt(top ?? type, at.cycle);
  // A list's own start, else its style level's.
  const start = listStart(list.attrs.start, eff.startAt);
  return { marginCm, hangCm, bullet: null, numFormat: type === 'multilevel' && !top ? formatBelow : def.numFormat, formatBelow, prefix: eff.numPrefix ?? '', suffix: eff.numSuffix ?? def.numSuffix, start,
    parents: type === 'multilevel' && !top && !eff.numChain ? at.numbers.filter((n) => n != null) : [], numChain: eff.numChain, outer: at.numbers,
    chain: (type === 'multilevel' && (!eff.numChain || at.chain)) || (type === NO_NUMBER && (at.chain || (!!style?.multilevel && !list.attrs.listStyleType))) };
}

/** An item's label under `level`, at `index` of its list's count. */
export const listLabel = (level: ListLevelLook, index: number) =>
  level.bullet ?? `${level.prefix}${level.numChain
    ? chainParts<string>(level.numChain, (n) => (n > level.outer.length ? formatOrdinal(level.start + index, level.formatBelow) : level.outer[n - 1])).join('')
    : [...level.parents, formatOrdinal(level.start + index, level.numFormat)].join('.')}${level.suffix}`;

const isCell = (n: PMNode) => n.type.name === 'tableCell' || n.type.name === 'tableHeader';
// Struck text recorded as a deletion is no longer the document's text.
const deleted = (n: PMNode) => n.marks.some((m) => m.type.name === 'deletion');

/** The text a field or other leaf shows: its schema text, else the extension's `renderText`
 *  (TipTap keeps that as the spec's `toText`). */
export function leafShown(n: PMNode): string {
  // A reading above its text follows it in brackets, as such text is written on one line.
  if (n.type.name === 'ruby') return `${n.attrs.base ?? ''}${n.attrs.text ? `(${n.attrs.text})` : ''}`;
  const spec = n.type.spec as { leafText?: (n: PMNode) => string; toText?: (p: { node: PMNode; pos: number; parent: PMNode | null; index: number }) => string };
  return spec.leafText?.(n) ?? spec.toText?.({ node: n, pos: 0, parent: null, index: 0 }) ?? n.textContent;
}

/** A text box's text set off by a space where it would touch the text beside it, so two
 *  boxes side by side, or a box and its paragraph's word, do not read as one word. */
export function besideBox(out: string, piece: string, box: boolean, afterBox: boolean): string {
  return (box || afterBox) && /\S$/.test(out) && /^\S/.test(piece) ? ' ' : '';
}
const isBox = (n: PMNode) => n.type.name === 'textBox' || n.type.name === 'frameGroup';

function inlineText(block: PMNode | Fragment, sheet?: StyleSheet): string {
  let out = '';
  let afterBox = false;
  block.forEach((n) => {
    if (deleted(n)) return;
    let piece: string;
    if (n.isText) piece = n.text!;
    else if (n.type.name === 'hardBreak') piece = '\n';
    else if (n.type.name === 'textBox') piece = blocksText(n.content, 0, '', sheet).join('\n');
    else if (n.type.name === 'frameGroup') piece = inlineText(n.content, sheet);
    else if (n.type.name === 'note' || n.type.name === 'image' || n.type.name === 'noteRef') return;
    else if (n.isLeaf) piece = leafShown(n);
    else piece = n.textContent;
    out += besideBox(out, piece, isBox(n), afterBox) + piece;
    afterBox = isBox(n);
  });
  return out;
}

function blocksText(content: Fragment, depth: number, lead = '', sheet?: StyleSheet, around: ListPlace | null = null): string[] {
  const lines: string[] = [];
  content.forEach((node) => {
    if (node.isTextblock) lines.push(lead + inlineText(node, sheet));
    else if (isList(node)) {
      const at = around ?? topListPlace(node, sheet);
      const level = listLevelLook(node, at);
      const places = itemPlaces(node);
      node.forEach((item, _o, i) => {
        const { index, labelled } = places[i];
        const mark = labelled ? `${'\t'.repeat(depth)}${listLabel(level, index)}\t` : '';
        const inner = blocksText(item.content, depth + 1, '', sheet, innerListPlace(node, at, index));
        // A nested list keeps its own markers; only the item's first line takes this one.
        lines.push(...inner.map((l, k) => (k ? l : mark + l)));
      });
    } else if (node.type.name === 'table') {
      node.forEach((row) => {
        const cells: string[] = [];
        row.forEach((cell) => cells.push(blocksText(cell.content, 0, '', sheet).join(' ')));
        lines.push(cells.join('\t'));
      });
    } else if (node.type.name === 'noteSection' || node.type.name === 'note') return;
    else lines.push(...blocksText(node.content, depth, lead, sheet, around));
  });
  return lines;
}

/**
 * The document with each columns section whole again: the page's fragments of one section
 * (`columnsFlow.ts`) one node, a block split between them (`joinPrev`) one block.
 */
export function joinedColumns(doc: PMNode): PMNode {
  const out: PMNode[] = [];
  doc.forEach((n) => {
    const prev = out[out.length - 1];
    if (n.type.name !== 'columns' || prev?.type !== n.type || !sameColumnsAttrs(prev, n)) {
      out.push(n);
      return;
    }
    const kids: PMNode[] = [];
    prev.forEach((k) => kids.push(k));
    n.forEach((b) => kids.push(b));
    out[out.length - 1] = prev.copy(Fragment.from(mergeJoinedBlocks(kids)));
  });
  return doc.copy(Fragment.from(out));
}

/** The document as a text file: its lines, each ended, so a last empty paragraph stays. */
export const textFile = (content: Fragment, sheet?: StyleSheet): string => `${plainText(numberedHeadings(indexesWritten(content, sheet), sheet), sheet)}\n`;

/** The blocks with each index row naming the bookmark of what it lists, as DOCX and ODT have it. */
function rowsAnchored(content: Fragment, sheet?: StyleSheet): Fragment {
  const type = content.firstChild?.type.schema.topNodeType;
  if (!sheet || !type?.validContent(content)) return content;
  const json = type.create(null, content).toJSON(), linked = linkIndexRows(json, sheet);
  return linked === json ? content : type.schema.nodeFromJSON(linked).content;
}

/** What a level's rows wear over their style, as the marks of their text. */
function rowMarks({ marks }: Schema, t: TextProps): Mark[] {
  const lines = (['bold', 'italic', 'underline', 'strike'] as const).filter((k) => t[k]).map((k) => marks[k].create());
  const run = {
    ...(t.fontFamily ? { fontFamily: t.fontFamily } : {}), ...(t.fontSizePt ? { fontSize: `${t.fontSizePt}pt` } : {}),
    ...(t.color ? { color: t.color } : {}), ...(t.caps ? { caps: t.caps } : {}),
    ...(t.bold === false ? { fontWeight: 'normal' } : {}), ...(t.italic === false ? { fontStyle: 'normal' } : {}),
  };
  return Object.keys(run).length ? [...lines, marks.textStyle.create(run)] : lines;
}

/** An index as the blocks it shows. These files have no pages, so its rows go without them;
 *  a row with an anchor (`rowsAnchored`) is a link to it. */
function indexesWritten(content: Fragment, sheet?: StyleSheet): Fragment {
  const out: PMNode[] = [];
  content.forEach((node) => {
    if (node.type.name !== 'tableOfContents') { out.push(node.isTextblock || node.isLeaf ? node : node.copy(indexesWritten(node.content, sheet))); return; }
    const { nodes, marks } = node.type.schema;
    const { titleStyle, levelStyles, entries } = node.attrs as { titleStyle?: string; levelStyles?: (string | null)[]; entries?: TocEntry[] };
    const line = (words: string, attrs: Record<string, unknown>, worn: Mark[] = []) => out.push(nodes.paragraph.create(attrs, words.split('\n').flatMap((part, i) => [
      ...(i ? [nodes.hardBreak.create()] : []), ...(part ? [node.type.schema.text(part, worn)] : [])])));
    const shown = tocTitle(node.attrs.title, node.attrs.index), formats = levelFormats(node.attrs.levelFormats);
    // Without a style of its own the title looks like a chapter heading, as on the page.
    if (shown) line(shown, { styleName: titleStyle ?? null }, !titleStyle && (!sheet?.paragraph['Heading 1'] || resolveStyle(sheet, 'Heading 1').text.bold) ? [marks.bold.create()] : []);
    for (const e of entries ?? []) {
      const styleName = levelStyles?.[e.level - 1] ?? null, own = formats?.[e.level - 1];
      line(e.see ? `${e.text}; ${e.see}` : e.text, { styleName, ...(styleName ? {} : { indent: 0.5 * Math.max(0, e.level - 1) }), ...own?.para, tabStops: null },
        [...(own ? rowMarks(node.type.schema, own.text) : []), ...(e.anchor && node.attrs.links !== false ? [marks.link.create({ href: `#${e.anchor}`, plain: true })] : [])]);
    }
  });
  return Fragment.from(out);
}

/** Each heading's chapter number as written before its text, by position. */
const chapterNumbers = (doc: PMNode, sheet?: StyleSheet): [number, string][] => [...headingNumbers(doc, sheet?.outline)]
  .map(([pos, { label, bullet }]): [number, string] => [pos, (bullet ?? label).trimEnd()]).filter(([, text]) => text);

/** The blocks with each chapter number written before its heading's text. */
function numberedHeadings(content: Fragment, sheet?: StyleSheet): Fragment {
  const type = content.firstChild?.type.schema.topNodeType;
  if (!type?.validContent(content)) return content;
  const doc = type.create(null, content);
  const tr = new Transform(doc);
  for (const [pos, text] of chapterNumbers(doc, sheet).reverse()) tr.insert(pos + 1, doc.type.schema.text(`${text} `));
  return tr.doc.content;
}

/** The chapter numbers in serialized HTML, in the look of their level. Marked, so that a
 *  document numbering its own headings leaves them out (`dropChapterNumbers`). */
function htmlChapterNumbers(host: HTMLElement, doc: PMNode, sheet: StyleSheet | undefined): void {
  const numbers = new Map(chapterNumbers(doc, sheet));
  if (!numbers.size) return;
  const els = host.querySelectorAll<HTMLElement>(Array.from({ length: MAX_OUTLINE_LEVELS }, (_, i) => `h${i + 1}`).join(', '));
  let k = 0;
  doc.descendants((node, pos) => {
    if (node.type.name !== 'heading') return;
    const el = els[k++], text = numbers.get(pos);
    if (!el || !text) return;
    const span = document.createElement('span');
    span.setAttribute(CHAPTER_NUMBER, '');
    const look = textDeclarations(sheet?.outline?.[numberingLevel(node.attrs) - 1]?.labelText ?? {});
    if (look.length) span.setAttribute('style', look.join('; '));
    span.textContent = `${text} `;
    el.prepend(span);
  });
}

const CHAPTER_NUMBER = 'data-chapter-number';
/** Drop the written chapter numbers of the levels `outline` numbers itself. */
export function dropChapterNumbers(root: ParentNode, outline: OutlineNumbering | null | undefined): boolean {
  const own = Array.from(root.querySelectorAll(`[${CHAPTER_NUMBER}]`))
    .filter((el) => {
      const h = el.closest('h1, h2, h3, h4, h5, h6, h7, h8, h9, h10');
      return !!h && outlineLevelAt(outline, Number(h.getAttribute('data-num-level') ?? h.tagName.slice(1)));
    });
  for (const el of own) el.remove();
  return own.length > 0;
}

/** The plain text of blocks, as both word processors save it: a line per paragraph, a list
 *  item led by its marker and a tab, a table row's cells joined by tabs. */
export function plainText(content: Fragment, sheet: StyleSheet | undefined = styleSheet()): string {
  if (content.firstChild?.isInline) return inlineText(content);
  // A selection within one paragraph is that text alone, without its list marker.
  let blocks = 0;
  content.descendants((n) => { if (n.isTextblock) blocks++; return blocks < 2 && !n.isTextblock; });
  if (blocks < 2) {
    let only: PMNode | null = null;
    content.descendants((n) => { if (n.isTextblock) only = n; return !only; });
    if (only || !content.size) return only ? inlineText(only) : '';
  }
  return blocksText(countedLists(content, sheet), 0, '', sheet).join('\n');
}

// Markdown

const MD_ESCAPE = /[\\`*_[\]<>~|]/g;
// `&` only where it would start an entity reference.
const mdText = (s: string) => s.replace(MD_ESCAPE, '\\$&').replace(/&(?=#?\w+;)/g, '\\&');

const MD_MARKS: Record<string, [string, string] | ((m: Mark) => [string, string])> = {
  bold: ['**', '**'],
  italic: ['*', '*'],
  strike: ['~~', '~~'],
  underline: ['<u>', '</u>'],
  subscript: ['<sub>', '</sub>'],
  superscript: ['<sup>', '</sup>'],
  link: (m) => ['[', `](${mdAddress(m.attrs.href)})`],
};
const MD_ORDER = ['link', 'bold', 'italic', 'strike', 'underline', 'subscript', 'superscript'];

// A link's address escapes what would end it, a percent-encoded SVG's brackets too.
const mdAddress = (href: unknown) => String(href ?? '').replace(/[()\s]/g, (c) => ({ '(': '%28', ')': '%29' })[c] ?? encodeURIComponent(c));
const mdPicture = (n: PMNode) => `![${mdText(String(n.attrs.alt ?? ''))}](${mdAddress(n.attrs.src)})`;

// A text box or a frame group on one line: its paragraphs' text and its pictures.
function mdBox(box: PMNode): string {
  const parts: string[] = [];
  box.descendants((n) => {
    if (n.isTextblock) { parts.push(mdInline(n).replace(/\\\n/g, ' ')); return false; }
    if (n.type.name === 'image') parts.push(mdPicture(n));
    return true;
  });
  return parts.filter((p) => p.trim()).join(' ');
}

function mdInline(block: PMNode): string {
  let out = '';
  const open: Mark[] = [];
  const delim = (m: Mark) => { const d = MD_MARKS[m.type.name]; return typeof d === 'function' ? d(m) : d; };
  const closeTo = (keep: number) => { while (open.length > keep) out += delim(open.pop()!)[1]; };
  let afterBox = false;
  block.forEach((n) => {
    if (deleted(n)) return;
    let text: string;
    if (n.isText) text = mdText(n.text!);
    else if (n.type.name === 'hardBreak') text = '\\\n';
    else if (n.type.name === 'image') text = mdPicture(n);
    else if (n.type.name === 'note') return;
    else if (n.type.name === 'noteRef') text = `[^${noteKey(n.attrs.id)}]`;
    else if (isBox(n)) text = mdBox(n);
    else text = mdText(n.isLeaf ? leafShown(n) : n.textContent);
    text = besideBox(out, text, isBox(n), afterBox) + text;
    afterBox = isBox(n);
    const want = MD_ORDER.flatMap((name) => n.marks.filter((m) => m.type.name === name));
    let keep = 0;
    while (keep < open.length && keep < want.length && open[keep].eq(want[keep])) keep++;
    // Emphasis may not open or close on a space: those spaces stay outside it.
    const lead = want.length > keep ? text.match(/^\s*/)![0] : '';
    closeTo(keep);
    out += lead;
    text = text.slice(lead.length);
    for (const m of want.slice(keep)) { out += delim(m)[0]; open.push(m); }
    const trail = text.match(/\s*$/)![0];
    out += text.slice(0, text.length - trail.length);
    if (trail) { closeTo(0); out += trail; }
  });
  closeTo(0);
  return out;
}

const isMdList = (block: string) => /^\s*(?:-|\d+\.) /.test(block);
const mdBlockStart = (s: string) => s.replace(/^(\s*)([#>+-]|\d+[.)])(?=\s|$)/, '$1\\$2');

function mdBlocks(content: Fragment, indent: string, inCell = false, sheet?: StyleSheet, around: ListPlace | null = null): string[] {
  const out: string[] = [];
  content.forEach((node) => {
    const name = node.type.name;
    // A pipe table's cell holds no heading: there it is bold.
    // A paragraph in the Title style heads the file as a level-one heading.
    const title = name === 'paragraph' && node.attrs.styleName === 'Title' && mdInline(node).trim() !== '';
    if ((name === 'heading' || title) && inCell) { const text = mdInline(node).trim(); if (text) out.push(`**${text}**`); }
    else if (title) out.push(`${indent}# ${mdInline(node).replace(/\n/g, ' ')}`);
    else if (name === 'heading') out.push(`${indent}${'#'.repeat(Math.min(6, Number(node.attrs.level) || 1))} ${mdInline(node)}`);
    else if (node.isTextblock) {
      const text = mdInline(node);
      if (text.trim()) out.push(text.split('\n').map((l) => indent + mdBlockStart(l)).join('\n'));
    } else if (isList(node)) {
      let items: string[] = [];
      const at = around ?? topListPlace(node, sheet);
      const level = listLevelLook(node, at);
      const places = itemPlaces(node);
      node.forEach((item, _o, i) => {
        const { index, labelled } = places[i];
        // Another marker opens another list.
        if (i && labelled !== places[i - 1].labelled && level.bullet == null) { out.push(items.join('\n')); items = []; }
        // Markdown has no label of its own words: such a level is a bullet, the words its text.
        const fixed = level.bullet == null && !level.numFormat;
        const bullet = level.bullet == null && !fixed && labelled ? `${level.start + index}.` : '-';
        const words = fixed && item.firstChild?.isTextblock ? mdText(listLabel(level, index)) : '';
        // A sub-list follows its item's text on the next line, or the list would read as loose;
        // one opening with an empty item keeps the blank line, its bare `-` would underline the text.
        const inner = mdBlocks(item.content, ' '.repeat(bullet.length + 1), inCell, sheet, innerListPlace(node, at, index))
          .reduce((all, part, k, parts) => (k ? `${all}${/^\s*(?:-|\d+\.) \S/.test(part) && !isMdList(parts[k - 1]) ? '\n' : '\n\n'}${part}` : part), '');
        items.push(`${indent}${bullet} ${words && `${words} `}${inner.slice(bullet.length + 1) || ''}`.replace(/\n/g, `\n${indent}`));
      });
      out.push(items.join('\n'));
    } else if (name === 'table' && inCell) {
      // A pipe table cannot nest: a table in a cell is its rows, the cells' text side by side.
      node.forEach((row) => {
        const cells: string[] = [];
        row.forEach((cell) => cells.push(mdBlocks(cell.content, '', true, sheet).join(' ')));
        out.push(cells.filter(Boolean).join(' '));
      });
    } else if (name === 'table') {
      const rows: string[][] = [];
      node.forEach((row) => {
        const cells: string[] = [];
        row.forEach((cell) => {
          const text = mdBlocks(cell.content, '', true, sheet).join('<br>').replace(/\\?\n/g, '<br>').replace(/^\\?- /, '');
          cells.push(text);
          for (let k = 1; k < (Number(cell.attrs.colspan) || 1); k++) cells.push('');
        });
        rows.push(cells);
      });
      const width = Math.max(...rows.map((r) => r.length));
      const line = (r: string[]) => `${indent}| ${Array.from({ length: width }, (_, k) => r[k] ?? '').join(' | ')} |`;
      out.push([line(rows[0] ?? []), `${indent}|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n'));
    } else if (name === 'noteSection') return;
    else out.push(...mdBlocks(node.content, indent, inCell, sheet, around));
  });
  return out;
}

// A note's label in GitHub's footnote syntax: no space, bracket or caret.
const noteKey = (id: unknown) => String(id ?? '').replace(/[^\p{L}\p{N}_-]/gu, '_') || 'note';

/** Links to a heading's bookmark led to the address GitHub's dialect gives the heading: its words
 *  in lower case with hyphens, a repeated one counted. An index row leading elsewhere is text. */
function headingLinks(content: Fragment): Fragment {
  const used = new Map<string, number>(), at = new Map<string, string>();
  content.descendants((node) => {
    if (node.type.name !== 'heading') return;
    const base = node.textBetween(0, node.content.size, '', leafShown).trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    node.descendants((c) => { for (const m of c.marks) if (m.type.name === 'bookmark') at.set(`#${m.attrs.name}`, `#${base}${n ? `-${n}` : ''}`); });
    return false;
  });
  const led = (nodes: Fragment): Fragment => Fragment.from(nodes.content.map((node) => node.isInline
    ? node.mark(node.marks.flatMap((m) => (m.type.name !== 'link' ? [m] : at.has(m.attrs.href) ? [m.type.create({ ...m.attrs, href: at.get(m.attrs.href) })]
      : m.attrs.plain && /^#(?:_Toc|__RefHeading)/.test(m.attrs.href) ? [] : [m])))
    : node.isLeaf ? node : node.copy(led(node.content))));
  return led(content);
}

/** The document as Markdown (GitHub's dialect: pipe tables, `~~`, footnotes); pictures as data. */
export function markdown(content: Fragment, sheet: StyleSheet | undefined = styleSheet()): string {
  const out = mdBlocks(headingLinks(countedLists(numberedHeadings(indexesWritten(rowsAnchored(content, sheet), sheet), sheet), sheet)), '', false, sheet);
  // Each note once, after the text: `[^id]: …`, its further paragraphs indented under it.
  const notes = new Map<string, string[]>();
  content.descendants((n) => {
    if (n.type.name !== 'note') return true;
    const key = noteKey(n.attrs.id);
    notes.set(key, [...(notes.get(key) ?? []), mdInline(n).replace(/\n/g, '\n    ')]);
    return false;
  });
  for (const [key, paras] of notes) out.push(`[^${key}]: ${paras.join('\n\n    ')}`);
  return `${out.join('\n\n')}\n`;
}

// HTML

/** Resolves a CSS custom property the editor's own sheet defines (`--font-mono`), or null. */
export type VarResolver = (name: string) => string | null;

// `var(--a, fallback)` with the element's own custom properties first, then the sheet's.
function substitute(value: string, local: Map<string, string>, global: VarResolver, depth = 0): string | null {
  if (depth > 8) return null;
  let failed = false;
  let out = '';
  let i = 0;
  while (i < value.length) {
    const at = value.indexOf('var(', i);
    if (at < 0) { out += value.slice(i); break; }
    out += value.slice(i, at);
    let level = 0, end = at + 3;
    for (; end < value.length; end++) {
      if (value[end] === '(') level++;
      else if (value[end] === ')' && --level === 0) break;
    }
    const inner = value.slice(at + 4, end);
    const comma = inner.indexOf(',');
    const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
    const own = local.get(name) ?? global(name);
    const picked = own != null && own.trim() !== '' ? own : comma < 0 ? null : inner.slice(comma + 1);
    const resolved = picked == null ? null : substitute(picked, local, global, depth + 1);
    if (resolved == null) failed = true;
    else out += resolved;
    i = end + 1;
  }
  return failed ? null : out;
}

const PX_PER = { px: 1, pt: 4 / 3, cm: 96 / 2.54, mm: 96 / 25.4, in: 96 } as const;
// A sum of lengths (what the editor's indents are: an inset, the indent, a hang) as one length.
function sumCalc(value: string): string {
  return value.replace(/calc\(([^()]*)\)/g, (whole, body: string) => {
    let px = 0;
    for (const term of body.split(/\s+(?=[+-]\s)/)) {
      const m = /^([+-])?\s*(-?[\d.]+)(px|pt|cm|mm|in)?$/.exec(term.trim());
      if (!m) return whole;
      px += (m[1] === '-' ? -1 : 1) * parseFloat(m[2]) * (m[3] ? PX_PER[m[3] as keyof typeof PX_PER] : 1);
    }
    return `${+(px / PX_PER.pt).toFixed(2)}pt`;
  });
}

// A font stack once per family: the editor's stacks repeat their fallbacks.
export function fontList(value: string): string {
  const seen = new Set<string>();
  return value.split(',').map((s) => s.trim()).filter((f) => {
    const key = f.replace(/^["']|["']$/g, '').toLowerCase();
    return f && !seen.has(key) && seen.add(key);
  }).join(', ');
}

const LOGICAL: Record<string, [string, string]> = {
  'margin-inline-start': ['margin-left', 'margin-right'],
  'margin-inline-end': ['margin-right', 'margin-left'],
  'padding-inline-start': ['padding-left', 'padding-right'],
  'padding-inline-end': ['padding-right', 'padding-left'],
};

/** An element's style with the editor's custom properties resolved and dropped, its
 *  logical sides made physical, so an application without them reads the same values. */
export function resolvedStyle(el: HTMLElement, global: VarResolver): string {
  const local = new Map<string, string>();
  const decls: [string, string][] = [];
  for (let i = 0; i < el.style.length; i++) {
    const name = el.style[i];
    const value = el.style.getPropertyValue(name);
    if (name.startsWith('--')) local.set(name, value);
    else decls.push([name, value]);
  }
  // The editor's spacing variables as the properties editor.css draws from them.
  const has = (name: string) => decls.some(([n]) => n === name);
  const before = local.get('--space-before');
  if (before && !has('margin-top')) decls.push(['margin-top', before]);
  const fixed = local.get('--line-fixed'), factor = parseFloat(local.get('--line-factor') ?? '');
  if (!has('line-height') && fixed && fixed !== 'initial') decls.push(['line-height', fixed]);
  else if (!has('line-height') && factor > 0 && factor !== 1) decls.push(['line-height', String(+(factor * (parseFloat(local.get('--natural-line') ?? '') || 1.15)).toFixed(3))]);
  const rtl = el.closest('[dir]')?.getAttribute('dir') === 'rtl';
  const out: string[] = [];
  for (const [name, raw] of decls) {
    let value = raw.includes('var(') ? substitute(raw, local, global) : raw;
    if (value == null) continue;
    value = sumCalc(value);
    if (name === 'font-family') value = fontList(value);
    if (!value.trim() || /var\(|round\(/.test(value)) continue;
    const physical = LOGICAL[name]?.[rtl ? 1 : 0] ?? name;
    if (/^0(?:px|pt)?$/.test(value) && physical !== name) continue;
    out.push(`${physical}: ${value}`);
  }
  return out.join('; ');
}

export interface HtmlLook {
  /** The custom properties of the editor's sheet. */
  vars: VarResolver;
  /** The body text's font family and size, and per heading level its own, as the page shows them. */
  body: { fontFamily: string; fontSize: string };
  headings: Record<number, { fontFamily: string; fontSize: string; fontWeight: string; color: string }>;
  /** The document's named styles, which the page draws from its own stylesheet. */
  sheet?: StyleSheet;
}

const BLOCK_SELECTOR = `p, ${HEADING_TAGS}`;

/** Make serialized editor HTML stand on its own: every style resolved, the body font on
 *  each block that has none. `keep` holds the original style in `data-pm-style`, so the
 *  editor reads its own copy back unchanged (`ownStyles`). */
export function selfContained(root: ParentNode, look: HtmlLook, keep: boolean): void {
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[style], ' + BLOCK_SELECTOR))) {
    const original = el.getAttribute('style') ?? '';
    let style = resolvedStyle(el, look.vars);
    if (el.matches(BLOCK_SELECTOR)) {
      const level = /^H(\d+)$/.exec(el.tagName)?.[1];
      const base = level ? look.headings[+level] : null;
      const add: string[] = [];
      // A nested item's text takes its font from the item around it; its margins it never does.
      if (!el.closest('li li')) {
        const font = fontList(base?.fontFamily ?? look.body.fontFamily);
        const size = base?.fontSize ?? look.body.fontSize;
        if (font && !/font-family/.test(style)) add.push(`font-family: ${font}`);
        if (size && !/font-size/.test(style)) add.push(`font-size: ${size}`);
        if (base?.fontWeight && !/font-weight/.test(style)) add.push(`font-weight: ${base.fontWeight}`);
        if (base?.color && !/(?:^|;\s*)color/.test(style)) add.push(`color: ${base.color}`);
      }
      if (!/margin-top/.test(style)) add.push('margin-top: 0');
      if (!/margin-bottom/.test(style)) add.push('margin-bottom: 0');
      // An element past h6 is unknown to other readers, which would run it into the line.
      if (Number(level) > 6) add.push('display: block');
      style = [style, ...add].filter(Boolean).join('; ');
    }
    if (style === original) continue;
    if (keep) el.setAttribute('data-pm-style', original);
    if (style) el.setAttribute('style', style);
    else el.removeAttribute('style');
  }
}

/** The editor's own HTML back as it copied it (the inverse of `selfContained`'s `keep`). */
export function ownStyles(root: ParentNode): boolean {
  const kept = Array.from(root.querySelectorAll<HTMLElement>('[data-pm-style]'));
  for (const el of kept) {
    const original = el.getAttribute('data-pm-style')!;
    if (original) el.setAttribute('style', original);
    else el.removeAttribute('style');
    el.removeAttribute('data-pm-style');
  }
  return kept.length > 0;
}

const pt = (px: string) => (/px$/.test(px) ? `${+(parseFloat(px) * 0.75).toFixed(2)}pt` : px);

/** How the live page shows text: the sheet's custom properties, the body font, and each
 *  heading level present in the page. */
export function pageLook(page: HTMLElement, sheet?: StyleSheet): HtmlLook {
  const css = getComputedStyle(page);
  const headings: HtmlLook['headings'] = {};
  for (const level of HEADING_LEVELS) {
    const h = page.querySelector<HTMLElement>(`h${level}`);
    if (!h) continue;
    const s = getComputedStyle(h);
    headings[level] = { fontFamily: s.fontFamily, fontSize: pt(s.fontSize), fontWeight: s.fontWeight, color: s.color };
  }
  return {
    vars: (name) => css.getPropertyValue(name).trim() || null,
    body: { fontFamily: css.fontFamily, fontSize: pt(css.fontSize) },
    headings,
    sheet,
  };
}

// The page draws a named style from the document's stylesheet (`styleCss`): here each block
// and run takes its style's declarations ahead of its own, the default style where it names
// none, and a style that hides its text hides it.
function namedStyles(host: HTMLElement, sheet: StyleSheet): void {
  const byLevel = new Map<number, string>();
  for (const s of Object.values(sheet.paragraph)) if (s.outlineLevel && !byLevel.has(s.outlineLevel)) byLevel.set(s.outlineLevel, s.name);
  for (const el of Array.from(host.querySelectorAll<HTMLElement>(`${BLOCK_SELECTOR}, [data-char-style]`))) {
    const char = el.getAttribute('data-char-style');
    const level = /^H(\d+)$/.exec(el.tagName)?.[1];
    const name = char ?? el.getAttribute('data-style') ?? (level ? byLevel.get(+level) : el.tagName === 'P' ? DEFAULT_STYLE : null);
    if (!name) continue;
    const { css, hidden } = styleDeclarations(sheet, name, char != null ? 'character' : 'paragraph');
    const hide = hidden && !el.querySelector('[data-hidden="false"]') ? ['display: none'] : [];
    const style = [...css, ...hide, el.getAttribute('style') ?? ''].filter(Boolean).join('; ');
    if (style) el.setAttribute('style', style);
  }
  for (const el of Array.from(host.querySelectorAll<HTMLElement>('[data-hidden="true"]'))) el.style.display = 'none';
}

export const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The page draws a note's number as a decoration: here each anchor links to its note at the
// end, which leads with its number linking back, below a rule. A bookmark becomes an id.
function anchors(host: HTMLElement): void {
  // An id holds no space: a bookmark named with one gets `_` there, and links to it follow.
  const ids = new Map<string, string>();
  for (const span of Array.from(host.querySelectorAll<HTMLElement>('span[data-bookmark]'))) {
    const name = span.getAttribute('data-bookmark') ?? '';
    if (!name || ids.has(name)) continue;
    let id = name.replace(/\s/g, '_');
    while (host.querySelector(`[id="${CSS.escape(id)}"]`)) id += '_';
    span.id = id;
    ids.set(name, id);
  }
  for (const a of Array.from(host.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'))) {
    let name = a.getAttribute('href')!.slice(1);
    try { name = decodeURIComponent(name); } catch { /* as written */ }
    if (ids.has(name)) a.setAttribute('href', `#${ids.get(name)}`);
    // A link within the document stays in its window.
    a.removeAttribute('target');
    a.removeAttribute('rel');
  }
  const key = (id: string | null) => (id ?? '').replace(/[^\w-]/g, '_');
  for (const sup of Array.from(host.querySelectorAll<HTMLElement>('sup[data-note-ref]'))) {
    const a = document.createElement('a');
    a.href = `#note-${key(sup.getAttribute('data-note-ref'))}`;
    a.id = `ref-${key(sup.getAttribute('data-note-ref'))}`;
    sup.replaceWith(a);
    a.appendChild(sup);
  }
  // A note's paragraphs share one `div` holding its id, so a reader takes them as one note.
  const wraps = new Map<string, HTMLElement>();
  for (const note of Array.from(host.querySelectorAll<HTMLElement>('div[data-note-id]'))) {
    const id = key(note.getAttribute('data-note-id'));
    const wrap = wraps.get(id);
    if (wrap) { wrap.appendChild(note); continue; }
    const box = document.createElement('div');
    box.id = `note-${id}`;
    wraps.set(id, box);
    note.replaceWith(box);
    box.appendChild(note);
    const back = document.createElement('a');
    back.href = `#ref-${id}`;
    back.textContent = note.getAttribute('data-note-label') || note.getAttribute('data-note-num') || '*';
    const sup = document.createElement('sup');
    sup.appendChild(back);
    note.prepend(sup, ' ');
  }
  host.querySelector('div[data-notes]')?.before(document.createElement('hr'));
}

// A side-wrapped picture floats to the side its frame stands at in the column (its offset,
// else its wrap; the page's 17 cm text width), one wrapped above and below stands alone.
function floats(host: HTMLElement): void {
  const column = (17 * 96) / 2.54;
  for (const img of Array.from(host.querySelectorAll<HTMLElement>('img[data-wrap]'))) {
    const wrap = img.getAttribute('data-wrap');
    if (img.hasAttribute('data-anchor-page')) continue;
    if (wrap === 'left' || wrap === 'right') {
      const offset = parseFloat(img.getAttribute('data-wrap-offset') ?? '');
      const width = parseFloat(img.style.width) || 0;
      const side = Number.isFinite(offset) ? ((offset * 96) / 2.54 + width / 2 > column / 2 ? 'right' : 'left') : wrap;
      img.style.float = side;
      img.style.setProperty(side === 'left' ? 'margin-right' : 'margin-left', '0.3cm');
      img.style.marginBottom = '0.2cm';
    } else if (wrap === 'topBottom') img.style.display = 'block';
  }
}

// A text box holds blocks, which no paragraph may: each box (or group of them) leaves its
// paragraph for a block of its own beside it, before it when no text precedes it, after it
// otherwise; a paragraph it leaves with nothing to show goes.
const BLOCKS = 'div, p, table, ul, ol, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10';
function hoistBoxes(host: HTMLElement): void {
  for (let para; (para = Array.from(host.querySelectorAll<HTMLElement>('p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10')).find((p) => p.querySelector(BLOCKS)));) {
    const shows = (n: Node) => !!n.textContent?.trim() || (n instanceof Element && !!(n.matches('img, br') || n.querySelector('img')));
    let after = para;
    for (const child of Array.from(para.childNodes)) {
      if (!(child instanceof HTMLElement) || !(child.matches(BLOCKS) || child.querySelector(BLOCKS))) continue;
      let text = false;
      for (let n = child.previousSibling; n && !text; n = n.previousSibling) text = shows(n);
      let box: HTMLElement = child;
      if (!child.matches(BLOCKS)) {
        box = document.createElement('div');
        if (child.getAttribute('style')) box.setAttribute('style', child.getAttribute('style')!);
        box.append(...Array.from(child.childNodes));
        child.remove();
      }
      if (text) { after.after(box); after = box; } else para.before(box);
    }
    if (!Array.from(para.childNodes).some(shows)) para.remove();
  }
}

// A drop cap's letters float over its lines, sized as in both word processors' files. The
// block keeps the cap's data and the letters their mark, so a reader here takes it back.
const DROP_LETTERS = 'data-drop-letters';
function dropCaps(host: HTMLElement): void {
  for (const block of Array.from(host.querySelectorAll<HTMLElement>('[data-drop-cap]'))) {
    let cap: DropCap | null = null;
    try { cap = normalizeDropCap(JSON.parse(block.getAttribute('data-drop-cap')!)); } catch { /* none */ }
    const walk = document.createTreeWalker(block, 4);
    const texts: Text[] = [];
    while (walk.nextNode()) texts.push(walk.currentNode as Text);
    let left = cap ? dropCapChars(texts.map((n) => n.data).join(''), cap) : 0;
    if (!cap || !left) { block.removeAttribute('data-drop-cap'); continue; }
    const range = document.createRange();
    range.setStart(block, 0);
    for (const n of texts) {
      if (left <= n.length) { range.setEnd(n, left); break; }
      left -= n.length;
    }
    const size = parseFloat(pt(block.style.fontSize)) || 12;
    const { capPt, line } = dropCapSize(cap, size, block.style.lineHeight);
    const letters = document.createElement('span');
    letters.setAttribute(DROP_LETTERS, '');
    letters.style.cssText = `float: left; font-size: ${capPt}pt; line-height: ${+(cap.lines * line).toFixed(1)}pt; margin-right: ${cap.distance}cm`;
    letters.append(range.extractContents());
    block.prepend(letters);
  }
}

/** Written drop caps back as the block's text, for the block's own data to size. */
export function dropLettersBack(root: ParentNode): void {
  for (const el of Array.from(root.querySelectorAll(`[${DROP_LETTERS}]`))) el.replaceWith(...Array.from(el.childNodes));
}

// HTML has no tab stops, only one step for all tabs: the block's first stop, else the page's.
function tabs(host: HTMLElement, interval: string | null): void {
  for (const el of Array.from(host.querySelectorAll<HTMLElement>(BLOCK_SELECTOR))) {
    if (!el.textContent?.includes('\t')) continue;
    const first = parseFloat(el.getAttribute('data-tab-stops') ?? '');
    el.style.whiteSpace = 'pre-wrap';
    el.style.setProperty('tab-size', first > 0 ? `${first}cm` : interval || '1.25cm');
  }
}

/** The document's blocks as standalone HTML (every style resolved, the editor's own
 *  attributes and recorded deletions removed), in a detached `div`. */
export function htmlBody(source: PMNode, look: HtmlLook): HTMLElement {
  const spaced = look.sheet ? withDroppedSpace(source, look.sheet) : source;
  const doc = spaced.copy(indexesWritten(rowsAnchored(spaced.content, look.sheet), look.sheet));
  const host = document.createElement('div');
  host.appendChild(DOMSerializer.fromSchema(doc.type.schema).serializeFragment(doc.content, { document }));
  htmlChapterNumbers(host, doc, look.sheet);
  // Struck recorded deletions are not the document's text; nor are the editor's own handles.
  for (const el of Array.from(host.querySelectorAll('del[data-deletion], [data-deletion], .ProseMirror-widget'))) el.remove();
  // A formula is its MathML, the source in its annotation and, for a reader without MathML, its alttext.
  for (const span of Array.from(host.querySelectorAll('span[data-formula]'))) {
    const latex = span.getAttribute('data-formula') ?? '';
    const holder = document.createElement('span');
    const style = span.getAttribute('data-display-style');
    holder.innerHTML = mathmlDocument(parseLatex(latex), span.getAttribute('data-display') === 'true', latex, undefined, style ? style === 'true' : null, span.getAttribute('data-spacing') === 'lo' ? 'lo' : null);
    holder.firstElementChild?.setAttribute('alttext', latex);
    span.replaceWith(...Array.from(holder.childNodes));
  }
  if (look.sheet) namedStyles(host, look.sheet);
  floats(host);
  // The space round a cell's text: the cell's own, else its table's, else the page's.
  for (const cell of Array.from(host.querySelectorAll<HTMLElement>('td, th'))) {
    // A header cell is as bold and as centred as its text says, where a browser makes it both.
    if (cell.tagName === 'TH') { cell.style.fontWeight ||= 'normal'; cell.style.textAlign ||= 'start'; }
    const table = cell.closest('table');
    cell.style.padding = CELL_PAD_VARS.map((v, i) => cell.style.getPropertyValue(v) || table?.style.getPropertyValue(v) || `${DEFAULT_CELL_PADDING[i]}cm`).join(' ');
  }
  selfContained(host, look, false);
  listLooks(host, countedLists(doc.content, look.sheet), look.sheet);
  dropCaps(host);
  tabs(host, look.vars('--tab-interval'));
  anchors(host);
  hoistBoxes(host);
  for (const el of Array.from(host.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      // A note's kind stays, for a reader to tell an endnote (`import/textFormats.ts`), and a chapter number's mark.
      // `colwidth` is the editor's (the `colgroup` holds the widths), `alt` belongs to a picture alone.
      if (/^(?:data-(?!(?:note-kind|chapter-number|num-level|drop-cap|drop-letters)$)|class$|contenteditable$|draggable$|colwidth$)/.test(attr.name) || (attr.name === 'alt' && el.tagName !== 'IMG')) el.removeAttribute(attr.name);
    }
  }
  for (const table of Array.from(host.querySelectorAll<HTMLElement>('table'))) {
    table.style.borderCollapse = 'collapse';
    for (const cell of Array.from(table.querySelectorAll<HTMLElement>('td, th'))) {
      if (!/border/.test(cell.getAttribute('style') ?? '')) cell.style.border = '0.5pt solid #000';
      cell.style.verticalAlign ||= 'top';
    }
  }
  for (const h of Array.from(host.querySelectorAll('h7, h8, h9, h10'))) {
    const div = document.createElement('div');
    for (const { name, value } of Array.from(h.attributes)) div.setAttribute(name, value);
    div.setAttribute('role', 'heading');
    div.setAttribute('aria-level', h.tagName.slice(1));
    div.append(...Array.from(h.childNodes));
    h.replaceWith(div);
  }
  return host;
}

const LIST_KEYWORD: Record<string, string> = { '': 'none', '1': 'decimal', a: 'lower-alpha', A: 'upper-alpha', i: 'lower-roman', I: 'upper-roman' };

/** Each list's labels and margins as the page draws them (a named list style's too): the
 *  serialized `ul`/`ol` follow the document's lists in order. A label goes onto its item as
 *  a CSS string, after the nearest keyword for a reader that knows no string. */
function listLooks(host: HTMLElement, doc: Fragment, sheet: StyleSheet | undefined): void {
  const els = Array.from(host.querySelectorAll<HTMLElement>('ul, ol'));
  let k = 0;
  const walk = (list: PMNode, at: ListPlace) => {
    const el = els[k++];
    const level = listLevelLook(list, at);
    const places = itemPlaces(list);
    const gaps = places.some((p) => !p.labelled);
    if (el) {
      el.style.paddingInlineStart = `${+(level.marginCm - at.outerCm).toFixed(3)}cm`;
      if (el.tagName === 'OL') el.setAttribute('start', String(level.start));
      const items = Array.from(el.children).filter((c): c is HTMLElement => c.tagName === 'LI');
      items.forEach((li, i) => {
        const { index, labelled } = places[i] ?? { index: i, labelled: true };
        if (!labelled) { li.setAttribute('style', `list-style-type: none; ${li.getAttribute('style') ?? ''}`.trim()); return; }
        // A reader counting by itself would count the item without a label.
        if (gaps && level.bullet == null) li.setAttribute('value', String(level.start + index));
        const keyword = level.bullet != null ? 'disc' : LIST_KEYWORD[level.numFormat] ?? 'decimal';
        const label = JSON.stringify(`${listLabel(level, index)} `).replace(/[\u2028\u2029]/g, ' ');
        li.setAttribute('style', `list-style-type: ${keyword}; list-style-type: ${label}; ${li.getAttribute('style') ?? ''}`.trim());
      });
    }
    list.forEach((item, _o, i) => item.forEach((c) => { if (isList(c)) walk(c, innerListPlace(list, at, places[i].index)); }));
  };
  const visit = (node: PMNode | Fragment) => node.forEach((n) => {
    if (isList(n)) walk(n, topListPlace(n, sheet));
    else if (!n.isLeaf || n.type.name === 'textBox') visit(n);
  });
  visit(doc);
}

/** The document as one HTML file: no stylesheet, script or address it needs, pictures as data. */
export function htmlDocument(doc: PMNode, look: HtmlLook, meta: { title: string; lang: string; rtl: boolean }): string {
  const host = htmlBody(doc, look);
  const body = `font-family: ${fontList(look.body.fontFamily)}; font-size: ${look.body.fontSize}`;
  return `<!DOCTYPE html>
<html lang="${escHtml(meta.lang)}"${meta.rtl ? ' dir="rtl"' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(meta.title)}</title>
</head>
<body style="${escHtml(body)}; max-width: 17cm; margin: 2cm auto; padding: 0 1em">
${host.innerHTML}
</body>
</html>
`;
}

/** The clipboard's serializer: `base`'s HTML made self-contained for other applications,
 *  as `page` shows it, its own styles kept for a paste back here. A picture still named by
 *  its key (one neither the image store nor the session could fill) leaves without it. */
export function selfContainedSerializer(base: DOMSerializer, page: () => HTMLElement | null): DOMSerializer {
  const serializer = new DOMSerializer(base.nodes, base.marks);
  const serialize = serializer.serializeFragment.bind(serializer);
  // ProseMirror serializes each node's content through this method again: only the outermost
  // call resolves, or a second pass would keep the first one's output as the original style.
  let depth = 0;
  serializer.serializeFragment = ((fragment, options, target) => {
    depth++;
    let out;
    try { out = serialize(fragment, options, target as HTMLElement); } finally { depth--; }
    if (depth) return out;
    const root = page();
    if (root) selfContained(out, pageLook(root), true);
    dropKeysIn(out as ParentNode);
    return out;
  }) as DOMSerializer['serializeFragment'];
  return serializer;
}
