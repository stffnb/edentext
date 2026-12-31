// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { builtinStyleSheet, movedHeading, type StyleSheet } from '../../styles/styleSheet';
import { countHeading, isBulletLabel, listBase, numberingLevel, openedCounters, openedProperty, outlineIsEmpty, outlineLabel, tabGap, type OutlineNumbering } from '../../styles/outlineNumbering';
import { formatOrdinal } from '../../utils/orderedListTypes';
import { sequenceFieldText } from './caption';
import { inlineEdit } from '../changedRanges';
import { goneBlocks, MOVING, revisions } from './trackChanges';
import { MOVED_BLOCKS, type MovedBlocks } from './sectionMerge';
import { SHEET_CHANGED, touchesList } from './listMarker';
import { markupView } from '../../storage/markup.svelte';
import { runHidden } from './hiddenText';

// The document's chapters, as LibreOffice's Navigator and Word's Navigation pane show
// them: every heading of the body, each owning the blocks up to the next heading of its
// own level or higher. The body's blocks are its top-level ones and those of a
// multi-column section (`columns`), which is body text laid out in columns. A heading
// inside a cell or a text box is not a chapter — moving one would mean moving it out of
// its container.

export type OutlineEntry = {
  /** Start of the heading node. */
  pos: number;
  /** End of the chapter: the next heading at this level or above, else the body's end
   *  (before the notes' section, which belongs to no chapter). */
  end: number;
  level: number;
  text: string;
  /** The blocks a move or delete takes (docs/architecture/views.md): `pos`…`end` when both
   *  lie in one container (the body, or one columns block); else rounded to whole top-level
   *  blocks, null where that would split a columns block. */
  from: number | null;
  to: number | null;
  /** The container `from`…`to` lies in: -1 for the body, else the columns block's start. */
  container: number;
};

// A block's text with its atoms spelled out: a hard break is a line of the entry (a
// book's "Chapter 1" / title pair is two lines in LibreOffice's own index) and a
// sequence field is its number, which is most of what a caption entry says. Text the view
// hides is not there for an index, the navigator, a reference or a PDF bookmark, as in
// LibreOffice, nor is hidden text or a note's anchor: its number is no word of the heading.
export function blockText(node: PMNode): string {
  const { hideDeletions, hideInsertions } = markupView();
  const hidden = (child: PMNode) => child.type.name === 'noteRef' || runHidden(child.marks, false)
    || child.marks.some((m) => m.type.name === (hideDeletions ? 'deletion' : hideInsertions ? 'insertion' : ''));
  let raw = '';
  node.forEach((child) => { if (!hidden(child)) raw += child.type.name === 'hardBreak' ? '\n' : inlineText(child); });
  return raw.trim();
}

// What an inline node contributes to a text walk. An atom has no text of its own, but
// every field caches the string it shows — which is what a bookmark over a caption's
// number or a note's anchor has to pick up.
export function inlineText(node: PMNode): string {
  if (node.isText) return node.text ?? '';
  if (node.type.name === 'sequenceField') return sequenceFieldText(node);
  if (node.isAtom && node.isInline) return String(node.attrs?.text ?? '');
  return node.textContent;
}

// A heading in a list item shows the list's label; one in a table cell counts as any other,
// as does one in a text box standing in the item.
export const inListItem = (doc: PMNode, pos: number): boolean => within(doc, pos, 'listItem', 'textBox');
// The headings in text boxes are counted by themselves, through all boxes (outlineCss).
const inTextBox = (doc: PMNode, pos: number): boolean => within(doc, pos, 'textBox');
function within(doc: PMNode, pos: number, type: string, until?: string): boolean {
  const $pos = doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) {
    if ($pos.node(d).type.name === type) return true;
    if ($pos.node(d).type.name === until) return false;
  }
  return false;
}

/**
 * The chapter number every numbered heading carries, keyed by its position. Drawn on
 * the page by CSS counters (`outlineCss`), which no text walk can read, so the
 * contents rows and the cross-references count it the same way here.
 *
 * `label` is what the heading shows, prefix and suffix included; `parts` the bare
 * ordinal per level, which is what a reference "with no context" or "full context"
 * picks from. A bullet is no number: it stands in `bullet`, for a copy of the page only.
 * `gap`: the space that stands for the label's tab in running text.
 * `opened`: the counters of the levels it skips, for the page's rule.
 */
export type HeadingNumber = { parts: string[]; label: string; bullet?: string; gap?: string; opened?: string; boxed?: boolean };

/** A heading's number as it stands before the title in running text. */
export const numberLead = (n: HeadingNumber | undefined): string => (n ? n.label + (n.gap ?? '') : '');

/** The headings the view takes off the page whole, struck or inserted (`goneBlocks`): what shows
 *  the document as the page does skips them, a stored or exported number counts them. */
export function hiddenHeadings(doc: PMNode): Set<number> {
  const out = new Set<number>(), { hideDeletions, hideInsertions } = markupView();
  if (!(hideDeletions || hideInsertions) || !revisions(doc).length) return out;
  for (const { pos, size, kind } of goneBlocks(doc)) {
    if (!(kind === 'deletion' ? hideDeletions : hideInsertions)) continue;
    doc.nodesBetween(pos, pos + size, (node, at) => { if (at >= pos && node.type.name === 'heading') out.add(at); return true; });
  }
  return out;
}

/** `skip`: headings that neither count nor get a number (`hiddenHeadings`). */
export function headingNumbers(doc: PMNode, numbering: OutlineNumbering | null | undefined, skip?: Set<number>): Map<number, HeadingNumber> {
  const out = new Map<number, HeadingNumber>();
  if (outlineIsEmpty(numbering)) return out;
  const levels = numbering!;
  const body: number[] = [], boxes: number[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'heading') return true;
    if (skip?.has(pos) || inListItem(doc, pos)) return false;
    const level = numberingLevel(node.attrs);
    if (!level) return false;
    const boxed = inTextBox(doc, pos), counts = boxed ? boxes : body;
    const opened = openedCounters(levels, countHeading(levels, counts, level), boxed);
    const parts: string[] = [];
    for (let l = listBase(level) + 1; l <= level; l++) {
      const at = levels[l - 1];
      if (!at || at.format === 'none') continue;
      parts.push(formatOrdinal(counts[l - 1] ?? at.start, at.format));
    }
    const label = outlineLabel(levels, level, counts, formatOrdinal);
    out.set(pos, { parts, ...(isBulletLabel(levels[level - 1]) ? { label: '', bullet: label } : { label, ...(tabGap(levels[level - 1]) ? { gap: ' ' } : {}) }), ...(opened ? { opened } : {}), ...(boxed ? { boxed } : {}) });
    return false;
  });
  return out;
}

/** The chapters the view shows, each with the hidden ones behind it: what the navigator lists and
 *  its commands work on. */
export const shownOutline = (doc: PMNode): OutlineEntry[] => outline(doc, hiddenHeadings(doc));

export function outline(doc: PMNode, skip?: Set<number>): OutlineEntry[] {
  const out: OutlineEntry[] = [];
  const end = bodyEnd(doc);
  const add = (node: PMNode, pos: number) => {
    if (node.type.name !== 'heading' || skip?.has(pos)) return;
    out.push({ pos, end, level: Math.max(1, Number(node.attrs.level) || 1), text: blockText(node), from: null, to: null, container: -1 });
  };
  doc.forEach((node, offset) => {
    if (node.type.name === 'columns') node.forEach((child, at) => add(child, offset + 1 + at));
    else add(node, offset);
  });
  // A chapter ends where the next one at its level or above begins.
  for (let i = 0; i < out.length; i++) {
    const next = out.slice(i + 1).find((e) => e.level <= out[i].level);
    if (next) out[i].end = next.pos;
  }
  for (const e of out) Object.assign(e, chapterSpan(doc, e.pos, e.end));
  return out;
}

// The blocks between a chapter's heading and its end, as whole blocks of one container.
// A position starting a columns block's first block stands for the columns block itself;
// one further inside it can't be reached without splitting the section.
function chapterSpan(doc: PMNode, pos: number, end: number): Pick<OutlineEntry, 'from' | 'to' | 'container'> {
  const $a = doc.resolve(pos), $b = doc.resolve(end);
  if ($a.depth === 0 && $b.depth === 0) return { from: pos, to: end, container: -1 };
  if ($a.depth === 1 && $b.depth === 1 && $a.before(1) === $b.before(1)) return { from: pos, to: end, container: $a.before(1) };
  const round = ($p: typeof $a) => ($p.depth === 0 ? $p.pos : $p.index(1) === 0 ? $p.before(1) : null);
  return { from: round($a), to: round($b), container: -1 };
}

/** Where the body's blocks end: the notes' section, if any, stays last. */
export function bodyEnd(doc: PMNode): number {
  const last = doc.lastChild;
  return last?.type.name === 'noteSection' ? doc.content.size - last.nodeSize : doc.content.size;
}

/**
 * A chapter dragged to `target`, the start of another heading or the body's end: the
 * range to lift and where it lands once lifted. Its levels stay as they are, as in both
 * word processors. null when the target lies within the chapter itself.
 */
export function chapterMoveTo(list: OutlineEntry[], pos: number, target: number): { from: number; to: number; at: number } | null {
  const me = list.find((e) => e.pos === pos);
  if (!me || me.from === null || me.to === null || (target >= me.pos && target <= me.end)) return null;
  // A heading's blocks start where its chapter's do; any other target is the body's end.
  const there = list.find((e) => e.pos === target);
  const at = there ? there.from : target;
  if (at === null || (there?.container ?? -1) !== me.container || (at >= me.from && at <= me.to)) return null;
  return { from: me.from, to: me.to, at: at < me.from ? at : at - (me.to - me.from) };
}

/**
 * Where a chapter move lands: the range to lift out and the position to put it back
 * at. Moving up lands before the previous sibling, whose position the delete leaves
 * alone; moving down lands after the next one, past content the delete has shifted.
 *
 * The sibling is the adjacent chapter at the **same** level, and the search stops at a
 * heading above it: a subheading moves inside its own chapter and never reparents
 * itself by being moved. null = nothing to swap with, so the button does nothing.
 */
export function chapterMove(list: OutlineEntry[], pos: number, dir: -1 | 1): { from: number; to: number; at: number } | null {
  const i = list.findIndex((e) => e.pos === pos);
  if (i < 0) return null;
  const me = list[i];
  const search = dir < 0 ? [...list.slice(0, i)].reverse() : list.slice(i + 1);
  let sibling: OutlineEntry | undefined;
  for (const e of search) {
    if (e.level < me.level) break;
    if (e.level === me.level) { sibling = e; break; }
  }
  if (!sibling || me.from === null || me.to === null || sibling.container !== me.container) return null;
  const at = dir < 0 ? sibling.from : sibling.to;
  if (at === null) return null;
  return { from: me.from, to: me.to, at: dir < 0 ? at : at - (me.to - me.from) };
}

/**
 * The headings a promote/demote of the chapter at `pos` rewrites, with their new
 * levels — the heading and everything under it, as LibreOffice moves a whole chapter.
 * null when any of them would leave the 1…max range, so the subtree stays intact.
 */
export function chapterLevels(list: OutlineEntry[], pos: number, delta: -1 | 1, max: number): { pos: number; level: number }[] | null {
  const me = list.find((e) => e.pos === pos);
  if (!me) return null;
  const inside = list.filter((e) => e.pos >= me.pos && e.pos < me.end);
  if (inside.some((e) => e.level + delta < 1 || e.level + delta > max)) return null;
  return inside.map((e) => ({ pos: e.pos, level: e.level + delta }));
}

// A chapter lifted out and put back, as one move that recording pairs up.
function lift(doc: PMNode, tr: Transaction, dispatch: boolean, plan: { from: number; to: number; at: number } | null): boolean {
  if (!plan) return false;
  if (!dispatch) return true;
  const slice = doc.slice(plan.from, plan.to);
  tr.delete(plan.from, plan.to);
  tr.insert(plan.at, slice.content);
  tr.setMeta(MOVING, true).setMeta(MOVED_BLOCKS, { from: plan.from, to: plan.to } satisfies MovedBlocks);
  return true;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    outline: {
      /** Move the chapter starting at `pos` past its previous (-1) or next (+1) sibling. */
      moveChapter: (pos: number, dir: -1 | 1) => ReturnType;
      /** Move the chapter starting at `pos` to `target`: a heading's start or the body's end. */
      moveChapterTo: (pos: number, target: number) => ReturnType;
      /** Promote (-1) or demote (+1) the chapter's heading and its subheadings. */
      shiftChapterLevel: (pos: number, delta: -1 | 1) => ReturnType;
      /** Delete the chapter starting at `pos`: its heading and everything it owns. */
      deleteChapter: (pos: number) => ReturnType;
    };
  }
}

// CSS counters can't tell that a level was skipped: such a heading carries the levels it opens.
function openedDecos(doc: PMNode, numbering: OutlineNumbering | null | undefined): DecorationSet {
  const decos: Decoration[] = [];
  for (const [pos, { opened, boxed }] of headingNumbers(doc, numbering)) {
    if (opened) decos.push(Decoration.node(pos, pos + doc.nodeAt(pos)!.nodeSize, { style: `${openedProperty(!!boxed)}: ${opened}` }));
  }
  return DecorationSet.create(doc, decos);
}

const HEADING_TYPES = new Set(['heading']);
const openedKey = new PluginKey<DecorationSet>('outlineOpened');

export const Outline = Extension.create<{ maxLevel: number; numbering: () => OutlineNumbering | null | undefined; sheet: () => StyleSheet }>({
  name: 'outline',

  addOptions() {
    return { maxLevel: 6, numbering: () => null, sheet: builtinStyleSheet };
  },

  addProseMirrorPlugins() {
    const numbering = () => this.options.numbering();
    return [
      new Plugin({
        key: openedKey,
        state: {
          init: (_, state) => openedDecos(state.doc, numbering()),
          apply: (tr, old) =>
            tr.getMeta(SHEET_CHANGED) || (tr.docChanged && !inlineEdit(tr) && touchesList(tr, HEADING_TYPES)) ? openedDecos(tr.doc, numbering())
            : tr.docChanged ? old.map(tr.mapping, tr.doc) : old,
        },
        props: { decorations: (state) => openedKey.getState(state) },
      }),
    ];
  },

  addCommands() {
    return {
      moveChapter: (pos, dir) => ({ state, tr, dispatch }) => lift(state.doc, tr, !!dispatch, chapterMove(shownOutline(state.doc), pos, dir)),
      moveChapterTo: (pos, target) => ({ state, tr, dispatch }) => lift(state.doc, tr, !!dispatch, chapterMoveTo(shownOutline(state.doc), pos, target)),

      shiftChapterLevel: (pos, delta) => ({ state, tr, dispatch }) => {
        const plan = chapterLevels(shownOutline(state.doc), pos, delta, this.options.maxLevel);
        if (!plan) return false;
        if (!dispatch) return true;
        for (const { pos: at } of plan) {
          const node = state.doc.nodeAt(at);
          if (!node) continue;
          // The style follows the level: a heading's own is what both word processors
          // switch, and the level alone would leave the paragraph looking unchanged.
          tr.setNodeMarkup(at, undefined, { ...node.attrs, ...movedHeading(this.options.sheet(), node.attrs, delta) });
        }
        return true;
      },

      // A plain delete, so recording turns it into one tracked deletion like any other.
      deleteChapter: (pos) => ({ state, tr, dispatch }) => {
        const me = shownOutline(state.doc).find((e) => e.pos === pos);
        if (!me) return false;
        // Whole blocks where it has them, so no empty columns block stays behind.
        if (dispatch) tr.delete(me.from ?? me.pos, me.to ?? me.end).scrollIntoView();
        return true;
      },
    };
  },
});
