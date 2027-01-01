// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, commands as core, type CommandProps } from '@tiptap/core';
import { NodeSelection, Plugin, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { AddMarkStep, RemoveMarkStep, ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { isUndoRedo } from '../undo';
import { shortcutKeymap } from '../shortcutKeymap';
import { changedRanges } from '../changedRanges';
import { placedFramesEnd } from '../frameOrder';
import { canOpenSection } from '../../utils/sectionOpener';
import { isInTable } from './tableSelection';
import { headerRowAttr, headerRowCount } from '../../utils/headerRows';
import { textAlignAfterSplit } from './formula';
import { boxAfterSplit } from './paragraphBox';
import { blockStyleName, blockStyleOf, breaksBefore } from './paragraphStyle';
import { keepEdgeSpacing } from '../edgeSpacing';
import { RECORDING } from './trackChanges';
import { recordChanges } from '../../storage/trackChanges.svelte';
import { emptyMarkRun, markRunAsBlock, type MarkJson } from '../../utils/markRun';
import { applyMarkChange, emptyMarkOf, setEmptyMark } from '../emptyMark';
import { typingMarks } from '../caretFormat';

const RANGED = [ReplaceStep, ReplaceAroundStep, AddMarkStep, RemoveMarkStep];
const LIST_PARTS = ['bulletList', 'orderedList', 'listItem'];

// The text-flow attrs of a paragraph/heading, null = default: breakBefore 'page', widow
// control, keepNext (a heading has it anyway, so true marks the other blocks and false
// the heading whose file style drops it),
// keepLines, and sectionBreak — which opens a section (storage/headerFooter.ts).
// A table carries the last two as well: a section may open with one.

// The two attrs a table shares with a paragraph, so a section opening with a table is
// one — ODF puts both on its table style, Word ends the section above it either way.
// 'column' (w:br w:type="column", fo:break-before="column") opens the next column of a
// columns section; outside one it opens a page, as in both word processors.
// 'none' says no break over a style's page break before (ODF fo:break-before="auto",
// DOCX w:pageBreakBefore w:val="0"); it renders apart, as pagination reads any
// data-page-break-before as a break.
const breakKind = (v: unknown): 'page' | 'column' | null => (v === 'page' || v === 'column' ? v : null);
const breakBefore = {
  default: null,
  parseHTML: (element: HTMLElement) =>
    breakKind(element.getAttribute('data-page-break-before')) ?? (element.hasAttribute('data-no-page-break') ? 'none' : null),
  renderHTML: (attributes: Record<string, unknown>) => {
    const kind = breakKind(attributes.breakBefore);
    return kind ? { 'data-page-break-before': kind } : attributes.breakBefore === 'none' ? { 'data-no-page-break': '' } : {};
  },
};
const sectionBreak = {
  default: null,
  keepOnSplit: false,
  parseHTML: (element: HTMLElement) =>
    element.getAttribute('data-section-break') === 'true' ? true : null,
  renderHTML: (attributes: Record<string, unknown>) =>
    attributes.sectionBreak === true ? { 'data-section-break': 'true' } : {},
};

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    pageBreak: {
      setPageBreakBefore: () => ReturnType;
      unsetPageBreakBefore: () => ReturnType;
      togglePageBreakBefore: () => ReturnType;
      insertPageBreak: () => ReturnType;
      insertBlankPage: () => ReturnType;
      insertColumnBreak: () => ReturnType;
    };
  }
}

// TipTap checks the split before it deletes the selection, whose delete takes a block the
// selection only enters whole, and the split then lands between blocks. A plain delete
// keeps the selection's start where the split goes.
const BREAKS = 'splitsForBreak';
type SplitProps = Parameters<ReturnType<typeof core.splitBlock>>[0];
// A frame placed from the page stays up when its paragraph is split ahead of it. A break of a
// page or column takes it along, as it does the text.
function passPlacedFrames({ tr, state, dispatch }: SplitProps): void {
  const { selection, storedMarks } = tr;
  if (!dispatch || tr.getMeta(BREAKS) || !(selection instanceof TextSelection) || !selection.empty) return;
  const end = placedFramesEnd(selection.$from);
  if (end <= selection.from) return;
  tr.setSelection(TextSelection.create(tr.doc, end)).setStoredMarks(storedMarks);
  // The command's state takes the new selection over as its tr is read.
  void state.tr;
}

// Enter at a block's end opens the block its style names as the next one (applyNextStyle).
function splitOverSelection(options: Parameters<typeof core.splitBlock>[0], props: SplitProps): boolean {
  const sel = props.tr.selection;
  const block = sel.$from.parent;
  const atEnd = sel.$to.parentOffset === sel.$to.parent.content.size && !(sel instanceof NodeSelection);
  const mark = markSplit(props);
  if (props.dispatch && sel instanceof TextSelection && !sel.empty) {
    props.tr.delete(sel.from, sel.to);
    props.tr.setSelection(TextSelection.near(props.tr.doc.resolve(sel.from)));
  }
  const split = core.splitBlock(options)(props);
  if (split && props.dispatch) textAlignAfterSplit(props.tr, block);
  if (split && atEnd && props.dispatch && props.commands.applyNextStyle) props.commands.applyNextStyle(block);
  if (split && props.dispatch) boxAfterSplit(props.tr, block);
  if (split && props.dispatch) mark?.(atEnd);
  return split;
}

// Enter in a list item carries the paragraph mark as a split block does.
function splitItemCarryingMark(typeOrName: Parameters<typeof core.splitListItem>[0], attrs: Parameters<typeof core.splitListItem>[1], props: SplitProps): boolean {
  passPlacedFrames(props);
  const sel = props.tr.selection;
  const atEnd = sel.$to.parentOffset === sel.$to.parent.content.size && !(sel instanceof NodeSelection);
  const mark = markSplit(props);
  const { $from } = sel, list = $from.depth > 2 ? $from.node(-2) : null, start = list && $from.start(-2);
  const split = core.splitListItem(typeOrName, attrs)(props);
  if (split && props.dispatch) {
    textAlignAfterSplit(props.tr, $from.parent);
    boxAfterSplit(props.tr, $from.parent);
    mark?.(atEnd);
    const now = list && props.tr.doc.resolve(start!).parent;
    if (now?.type === list?.type && now?.childCount === list!.childCount + 1 && !recordChanges()) keepEdgeSpacing(props.tr, list!.children, start!, now!.childCount);
  }
  return split;
}

// The block below a split ends in the old paragraph mark and keeps it; the one above gets a
// new mark in the block's own font, or the old one's where nothing followed the cut (Word's
// caret format). A block left without text takes its mark as its font attrs, with what was
// set or switched off at the caret; a block opened in a next style of its own starts in that.
function markSplit({ tr, state, editor }: SplitProps): ((atEnd: boolean) => void) | null {
  const { $from, empty } = tr.selection;
  const run = $from.parent.attrs.markRun as MarkJson[] | null;
  const set = empty && $from.parentOffset ? state.storedMarks : null;
  if (!(run || set) || $from.depth < 1) return null;
  const start = tr.steps.length, blockPos = $from.before(), before = typingMarks($from);
  return (atEnd) => {
    const $at = tr.selection.$from;
    if (!$at.parent.isTextblock || $at.depth < 1) return;
    const lowerPos = $at.before(), upperPos = tr.mapping.slice(start).map(blockPos, -1);
    if (upperPos === lowerPos) return;
    const typing = tr.storedMarks;
    const upper = tr.doc.nodeAt(upperPos), lower = $at.parent;
    if (run && upper?.isTextblock && !atEnd) tr.setNodeMarkup(upperPos, undefined, { ...upper.attrs, markRun: null });
    if (upper && !lower.content.size && blockStyleName(upper) !== blockStyleName(lower)) {
      if (lower.attrs.markRun) tr.setNodeMarkup(lowerPos, undefined, { ...lower.attrs, markRun: null });
      return;
    }
    if (run) {
      const own = lower.content.size ? { markRun: run } : { ...markRunAsBlock(run, lower.attrs), markRun: emptyMarkRun(run) };
      tr.setNodeMarkup(lowerPos, undefined, { ...lower.attrs, ...own });
    }
    // An empty block's caret takes its mark anyway (emptyMarkTransaction).
    if (lower.content.size) { if (typing) tr.setStoredMarks(typing); return; }
    if (!set) return;
    const kept = set.filter((m) => editor.extensionManager.splittableMarks.includes(m.type.name));
    setEmptyMark(tr, lowerPos, applyMarkChange(emptyMarkOf(tr.doc.nodeAt(lowerPos)!), before, kept));
  };
}

export const carriesBreak = (node: PMNode | null | undefined): boolean =>
  !!node && (!!breakKind(node.attrs.breakBefore) || node.attrs.sectionBreak === true);

// Hands the break before the block following the one at `pos` to that one, put in ahead of it
// (a caption above a table, an index at a chapter's start): it opens the page or section now.
export function takeBreak(tr: Transaction, pos: number): void {
  const node = tr.doc.nodeAt(pos);
  const after = node && pos + node.nodeSize;
  const next = after && tr.doc.nodeAt(after);
  if (!node || !after || !next || !carriesBreak(next) || carriesBreak(node) || !('breakBefore' in node.attrs)) return;
  const { breakBefore, sectionBreak } = next.attrs;
  tr.setNodeMarkup(after, undefined, { ...next.attrs, breakBefore: null, sectionBreak: null })
    .setNodeMarkup(pos, undefined, { ...node.attrs, breakBefore, sectionBreak });
}

const carriers = (doc: PMNode): number => {
  let n = 0;
  doc.descendants((node) => { if (carriesBreak(node)) n++; return !node.isTextblock; });
  return n;
};

// The block or list part at `pos` whose own attributes hold a break there.
function breakHolder(doc: PMNode, pos: number): { node: PMNode; pos: number } | null {
  let node = doc.nodeAt(pos);
  while (node && !carriesBreak(node) && [...LIST_PARTS, 'columns'].includes(node.type.name)) { node = node.firstChild; pos++; }
  return node && 'breakBefore' in node.attrs ? { node, pos } : null;
}

// A break outlasts the block it stands before: what goes in place of an empty one (a table,
// pasted blocks) takes it, as does what follows blocks deleted from their start on. One moved
// elsewhere takes its break along; one refused with its recorded block is gone.
function carryBreaks(trs: readonly Transaction[], state: EditorState): Transaction | null {
  const maps = trs.flatMap((t) => t.mapping.maps);
  const out = state.tr;
  let done = 0;
  for (const tr of trs) {
    const skip = isUndoRedo(tr) || !!tr.getMeta(ySyncPluginKey);
    tr.steps.forEach((step, i) => {
      done++;
      if (skip || !(step instanceof ReplaceStep) || step.slice.openStart || step.to < step.from + 2) return;
      const doc = tr.docs[i], filled = step.slice.size > step.slice.openEnd;
      const held = breakHolder(doc, step.from), old = held?.node;
      if (!held || !old || !carriesBreak(old) || step.to < held.pos + old.nodeSize || step.to - step.from === doc.content.size) return;
      if (filled ? step.to !== step.from + 2 || !old.isTextblock : tr.getMeta(RECORDING) || old.attrs.sectionBreak || carriers(state.doc) >= carriers(doc)) return;
      const next = breakHolder(out.doc, maps.slice(done).reduce((p, m) => m.map(p, -1), step.from));
      // One with a page break of its own still opens the section that began there.
      if (!next || (carriesBreak(next.node) && (!old.attrs.sectionBreak || next.node.attrs.sectionBreak))) return;
      out.setNodeMarkup(next.pos, undefined, { ...next.node.attrs, breakBefore: old.attrs.breakBefore ?? next.node.attrs.breakBefore, sectionBreak: old.attrs.sectionBreak });
    });
  }
  return out.steps.length ? out : null;
}

// Backspace at the start of a block a break stands before, or Delete at the end of the
// block before it, takes the break (a page break, a section break or both) and leaves
// the two blocks apart: the break is what sits between them, so it goes first.
export function removeBreak(state: EditorState, dispatch: ((tr: Transaction) => void) | undefined, forward: boolean): boolean {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock) return false;
  let pos: number, node: PMNode | null;
  if (!forward) {
    if ($from.parentOffset !== 0) return false;
    pos = $from.before();
    node = $from.parent;
    // Joined to an empty block a break stands before, the text takes that block's place
    // after the break, as a word processor joins it into the paragraph holding the break.
    const prev = $from.index(-1) > 0 ? $from.node(-1).child($from.index(-1) - 1) : null;
    if (!carriesBreak(node) && prev?.isTextblock && !prev.content.size && carriesBreak(prev) && node.type === prev.type) {
      const tr = state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, breakBefore: prev.attrs.breakBefore, sectionBreak: prev.attrs.sectionBreak });
      dispatch?.(tr.delete(pos - prev.nodeSize, pos).scrollIntoView());
      return true;
    }
  } else {
    if ($from.parentOffset !== $from.parent.content.size) return false;
    pos = $from.after();
    node = state.doc.resolve(pos).nodeAfter;
    while (!node && LIST_PARTS.includes(state.doc.resolve(pos).parent.type.name)) node = state.doc.resolve(++pos).nodeAfter;
    // The page a break opens in a columns section is a fragment of its own (columnsFlow.ts).
    if (!node && $from.node(-1).type.name === 'columns') node = state.doc.resolve(++pos).nodeAfter;
    while (node && !carriesBreak(node) && [...LIST_PARTS, 'columns'].includes(node.type.name)) { node = node.firstChild; pos++; }
  }
  if (!node || !carriesBreak(node)) return false;
  dispatch?.(state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, breakBefore: null, sectionBreak: null }).scrollIntoView());
  return true;
}

/** The split a zone has of what `PageBreak` does for the body. */
export const ZoneSplit = Extension.create({
  name: 'zoneSplit',
  addCommands() {
    return {
      splitBlock: (options) => (props) => splitOverSelection(options, props),
      splitListItem: (typeOrName, attrs) => (props) => splitItemCarryingMark(typeOrName, attrs, props),
    };
  },
});

// Starts a page or a column at the cursor: splits the block (unless already at its start)
// and marks the following one. Only where a break reaches the file: a body block, or a
// list's, where the break opens the next item as Enter would.
function insertBreak({ state, chain }: CommandProps, kind: 'page' | 'column'): boolean {
  const types = ['paragraph', 'heading'];
  const { $from, empty } = state.selection;
  if ($from.depth < 1 || !types.includes($from.parent.type.name)) return false;
  for (let d = 1; d < $from.depth; d++) if (![...LIST_PARTS, 'columns'].includes($from.node(d).type.name)) return false;
  const inColumns = $from.node(1).type.name === 'columns';
  const atBlockStart = empty && $from.parentOffset === 0;
  // Pressed again where the break already stands, a body block gets an empty page before
  // it, as each Ctrl+Enter in a word processor is a break of its own.
  if (atBlockStart && $from.depth === (inColumns && kind === 'page' ? 2 : 1) && breakKind($from.parent.attrs.breakBefore) === kind) {
    return chain().command(({ tr }) => {
      tr.insert($from.before(), state.schema.nodes.paragraph.create({ breakBefore: kind }));
      return true;
    }).scrollIntoView().run();
  }
  const c = chain().setMeta(BREAKS, true);
  // A later paragraph of an item splits only itself: it carries no label to repeat.
  if (!atBlockStart) {
    if ($from.node(-1).type.name === 'listItem' && $from.index(-1) === 0) c.splitListItem('listItem');
    else c.splitBlock();
  }
  // The caret follows the break onto its new page, once pagination has put it there.
  return c.command(({ commands }) => types.map((type) => commands.updateAttributes(type, { breakBefore: kind })).some((r) => r))
    .scrollIntoView().run();
}

// Three states: null is what the block's style gives (paragraphStyle.ts).
const flowFlag = (name: string, data: string) => ({
  default: null,
  parseHTML: (element: HTMLElement) =>
    ({ true: true, false: false } as Record<string, boolean>)[element.getAttribute(data) ?? ''] ?? null,
  renderHTML: (attributes: Record<string, unknown>) =>
    typeof attributes[name] === 'boolean' ? { [data]: String(attributes[name]) } : {},
});

// Widow control and the keeps, which a note's paragraph carries too.
const keeps = {
  widowControl: flowFlag('widowControl', 'data-widow-control'),
  keepNext: flowFlag('keepNext', 'data-keep-next'),
  keepLines: flowFlag('keepLines', 'data-keep-lines'),
};

const textAttr = (name: string, data: string) => ({
  default: null,
  parseHTML: (element: HTMLElement) => element.getAttribute(data) || null,
  renderHTML: (attributes: Record<string, unknown>) => (attributes[name] ? { [data]: String(attributes[name]) } : {}),
});

// What a paragraph or table says beside its breaks. A header or footer has these too:
// it draws few of them, but editing it must not take them out of the file.
export const BlockProps = Extension.create({
  name: 'blockProps',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          ...keeps,
          // LibreOffice's Text Flow ▸ Hyphenation off for this paragraph, Word's
          // w:suppressAutoHyphens. Only "off" travels: Word cannot turn hyphenation
          // *on* for one paragraph, so the document switch is the only way in.
          noHyphenation: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.getAttribute('data-no-hyphenation') === 'true' ? true : null,
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.noHyphenation === true ? { 'data-no-hyphenation': 'true' } : {},
          },
        },
      },
      { types: ['note'], attributes: keeps },
      {
        types: ['table'],
        attributes: {
          // ODF style:may-break-between-rows="false": no page break falls between two
          // of the table's rows, so one too tall for the space left moves whole. A
          // table taller than a page still breaks — the rule is then unsatisfiable.
          keepRows: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.getAttribute('data-keep-rows') === 'true' ? true : null,
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.keepRows === true ? { 'data-keep-rows': 'true' } : {},
          },
          // ODF fo:keep-with-next on the table; a DOCX table whose every paragraph keeps
          // with the next reads as one (LibreOffice's import). It then moves whole with
          // the block after it, as LibreOffice lays it out (pageBreaks.ts).
          keepNext: {
            default: null,
            parseHTML: (element: HTMLElement) =>
              element.getAttribute('data-keep-next') === 'true' ? true : null,
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.keepNext === true ? { 'data-keep-next': 'true' } : {},
          },
          // The table's alternative text (ODF table:title and table:desc, Word w:tblCaption
          // and w:tblDescription).
          altTitle: textAttr('altTitle', 'data-alt-title'),
          altText: textAttr('altText', 'data-alt-text'),
          // ODF <table:table-header-rows>, Word w:trPr/w:tblHeader: the leading rows
          // repeated at the top of every page the table continues on, `true` for one or
          // a count (utils/headerRows.ts). The structural header, as against the styling
          // one in tableHeaderRow.ts.
          repeatHeader: {
            default: null,
            parseHTML: (element: HTMLElement) => headerRowAttr(headerRowCount(element.getAttribute('data-repeat-header'))),
            renderHTML: (attributes: Record<string, unknown>) => {
              const n = headerRowCount(attributes.repeatHeader);
              return n ? { 'data-repeat-header': n === 1 ? 'true' : String(n) } : {};
            },
          },
        },
      },
    ];
  },
});

export const PageBreak = Extension.create({
  name: 'pageBreak',

  addOptions() {
    return {
      types: ['paragraph', 'heading'] as string[],
    };
  },

  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          breakBefore,
          // First block of a new section (w:sectPr, ODF style:master-page-name): what
          // gives it its own header/footer. Ordinal, so editing can't desync an index.
          sectionBreak,
        },
      },
      {
        // An index is a block atom, so a section can open with one exactly as it can
        // with a table; ODF keeps both on the index's own first body paragraph.
        types: ['tableOfContents'],
        attributes: { breakBefore, sectionBreak },
      },
      {
        types: ['table'],
        attributes: {
          breakBefore,
          sectionBreak,
        },
      },
    ];
  },

  addCommands() {
    return {
      setPageBreakBefore: () => ({ commands }) =>
        this.options.types
          .map((type) => commands.updateAttributes(type, { breakBefore: 'page' }))
          .some((r) => r),
      unsetPageBreakBefore: () => ({ commands }) =>
        this.options.types
          .map((type) => commands.updateAttributes(type, { breakBefore: null }))
          .some((r) => r),
      // Against the break the block shows, its style's included: off over a style that
      // breaks is 'none', on where the style breaks is the style's again.
      togglePageBreakBefore: () => ({ state, commands }) => {
        const block = state.selection.$from.parent;
        const styled = blockStyleOf(block).para.pageBreakBefore === true;
        const next = breaksBefore(block) ? (styled ? 'none' : null) : styled ? null : 'page';
        return this.options.types
          .map((type) => commands.updateAttributes(type, { breakBefore: next }))
          .some((r) => r);
      },
      // Enter hands a block's attributes to the one it opens, and splits the attrs of a
      // block it cuts in two across both halves. A break is the break itself, not
      // formatting a successor inherits, so the block below the cut gives it up again, as it
      // does being the rest of a block a page end cut (joinPrev): the flow joined it back.
      splitBlock: (options) => (props) => {
        passPlacedFrames(props);
        const { $from } = props.tr.selection, start = props.tr.steps.length;
        const carried = !!breakKind($from.parent.attrs?.breakBefore), rest = !!$from.parent.attrs?.joinPrev, atStart = !$from.parentOffset && !!$from.parent.content.size;
        const split = splitOverSelection(options, props);
        if (!(carried || rest) || !split || !props.dispatch) return split;
        // Not by a command: its state still holds the document before the split, which ends
        // ahead of the caret when the last block is empty. At the text's start it keeps the break.
        const at = atStart ? props.tr.mapping.slice(start).map($from.before(), -1) : props.tr.selection.$from.before();
        const block = props.tr.doc.nodeAt(at);
        if (rest) {
          const below = props.tr.selection.$from.before(), opened = props.tr.doc.nodeAt(below);
          if (opened?.attrs.joinPrev) props.tr.setNodeMarkup(below, undefined, { ...opened.attrs, joinPrev: false });
        }
        if (carried && block?.attrs.breakBefore) props.tr.setNodeMarkup(at, undefined, { ...block.attrs, breakBefore: null });
        return split;
      },
      splitListItem: (typeOrName, attrs) => (props) => splitItemCarryingMark(typeOrName, attrs, props),
      // Ctrl+Enter: start a new page at the cursor. Splits the block (unless already at its
      // start) and marks the following block. Only where a break reaches the file: a body
      // block, or a list's, where the break opens the next item as Enter would.
      insertPageBreak: () => (props) => {
        // In a table the break splits it above the row, as Ctrl+Enter does there.
        if (isInTable(props.state)) return !!props.commands.splitTable?.({ pageBreak: true });
        return insertBreak(props, 'page');
      },
      // Word's Insert ▸ Blank Page: a page break, an empty paragraph opening a page of its
      // own and a page break after it; the caret lands on the blank page. Body blocks only.
      insertBlankPage: () => ({ state, chain }) => {
        const { $from } = state.selection;
        if ($from.depth !== 1 || !['paragraph', 'heading'].includes($from.parent.type.name)) return false;
        return chain().insertPageBreak().command(({ tr }) => {
          const at = tr.selection.$from.before(1);
          tr.insert(at, state.schema.nodes.paragraph.create({ breakBefore: 'page' }));
          tr.setSelection(TextSelection.create(tr.doc, at + 1));
          return true;
        }).scrollIntoView().run();
      },
      // Ctrl+Shift+Enter outside a table: the next column starts at the cursor.
      insertColumnBreak: () => (props) => !isInTable(props.state) && insertBreak(props, 'column'),
    };
  },
  addKeyboardShortcuts() {
    return {
      Backspace: () => removeBreak(this.editor.state, this.editor.view.dispatch, false),
      Delete: () => removeBreak(this.editor.state, this.editor.view.dispatch, true),
    };
  },

  addProseMirrorPlugins() {
    // A break only reaches the file from a body block or a list item: inside a table cell,
    // a frame or a note body both formats drop it, so the editor holds none there either.
    const carriers = ['doc', 'columns', 'bulletList', 'orderedList', 'listItem'];
    const keys = shortcutKeymap(this.editor, {
      // Where no break can go (a cell, a frame, a note) the key does nothing, not a line break.
      pageBreak: (e) => e.commands.insertPageBreak() || true,
      // In a table the key stays the table's own (split table).
      splitTable: (e) => !isInTable(e.state) && (e.commands.insertColumnBreak() || true),
    });
    return [keys, new Plugin({
      appendTransaction: (trs, _old, state) => {
        if (!trs.some((t) => t.docChanged)) return null;
        const tr = carryBreaks(trs, state) ?? state.tr;
        // A block gains an ancestor only inside what the edit changed; a step without a
        // range (an attribute set in place) leaves the whole document to look at.
        let from = 0, to = state.doc.content.size;
        if (trs.every((t) => t.steps.every((st) => RANGED.some((type) => st instanceof type)))) {
          let lo = Infinity, hi = -Infinity;
          for (const t of trs) {
            if (lo <= hi) { lo = t.mapping.map(lo, -1); hi = t.mapping.map(hi, 1); }
            for (const r of changedRanges(t)) { lo = Math.min(lo, r.from); hi = Math.max(hi, r.to); }
          }
          if (lo > hi) return null;
          from = Math.max(0, lo - 1); to = Math.min(to, hi + 1);
        }
        tr.doc.nodesBetween(from, to, (node, pos) => {
          if (node.isText) return false; // a text box holds blocks, so only a run is a dead end
          // A section marker stands only where it opens one (utils/sectionOpener.ts), so
          // the cursor's section, the pass and the exports count the same sections.
          const section = node.attrs.sectionBreak === true && !canOpenSection(tr.doc, pos);
          const $pos = node.attrs.breakBefore ? tr.doc.resolve(pos) : null;
          const stray = !!$pos && Array.from({ length: $pos.depth + 1 }, (_, d) => $pos.node(d).type.name).some((name) => !carriers.includes(name));
          if (section || stray) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...(section && { sectionBreak: null }), ...(stray && { breakBefore: null }) });
        });
        return tr.steps.length ? tr : null;
      },
    })];
  },
});
