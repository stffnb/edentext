// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { indexSeqCategory, seqCategoryOf, sequenceFieldText } from '../editor/extensions/caption';
import { runHidden } from '../editor/extensions/hiddenText';
import { bareCaption, indexKindOf, listsBareCaptions, matchRows, tocLevelOf, tocMarkFilter, type TocEntry } from '../editor/extensions/tableOfContents';
import { tocMarkOf } from '../editor/extensions/tocEntryField';
import type { StyleSheet } from '../styles/styleSheet';

type Mark = { type: string; attrs?: Record<string, any> };
type Node = { type: string; attrs?: Record<string, any>; content?: Node[]; marks?: Mark[]; text?: string };

// The bookmarks Word and LibreOffice set on what an index lists.
const INDEX_BOOKMARK = /^(?:_Toc|__RefHeading)\w+$/;

type Source = { node: Node; text: string; level: number; names: string[] };

/**
 * A copy of the document whose contents, figure and table rows name the bookmark of the
 * heading or caption they read the same as, unless the one their file named is still
 * there. A target keeps the index bookmark it has, else gets one; a row without either
 * stays plain. `all` links an index whose file asks for none too, as a click here does.
 */
export function linkIndexRows<N extends Node>(doc: N, sheet: StyleSheet, all = false): N {
  const indexes: Node[] = [], blocks: Node[] = [];
  const collect = (node: Node) => {
    if (node.type === 'tableOfContents') { if (rowsLink(node, all)) indexes.push(node); return; }
    if (node.type === 'heading' || node.type === 'paragraph') blocks.push(node);
    node.content?.forEach(collect);
  };
  collect(doc);
  if (!indexes.length) return doc;

  const taken = new Set<string>(), nameOf = new Map<Node, string>();
  let last = 100000000;
  for (const block of blocks) {
    const names = bookmarksOf(block);
    // A copied heading brought its bookmark along; the name stays the first one's.
    const own = names.find((n) => INDEX_BOOKMARK.test(n) && !taken.has(n));
    if (own) nameOf.set(block, own);
    for (const n of names) {
      taken.add(n);
      last = Math.max(last, Number(/^_Toc(\d{1,12})$/.exec(n)?.[1]) || 0);
    }
  }

  const minted = new Map<Node, string>(), entries = new Map<Node, TocEntry[]>();
  const texts = new Map(blocks.map((b) => [b, textOf(b, sheet)]));
  for (const index of indexes) {
    const rows = index.attrs!.entries as TocEntry[];
    const sources = sourcesOf(index, blocks, texts, sheet);
    const at = rowTargets(rows, sources, sheet);
    entries.set(index, rows.map(({ anchor, ...row }, i) => {
      if (anchor && taken.has(anchor)) return { ...row, anchor };
      const target = sources[at[i]]?.node;
      if (!target) return row;
      if (!nameOf.has(target)) {
        const name = `_Toc${++last}`;
        nameOf.set(target, name);
        minted.set(target, name);
      }
      return { ...row, anchor: nameOf.get(target)! };
    }));
  }

  const copy = (node: Node): Node => {
    const rows = entries.get(node), name = minted.get(node);
    if (rows) return { ...node, attrs: { ...node.attrs, entries: rows } };
    if (!node.content) return node;
    // A frame's or a note's own blocks are no part of the line's range.
    const mark = (c: Node): Node => (name && !c.content ? { ...c, marks: [...(c.marks ?? []), { type: 'bookmark', attrs: { name } }] } : c);
    return { ...node, content: node.content.map((c) => mark(copy(c))) };
  };
  return copy(doc) as N;
}

const bookmarksOf = (block: Node): string[] =>
  (block.content ?? []).flatMap((c) => (c.marks ?? []).filter((m) => m.type === 'bookmark').map((m) => String(m.attrs?.name ?? '')));

/** Which of a document's headings and paragraphs each row of an index leads to, -1 for none. */
export function rowBlocks(index: Node, blocks: Node[], sheet: StyleSheet): number[] {
  if (!rowsLink(index, true)) return [];
  const rows = index.attrs!.entries as TocEntry[], names = blocks.map(bookmarksOf);
  const sources = sourcesOf(index, blocks, new Map(blocks.map((b) => [b, textOf(b, sheet)])), sheet);
  const at = rowTargets(rows, sources, sheet), order = new Map(blocks.map((b, i) => [b, i]));
  return rows.map(({ anchor }, i) => {
    const own = anchor ? names.findIndex((n) => n.includes(anchor)) : -1;
    return own >= 0 ? own : order.get(sources[at[i]]?.node) ?? -1;
  });
}

/** Which source each row leads to, -1 for none. */
export function rowTargets(rows: TocEntry[], sources: { text: string; level: number; names?: string[] }[], sheet: StyleSheet): number[] {
  const at = matchRows(rows, sources);
  matchLabelled(rows, sources, at, sheet);
  return at;
}

const rowsLink = (index: Node, all = false): boolean => {
  const kind = indexKindOf(index.attrs?.index);
  return (kind === 'toc' || kind === 'figures' || kind === 'tables') && (all || index.attrs?.links !== false)
    && Array.isArray(index.attrs?.entries) && index.attrs!.entries.every((e: unknown) => typeof (e as TocEntry)?.text === 'string');
};

// What the index lists, as its node view collects it (tableOfContents.ts), without the numbers.
function sourcesOf(index: Node, blocks: Node[], texts: Map<Node, string>, sheet: StyleSheet): Source[] {
  const a = index.attrs ?? {}, kind = indexKindOf(a.index);
  const listedAt = tocLevelOf(a);
  const category = kind === 'toc' ? null : indexSeqCategory(kind, a.seqCategory);
  const bare = listsBareCaptions(a), marked = kind === 'toc' ? tocMarkFilter(a) : null;
  return blocks.flatMap((node) => {
    const seq = category ? node.content?.findLastIndex((c) => c.type === 'sequenceField' && seqCategoryOf(c.attrs?.category) === category) ?? -1 : -1;
    const level = category ? (seq < 0 ? undefined : 1) : listedAt(node.type, node.attrs);
    const text = !level ? '' : category && bare ? bareCaption(textOf({ ...node, content: node.content!.slice(seq + 1) }, sheet)) : texts.get(node)!;
    // A marked entry's row leads to the paragraph it stands in.
    const marks = marked ? (node.content ?? []).flatMap((c) => tocMarkOf(c) ?? []).filter(marked) : [];
    return [...(level && text ? [{ node, text, level, names: bookmarksOf(node) }] : []), ...marks.map((m) => ({ node, text: m.text, level: m.level, names: [] }))];
  });
}

// A row whose chapter label has words of its own ("Chapter 1 Scope") ends in the heading's
// text; it is the next free heading of its level between the rows already found.
function matchLabelled(rows: TocEntry[], sources: { text: string; level: number }[], at: number[], sheet: StyleSheet): void {
  const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
  rows.forEach((row, i) => {
    const numbered = sheet.outline?.[row.level - 1];
    if (at[i] >= 0 || !numbered || numbered.format === 'none') return;
    const from = Math.max(-1, ...at.slice(0, i)) + 1, later = at.slice(i + 1).filter((j) => j >= 0);
    const j = sources.findIndex((s, k) => k >= from && (!later.length || k < Math.min(...later))
      && s.level === row.level && squash(row.text).endsWith(` ${squash(s.text)}`));
    if (j >= 0) at[i] = j;
  });
}

// `blockText` (outline.ts) off the JSON. A tracked deletion stays out: no row lists it once accepted.
function textOf(block: Node, sheet: StyleSheet): string {
  return (block.content ?? []).map((c) => {
    if (c.type === 'noteRef' || runHidden(c.marks as never, false, sheet) || c.marks?.some((m) => m.type === 'deletion')) return '';
    if (c.type === 'hardBreak') return '\n';
    return c.type === 'text' ? c.text ?? '' : c.type === 'sequenceField' ? sequenceFieldText(c) : c.content ? '' : String(c.attrs?.text ?? '');
  }).join('').trim();
}
