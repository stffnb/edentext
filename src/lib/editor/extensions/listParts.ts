// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { CommandManager, Extension, type AnyExtension, type CommandProps } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { EditorState, Plugin, PluginKey, Selection, type Transaction } from '@tiptap/pm/state';
import { ReplaceAroundStep, ReplaceStep, type Step } from '@tiptap/pm/transform';
import { sameColumns } from '../../utils/columnWidths';
import { opensSection } from '../../utils/sectionOpener';
import { seamDepth } from '../joinParts';
import { FLOW_TX } from './columnsFlow';
import { inSession } from '../layoutWriter';

// A list columnsFlow cut at a page end is one list to the reader. An edit of its items first
// joins the parts it reaches, and the flow cuts the list again where the page ends then.

/** `all` parts of the lists the selection is in, or those it meets the cut of (`near`). */
type Reach = 'all' | 'near';

type Seam = { pos: number; depth: number; prev: PMNode; next: PMNode; nextPos: number };

// The cuts through lists, in document order: where two parts' sections meet.
function listSeams(doc: PMNode): Seam[] {
  const out: Seam[] = [];
  let section: PMNode | null = null;
  doc.forEach((node, offset) => {
    if (node.type.name !== 'columns') { section = null; return; }
    const prev = section?.lastChild, next = node.firstChild;
    if (prev && next && /List$/.test(next.type.name) && sameColumns(section!.attrs, node.attrs)) {
      const depth = seamDepth(prev, next);
      if (depth) out.push({ pos: offset, depth: depth + 1, prev, next, nextPos: offset + 1 });
    }
    section = node;
  });
  return out;
}

function reached(doc: PMNode, from: number, to: number, reach: Reach): Seam[] {
  const seams = listSeams(doc);
  const startOf = (s: Seam) => s.pos - 1 - s.prev.nodeSize;
  if (reach === 'near') {
    return seams.filter((s) => to >= s.pos - 2 - s.prev.lastChild!.nodeSize && from <= s.nextPos + 1 + s.next.firstChild!.nodeSize);
  }
  const hit = seams.map((s) => to >= startOf(s) && from <= s.nextPos + s.next.nodeSize);
  // A part between two cuts carries on to the cuts beyond it.
  const linked = (i: number) => i > 0 && startOf(seams[i]) === seams[i - 1].nextPos;
  for (let i = 1; i < seams.length; i++) hit[i] ||= hit[i - 1] && linked(i);
  for (let i = seams.length - 1; i > 0; i--) hit[i - 1] ||= hit[i] && linked(i);
  return seams.filter((_, i) => hit[i]);
}

/** Joins the parts of the cut lists the selection reaches. False: none is cut there. */
export function joinListParts(tr: Transaction, reach: Reach = 'all'): boolean {
  const seams = reached(tr.doc, tr.selection.from, tr.selection.to, reach);
  for (const { pos, depth } of seams.reverse()) tr.join(pos, depth);
  return seams.length > 0;
}

/** The transaction that joins them as the flow does: no undo step and no recorded change. */
export function listPartsJoined(state: EditorState, reach: Reach = 'all'): Transaction | null {
  const tr = state.tr;
  return joinListParts(tr, reach) ? tr.setMeta('addToHistory', false).setMeta(FLOW_TX, true) : null;
}

// Whether the caret is the first position of its columns section, or the last.
function atPageEnd({ selection: { empty, $from } }: EditorState, dir: -1 | 1): boolean {
  if (!empty || $from.depth < 2 || $from.node(1).type.name !== 'columns') return false;
  if ($from.parentOffset !== (dir < 0 ? 0 : $from.parent.content.size)) return false;
  for (let d = 1; d < $from.depth; d++) if ($from.index(d) !== (dir < 0 ? 0 : $from.node(d).childCount - 1)) return false;
  return true;
}

/** The same for the page end the caret stands at in a columns section, before (`dir` 1) or after
 *  it (-1): Backspace and Delete would join only its halves, which the flow cuts again. */
function sectionsJoined(state: EditorState, dir: -1 | 1): Transaction | null {
  if (!atPageEnd(state, dir)) return null;
  const { $from } = state.selection;
  const pos = dir < 0 ? $from.before(1) : $from.after(1);
  const { nodeBefore: prev, nodeAfter: next } = state.doc.resolve(pos);
  if (prev?.type.name !== 'columns' || next?.type !== prev.type || !sameColumns(prev.attrs, next.attrs) || opensSection(next)) return null;
  return state.tr.join(pos, 1 + seamDepth(prev.lastChild, next.firstChild)).setMeta('addToHistory', false).setMeta(FLOW_TX, true);
}

/** The state with the selection's list whole, to read what a command would find. */
export function wholeListState(state: EditorState): EditorState {
  const tr = listPartsJoined(state);
  return tr ? EditorState.create({ doc: tr.doc, selection: tr.selection }) : state;
}

// The commands that move, split or format items, by how much of the list they take.
const REACH: Record<string, Reach> = {
  ...Object.fromEntries('splitListItem sinkListItem liftListItem indentListForward indentListBackward moveBlock'.split(' ').map((c) => [c, 'near' as const])),
  ...Object.fromEntries(`toggleList toggleBulletList toggleOrderedList toggleChecklist wrapInList setBulletChar setBulletImage setOrderedListType
    setListStyle indentMore indentLess indentListMore indentListLess sortParagraphs clearNodes`.split(/\s+/).map((c) => [c, 'all' as const])),
};

type Run = (props: CommandProps) => boolean;
type Makers = Record<string, (...args: never[]) => Run>;

// A step around content as one replacing it: undo loses the first once the flow cuts at its edge.
function movable(step: Step, doc: PMNode): Step {
  const after = step instanceof ReplaceAroundStep ? step.apply(doc).doc : null;
  if (!after) return step;
  const { from, to } = step as ReplaceAroundStep, map = step.getMap();
  const plain = new ReplaceStep(from, to, after.slice(map.map(from, -1), map.map(to, 1)));
  return plain.apply(doc).doc?.eq(after) ? plain : step;
}

// On a transaction of its own: a lift reads the step maps before its own as its own.
const onWholeList = (run: Run, reach: Reach): Run => (props) => {
  const { tr, dispatch, editor } = props;
  if (!dispatch || !reached(tr.doc, tr.selection.from, tr.selection.to, reach).length) return run(props);
  const state = EditorState.create({ doc: tr.doc, selection: tr.selection, storedMarks: tr.storedMarks });
  const join = state.tr;
  joinListParts(join, reach);
  const whole = EditorState.create({ doc: join.doc, selection: join.selection, storedMarks: tr.storedMarks });
  const edit = whole.tr;
  const own = new CommandManager({ editor, state: whole }).buildProps(edit, true);
  own.view = props.view;
  if (!run(own)) return false;
  for (const step of join.steps) tr.step(step);
  for (const step of edit.steps) tr.step(movable(step, tr.doc));
  tr.setSelection(Selection.fromJSON(tr.doc, edit.selection.toJSON()));
  if (edit.storedMarksSet) tr.setStoredMarks(edit.storedMarks);
  for (const [key, value] of Object.entries((edit as unknown as { meta: Record<string, unknown> }).meta)) tr.setMeta(key, value);
  if (edit.scrolledIntoView) tr.scrollIntoView();
  void props.state.tr; // a chained state reads its selection and document afresh here
  return true;
};

/** Has an extension's list commands act on a cut list as on one list (in place, as
 *  `withFormatsOverParts`). */
export function withListParts<T extends AnyExtension>(extension: T): T {
  const config = extension.config as { addCommands?: (this: unknown) => Makers };
  const make = config.addCommands;
  if (make) config.addCommands = function () {
    return Object.fromEntries(Object.entries(make.call(this)).map(([name, of]) => [name,
      REACH[name] ? (...args: never[]) => {
        const run = of(...args), whole = onWholeList(run, REACH[name]);
        return (props: CommandProps) => (name === 'splitListItem' && inSession(props.view) ? run : whole)(props);
      } : of]));
  };
  return extension;
}

/** The keys that join, split or remove items or paragraphs at a cut meet the uncut text. */
export const ListParts = Extension.create({
  name: 'listParts',
  // Ahead of every key that reads the list or paragraph at the caret (checklist.ts).
  priority: 1110,
  addProseMirrorPlugins() {
    const { editor } = this;
    return [new Plugin({
      key: new PluginKey('listParts'),
      props: {
        handleKeyDown(view, event) {
          if (!view.editable || event.isComposing) return false;
          const { empty, $from } = view.state.selection;
          const { parentOffset, parent } = $from;
          const edits = event.key === 'Enter'
            || (event.key === 'Backspace' && (!empty || parentOffset === 0))
            || (event.key === 'Delete' && (!empty || parentOffset === parent.content.size));
          // An empty item ends the list at itself.
          if (event.key === 'Enter' && empty && $from.depth === 4 && !parent.content.size && $from.node(3).childCount === 1
            && reached(view.state.doc, $from.pos, $from.pos, 'near').length) return editor.commands.liftListItem('listItem');
          // In a session the join would write every item past the cut anew, twice where another
          // edits there. A key at the start of a rest acts at the end of the part before instead.
          if (inSession(view) && empty && edits) {
            const dir = event.key === 'Delete' ? 1 : -1;
            const over = atPageEnd(view.state, dir) ? Selection.near(view.state.doc.resolve(dir < 0 ? $from.before(1) : $from.after(1)), dir) : null;
            if (over && (dir < 0 ? parent : over.$from.parent).attrs.joinPrev) {
              view.dispatch(view.state.tr.setSelection(over));
              return false;
            }
            if (event.key === 'Enter') return false;
          }
          const tr = (edits ? listPartsJoined(view.state, 'near') : null)
            ?? (event.key === 'Backspace' || event.key === 'Delete' ? sectionsJoined(view.state, event.key === 'Delete' ? 1 : -1) : null);
          if (tr) view.dispatch(tr);
          return false;
        },
      },
    })];
  },
});
