// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import OrderedListBase from '@tiptap/extension-ordered-list';
import { mergeAttributes } from '@tiptap/core';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { bareAffixes, childCycle, defaultOrderedTypeAt, NO_NUMBER, orderedTypeAttrAt, orderedTypeDef, ROOT_ORDERED_CYCLE, shownNumbering, type OrderedCycle, type OrderedListType, type ShownNumbering } from '../../utils/orderedListTypes';
import { decimalOutline, DEFAULT_OUTLINE_LEVEL, listBase, MAX_OUTLINE_LEVELS, numberingLevel, outlineIsEmpty, outlineLevelAt, withOutlineList, type OutlineNumbering } from '../../styles/outlineNumbering';
import { inNote } from './notes';
import { cssString, leaveListStyle, listStyleNameAt, matchShownKind, toggleShown } from './listStyle';
import { levelTabsOf } from '../../utils/docxLevel';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    customOrderedList: {
      /** Set the numbering style of the ordered list at the cursor (multilevel targets the outermost
       *  list), with `prefix` before the number ("(1)"). */
      setOrderedListType: (key: OrderedListType, prefix?: string | null) => ReturnType;
    };
  }
}

// Cycle position of the list node at resolved depth `d` — walks its list ancestors
// (bullet + ordered) from the outermost in, advancing one slot per level and
// re-anchoring at each explicit ordered style (see childCycle).
function baseCycleAt($from: ResolvedPos, d: number): OrderedCycle {
  const depths: number[] = [];
  for (let i = 1; i <= d; i++) {
    const name = $from.node(i).type.name;
    if (name === 'bulletList' || name === 'orderedList') depths.push(i);
  }
  let cycle = ROOT_ORDERED_CYCLE;
  for (let k = 1; k < depths.length; k++) {
    const parent = $from.node(depths[k - 1]);
    cycle = childCycle(cycle, parent.attrs.listStyleType, parent.type.name === 'orderedList');
  }
  return cycle;
}

// Innermost/outermost ordered-list ancestor depths at the cursor (null = not in one).
function orderedContext(state: EditorState): { innermost: number; outermost: number } | null {
  const { $from } = state.selection;
  let innermost = -1;
  let outermost = -1;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name !== 'orderedList') continue;
    if (innermost === -1) innermost = d;
    outermost = d;
  }
  return innermost === -1 ? null : { innermost, outermost };
}

// The numbering the cursor's list level renders: explicit attr, else 'multilevel'
// when a governing ancestor chain is set to it, else the depth default. Drives the
// toolbar's active state. null = not in an ordered list.
export function effectiveOrderedTypeAt(state: EditorState): OrderedListType | null {
  const ctx = orderedContext(state);
  if (!ctx) return null;
  const { $from } = state.selection;
  const own = $from.node(ctx.innermost).attrs.listStyleType as OrderedListType | null;
  if (own) return own;
  for (let d = ctx.innermost - 1; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name !== 'orderedList') continue;
    const t = node.attrs.listStyleType as string | null;
    if (t === 'multilevel') return 'multilevel';
    if (t && t !== NO_NUMBER) break; // a nearer explicit style cuts the chain
  }
  return defaultOrderedTypeAt(baseCycleAt($from, ctx.innermost));
}

/** What the numbering menus mark as the one in use. */
export function shownNumberingAt(state: EditorState): ShownNumbering | null {
  const key = effectiveOrderedTypeAt(state), ctx = orderedContext(state);
  return key && ctx && shownNumbering(key, state.selection.$from.node(ctx.innermost).attrs);
}

// The chapter numbering the list commands switch on a heading, the sheet's (extensions.ts).
export type HeadingNumbering = { get: () => OutlineNumbering | null | undefined; set: (outline: OutlineNumbering | null) => void;
  /** The `numLevel` a heading of a style has from it. */
  styleLevel: (styleName: unknown) => number | null };

// A heading the list commands set the chapter numbering on: in a cell or a frame they make a list.
const LOOSE_PARENTS = new Set(['listItem', 'tableCell', 'tableHeader', 'textBox']);
export function inChapterHeading(state: EditorState): boolean {
  const { $from } = state.selection;
  if ($from.parent.type.name !== 'heading') return false;
  for (let d = $from.depth - 1; d > 0; d--) if (LOOSE_PARENTS.has($from.node(d).type.name)) return false;
  return true;
}

/** Whether the chapter heading at the cursor carries a number. */
export function chapterNumbered(state: EditorState, outline: OutlineNumbering | null | undefined): boolean {
  return inChapterHeading(state) && !!outlineLevelAt(outline, numberingLevel(state.selection.$from.parent.attrs));
}

// The headings of a range that count as chapters, or of the whole document.
function chapterHeadings(doc: PMNode, from = 0, to = doc.content.size): { pos: number; node: PMNode }[] {
  const out: { pos: number; node: PMNode }[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === 'heading') out.push({ pos, node });
    return node.type.name !== 'listItem' && !node.isTextblock;
  });
  return out;
}

// Takes the headings' numbers off, or gives each its style's back.
function setNumbered(tr: Transaction, headings: { pos: number; node: PMNode }[], on: boolean, numbering: HeadingNumbering): void {
  for (const { pos, node } of headings) {
    if (on === (node.attrs.numLevel === 0)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, numLevel: on ? numbering.styleLevel(node.attrs.styleName) : 0 });
  }
}

// The number button on headings: it takes the number off the selected ones or gives it back;
// the chapter numbering itself starts with the first and ends with the last number.
function toggleChapterNumbers(state: EditorState, tr: Transaction, numbering: HeadingNumbering): void {
  const outline = numbering.get(), { from, to, $from } = state.selection;
  const picked = chapterHeadings(state.doc, from, to), numbered = (h: { node: PMNode }) => !!outlineLevelAt(outline, numberingLevel(h.node.attrs));
  if (chapterNumbered(state, outline)) {
    const taken = new Set(picked.map((h) => h.pos));
    if (listBase(numberingLevel($from.parent.attrs)) || chapterHeadings(state.doc).some((h) => !taken.has(h.pos) && numbered(h))) setNumbered(tr, picked, false, numbering);
    else numbering.set(withOutlineList(outline, null));
    return;
  }
  setNumbered(tr, picked, true, numbering);
  if (outlineIsEmpty(outline)) return numbering.set(decimalOutline());
  // A level the numbering leaves out gets the usual number.
  const level = Number($from.parent.attrs.level) || 1;
  if (outlineLevelAt(outline, numberingLevel(tr.doc.nodeAt($from.before())?.attrs))) return;
  numbering.set(Array.from({ length: Math.max(level, outline!.length) }, (_, i) => (i === level - 1 ? decimalOutline()[i] : outline![i] ?? { ...DEFAULT_OUTLINE_LEVEL })));
}

// A numbering format picked on a heading numbers every level with it; multilevel is 1 / 1.1.
function outlineFor(key: OrderedListType, prefix: string | null): OutlineNumbering {
  if (key === 'multilevel') return decimalOutline();
  const def = orderedTypeDef(key);
  return Array.from({ length: MAX_OUTLINE_LEVELS }, () => ({
    format: def.numFormat || 'none', prefix: prefix ?? '', suffix: `${def.numSuffix} `, displayLevels: 1, start: 1,
  }));
}

const affixAttr = (name: string, data: string, prop: string) => ({
  default: null,
  parseHTML: (element: HTMLElement) => element.getAttribute(data),
  renderHTML: (attributes: Record<string, unknown>) => {
    const v = attributes[name];
    if (typeof v === 'string') return { [data]: v, style: `${prop}: ${cssString(v)}` };
    // Beside the other affix, the one left unset must not inherit an outer list's.
    const other = attributes[name === 'numPrefix' ? 'numSuffix' : 'numPrefix'];
    return typeof other === 'string' ? { style: `${prop}: initial` } : {};
  },
});

// What picking `key` makes of a chain's top list with levels below it, null where it is none.
function chainTopPick(list: PMNode, key: OrderedListType, prefix: string | null): Record<string, unknown> | null {
  const { listStyleType, chainTop, chainFormat } = list.attrs;
  const bare = !!prefix || bareAffixes(list.attrs), numSuffix = bare ? null : list.attrs.numSuffix;
  if (listStyleType !== 'multilevel' || key === 'multilevel' || (key === (chainTop ?? 'decimal') && !!prefix === (list.attrs.numPrefix?.trim() === '(')) || chainTop === NO_NUMBER) return null;
  let below = false;
  list.descendants((n) => { below ||= n.type.name === 'orderedList' && !n.attrs.listStyleType; return !below; });
  if (!below) return null;
  const affix = bare ? { numPrefix: prefix, numSuffix: null } : {};
  if (orderedTypeDef(key).numFormat === '1') return { ...affix, chainTop: null, chainFormat: null, numSuffix: numSuffix ?? (key === 'decimal' ? null : orderedTypeDef(key).numSuffix) };
  // Labels asking for digits whatever this level counts in go on doing so.
  return { ...affix, chainTop: key, chainFormat: chainTop && !chainFormat ? null : key };
}

// OrderedList with a `listStyleType` attr (an ORDERED_LIST_TYPES key; null = the
// per-depth default cycle 1. → a. → i.), rendered as `data-list-style` on the <ol>:
// editor.css maps it to the on-screen marker, export/odt.ts to style:num-format.
// On a heading both commands set the document's chapter numbering instead, as a word
// processor's numbering bound to the heading styles; a numbered DOCX heading reads back so.
export const OrderedList = OrderedListBase.extend<{ headingNumbering: HeadingNumbering | null } & typeof OrderedListBase.options>({
  addOptions() {
    return { ...this.parent!(), headingNumbering: null };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      // The number the list starts at; null inherits its list style's level start, else 1.
      // A number is explicit, 1 included (Restart at 1 on a style starting at 3).
      start: {
        default: null,
        parseHTML: (element) => {
          const n = element.hasAttribute('start') ? parseInt(element.getAttribute('start') ?? '', 10) : NaN;
          return Number.isFinite(n) ? n : null;
        },
        renderHTML: (attributes) => (typeof attributes.start === 'number' ? { start: attributes.start } : {}),
      },
      // Counts on from the ordered list before it in the same parent (listStyle.ts keeps
      // `start` in step), as LibreOffice's continue-numbering and Word's shared numId do.
      continueNumbering: {
        default: false,
        parseHTML: (element) => element.getAttribute('data-continue-numbering') === 'true',
        renderHTML: (attributes) => (attributes.continueNumbering ? { 'data-continue-numbering': 'true' } : {}),
      },
      // The numbering over a table's cells this list is part of (numberingKey): Word's numId,
      // ODF's chain of continue-list. Null where the look alone tells it.
      numberingId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-numbering-id') || null,
        renderHTML: (attributes) => (attributes.numberingId ? { 'data-numbering-id': attributes.numberingId } : {}),
      },
      listStyleType: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-list-style') || null,
        renderHTML: (attributes) => {
          const v = attributes.listStyleType;
          // An explicit decimal must be emitted: it overrides the depth cycle.
          return v ? { 'data-list-style': v } : {};
        },
      },
      // What the list itself shows on top of a multilevel chain (chainTopKey).
      chainTop: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-chain-top') || null,
        renderHTML: (attributes) => (attributes.chainTop ? { 'data-chain-top': attributes.chainTop } : {}),
      },
      // What a chain's labels show of its number where not digits (chainFormatFrom).
      chainFormat: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-chain-format') || null,
        renderHTML: (attributes) => (attributes.chainFormat ? { 'data-chain-format': attributes.chainFormat } : {}),
      },
      // The list's own label text before and after the number ("(1)", "§ 1"); null keeps
      // the type's. editor.css draws them from --num-prefix/--num-suffix, pdf.ts from the data.
      numPrefix: affixAttr('numPrefix', 'data-num-prefix', '--num-prefix'),
      numSuffix: affixAttr('numSuffix', 'data-num-suffix', '--num-suffix'),
      // The levels the label shows where not the whole chain (ownChain): "%1%.%3%".
      numChain: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-num-chain') || null,
        renderHTML: (attributes) => (attributes.numChain ? { 'data-num-chain': attributes.numChain } : {}),
      },
    };
  },

  // TipTap's leaves out start="1", which here is an explicit start.
  renderHTML({ HTMLAttributes }) {
    const { type, ...rest } = HTMLAttributes;
    const attrs = mergeAttributes(this.options.HTMLAttributes, rest);
    if (type && type !== '1') attrs.type = type;
    return ['ol', attrs, 0];
  },

  addCommands() {
    const parent = this.parent?.();
    const numbering = this.options.headingNumbering;
    return {
      ...parent,
      toggleOrderedList:
        () =>
        (props) => {
          // No list in a note, as for a bullet list (bulletList.ts).
          if (inNote(props.state)) return false;
          if (!numbering || !inChapterHeading(props.state)) return toggleShown(props, 'number', () => parent!.toggleOrderedList!()(props));
          if (props.dispatch) toggleChapterNumbers(props.state, props.tr, numbering);
          return true;
        },
      // setNodeMarkup on exactly the target list (updateAttributes would rewrite
      // ancestor lists too). 'multilevel' is list-wide: it goes on the outermost
      // ordered list and clears explicit styles below so the whole chain renders.
      setOrderedListType:
        (key, prefix = null) =>
        ({ state, tr, dispatch }) => {
          if (numbering && inChapterHeading(state)) {
            if (dispatch) {
              setNumbered(tr, chapterHeadings(state.doc, state.selection.from, state.selection.to), true, numbering);
              numbering.set(withOutlineList(numbering.get(), outlineFor(key, prefix), numberingLevel(tr.doc.nodeAt(state.selection.$from.before())?.attrs)));
            }
            return true;
          }
          matchShownKind(state, tr);
          const ctx = orderedContext(state);
          if (!ctx) return false;
          // The style's levels below would go on showing instead of the chain.
          if (key === 'multilevel' && dispatch) leaveListStyle(state, tr, state.selection.$from.before(ctx.outermost));
          const { $from } = state.selection;
          const target = key === 'multilevel' ? ctx.outermost : ctx.innermost;
          const node = $from.node(target);
          const pos = $from.before(target);
          // Inside a multilevel chain an explicit style must stay explicit even if
          // it matches the depth default — null would re-join the chain, or the list style.
          const inChain = target !== ctx.outermost && $from.node(ctx.outermost).attrs.listStyleType === 'multilevel';
          const value = key === 'multilevel' ? 'multilevel'
            : inChain || listStyleNameAt(state) ? key
            : orderedTypeAttrAt(key, baseCycleAt($from, target));
          // The text of a level without a number was its whole label.
          const fixed = node.attrs.listStyleType === NO_NUMBER || node.attrs.chainTop === NO_NUMBER;
          // Another format for the top of a chain ("1", "1.1") changes that level alone, its
          // number in the labels below too; the format it shows already leaves the chain.
          const top = chainTopPick(node, key, prefix);
          if (top) {
            if (dispatch) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...top, docxLevel: levelTabsOf(node.attrs.docxLevel) });
            return true;
          }
          if (dispatch) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, listStyleType: value, chainTop: null, chainFormat: key !== 'multilevel' && node.attrs.chainFormat ? key : null, numChain: null, docxLevel: levelTabsOf(node.attrs.docxLevel), ...(key === 'multilevel' || fixed || prefix || bareAffixes(node.attrs) ? { numPrefix: prefix, numSuffix: null } : {}) });
            if (key === 'multilevel') {
              node.descendants((child, offset) => {
                if (child.type.name === 'orderedList' && (child.attrs.listStyleType || child.attrs.numPrefix != null || child.attrs.numSuffix != null || child.attrs.numChain || child.attrs.chainFormat || child.attrs.docxLevel)) {
                  tr.setNodeMarkup(tr.mapping.map(pos + 1 + offset), undefined, { ...child.attrs, listStyleType: null, numPrefix: null, numSuffix: null, numChain: null, chainFormat: null, docxLevel: levelTabsOf(child.attrs.docxLevel) });
                }
              });
            }
          }
          return true;
        },
    };
  },

});
