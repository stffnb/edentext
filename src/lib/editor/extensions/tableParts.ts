// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { CommandManager, Extension, commands as core, type AnyExtension, type CommandProps, type RawCommands } from '@tiptap/core';
import { Fragment, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model';
import { EditorState, NodeSelection, Plugin, PluginKey, TextSelection, type Selection, type Transaction } from '@tiptap/pm/state';
import { CellSelection, TableMap, tableNodeTypes } from '@tiptap/pm/tables';
import { AttrStep, ReplaceAroundStep, StepMap, Transform, type Step } from '@tiptap/pm/transform';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { sameColumns } from '../../utils/columnWidths';

// A table columnsFlow cut at a page is several tables, each in its own columns section and
// all but the first marked joinPrev. One table to the reader, and to every table command.

export type TablePart = { pos: number; node: PMNode };

/** The tables of the body cut in parts, each with its parts in document order. */
export function cutTables(doc: PMNode): TablePart[][] {
  const out: TablePart[][] = [];
  let section: PMNode | null = null;
  doc.forEach((node, offset) => {
    if (node.type.name !== 'columns') { section = null; return; }
    const first = node.firstChild, last = section?.lastChild;
    if (first?.type.name === 'table' && first.attrs.joinPrev && last?.type === first.type && sameColumns(section!.attrs, node.attrs)) {
      const open = out[out.length - 1];
      const before = offset - 1 - last.nodeSize;
      if (open?.[open.length - 1].pos === before) open.push({ pos: offset + 1, node: first });
      else out.push([{ pos: before, node: last }, { pos: offset + 1, node: first }]);
    }
    section = node;
  });
  return out;
}

const width = (table: PMNode) => TableMap.get(table).width;

/** The parts of the cut table that has one at `pos`; undefined for a table in one piece. */
export const partsAt = (doc: PMNode, pos: number) => cutTables(doc).find((t) => t.some((p) => p.pos === pos));

// The parts of a table in a columns section, where it may be cut before an edit is undone.
function cuttable(doc: PMNode, pos: number): TablePart[] | undefined {
  const node = doc.nodeAt(pos);
  return partsAt(doc, pos) ?? (node?.type.name === 'table' && doc.resolve(pos).parent.type.name === 'columns' ? [{ pos, node }] : undefined);
}

/** The cut table as the one table it is to the reader. */
export function wholeTable(parts: TablePart[]): PMNode {
  return parts[0].node.copy(parts.reduce((rows, p) => rows.append(p.node.content), Fragment.empty));
}

// Whether the columns selected are so from the table's top to its end. A cell selection stays
// within one part, so it stands for the cells of the others too.
const wholeColumnsKey = new PluginKey<boolean>('wholeColumns');

/** Selects the columns from `$anchor`'s cell to `$head`'s, in every part of a cut table. */
export const selectColumns = (tr: Transaction, $anchor: ResolvedPos, $head = $anchor) =>
  tr.setSelection(CellSelection.colSelection($anchor, $head)).setMeta(wholeColumnsKey, true);

/** Selects the cells from `$anchor`'s to `$head`'s, `whole` as columns in every part. */
export const selectCells = (tr: Transaction, $anchor: ResolvedPos, $head: ResolvedPos, whole: boolean) =>
  (whole ? selectColumns(tr, $anchor, $head) : tr.setSelection(new CellSelection($anchor, $head)));

export const wholeColumns = (state: EditorState) => state.selection instanceof CellSelection && !!wholeColumnsKey.getState(state);

// The same in a command, `state` the one its transaction began with.
function wholeColumnsIn(tr: Transaction, state: EditorState): boolean {
  const own = tr.getMeta(wholeColumnsKey) as boolean | undefined;
  return tr.selection instanceof CellSelection && (own ?? (!!wholeColumnsKey.getState(state) && (!tr.selectionSet || tr.selection.eq(state.selection))));
}

// Cells selected across the row a table is cut at stay selected in the anchor's part; their
// selection would map to a text range over every column.
function keepCells(trs: readonly Transaction[], old: EditorState, state: EditorState): Transaction | null {
  const was = old.selection;
  if (!(was instanceof CellSelection) || !(state.selection instanceof TextSelection)) return null;
  const at = trs.reduce((pos, tr) => tr.mapping.map(pos), was.$anchorCell.pos), $anchor = state.doc.resolve(at);
  if ($anchor.nodeAfter?.type !== was.$anchorCell.nodeAfter?.type || $anchor.parent.type.spec.tableRole !== 'row') return null;
  return selectCells(state.tr, $anchor, cellBeside($anchor, was), wholeColumns(old));
}
// The cell of the anchor's table at the head's end and in its column.
function cellBeside($anchor: ResolvedPos, was: CellSelection): ResolvedPos {
  const head = TableMap.get(was.$headCell.node(-1)).findCell(was.$headCell.pos - was.$headCell.start(-1));
  const map = TableMap.get($anchor.node(-1)), row = was.$headCell.pos < was.$anchorCell.pos ? 0 : map.height - 1;
  return $anchor.doc.resolve($anchor.start(-1) + map.map[row * map.width + Math.min(head.left, map.width - 1)]);
}

export const wholeColumnsPlugin = () => new Plugin<boolean>({
  key: wholeColumnsKey,
  state: {
    init: () => false,
    apply(tr, was, old, state) {
      if (!(state.selection instanceof CellSelection)) return false;
      return (tr.getMeta(wholeColumnsKey) as boolean | undefined) ?? (was && (!tr.selectionSet || state.selection.eq(old.selection.map(tr.doc, tr.mapping))));
    },
  },
  appendTransaction: (trs, old, state) => (trs.some((tr) => tr.docChanged) && !trs.some((tr) => tr.selectionSet) ? keepCells(trs, old, state) : null),
  props: {
    decorations(state) {
      const parts = wholeColumns(state) && partsAt(state.doc, tablePosOf(state.selection)!);
      if (!parts) return null;
      const real = realPos(parts), cells: Decoration[] = [];
      (wholeState(state).selection as CellSelection).forEachCell((cell, pos) => {
        cells.push(Decoration.node(real(pos), real(pos) + cell.nodeSize, { class: 'selectedCell' }));
      });
      return DecorationSet.create(state.doc, cells);
    },
  },
});

const joinedStates = new WeakMap<EditorState, EditorState>();

/** The state to read the selection's table from: a cut one joined to the table it is. Its
 *  positions are the joined document's. */
export function wholeState(state: EditorState): EditorState {
  const pos = tablePosOf(state.selection);
  if (pos == null || !partsAt(state.doc, pos)) return state;
  let whole = joinedStates.get(state);
  if (!whole) joinedStates.set(state, whole = onWholeTable(state.tr, pos, (table) => table.state, false, wholeColumns(state)));
  return whole;
}

// What lies between two parts: </table></columns><columns><table>.
const SEAM = 4;
const seamMap = (seams: number[]) => new StepMap(seams.flatMap((at) => [at, 0, SEAM]));

// A new markup of the table node itself, which each part takes on its own.
const marksTable = (step: Step, pos: number) => (step instanceof AttrStep ? step.pos === pos
  : step instanceof ReplaceAroundStep && step.from === pos && step.gapFrom === pos + 1 && step.slice.size === 2);

// Where the seams lie in the document with the parts joined.
const seamsOf = (parts: TablePart[]) => parts.slice(1).map((p, i) => p.pos - 3 - i * SEAM);

/** From a position in the whole table to the document's, by its parts. */
export function realPos(parts: TablePart[]): (pos: number) => number {
  const map = seamMap(seamsOf(parts));
  return (pos) => map.map(pos);
}

export type JoinedTable = {
  /** A transaction on the document with the parts as one table. */
  tr: Transaction;
  state: EditorState;
  /** The position of that table. */
  pos: number;
  /** The view for a measurement: positions of the joined document give the parts' elements. */
  on: (view: EditorView) => EditorView;
};

/** Runs `edit` on the table at `pos` as one table, however many parts it is in, and takes
 *  its steps over into `tr`; the parts stay cut where they are. */
export function onWholeTable<T>(tr: Transaction, pos: number, edit: (table: JoinedTable) => T, apply = true, columns = false): T {
  const parts = cuttable(tr.doc, pos);
  if (!parts) return edit({ tr, state: EditorState.create({ doc: tr.doc, selection: tr.selection }), pos, on: (view) => view });
  const at = parts[0].pos;
  const join = EditorState.create({ doc: tr.doc, selection: tr.selection }).tr;
  for (const p of parts.slice(1).reverse()) join.join(p.pos - 1, 2);
  let seams = seamsOf(parts);
  const node = tr.selection instanceof NodeSelection && parts.some((p) => p.pos === tr.selection.from) ? tr.selection.from : null;
  const cells = columns && join.selection instanceof CellSelection ? CellSelection.colSelection(join.selection.$anchorCell, join.selection.$headCell) : null;
  const state = EditorState.create({ doc: join.doc, selection: node == null ? cells ?? join.selection : NodeSelection.create(join.doc, at) });
  const joined = state.tr;
  for (const [key, value] of metas(tr)) joined.setMeta(key, value);
  const real = realPos(parts);
  const result = edit({ tr: joined, state, pos: at, on: (view) => Object.create(view, {
    state: { value: state },
    nodeDOM: { value: (p: number) => view.nodeDOM(real(p)) },
    domAtPos: { value: (p: number, side?: number) => view.domAtPos(real(p), side) },
  }) as EditorView });
  if (!apply || result === false) return result;

  const first = tr.mapping.maps.length;
  const moved = new Transform(tr.doc);
  const fits = joined.steps.every((step) => {
    if (marksTable(step, at)) return true;
    const own = step.map(seamMap(seams));
    try { if (!own || moved.maybeStep(own).failed) return false; } catch { return false; }
    seams = seams.map((s) => step.getMap().mapResult(s, -1)).filter((s) => !s.deletedAcross).map((s) => s.pos);
    return true;
  });
  if (fits) {
    for (const step of moved.steps) tr.step(step);
    const now = joined.doc.nodeAt(at), was = parts[0].node;
    const changed = now?.type === was.type ? Object.entries(now.attrs).filter(([key, value]) => was.attrs[key] !== value) : [];
    if (changed.length) for (const p of [at, ...seams.map((s, i) => s + i * SEAM + 3)]) {
      // By attribute: a step around the whole part is lost to undo once the flow moves its end.
      for (const [key, value] of changed) if (p === at || !FIRST_PART_ONLY.has(key)) tr.setNodeAttribute(p, key, value);
    }
  } else {
    // An edit that leaves a part without a row makes one table of them; the flow cuts it again.
    for (const step of [...join.steps, ...joined.steps]) tr.step(step);
    seams = [];
  }
  for (const [key, value] of metas(joined)) tr.setMeta(key, value);
  if (joined.scrolledIntoView) tr.scrollIntoView();
  if (joined.storedMarksSet) tr.setStoredMarks(joined.storedMarks);
  const { selection } = joined;
  if (selection instanceof NodeSelection && selection.from === at && node != null) {
    const kept = fits ? tr.mapping.slice(first).map(node, -1) : at;
    tr.setSelection(NodeSelection.create(tr.doc, tr.doc.nodeAt(kept)?.type.name === 'table' ? kept : at));
  } else if (cells && selection instanceof CellSelection) {
    // The columns stay selected from the part they were.
    if (!fits) tr.setSelection(selection);
    tr.setMeta(wholeColumnsKey, true);
  } else if (joined.selectionSet || !fits) tr.setSelection(selection.map(tr.doc, seamMap(seams)));
  return result;
}

const FIRST_PART_ONLY = new Set(['joinPrev', 'sectionBreak', 'breakBefore']);
const metas = (tr: Transaction) => Object.entries((tr as unknown as { meta: Record<string, unknown> }).meta);

/** The table elements the rows of the table at `pos` are drawn in: one for each part. */
export function tableElements(view: EditorView, table: PMNode, pos: number): HTMLElement[] {
  const out = new Set<HTMLElement>();
  table.forEach((_row, offset) => {
    const row = view.nodeDOM(pos + 1 + offset);
    const el = row instanceof HTMLElement ? row.closest('table') : null;
    if (el?.parentElement) out.add(el);
  });
  return [...out];
}

type Run = (props: CommandProps) => boolean;

/** A table command run on the whole table the selection is in, not on one part of it. */
export const onTableParts = (run: Run): Run => (props) => {
  const { tr, editor, dispatch } = props;
  const pos = tablePosOf(tr.selection);
  if (pos == null || !cuttable(tr.doc, pos)) return run(props);
  const done = onWholeTable(tr, pos, ({ tr: joined, state, on }) => {
    const own = new CommandManager({ editor, state }).buildProps(joined, !!dispatch);
    own.view = on(props.view);
    return run(own);
  }, !!dispatch, wholeColumnsIn(tr, editor.state));
  void props.state.tr; // a chained state reads its selection and document afresh here
  return done;
};

// The commands that format what is selected, for a cut table or columns of it selected whole in every part.
const FORMATS = new Set(`setMark unsetMark toggleMark unsetAllMarks setNode toggleNode clearNodes updateAttributes resetAttributes
  setParagraph setHeading toggleHeading setParagraphStyle setCharacterStyle unsetCharacterStyle setLineHeight unsetLineHeight
  setSpaceBefore setSpaceAfter setIndent unsetIndent setIndentChars setIndentFirst setIndentFirstChars setIndentRight setIndentRightChars
  indentMore indentLess setTabStops setParagraphBackground setParagraphBorders setLinesBetween setPageBreakBefore unsetPageBreakBefore togglePageBreakBefore
  toggleBulletList toggleOrderedList setBulletChar setBulletImage setOrderedListType setListStyle toggleChecklist indentListForward indentListBackward
  setOutlineLevel shiftOutlineLevel setTextDirection unsetTextDirection setDropCap setHiddenParagraph setHiddenText toggleHiddenText
  setBold toggleBold unsetBold setItalic toggleItalic unsetItalic setUnderline toggleUnderline unsetUnderline setStrike toggleStrike unsetStrike
  setSubscript toggleSubscript unsetSubscript setSuperscript toggleSuperscript unsetSuperscript setHighlight toggleHighlight unsetHighlight
  setColor unsetColor setFontFamily unsetFontFamily setFontFamilyAsian unsetFontFamilyAsian setFontSize unsetFontSize setBlockFontSize
  setFontWeight unsetFontWeight setLink toggleLink unsetLink setRunLanguage setBlockLanguage toggleTextStyle removeEmptyTextStyle
  setTextEffect setTextOutline setTextShadow setTextGlow applyTextEffectPreset unsetTextEffects
  clearCharacterFormatting clearParagraphFormatting clearDirectFormatting`.split(/\s+/));

type Makers = Record<string, (...args: never[]) => Run>;
const overParts = (commands: Makers): Makers => Object.fromEntries(Object.entries(commands).filter(([name]) => FORMATS.has(name)).map(([name, make]) => [name,
  (...args: never[]) => {
    const run = make(...args), whole = onTableParts(run);
    return (props: CommandProps) => {
      const { tr } = props, { selection } = tr;
      const all = selection instanceof NodeSelection || wholeColumnsIn(tr, props.editor.state) ? tablePosOf(selection) : null;
      return (all != null && partsAt(tr.doc, all) ? whole : run)(props);
    };
  }]));

/** TipTap's own formatting commands over every part of a selected table. First in the list,
 *  so that an extension replacing one of them still does. */
export const CoreFormats = Extension.create({
  name: 'coreFormats',
  addCommands: () => overParts(core as unknown as Makers) as Partial<RawCommands>,
});

/** Has an extension's formatting commands reach every part of a selected table. In place:
 *  an `extend` would call what the extension adds through its parent a second time. */
export function withFormatsOverParts<T extends AnyExtension>(extension: T): T {
  const config = extension.config as { addCommands?: (this: unknown) => Makers };
  const make = config.addCommands;
  if (make) config.addCommands = function () {
    const own = make.call(this);
    return { ...own, ...overParts(own) };
  };
  return extension;
}

// The innermost table around the selection, or the one it holds as a node.
function tablePosOf(sel: Selection): number | null {
  if (sel instanceof NodeSelection && sel.node.type.name === 'table') return sel.from;
  const $pos = sel instanceof CellSelection ? sel.$anchorCell : sel.$head;
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === 'table') return $pos.before(d);
  return null;
}

/** What an edit or its undo left uneven between the parts: the table's own attributes are
 *  the first part's, and rows beside pasted wider ones get empty cells at their end. */
export function levelTableParts(state: EditorState): Transaction | null {
  const adds: [number, number][] = [], tr = state.tr;
  for (const parts of cutTables(state.doc)) {
    for (const { pos, node } of parts.slice(1)) for (const [key, value] of Object.entries(parts[0].node.attrs)) {
      if (!FIRST_PART_ONLY.has(key) && JSON.stringify(value) !== JSON.stringify(node.attrs[key])) tr.setNodeAttribute(pos, key, value);
    }
    const most = Math.max(...parts.map((p) => width(p.node)));
    for (const { pos, node } of parts) {
      const map = TableMap.get(node), short = most - map.width;
      if (!short || map.problems) continue;
      node.forEach((row, off) => adds.push([pos + 1 + off + row.nodeSize - 1, short]));
    }
  }
  if (!adds.length) return tr.docChanged ? tr : null;
  const cell = tableNodeTypes(state.schema).cell;
  for (const [at, n] of adds.reverse()) tr.insert(at, Array.from({ length: n }, () => cell.createAndFill()!));
  return tr;
}
