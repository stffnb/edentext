// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Node, mergeAttributes } from '@tiptap/core';
import { REBUILDING } from './trackChanges';
import { styleSheet } from '../../styles/sheet.svelte';
import { DEFAULT_STYLE, formatDeclarations, propsFromBlock, resolveStyle, type ResolvedStyle, type StyleSheet } from '../../styles/styleSheet';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { MAX_HEADING_LEVEL } from '../../styles/headings';
import { indexSeqCategory, seqCategoryOf } from './caption';
import { blockText, headingNumbers, numberLead } from './outline';
import { listsTocMark, tocMarkOf } from './tocEntryField';
import { indexEntries, indexPageText, indexRows, type PagePrint } from './indexEntry';
import { onPageLabels, sheetPrint } from './pageField';
import { bibliographyEntries, bibliographyRows } from './bibliographyEntry';
import { isCitationStyle, type CitationStyle, type CiteBrackets } from '../../utils/citationStyle';
import { t } from '../../i18n/i18n.svelte';
import { NodeSelection, Selection, type Transaction } from '@tiptap/pm/state';
import { carriesBreak, takeBreak } from './pageBreak';
import type { NodeType, ResolvedPos } from '@tiptap/pm/model';
import { splitListAt } from './listStyle';
import { formatTabStops, nextStopCm, normalizeLeader, parseTabStops, type TabStop } from './tabStops';
import { inNote } from './notes';
import { columnWidthsAttr } from '../../utils/columnWidths';
import type { EditorView } from '@tiptap/pm/view';
import { leadingBelow, pageOfElement, topInEditor, scheduleFieldRound, isPageless, isSplitPane, FORCE_PAGE_RECALC, PAGES_WANTED, type FieldWrite, type PageGrid, type VMargins } from './pageBreaks';

// A generated index: a block atom listing every source with its page number — the
// headings for a table of contents, the captions of one category for a list of figures
// or tables. Like a Word/LO field it shows its cached `entries` until updated
// (`updateIndexes`); `entries: null` has none yet and generates on mount.

export type TocEntry = {
  text: string;
  level: number;
  /** As the page prints it: "iv" in a section counting in roman numerals. */
  page: PagePrint;
  /** Alphabetical index: every page the term appears on, `page` being the first. Empty for a
   *  row that shows no page: a term heading its subentries, a marked entry saying so. */
  pages?: PagePrint[];
  /** Alphabetical index only: the cross-references printed after the pages ("See also …"). */
  see?: string;
  /** The bookmark a file's row links to; an update leaves it out. */
  anchor?: string;
};

// Which sources the index collects. ODF has an element per family
// (text:table-of-content / -illustration-index / -table-index), Word the TOC field's
// \c switch.
export type IndexKind = 'toc' | 'figures' | 'tables' | 'alphabetical' | 'bibliography';

export function indexKindOf(value: unknown): IndexKind {
  return value === 'figures' || value === 'tables' || value === 'alphabetical' || value === 'bibliography'
    ? value
    : 'toc';
}

// The heading above the entries, in the language the app speaks — the same names the
// References menu offers. An imported index keeps the one its file used ("Inhalt",
// "目錄", …), or none at all where the file put its heading in a separate paragraph
// (`''`); an inserted one gets this written onto it, so the exports carry it too.
export function indexTitle(kind: IndexKind): string {
  return t().ribbon.indexes[kind];
}

// Only for a node that reached an exporter without a title and outside the app's own
// reach; everything the user inserts carries its own.
export const INDEX_TITLES: Record<IndexKind, string> = {
  toc: 'Table of Contents',
  figures: 'List of Figures',
  tables: 'List of Tables',
  alphabetical: 'Index',
  bibliography: 'Bibliography',
};
// Enough leader dots to cross the widest gap a page can offer; fillLeaders cuts each
// row's back to what its own gap holds, measuring one dot with this sample.
// The gap between an index's columns where the file names none: Word's, for its `INDEX \c`.
export const INDEX_COLUMN_GAP_CM = 1.27;
const LEADER_DOTS = 200;
const LEADER_PROBE = 10;

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableOfContents: {
      setTableOfContents: (index?: IndexKind) => ReturnType;
      updateIndexes: (mode?: IndexUpdate) => ReturnType;
    };
  }
}

/** A contents' page-less levels, cleaned: sorted, 1…10, null where there are none. */
export function pagelessLevels(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const levels = [...new Set(value.map((v) => Math.round(Number(v))).filter((l) => l >= 1 && l <= MAX_HEADING_LEVEL))].sort((a, b) => a - b);
  return levels.length ? levels : null;
}

/**
 * A contents' leaders per level where they differ from the index's own, cleaned:
 * '' is none, null the index's. Null where no level has its own.
 */
export function levelLeaders(value: unknown): (string | null)[] | null {
  if (!Array.isArray(value)) return null;
  const out = Array.from({ length: Math.min(MAX_HEADING_LEVEL, value.length) }, (_, i) =>
    (value[i] === '' ? '' : normalizeLeader(value[i])));
  while (out.length && out[out.length - 1] == null) out.pop();
  return out.length ? out : null;
}

/** The leader a level's rows run to their page number with; null is none. */
export function leaderOfLevel(leader: string | null, own: (string | null)[] | null, level: number): string | null {
  const mine = own?.[level - 1];
  return mine == null ? leader : mine || null;
}

/**
 * Where each level's page numbers end where not at the index's own stop, cleaned: cm from
 * the text margin, 0 the end of the column, null the index's. Null where no level has its own.
 */
export function levelTabs(value: unknown): (number | null)[] | null {
  if (!Array.isArray(value)) return null;
  const out = Array.from(value.slice(0, MAX_HEADING_LEVEL), (v) => (typeof v === 'number' && v >= 0 && v < 200 ? v : null));
  while (out.length && out[out.length - 1] == null) out.pop();
  return out.length ? out : null;
}

/** Where a level's page numbers end, in cm from the text margin; null = the end of the column. */
export function tabOfLevel(attrs: Record<string, any>, level: number): number | null {
  const own = indexKindOf(attrs.index) === 'toc' ? levelTabs(attrs.levelTabs)?.[level - 1] : null;
  return Number(own ?? attrs.tabPosCm) || null;
}

/** Each level's stop (undefined = none seen) as the attr: the ones other than the index's. */
export function ownLevelTabs(stops: (number | null | undefined)[], index: number | null): (number | null)[] | null {
  return levelTabs(Array.from(stops, (s) => (s === undefined || Math.abs((s ?? 0) - (index ?? 0)) < 0.05 ? null : s ?? 0)));
}

// The additional styles of a table of contents, cleaned: a name and a level 1…10 each.
// `name` is what the file's field calls the style, where that is not the style's name here.
export function tocSourceStyles(value: unknown): { style: string; level: number; name?: string }[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((s): s is { style: string; level: number; name?: string } => !!s && typeof s.style === 'string' && !!s.style.trim())
    .map((s) => ({ style: s.style, level: Math.min(MAX_HEADING_LEVEL, Math.max(1, Math.round(Number(s.level)) || 1)), ...(typeof s.name === 'string' && s.name ? { name: s.name } : {}) }));
}

type Attrs = Record<string, any> | null | undefined;

/** The heading levels a contents lists, `to` 0 for none (only its additional styles), and
 *  the deepest level a row of it can have. */
export function tocRange(attrs: Attrs): { from: number; to: number; depth: number } {
  const max = Number(attrs?.maxLevel ?? MAX_HEADING_LEVEL);
  const to = max >= 0 ? Math.min(MAX_HEADING_LEVEL, Math.round(max)) : MAX_HEADING_LEVEL;
  const min = Math.round(Number(attrs?.minLevel)) || 1;
  return { from: min >= 1 && min <= to ? min : 1, to, depth: Math.max(to, ...tocSourceStyles(attrs?.sourceStyles).map((s) => s.level)) || 1 };
}

const HEADING_STYLE = /^Heading \d+$/;

/** Whether a heading is one only by its outline level, in a style of another name. */
export const outlineOnly = (attrs: Attrs): boolean => !!attrs?.styleName && !HEADING_STYLE.test(attrs.styleName);

/** The level a contents lists a block at, undefined where it does not. A style it names
 *  says the level, a heading's too. */
export function tocLevelOf(attrs: Attrs): (type: string, block: Attrs) => number | undefined {
  const { from, to } = tocRange(attrs);
  const extra = new Map(tocSourceStyles(attrs?.sourceStyles).map((s) => [s.style, s.level]));
  return (type, block) => {
    const level = Math.min(MAX_HEADING_LEVEL, Number(block?.level) || 1), heading = type === 'heading';
    const named = extra.get(block?.styleName || (heading ? `Heading ${level}` : DEFAULT_STYLE));
    if (named || !heading) return named;
    return level >= from && level <= to && (attrs?.outline !== false || !outlineOnly(block)) ? level : undefined;
  };
}

/** The switches of a file's field the editor does not have, one with its argument. */
const carriedSwitch = (attrs: Attrs, name: string): string | null => {
  const m = new RegExp(`\\\\${name}(?: "([^"]*)")?(?= |$)`).exec(String(attrs?.fieldSwitches ?? ''));
  return m && (m[1] ?? '');
};

/** Whether a list of captions leaves their label and number out (Word's `\\a`). */
export const listsBareCaptions = (attrs: Attrs): boolean => carriedSwitch(attrs, 'a') != null;

/** What such a list has of the words after the number, ": A view". */
export const bareCaption = (text: string): string => text.replace(/^[\s.:–—-]+/, '');

/** Whether an update cannot tell what the index lists: only marked entries of which the
 *  document has none, or a bookmark that is not there. Its rows then stay as the file had them. */
export function keepsRows(attrs: Attrs, doc: PMNode): boolean {
  const part = carriedSwitch(attrs, 'b');
  if (part) {
    let found = false;
    doc.descendants((node) => { found ||= inBookmark(node, part); return !found; });
    if (!found) return true;
  }
  if (indexKindOf(attrs?.index) !== 'toc' || tocRange(attrs).to || tocSourceStyles(attrs?.sourceStyles).length) return false;
  return !indexSources(doc, attrs, undefined).length;
}

/** The marked entries (`tocEntryField.ts`) a contents lists, null where it lists none. */
export const tocMarkFilter = (attrs: Attrs) => listsTocMark(carriedSwitch(attrs, 'f'), carriedSwitch(attrs, 'l'));

const inBookmark = (node: PMNode, name: string): boolean => node.marks.some((m) => m.type.name === 'bookmark' && m.attrs.name === name);

/** The names of the bookmarks a block's own content carries. */
const blockBookmarks = (node: PMNode): string[] =>
  node.children.flatMap((c) => c.marks.filter((m) => m.type.name === 'bookmark').map((m) => String(m.attrs.name ?? '')));

/** The headings and styled paragraphs a contents lists, or the captions a list of figures
 *  or tables does, in document order. */
export function indexSources(doc: PMNode, attrs: Attrs, outline: StyleSheet['outline']): HeadingRef[] {
  const out: HeadingRef[] = [];
  const kind = indexKindOf(attrs?.index), part = carriedSwitch(attrs, 'b');
  const listed = (node: PMNode): boolean => {
    let hit = !part;
    if (part) node.descendants((child) => { hit ||= inBookmark(child, part); return !hit; });
    return hit;
  };
  if (kind !== 'toc') {
    const category = indexSeqCategory(kind, attrs?.seqCategory);
    const bare = listsBareCaptions(attrs);
    doc.descendants((node, pos) => {
      if (!node.isTextblock) return true;
      let end = -1;
      node.forEach((child, offset) => {
        if (child.type.name === 'sequenceField' && seqCategoryOf(child.attrs.category as string) === category) end = offset + child.nodeSize;
      });
      const text = end < 0 || !listed(node) ? '' : bare ? bareCaption(blockText(node.cut(end))) : blockText(node);
      if (text) out.push({ text, level: 1, pos, names: blockBookmarks(node) });
      return false;
    });
    return out;
  }
  // Chapter numbering is drawn by CSS counters on the page, which no text walk can
  // read — a contents row carries the same label, counted the same way.
  const numbers = headingNumbers(doc, outline);
  const levelOf = tocLevelOf(attrs);
  const numberless = pagelessLevels(attrs?.numberlessLevels);
  // Rows that set their number off by a tab keep doing so.
  const tabbed = !!(attrs?.entries as TocEntry[] | null)?.some((e) => /^\S+\t/.test(e.text));
  const marked = tocMarkFilter(attrs);
  doc.descendants((node, pos, parent) => {
    const heading = node.type.name === 'heading';
    const mark = marked && node.type.name === 'foreignField' ? tocMarkOf({ type: 'foreignField', attrs: node.attrs }) : null;
    if (mark && marked!(mark) && (!part || (parent && listed(parent)))) {
      out.push({ text: mark.text, level: mark.level, pos, ...(mark.pageless ? { pageless: true } : {}) });
    }
    if (!heading && node.type.name !== 'paragraph') return;
    const level = levelOf(node.type.name, node.attrs), text = level && listed(node) ? blockText(node) : '';
    if (!level || !text) return;
    const label = !heading || numberless?.includes(level) ? '' : numberLead(numbers.get(pos));
    out.push({ text: (tabbed && label.trim() ? `${label.trimEnd()}\t` : label) + text, level, pos, names: blockBookmarks(node) });
  });
  return out;
}

// A level's direct formatting over its style, in the shape of a style's own properties;
// null = none. Rows of a level without a style stand in the default one.
export function levelFormats(value: unknown): (ResolvedStyle | null)[] | null {
  if (!Array.isArray(value)) return null;
  const half = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {});
  const out = value.slice(0, MAX_HEADING_LEVEL).map((v): ResolvedStyle | null => {
    const f = { para: half(v?.para), text: half(v?.text) };
    return Object.keys(f.para).length || Object.keys(f.text).length ? f : null;
  });
  return out.some(Boolean) ? out : null;
}

/** How far in a level without a style of its own sits: LibreOffice's Contents 1…5. */
export const levelIndentCm = (level: number): number => 0.5 * (Math.max(1, level) - 1);

/** An imported row's own look: its named style (null = the default one) and what it adds.
 *  `tabs`: for a row with a tab in its text, the stops of its own (null = its style's). */
export type RowLook = { style: string | null; format: ResolvedStyle; tabs?: string | null; dir?: unknown };

// The stops of a row's text, without the page number's: the ones a right edge does not name.
const textStops = (value: unknown): TabStop[] => parseTabStops(value).filter((s) => s.align !== 'right');

/** The text stops of a row whose paragraph has `own` (undefined = its style's) over a style's. */
export function rowTabs(own: unknown, styles: unknown): string | null {
  if (own == null) return null;
  const mine = formatTabStops(textStops(own));
  return mine === formatTabStops(textStops(styles)) ? null : mine ?? 'none';
}

/**
 * Where a tab in the text of a level's rows leads, from the text margin: the rows' own stops
 * (`own`), else their style's, else the hanging indent (`hang`), else (`fallback`) as far in
 * as Word sets a heading's number, two em a level, or past the longest one.
 */
export function levelTextStops(attrs: Record<string, any>, level: number, entries: { text: string; level: number }[], sheet: StyleSheet = styleSheet()):
{ stops: TabStop[]; own: string | null; style: string | null; hang: number | null; fallback: boolean; indent: number } {
  const named = attrs.levelStyles?.[level - 1] as string | null | undefined;
  const base = resolveStyle(sheet, named || DEFAULT_STYLE), format = levelFormats(attrs.levelFormats)?.[level - 1];
  const own = format?.para.tabStops ?? null, style = formatTabStops(textStops(base.para.tabStops));
  const indent = format?.para.indent ?? (named ? base.para.indent ?? 0 : levelIndentCm(level));
  const hang = (format?.para.indentFirst ?? base.para.indentFirst ?? 0) < 0 ? indent : null;
  const stops = textStops(own ?? style);
  const fallback = !stops.length && hang == null;
  if (fallback) {
    const em = ((format?.text.fontSizePt ?? base.text.fontSizePt ?? 12) * 2.54) / 72;
    const labels = entries.filter((e) => e.level === level && e.text.includes('\t')).map((e) => e.text.slice(0, e.text.indexOf('\t')));
    // A digit is about half an em wide, a point half of that.
    const width = Math.max(0, ...labels.map((l) => [...l].reduce((w, c) => w + (/[.,:;()il ]/.test(c) ? 0.28 : 0.56), 0)));
    stops.push({ pos: Math.max(2 * level, Math.ceil(indent / em + width + 0.2)) * em, align: 'left' });
  }
  return { stops, own, style, hang, fallback, indent };
}

// The block attributes and text marks of an imported row as a style's own properties.
export function rowFormatOf(node: { attrs?: Record<string, unknown> }, marks: { type: string; attrs?: Record<string, unknown> }[] = []): ResolvedStyle {
  const { para, text } = propsFromBlock(node, marks);
  const a = node.attrs ?? {};
  for (const k of ['indent', 'indentFirst', 'indentRight'] as const) if (typeof a[k] === 'number') para[k] = a[k];
  if (typeof a.contextualSpacing === 'boolean') para.contextualSpacing = a.contextualSpacing;
  return { para, text };
}

/** The direction most rows of an index have, as its `dir`; none where that is the page's. */
export function rowsDir(dirs: unknown[]): { dir?: 'ltr' | 'rtl' } {
  const dir = (['rtl', 'ltr'] as const).find((d) => dirs.filter((x) => x === d).length * 2 > dirs.length);
  return dir ? { dir } : {};
}

type JsonNode = { type: string; attrs?: Record<string, any>; content?: JsonNode[] };

/** The level styles whose every use is the rows of indexes of one own direction: the style
 *  says it in a file too, as an update elsewhere makes the rows from it alone. */
export function indexStyleDirs(nodes: JsonNode[]): Map<string, 'ltr' | 'rtl'> {
  const dirs = new Map<string, unknown>();
  const use = (name: unknown, dir: unknown) => {
    if (typeof name === 'string') dirs.set(name, dirs.has(name) && dirs.get(name) !== dir ? null : dir);
  };
  const walk = (node: JsonNode) => {
    if (node.type !== 'tableOfContents') use(node.attrs?.styleName, null);
    else if (Array.isArray(node.attrs?.levelStyles)) for (const name of node.attrs.levelStyles) use(name, node.attrs.dir ?? null);
    node.content?.forEach(walk);
  };
  nodes.forEach(walk);
  return new Map([...dirs].filter((d): d is [string, 'ltr' | 'rtl'] => d[1] === 'rtl' || d[1] === 'ltr'));
}

// The style and direct formatting most rows of each level share, as the index's attrs: a
// row differing from its level (one set bold by hand) does not speak for the others.
export function levelLooks(rows: { level: number; look: RowLook }[], styles: unknown): { levelStyles?: (string | null)[] | null; levelFormats?: (ResolvedStyle | null)[] } {
  const levelStyles: (string | null)[] = Array.isArray(styles) ? [...styles] : [];
  const formats: (ResolvedStyle | null)[] = [];
  for (let level = 1; level <= MAX_HEADING_LEVEL; level++) {
    const looks = rows.filter((r) => r.level === level).map((r) => r.look);
    if (!looks.length) continue;
    const most = <T>(of: (l: RowLook) => T): T | undefined => {
      const count = new Map<string, { n: number; v: T }>();
      for (const l of looks) {
        const v = of(l), key = JSON.stringify(v) ?? '';
        const c = count.get(key) ?? { n: 0, v };
        c.n++;
        count.set(key, c);
      }
      return [...count.values()].find((c) => c.n * 2 > looks.length)?.v;
    };
    const style = most((l) => l.style);
    if (style !== undefined) levelStyles[level - 1] = style;
    const shared = (half: 'para' | 'text') => Object.fromEntries([...new Set(looks.flatMap((l) => Object.keys(l.format[half])))]
      .map((k) => [k, most((l) => (l.format[half] as Record<string, unknown>)[k])]).filter(([, v]) => v !== undefined));
    const format = { para: shared('para'), text: shared('text') } as ResolvedStyle;
    if (!levelStyles[level - 1]) {
      const indent = format.para.indent ?? 0;
      if (Math.abs(indent - levelIndentCm(level)) < 0.005) delete format.para.indent;
      else format.para.indent = indent;
    }
    // A row without a tab in its text says nothing about where one leads.
    const tabs = looks.flatMap((l) => (l.tabs === undefined ? [] : [l.tabs]));
    const often = (v: string | null) => tabs.filter((t) => t === v).length;
    const common = tabs.reduce((a, b) => (often(b) > often(a) ? b : a), tabs[0] ?? null);
    if (common) format.para.tabStops = common;
    formats[level - 1] = format;
  }
  const own = levelFormats(Array.from(formats, (f) => f ?? null));
  const named = levelStyles.some(Boolean) ? Array.from(levelStyles, (s) => s ?? null) : null;
  return { ...(named || styles ? { levelStyles: named } : {}), ...(own ? { levelFormats: own } : {}) };
}

export const TableOfContents = Node.create({
  name: 'tableOfContents',
  group: 'block',
  atom: true,
  selectable: true,
  // Dragged by its title or margin once selected; the rows keep their mousedown for the jump.
  draggable: true,

  addAttributes() {
    return {
      title: {
        default: null as string | null,
        parseHTML: el => (el as HTMLElement).getAttribute('data-toc-title'),
        renderHTML: attrs => (attrs.title != null ? { 'data-toc-title': String(attrs.title) } : {}),
      },
      // Deepest heading level the index lists (ODF text:outline-level, Word's TOC \o
      // range): listing more than the file asks for inflates the block by pages.
      maxLevel: {
        default: MAX_HEADING_LEVEL,
        parseHTML: el => {
          const levels = (el as HTMLElement).getAttribute('data-toc-levels');
          return levels === '0' ? 0 : Number(levels) || MAX_HEADING_LEVEL;
        },
        renderHTML: attrs => ({ 'data-toc-levels': String(attrs.maxLevel ?? MAX_HEADING_LEVEL) }),
      },
      // The first heading level listed (Word's `\o "2-3"`).
      minLevel: {
        default: 1,
        parseHTML: el => Number((el as HTMLElement).getAttribute('data-toc-from')) || 1,
        renderHTML: attrs => (attrs.minLevel > 1 ? { 'data-toc-from': String(attrs.minLevel) } : {}),
      },
      // Whether a heading counts by its outline level in any style (Word's `\u`), or only in
      // a heading style.
      outline: {
        default: true,
        parseHTML: el => (el as HTMLElement).getAttribute('data-toc-outline') !== 'off',
        renderHTML: attrs => (attrs.outline === false ? { 'data-toc-outline': 'off' } : {}),
      },
      // The switches of a DOCX field without a counterpart here, for the file.
      fieldSwitches: {
        default: null as string | null,
        parseHTML: el => (el as HTMLElement).getAttribute('data-toc-switches'),
        renderHTML: attrs => (attrs.fieldSwitches ? { 'data-toc-switches': String(attrs.fieldSwitches) } : {}),
      },
      // The character filling the gap to the page number; null = the file's index leaves
      // it empty. Round-trips to style:leader-char on the entry template.
      leader: {
        default: '.',
        parseHTML: el => (el as HTMLElement).getAttribute('data-toc-leader') || null,
        renderHTML: attrs => (attrs.leader ? { 'data-toc-leader': String(attrs.leader) } : {}),
      },
      // Where the page number ends, in cm from the text margin — the file's own stop.
      // null = the end of the column, which is where a fresh index puts it.
      tabPosCm: {
        default: null,
        parseHTML: el => Number((el as HTMLElement).getAttribute('data-toc-tab')) || null,
        renderHTML: attrs => (attrs.tabPosCm ? { 'data-toc-tab': String(attrs.tabPosCm) } : {}),
      },
      // A contents' stop per level where it is not `tabPosCm`; see levelTabs.
      levelTabs: {
        default: null as (number | null)[] | null,
        parseHTML: el => {
          try { return levelTabs(JSON.parse((el as HTMLElement).getAttribute('data-toc-tabs') ?? 'null')); }
          catch { return null; }
        },
        renderHTML: attrs => (levelTabs(attrs.levelTabs) ? { 'data-toc-tabs': JSON.stringify(levelTabs(attrs.levelTabs)) } : {}),
      },
      // Columns the rows flow through (Word's `INDEX \c`, the ODF index section's
      // style:columns), filled down each page in turn; null = one.
      columns: {
        default: null as number | null,
        parseHTML: el => Number((el as HTMLElement).getAttribute('data-toc-columns')) || null,
        renderHTML: attrs => (attrs.columns > 1 ? { 'data-toc-columns': String(attrs.columns) } : {}),
      },
      columnGapCm: {
        default: null as number | null,
        parseHTML: el => Number((el as HTMLElement).getAttribute('data-toc-column-gap')) || null,
        renderHTML: attrs => (attrs.columnGapCm ? { 'data-toc-column-gap': String(attrs.columnGapCm) } : {}),
      },
      // A columns section's own unequal widths (utils/columnWidths.ts), kept for the file.
      columnWidths: {
        default: null as string | null,
        parseHTML: el => columnWidthsAttr((el as HTMLElement).getAttribute('data-toc-column-widths')),
        renderHTML: attrs => (attrs.columnWidths ? { 'data-toc-column-widths': attrs.columnWidths } : {}),
      },
      // Whether the rows carry a page number at all: Word's `TOC \n`, an ODF entry
      // template naming no <text:index-entry-page-number/>. false = the text alone.
      pageNumbers: {
        default: true,
        parseHTML: el => (el as HTMLElement).getAttribute('data-toc-pages') !== 'off',
        renderHTML: attrs => (attrs.pageNumbers === false ? { 'data-toc-pages': 'off' } : {}),
      },
      // A contents' levels whose rows carry no page number while the others do (Word's
      // `TOC \n 1-1`, an ODF level template naming no page number); null = none.
      pagelessLevels: {
        default: null as number[] | null,
        parseHTML: el => pagelessLevels((el as HTMLElement).getAttribute('data-toc-pageless')?.split(',')),
        renderHTML: attrs => (pagelessLevels(attrs.pagelessLevels) ? { 'data-toc-pageless': pagelessLevels(attrs.pagelessLevels)!.join(',') } : {}),
      },
      // A contents' leader per level where it is not `leader` (ODF's per-level entry
      // template, the tab stop of each Word row); see levelLeaders.
      levelLeaders: {
        default: null as (string | null)[] | null,
        parseHTML: el => {
          try { return levelLeaders(JSON.parse((el as HTMLElement).getAttribute('data-toc-leaders') ?? 'null')); }
          catch { return null; }
        },
        renderHTML: attrs => (levelLeaders(attrs.levelLeaders) ? { 'data-toc-leaders': JSON.stringify(levelLeaders(attrs.levelLeaders)) } : {}),
      },
      // A contents' levels whose entries leave out their heading's chapter number (an ODF
      // level template without index-entry-chapter); null = every level shows it.
      numberlessLevels: {
        default: null as number[] | null,
        parseHTML: el => pagelessLevels((el as HTMLElement).getAttribute('data-toc-numberless')?.split(',')),
        renderHTML: attrs => (pagelessLevels(attrs.numberlessLevels) ? { 'data-toc-numberless': pagelessLevels(attrs.numberlessLevels)!.join(',') } : {}),
      },
      // The named paragraph style of each level's entries (ODF's per-level entry
      // template). The rows carry it as data-style, so the document stylesheet gives
      // them the file's own indent, spacing and font.
      levelStyles: {
        default: null as (string | null)[] | null,
        parseHTML: el => {
          try { return JSON.parse((el as HTMLElement).getAttribute('data-toc-styles') ?? 'null'); }
          catch { return null; }
        },
        renderHTML: attrs => (attrs.levelStyles ? { 'data-toc-styles': JSON.stringify(attrs.levelStyles) } : {}),
      },
      // Formatting given to the rows themselves over their level's style (levelFormats). An
      // update keeps it: the file it came from may have no style that says the same.
      levelFormats: {
        default: null as (ResolvedStyle | null)[] | null,
        parseHTML: el => {
          try { return levelFormats(JSON.parse((el as HTMLElement).getAttribute('data-toc-formats') ?? 'null')); }
          catch { return null; }
        },
        renderHTML: attrs => (levelFormats(attrs.levelFormats) ? { 'data-toc-formats': JSON.stringify(levelFormats(attrs.levelFormats)) } : {}),
      },
      // The named paragraph style of the title (ODF); null = the index's own bold line.
      titleStyle: {
        default: null as string | null,
        parseHTML: el => (el as HTMLElement).getAttribute('data-toc-title-style') || null,
        renderHTML: attrs => (attrs.titleStyle ? { 'data-toc-title-style': String(attrs.titleStyle) } : {}),
      },
      // Paragraph styles that feed a table of contents beside the headings, each at its
      // level (Word's `TOC \t`, ODF text:index-source-styles); null = headings only.
      sourceStyles: {
        default: null as { style: string; level: number }[] | null,
        parseHTML: el => {
          try { return JSON.parse((el as HTMLElement).getAttribute('data-toc-source-styles') ?? 'null'); }
          catch { return null; }
        },
        renderHTML: attrs => (attrs.sourceStyles?.length ? { 'data-toc-source-styles': JSON.stringify(attrs.sourceStyles) } : {}),
      },
      // Whether a contents entry is a link to its heading in the saved file (Word's
      // `TOC \h`, ODF index-entry-link-start/-end); a click in the editor jumps either way.
      links: {
        default: true,
        parseHTML: el => (el as HTMLElement).getAttribute('data-toc-links') !== 'off',
        renderHTML: attrs => (attrs.links === false ? { 'data-toc-links': 'off' } : {}),
      },
      // The caption counter a figures/tables index lists, when it is not the family's own
      // (an index of equations, of a user's category); ODF text:caption-sequence-name.
      seqCategory: {
        default: null as string | null,
        parseHTML: el => (el as HTMLElement).getAttribute('data-toc-seq') || null,
        renderHTML: attrs => (attrs.seqCategory ? { 'data-toc-seq': String(attrs.seqCategory) } : {}),
      },
      // Which family of index this is. Absent = a table of contents, so a stored
      // document from before the other two reads as one.
      index: {
        default: 'toc' as IndexKind,
        parseHTML: el => indexKindOf((el as HTMLElement).getAttribute('data-toc-index')),
        renderHTML: attrs => (attrs.index && attrs.index !== 'toc' ? { 'data-toc-index': String(attrs.index) } : {}),
      },
      // A bibliography's citation style: how its rows read and how a citation names a
      // source. Both formats keep it with the index, so it rides its node.
      citationStyle: {
        default: 'key' as CitationStyle,
        parseHTML: (el) => {
          const v = (el as HTMLElement).getAttribute('data-toc-cite');
          return isCitationStyle(v) ? v : 'key';
        },
        renderHTML: attrs => (attrs.citationStyle && attrs.citationStyle !== 'key' ? { 'data-toc-cite': String(attrs.citationStyle) } : {}),
      },
      // What the file puts round a numbered or key citation, `{ prefix, suffix }`; null is
      // square brackets. ODF's bibliography configuration keeps it, beside the numbering.
      citeBrackets: {
        default: null as CiteBrackets | null,
        parseHTML: (el) => {
          const e = el as HTMLElement;
          return e.hasAttribute('data-cite-prefix') ? { prefix: e.getAttribute('data-cite-prefix') ?? '', suffix: e.getAttribute('data-cite-suffix') ?? '' } : null;
        },
        renderHTML: attrs => (attrs.citeBrackets ? { 'data-cite-prefix': String(attrs.citeBrackets.prefix ?? ''), 'data-cite-suffix': String(attrs.citeBrackets.suffix ?? '') } : {}),
      },
      entries: {
        default: [] as TocEntry[] | null,
        parseHTML: el => {
          try { return JSON.parse((el as HTMLElement).getAttribute('data-entries') ?? '[]'); }
          catch { return null; }
        },
        renderHTML: attrs => ({ 'data-entries': JSON.stringify(attrs.entries ?? []) }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-toc]' }];
  },

  renderHTML({ HTMLAttributes, node }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-toc': 'true' }), tocTitle(node.attrs.title, node.attrs.index)];
  },

  addCommands() {
    return {
      setTableOfContents:
        (index = 'toc') =>
        ({ commands, state, tr }) => {
          const content = { type: this.name, attrs: { index, title: indexTitle(index), entries: null } };
          if (inNote(state)) return false;
          const at = indexPlace(tr, state.selection.$from, this.type);
          if (at != null) {
            tr.setMeta(REBUILDING, true).insert(at, this.type.create(content.attrs));
            tr.setSelection(Selection.near(tr.doc.resolve(at + tr.doc.nodeAt(at)!.nodeSize))).scrollIntoView();
            return true;
          }
          // An index has no form for a change; over a selection the text goes recorded.
          const { empty, $from } = state.selection;
          if (empty) tr.setMeta(REBUILDING, true);
          const inEmpty = empty && $from.parent.content.size === 0, atStart = empty && !inEmpty && $from.parentOffset === 0;
          if (!commands.insertContent(content)) return false;
          if (atStart && $from.depth && tr.doc.nodeAt($from.before())?.type === this.type) takeBreak(tr, $from.before());
          const put = tr.selection;
          if (!(put instanceof NodeSelection) || put.node.type !== this.type) return true;
          // Writing goes on below the index, on its page: left selected, the next key or a
          // second index would replace it.
          const next = tr.doc.nodeAt(put.to);
          if (!next || (inEmpty && (!next.isTextblock || carriesBreak(next)))) tr.insert(put.to, state.schema.nodes.paragraph.create());
          tr.setSelection(Selection.near(tr.doc.resolve(put.to))).scrollIntoView();
          return true;
        },
      // Every index of the document regenerates, as LibreOffice's Update All does; 'pages'
      // keeps each index's rows and renews only their page numbers, Word's other choice.
      updateIndexes:
        (mode = 'all') =>
        ({ editor, dispatch }) => {
          if (dispatch) editor.view.dom.dispatchEvent(new CustomEvent(INDEX_UPDATE, { bubbles: true, detail: mode }));
          return true;
        },
    };
  },

  addNodeView() {
    return ({ editor, node, getPos, view }) => new TocView(editor, node, getPos as () => number, view);
  },
});

// Where an index goes from a caret whose block cannot hold one: after the outermost table
// or text box's paragraph around it, or between the two parts of a list it cuts (as a
// table does), never splitting either. Null at the caret itself.
function indexPlace(tr: Transaction, $from: ResolvedPos, type: NodeType): number | null {
  let c = $from.depth - 1;
  while (c > 0 && !$from.node(c).canReplaceWith($from.index(c) + 1, $from.index(c) + 1, type)) c--;
  if (c === $from.depth - 1) return null;
  let item = 0;
  for (let d = $from.depth; d > c; d--) {
    const node = $from.node(d);
    if (node.type.name === 'table' || node.isInline) return $from.after(c + 1);
    if (node.type.name === 'listItem' && !item) item = d;
  }
  return (item && splitListAt(tr, $from, item, true)) ?? $from.after(c + 1);
}

const INDEX_UPDATE = 'pm-index-update';
export type IndexUpdate = 'all' | 'pages';

type Row = { text: string; level?: number; anchor?: string };
type RowSource = { text: string; level?: number; names?: string[] };

// Beyond this many rows times sources the pairing by order is left out.
const ORDERED_MATCH_LIMIT = 4_000_000;

// Which fresh row each cached one is, each used once: the one holding its bookmark, else by
// its text, or that without number label and spacing (a file's "1.\tIntroduction", our
// "1 Introduction"), as many in one order as possible. -1: a heading removed or retitled.
export function matchRows(cached: Row[], fresh: RowSource[]): number[] {
  const bare = (t: string) => t.replace(/\s+/g, ' ').trim().replace(/^(?:\d+|[A-Z])(?:[.:](?:\d+|[A-Z]))*[.:)]?\s+/, '');
  const used = new Set<number>(), out = cached.map(() => -1);
  const take = (i: number, j: number) => { out[i] = j; used.add(j); };
  cached.forEach((c, i) => {
    const j = c.anchor ? fresh.findIndex((f, k) => !used.has(k) && !!f.names?.includes(c.anchor!)) : -1;
    if (j >= 0) take(i, j);
  });
  const keyed = (r: Row | RowSource, at: number) => ({ at, text: r.text, bare: bare(r.text), level: r.level });
  const rows = cached.map(keyed).filter((r) => out[r.at] < 0), sources = fresh.map(keyed).filter((f) => !used.has(f.at));
  const score = (r: typeof rows[number], f: typeof rows[number]) =>
    r.bare !== f.bare && r.text !== f.text ? 0 : (r.text === f.text ? 6 : 4) + (r.level === f.level ? 1 : 0);
  while (rows.length && sources.length && score(rows[0], sources[0]) === 7) take(rows.shift()!.at, sources.shift()!.at);

  const width = sources.length + 1;
  if (rows.length && rows.length * width <= ORDERED_MATCH_LIMIT) {
    // best[i, j]: the highest score the rows from i on reach with the sources from j on.
    const best = new Int32Array((rows.length + 1) * width);
    for (let i = rows.length - 1; i >= 0; i--) {
      for (let j = sources.length - 1; j >= 0; j--) {
        const pair = score(rows[i], sources[j]);
        best[i * width + j] = Math.max(best[(i + 1) * width + j], best[i * width + j + 1], pair && pair + best[(i + 1) * width + j + 1]);
      }
    }
    for (let i = 0, j = 0; i < rows.length && j < sources.length;) {
      const pair = score(rows[i], sources[j]), here = best[i * width + j];
      if (pair && pair + best[(i + 1) * width + j + 1] === here) take(rows[i++].at, sources[j++].at);
      else if (best[i * width + j + 1] === here) j++;
      else i++;
    }
  }
  // What stands in another order than its row does.
  for (const key of ['text', 'bare'] as const) {
    for (const r of rows) {
      const f = out[r.at] < 0 ? sources.find((s) => !used.has(s.at) && s[key] === r[key]) : undefined;
      if (f) take(r.at, f.at);
    }
  }
  return out;
}

/** Where a row leads: the block holding the bookmark its file named, else what reads the same. */
export function rowTarget(doc: PMNode, entries: TocEntry[], sources: HeadingRef[], i: number): number | undefined {
  const { anchor } = entries[i];
  let at: number | undefined;
  if (anchor) {
    doc.descendants((node, pos) => {
      if (at === undefined && node.isTextblock && blockBookmarks(node).includes(anchor)) at = pos;
      return at === undefined;
    });
  }
  return at ?? sources[matchRows(entries, sources)[i]]?.pos;
}

// `''` is a title the file deliberately doesn't have, so only a missing one defaults.
export const tocTitle = (title: unknown, index: unknown): string =>
  typeof title === 'string' ? title : indexTitle(indexKindOf(index));

type HeadingRef = { text: string; level: number; pos: number; names?: string[]; pageless?: boolean };

// Where a page boundary breaks the rows: in one column the row taking the gap as its top
// margin; in columns the row each further block starts at, and the block before's height.
type Break = { at: number; gap: number; height: number };

const tocViews = new Set<TocView>();

// A grid cell that catches up after a pause (Editor.svelte) missed its main view's
// repaints meanwhile: its indexes take that view's last layout.
export function catchUpIndexes(view: EditorView): void {
  for (const v of tocViews) if (v.view === view) v.adoptMain();
}

// Node view: renders the title + one clickable row per entry. While `updating` it
// regenerates on each pagination settle (pm-pagecount, caught on the .paper ancestor) in
// the field round, writing its entries back on the round's transaction, until a pass
// changes nothing; otherwise it paints the cached entries.
class TocView {
  dom: HTMLElement;
  private editor: Editor;
  // The view this index renders in, which its rows are measured against.
  readonly view: EditorView;
  private getPos: () => number;
  private lastKey = '';
  private lastLook = '';
  private wasPaginated: boolean | string = false;
  private breaks: Break[] = [];
  private painted: [TocEntry[], (HeadingRef | undefined)[] | null] | null = null;
  private updating: IndexUpdate | false;
  private paper: HTMLElement | null = null;
  private onPageCount = () => this.schedule();
  private offLabels = onPageLabels(() => { if (this.updating) this.schedule(); });
  private onUpdate = (e: Event) => {
    this.updating = (e as CustomEvent).detail === 'pages' && Array.isArray(this.node()?.attrs?.entries) ? 'pages' : 'all';
    this.schedule();
  };

  // A font arriving after the rows were drawn changes the gap each leader was cut for.
  private onFonts = () => { if (!this.editor.isDestroyed) this.fillLeaders(); };

  constructor(editor: Editor, node: PMNode, getPos: () => number, view: EditorView) {
    this.editor = editor;
    this.view = view;
    this.getPos = getPos;

    this.dom = document.createElement('div');
    this.dom.className = 'toc';
    this.dom.dataset.toc = 'true';
    this.dom.setAttribute('contenteditable', 'false');
    this.applyFlow(node);
    this.updating = Array.isArray(node.attrs.entries) ? false : 'all';
    this.lastLook = lookOf(node);

    tocViews.add(this);
    document.fonts?.addEventListener?.('loadingdone', this.onFonts);
    // Mount deferred so .paper exists and the first pagination pass has run.
    requestAnimationFrame(() => {
      if (isSplitPane(this.view)) return this.adoptMain();
      this.paper = this.dom.closest('.paper') as HTMLElement | null;
      this.paper?.addEventListener('pm-pagecount', this.onPageCount);
      this.paper?.addEventListener(INDEX_UPDATE, this.onUpdate);
      this.schedule();
    });
  }

  private schedule(): void {
    if (this.editor.isDestroyed || isSplitPane(this.view)) return;
    scheduleFieldRound(this.editor.view, this, (vm) => this.measure(vm));
    if (this.updating && isPageless(this.view)) this.dom.dispatchEvent(new CustomEvent(PAGES_WANTED, { bubbles: true }));
  }

  // What the index lists, in document order: the headings down to its own level, or —
  // for a list of figures/tables — every caption paragraph counting that category. A
  // caption index has one level, as LibreOffice's does.
  private sources(): HeadingRef[] {
    const kind = indexKindOf(this.node()?.attrs?.index);
    const out: HeadingRef[] = [];
    if (kind === 'alphabetical') {
      // One source per row, at the row's first mark; measure() reads their pages.
      const marks = indexEntries(this.editor.state.doc, this.node()?.attrs?.fieldSwitches ?? null);
      return indexRows(marks.map((m) => ({ ...m, page: 1 }))).map((r) => ({ text: r.text, level: r.level, pos: marks[r.first].pos }));
    }
    if (kind === 'bibliography') {
      // One row per source cited, at its first citation — no page number, as both word
      // processors print a bibliography.
      const cited = bibliographyEntries(this.editor.state.doc);
      const style = isCitationStyle(this.node()?.attrs?.citationStyle) ? this.node()!.attrs.citationStyle as CitationStyle : 'key';
      for (const row of bibliographyRows(cited, style)) {
        out.push({ text: row.text, level: 1, pos: cited.find(c => c.identifier === row.identifier)!.pos });
      }
      return out;
    }
    return indexSources(this.editor.state.doc, this.node()?.attrs, styleSheet().outline);
  }

  private pageOf(pos: number, grid: PageGrid): number {
    const el = this.editor.view.nodeDOM(pos) as HTMLElement | null;
    if (!el || el.nodeType !== 1) return 1;
    return pageOfElement(this.editor.view, el, grid);
  }

  private measure(vm: VMargins): FieldWrite | void {
    if (this.editor.isDestroyed || !this.dom.isConnected) return;
    const grid = vm.grid;
    const cached = this.node()?.attrs?.entries as TocEntry[] | null | undefined;
    let heads: (HeadingRef | undefined)[] | null = null;
    let entries: TocEntry[];
    if (this.updating && Array.isArray(cached) && keepsRows(this.node()?.attrs, this.editor.state.doc)) this.updating = false;
    if (!this.updating && Array.isArray(cached)) {
      entries = cached;
    } else if (indexKindOf(this.node()?.attrs?.index) === 'alphabetical') {
      // A term marked five times is one row with five page numbers, and the row jumps
      // to the first of them.
      const marks = indexEntries(this.editor.state.doc, this.node()?.attrs?.fieldSwitches ?? null).map(m => ({ ...m, page: this.pageOf(m.pos, grid) }));
      const rows = indexRows(marks);
      // Merged by sheet: two sheets printing the same number stay two pages.
      const printed = rows.map((r) => r.pages.map(sheetPrint));
      entries = rows.map((r, i) => ({ text: r.text, level: r.level, page: printed[i][0] ?? 1, pages: printed[i], ...(r.see ? { see: r.see } : {}) }));
      heads = rows.map(r => ({ text: r.text, level: r.level, pos: marks[r.first].pos }));
    } else {
      const sources = this.sources();
      heads = sources;
      entries = sources.map(h => ({ text: h.text, level: h.level, page: sheetPrint(this.pageOf(h.pos, grid)), ...(h.pageless ? { pages: [] } : {}) }));
    }
    if (this.updating === 'pages' && Array.isArray(cached)) {
      // The saved rows stay as they are; each takes the page of the source it names.
      const fresh = entries;
      const found = heads as HeadingRef[];
      const at = matchRows(cached, found);
      entries = cached.map((e, i) => {
        const f = fresh[at[i]];
        if (!f) return e;
        const { pages: _old, see: _see, ...row } = e;
        return { ...row, page: f.page, ...(f.pages ? { pages: f.pages } : {}), ...(f.see ? { see: f.see } : {}) };
      });
      heads = at.map(j => found[j]);
    }
    // Repaint on anything a row is drawn from: the entries, and the index's own look
    // (leader, page numbers, title, level styles). Its cached entries are what syncAttr
    // writes back, so keying on them too would chase this pass's own result.
    const node = this.node();
    this.lastLook = node ? lookOf(node) : '';
    const key = JSON.stringify([entries, this.lastLook]);
    const stale = key !== this.lastKey;
    this.lastKey = key;
    if (!stale && heads) this.updating = false;
    return (tr) => {
      if (stale) {
        this.paint(entries, heads);
        for (const twin of this.twins()) twin.paint(entries, heads);
        if (heads) this.syncAttr(entries, tr);
      }
      // The rows carry their page numbers now, so where they fall is read once every
      // field of the round has written.
      return (last) => this.paginate(last, vm);
    };
  }

  // The index is a block atom: it has no inner document positions for pagination to put
  // a spacer at, so one longer than a page breaks itself — the row that would cross the
  // boundary takes the gap to the next page's content top as its margin.
  private paginate(tr: Transaction, vm: VMargins): void {
    const rows = Array.from(this.dom.querySelectorAll<HTMLElement>('.toc-entry'));
    if (!rows.length) return;
    const breaks = this.columnCount() > 1 ? this.columnBreaks(vm, rows) : this.rowBreaks(vm, rows);
    this.applyBreaks(breaks);
    for (const twin of this.twins()) twin.applyBreaks(breaks);
    // The index just changed height, and pagination measured the old one.
    const key = this.columnCount() > 1 ? breaks.map(b => b.at).join(',') : breaks.length > 0;
    if ((key || false) !== (this.wasPaginated || false)) {
      this.wasPaginated = key;
      tr.setMeta(FORCE_PAGE_RECALC, true);
    }
  }

  private rowBreaks(vm: VMargins, rows: HTMLElement[]): Break[] {
    for (const row of rows) row.style.marginTop = '';
    // Read every natural top and height first: applying a gap moves each row below it,
    // and one reflow for the whole index beats one per row. The lines' own shift (editor.css)
    // moves no box, so it comes off.
    const boxes = rows.map(row => [topInEditor(this.view, row) - (parseFloat(getComputedStyle(row).top) || 0), row.offsetHeight, leadingBelow(row)]);
    const breaks: Break[] = [];
    let shift = 0;
    rows.forEach((_, i) => {
      const top = boxes[i][0] + shift;
      // The page's own content band: its section's header and footer reach as far as
      // they do, and a section on its own paper makes the page a different height.
      const page = vm.grid.pageAt(top);
      if (top + boxes[i][1] - boxes[i][2] <= vm.grid.contentBottomOf(page)) return;
      const gap = vm.grid.contentTopOf(page + 1) - top;
      if (gap <= 0) return;
      // The margin replaces the row's own space above, which its natural top included.
      const above = i > 0 ? Math.max(0, boxes[i][0] - boxes[i - 1][0] - boxes[i - 1][1]) : parseFloat(getComputedStyle(rows[0]).marginTop) || 0;
      breaks.push({ at: i, gap: gap + above, height: 0 });
      shift += gap;
    });
    return breaks;
  }

  private columnCount(): number {
    return Math.min(3, Math.max(1, Number(this.node()?.attrs?.columns) || 1));
  }

  // One block of columns per page: each column runs down to the page's content bottom
  // before the next one starts, and the last block balances its columns, as a section
  // ending in a continuous break does in both word processors.
  private columnBreaks(vm: VMargins, rows: HTMLElement[]): Break[] {
    const count = this.columnCount();
    const first = this.joinColumns(rows);
    // Unrounded, or a full column holds a row less than counted and the rest opens one past the margin.
    const scale = first.getBoundingClientRect().width / first.offsetWidth || 1;
    // Margins of stacked rows collapse to the larger of the two.
    const heights = rows.map(r => {
      const cs = getComputedStyle(r);
      return r.getBoundingClientRect().height / scale + Math.max(parseFloat(cs.marginTop) || 0, parseFloat(cs.marginBottom) || 0);
    });
    const grid = vm.grid;
    let top = topInEditor(this.view, first);
    let page = grid.pageAt(top);
    let avail = grid.contentBottomOf(page) - top;
    const splits: Break[] = [];
    let col = 0;
    let h = 0;
    heights.forEach((rh, i) => {
      if (h > 0 && h + rh > avail) {
        h = 0;
        if (++col === count) {
          const next = grid.contentTopOf(page + 1);
          splits.push({ at: i, height: avail, gap: next - (top + avail) });
          page += 1;
          top = next;
          avail = grid.contentBottomOf(page) - next;
          col = 0;
        }
      }
      h += rh;
    });
    return splits;
  }

  // All rows back in the first block of columns, unsized.
  private joinColumns(rows: HTMLElement[]): HTMLElement {
    const blocks = Array.from(this.dom.querySelectorAll<HTMLElement>('.toc-cols'));
    blocks.slice(1).forEach(b => b.remove());
    const first = blocks[0];
    first.append(...rows);
    first.style.height = '';
    first.style.marginTop = '';
    first.style.columnFill = '';
    return first;
  }

  // Writes the breaks one measurement found; a split or grid pane takes its main view's,
  // since it shows the same layout and a reading of its own may catch a passing one.
  private applyBreaks(breaks: Break[]): void {
    this.breaks = breaks;
    const rows = Array.from(this.dom.querySelectorAll<HTMLElement>('.toc-entry'));
    if (this.columnCount() === 1) {
      for (const row of rows) row.style.marginTop = '';
      for (const b of breaks) if (rows[b.at]) rows[b.at].style.marginTop = `${b.gap}px`;
      return;
    }
    let block = this.joinColumns(rows);
    breaks.forEach(sp => {
      block.style.height = `${sp.height}px`;
      block.style.columnFill = 'auto';
      const next = block.cloneNode(false) as HTMLElement;
      next.style.height = '';
      next.style.columnFill = '';
      next.style.marginTop = `${Math.max(0, sp.gap)}px`;
      next.append(...rows.slice(sp.at));
      block.after(next);
      block = next;
    });
  }

  // This index in the split and grid panes of the main view it renders in.
  private twins(): TocView[] {
    if (isSplitPane(this.view)) return [];
    const pos = this.getPos();
    return [...tocViews].filter(v => v !== this && v.editor === this.editor && isSplitPane(v.view) && v.getPos() === pos);
  }

  // A pane built after its main view laid the index out starts from that layout.
  adoptMain(): void {
    const pos = this.getPos();
    const main = [...tocViews].find(v => v.editor === this.editor && !isSplitPane(v.view) && v.getPos() === pos);
    if (!main?.painted) return;
    // A twin is painted with the main view's own arrays, so identity says it is current.
    if (this.painted?.[0] !== main.painted[0] || this.painted[1] !== main.painted[1]) this.paint(...main.painted);
    if (this.breaks !== main.breaks) this.applyBreaks(main.breaks);
  }

  // A cached row jumps to the source that reads the same; heads is null for those.
  private paint(entries: TocEntry[], heads: (HeadingRef | undefined)[] | null): void {
    this.painted = [entries, heads];
    this.dom.textContent = '';
    const titleText = tocTitle(this.node()?.attrs?.title, this.node()?.attrs?.index);
    if (titleText) {
      const title = document.createElement('div');
      title.className = 'toc-title';
      const titleStyle = this.node()?.attrs?.titleStyle;
      if (titleStyle) title.dataset.style = String(titleStyle);
      title.textContent = titleText;
      this.dom.appendChild(title);
    }

    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'toc-empty';
      // The hint is in the UI's language: its own script orders it, the page's side places it.
      empty.appendChild(document.createElement('bdi')).textContent = t().index.empty[indexKindOf(this.node()?.attrs?.index)];
      this.dom.appendChild(empty);
      return;
    }

    drawIndexRows(this.dom, this.node()?.attrs ?? {}, entries).forEach((row, i) => {
      row.addEventListener('mousedown', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        const pos = heads ? heads[i]?.pos : rowTarget(this.editor.state.doc, entries, this.sources(), i);
        if (pos != null) this.goTo(pos);
      });
    });
    this.fillLeaders();
  }

  // As many leader dots as the gap holds. The row clips the rest on screen, but nothing
  // else does: 200 of them reach the PDF, the clipboard and every measurement as text.
  private fillLeaders(): void {
    layOutRowTabs(this.dom);
    const leaders = Array.from(this.dom.querySelectorAll<HTMLElement>('.toc-leader')).filter(el => el.textContent);
    // They start behind the text's last line, not beside its longest.
    const free = leaders.map(lastLineRoom);
    leaders.forEach((el, i) => { if (free[i] || el.style.length) el.style.setProperty('--leader-back', `${free[i]}px`); });
    // One dot's advance, probed once per font: the levels have styles of their own, and
    // measuring level 1's dot for a smaller level 3 leaves its row short of the number.
    const keys = leaders.map((el) => {
      const cs = getComputedStyle(el);
      return `${el.textContent![0]}|${cs.fontSize}|${cs.fontFamily}|${cs.fontWeight}|${cs.fontStyle}`;
    });
    // Every gap is read before any row is written: a write between two reads is a layout.
    const widths = leaders.map(el => el.getBoundingClientRect().width);
    const advances = new Map<string, number>();
    const range = document.createRange();
    leaders.forEach((el, i) => {
      if (advances.has(keys[i])) return;
      el.textContent = keys[i][0].repeat(LEADER_PROBE);
      range.selectNodeContents(el);
      advances.set(keys[i], range.getBoundingClientRect().width / LEADER_PROBE);
    });
    leaders.forEach((el, i) => {
      const one = advances.get(keys[i]) ?? 0;
      el.textContent = one > 0 ? keys[i][0].repeat(Math.max(0, Math.floor(widths[i] / one))) : '';
    });
  }

  // Scroll the heading into view and drop the cursor into it.
  private goTo(pos: number): void {
    const dom = this.editor.view.nodeDOM(pos) as HTMLElement | null;
    dom?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    this.editor.chain().focus().setTextSelection(pos + 1).run();
  }

  private node(): PMNode | null {
    const pos = this.getPos();
    return typeof pos === 'number' ? this.editor.state.doc.nodeAt(pos) : null;
  }

  private syncAttr(entries: TocEntry[], tr: Transaction): void {
    const pos = this.getPos();
    if (typeof pos !== 'number') return;
    const node = this.editor.state.doc.nodeAt(pos);
    if (!node || node.type.name !== 'tableOfContents') return;
    if (JSON.stringify(node.attrs.entries ?? []) === JSON.stringify(entries)) return;
    tr.setNodeAttribute(pos, 'entries', entries);
  }

  // The node view never calls renderHTML, so the two flow flags pageBreaks.ts reads off
  // a top-level block (pageBreak.ts) have to be written here.
  private applyFlow(node: PMNode): void {
    if (node.attrs.breakBefore === 'page') this.dom.dataset.pageBreakBefore = 'page';
    else delete this.dom.dataset.pageBreakBefore;
    if (node.attrs.sectionBreak === true) this.dom.dataset.sectionBreak = 'true';
    else delete this.dom.dataset.sectionBreak;
    this.dom.dir = node.attrs.dir ?? '';
  }

  update(node: PMNode): boolean {
    if (node.type.name !== 'tableOfContents') return false;
    this.applyFlow(node);
    // The entries are what syncAttr just wrote back; a changed look regenerates them,
    // as changing an index's settings does in both word processors.
    const look = lookOf(node);
    if (look !== this.lastLook) {
      this.lastLook = look;
      this.updating = 'all';
      this.schedule();
    } else if (!this.updating) {
      this.schedule(); // an undo can bring other cached entries back
    }
    return true;
  }

  // Own the mouse on entry rows (navigation) but let clicks on the TOC background reach
  // ProseMirror so the block can be selected + deleted.
  stopEvent(event: Event): boolean {
    return event.type.startsWith('mouse') && !!(event.target as HTMLElement)?.closest?.('.toc-entry');
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    tocViews.delete(this);
    document.fonts?.removeEventListener?.('loadingdone', this.onFonts);
    this.offLabels();
    this.paper?.removeEventListener('pm-pagecount', this.onPageCount);
    this.paper?.removeEventListener(INDEX_UPDATE, this.onUpdate);
  }
}

/** An index's attributes read off its element, as the schema reads them. */
export function tocAttrsOf(el: HTMLElement): Record<string, any> {
  const specs = TableOfContents.config.addAttributes!.call({} as never) as Record<string, { default: unknown; parseHTML: (el: HTMLElement) => unknown }>;
  return Object.fromEntries(Object.entries(specs).map(([k, s]) => [k, s.parseHTML(el) ?? null]));
}

// Gives each tab in the rows' texts the way to its stop, row by row: reads before writes.
function layOutRowTabs(dom: HTMLElement): void {
  const tabs = Array.from(dom.querySelectorAll<HTMLElement>('.toc-tab'));
  if (!tabs.length) return;
  for (const tab of tabs) tab.style.width = '0';
  const rows = new Map<HTMLElement, HTMLElement[]>();
  for (const tab of tabs) {
    const row = tab.closest<HTMLElement>('.toc-entry')!;
    rows.set(row, [...(rows.get(row) ?? []), tab]);
  }
  const pxPerCm = 96 / 2.54;
  const interval = parseFloat(getComputedStyle(dom).getPropertyValue('--tab-interval')) || 1.25;
  for (let i = 0; [...rows.values()].some((t) => i < t.length); i++) {
    const widths = [...rows].flatMap(([row, own]): [HTMLElement, number][] => {
      const tab = own[i], box = row.getBoundingClientRect();
      if (!tab || !box.width) return [];
      const at = tab.getBoundingClientRect(), scale = box.width / row.offsetWidth;
      const cs = getComputedStyle(row), rtl = cs.direction === 'rtl';
      // The row's indent is its margin, and its stops count from the text margin.
      const x = ((rtl ? box.right - at.right : at.left - box.left) / scale + (parseFloat(rtl ? cs.marginRight : cs.marginLeft) || 0)) / pxPerCm;
      return [[tab, nextStopCm(x, (row.dataset.stops ?? '').split(' ').filter(Boolean).map(Number), interval) - x]];
    });
    for (const [tab, cm] of widths) tab.style.width = `${Math.round(cm * 1000) / 1000}cm`;
  }
}

/** Draws an index's rows into `dom`, on the page and on the print page alike. A leader
 *  comes out longer than its gap; the row clips it. */
export function drawIndexRows(dom: HTMLElement, attrs: Record<string, any>, entries: TocEntry[], element?: (i: number) => HTMLElement): HTMLElement[] {
  const kind = indexKindOf(attrs.index);
  const noPage = kind === 'bibliography' || attrs.pageNumbers === false;
  const leader = typeof attrs.leader === 'string' ? attrs.leader : null;
  const ownLeaders = kind === 'toc' ? levelLeaders(attrs.levelLeaders) : null;
  const pageless = kind === 'toc' ? pagelessLevels(attrs.pagelessLevels) : null;
  const formats = levelFormats(attrs.levelFormats);
  const styleOf = (level: number): string => attrs.levelStyles?.[level - 1] || DEFAULT_STYLE;
  let host = dom;
  const count = Math.min(3, Math.max(1, Number(attrs.columns) || 1));
  if (count > 1) {
    host = dom.appendChild(document.createElement('div'));
    host.className = 'toc-cols';
    host.style.columnCount = String(count);
    host.style.columnGap = `${Number(attrs.columnGapCm) || INDEX_COLUMN_GAP_CM}cm`;
  }
  return entries.map((e, i) => {
    const row = element?.(i) ?? document.createElement('div');
    row.className = `toc-entry toc-level-${e.level}`;
    row.dataset.style = styleOf(e.level);
    const own = formats?.[e.level - 1] ?? { para: {}, text: {} };
    const para = attrs.levelStyles?.[e.level - 1] ? own.para : { indent: levelIndentCm(e.level), ...own.para };
    row.style.cssText += `;${formatDeclarations({ para, text: own.text }).join(';')}`;
    if (para.contextualSpacing) {
      const same = (o?: TocEntry) => !!o && styleOf(o.level) === styleOf(e.level);
      if (same(entries[i - 1])) row.style.setProperty('--space-before', '0pt');
      if (same(entries[i + 1])) row.style.marginBottom = '0';
    }
    // Where the page number ends, from the column's own edge: the file's stop, else the edge.
    const stopCm = tabOfLevel(attrs, e.level);
    if (stopCm) row.style.paddingInlineEnd = `max(0px, 100% - ${stopCm}cm)`;
    const text = row.appendChild(document.createElement('span'));
    text.className = 'toc-text';
    e.text.split('\n').forEach((part, li) => {
      if (li) text.appendChild(document.createElement('br'));
      part.split('\t').forEach((piece, ti) => {
        if (ti) {
          const tab = text.appendChild(document.createElement('span'));
          tab.className = 'toc-tab';
          tab.textContent = '\t';
        }
        text.appendChild(document.createTextNode(piece));
      });
    });
    if (e.text.includes('\t')) {
      const { stops, hang } = levelTextStops(attrs, e.level, entries);
      row.dataset.stops = [...stops.map((s) => s.pos), ...(hang == null ? [] : [hang])].sort((a, b) => a - b).join(' ');
    }
    // A term heading its subentries lists no page (`pages: []`), and leads to none.
    if (!noPage && (e.pages?.length !== 0 || e.see) && !pageless?.includes(e.level)) {
      const filler = row.appendChild(document.createElement('span'));
      filler.className = 'toc-leader';
      // Real fill characters, as a word processor draws them: they scale with the font
      // and reach the PDF as text. The row clips whatever the gap has no room for.
      const fill = leaderOfLevel(leader, ownLeaders, e.level) ?? '';
      filler.textContent = fill.repeat(fill ? LEADER_DOTS : 0);
      const page = row.appendChild(document.createElement('span'));
      page.className = 'toc-page';
      page.textContent = indexPageText(e);
    }
    return host.appendChild(row);
  });
}

// The room (px) an entry's last line leaves in the box of its text, 0 where the entry is one line.
function lastLineRoom(leader: HTMLElement): number {
  const text = leader.previousElementSibling as HTMLElement, range = document.createRange();
  range.selectNodeContents(text);
  const lines = range.getClientRects(), box = text.getBoundingClientRect(), last = lines[lines.length - 1];
  if (!last || last.top - lines[0].top < last.height / 2) return 0;
  const room = getComputedStyle(text).direction === 'rtl' ? last.left - box.left : box.right - last.right;
  return Math.max(0, Math.round((room * text.offsetWidth) / box.width));
}

// Everything a row is drawn from but the entries themselves (and the flow flags).
function lookOf(node: PMNode): string {
  const { entries: _cached, breakBefore: _b, sectionBreak: _s, ...look } = node.attrs;
  return JSON.stringify(look);
}
