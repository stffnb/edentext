// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Lists in a footnote or endnote. A note holds paragraphs only, so a file's list comes in as
// its items' paragraphs, each led by its label and a tab and hanging where the list put it.
import type { Node as PMNode } from '@tiptap/pm/model';
import { innerListPlace, itemPlaces, listLabel, listLevelLook, topListPlace, type ListPlace } from '../export/textExport';
import type { StyleSheet } from '../styles/styleSheet';

interface Json { type: string; attrs?: Record<string, unknown>; content?: Json[]; marks?: { type: string; attrs?: Record<string, unknown> }[]; text?: string }

/** A paragraph of a note: `label` its item's number or bullet with what follows it, `indent`
 *  (a left and first-line pair in cm) where a list places it. */
export interface NotePara<T> { node: T; label: string; indent: { indent: number; indentFirst: number } | null }

const isList = (n: Json) => n.type === 'bulletList' || n.type === 'orderedList';
const cm = (v: number) => Math.round(v * 100) / 100;

// The importers' JSON as the list walk reads a node; only these members are used.
const asNode = (n: Json): PMNode => {
  const kids = (n.content ?? []).map(asNode);
  return { type: { name: n.type }, attrs: n.attrs ?? {}, childCount: kids.length, child: (i: number) => kids[i], firstChild: kids[0] ?? null } as unknown as PMNode;
};

/** The paragraphs of a note's blocks in order, those of its lists, tables and boxes among them. */
export function noteParagraphs<T extends Json>(blocks: T[], sheet?: Pick<StyleSheet, 'list'>): NotePara<T>[] {
  const out: NotePara<T>[] = [];
  const list = (n: T, at: ListPlace) => {
    const own = asNode(n), level = listLevelLook(own, at), places = itemPlaces(own);
    const gap = n.attrs?.markerSuffix === 'space' ? ' ' : n.attrs?.markerSuffix === 'nothing' ? '' : '\t';
    n.content?.forEach((item, i) => item.content?.forEach((child, k) => {
      if (isList(child)) { list(child as T, innerListPlace(own, at, places[i].index)); return; }
      if (child.type !== 'paragraph' && child.type !== 'heading') { walk([child as T]); return; }
      const label = k ? '' : listLabel(level, places[i].index);
      out.push({ node: child as T, label: label && label + gap, indent: { indent: cm(level.marginCm), indentFirst: k ? 0 : -cm(level.hangCm) } });
    }));
  };
  const walk = (nodes: T[]) => nodes.forEach((n) => {
    if (isList(n)) list(n, topListPlace(asNode(n), sheet));
    else if (n.type === 'paragraph' || n.type === 'heading') out.push({ node: n, label: '', indent: null });
    else walk((n.content ?? []) as T[]);
  });
  walk(blocks);
  return out;
}

/** The note's text behind its label, which takes the size and font its item opens with. */
export function labelled<T extends Json>(label: string, content: T[] | undefined): T[] | undefined {
  if (!label) return content;
  const { fontSize, fontFamily } = content?.[0]?.marks?.find((m) => m.type === 'textStyle')?.attrs ?? {};
  const attrs = { ...(fontSize ? { fontSize } : {}), ...(fontFamily ? { fontFamily } : {}) };
  return [{ type: 'text', text: label, ...(Object.keys(attrs).length ? { marks: [{ type: 'textStyle', attrs }] } : {}) } as T, ...(content ?? [])];
}

/** Reads a note as standing across the page, whatever cell or column its anchor stands in. */
export function acrossPage<T>(ctx: { sectionCols?: unknown; cellWidthCm?: number }, read: () => T): T {
  const { sectionCols, cellWidthCm } = ctx;
  ctx.sectionCols = null;
  ctx.cellWidthCm = undefined;
  try { return read(); } finally { ctx.sectionCols = sectionCols; ctx.cellWidthCm = cellWidthCm; }
}
