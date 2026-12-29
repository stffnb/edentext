// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { CommandProps } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Selection, type EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { isInTable, selectedRect } from './tableSelection';
import { pageRoomExtra } from './webColumn';
import { tableGeometry } from './tableDistribute';
import { PICTURE_WRAP_GAP } from './image';
import { PX_PER_CM } from '../../storage/pageMargins';

// Text wrap around a table (Table Properties ▸ Text wrapping). A floating table is a
// borderless, unpadded frame holding nothing but the table — the shape both formats keep
// one in (Word's w:tblpPr, LibreOffice's frame) — anchored at the start of the block after
// it. Wrapping puts the table into such a frame, None takes it back out into the flow.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    tableFloat: {
      setTableWrap: (around: boolean) => ReturnType;
    };
  }
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** The frame holding the selected table and nothing else: the table floats. */
export function floatingFrameOf(state: EditorState): { pos: number; node: PMNode } | null {
  if (!isInTable(state)) return null;
  const $table = state.doc.resolve(selectedRect(state).tableStart - 1);
  const box = $table.parent;
  if (box.type.name !== 'textBox' || box.childCount !== 1 || $table.depth < 1) return null;
  return { pos: $table.before(), node: box };
}

// The selected table may float where it stands in the body's own flow.
function bodyTablePos(state: EditorState): number | null {
  if (!isInTable(state)) return null;
  const pos = selectedRect(state).tableStart - 1;
  return state.doc.resolve(pos).parent.type.name === 'doc' ? pos : null;
}

// The caret or the cells selected go along with the table, moved `by` positions.
function moveSelection(state: EditorState, tr: CommandProps['tr'], by: number): void {
  const json = state.selection.toJSON() as { anchor: number; head?: number };
  tr.setSelection(Selection.fromJSON(tr.doc, { ...json, anchor: json.anchor + by, ...(json.head == null ? {} : { head: json.head + by }) }));
}

function wrapAround(state: EditorState, tr: CommandProps['tr'], view: EditorView | undefined, pos: number): void {
  const table = state.doc.nodeAt(pos)!;
  const { schema } = state;
  const g = tableGeometry(state, view);
  const ml = Number(table.attrs.marginLeft) || 0, mr = Number(table.attrs.marginRight) || 0;
  const widthCm = g?.width || 16 - ml - mr;
  const column = g?.column || widthCm + ml + mr;
  const align = table.attrs.align;
  // Where it stood: against the side it was aligned to, or at its indent from the left.
  const x = align === 'right' ? null : align === 'center' ? (column - widthCm) / 2 : ml;
  const box = schema.nodes.textBox.create({
    width: Math.round(widthCm * PX_PER_CM * 100) / 100,
    wrap: align === 'right' ? 'right' : 'left',
    wrapOffset: x != null && Math.abs(x) > 0.01 ? round2(x) : null,
    wrapDist: PICTURE_WRAP_GAP,
    paddingCm: 0,
    strokeColor: null,
    fillColor: null,
  }, table.type.create({ ...table.attrs, marginLeft: 0, marginRight: 0, align: null, autofit: table.attrs.autofit === 'window' ? null : table.attrs.autofit }, table.content, table.marks));
  const after = pos + table.nodeSize;
  const next = state.doc.nodeAt(after);
  // The block after the table anchors it, as Word anchors one; at the end a fresh paragraph.
  if (next && (next.type.name === 'paragraph' || next.type.name === 'heading')) tr.insert(after + 1, box);
  else tr.insert(after, schema.nodes.paragraph.create(null, box));
  tr.delete(pos, after);
  // The anchor now starts where the table did, the frame first in it.
  moveSelection(state, tr, 2);
}

function unwrap(state: EditorState, tr: CommandProps['tr'], view: EditorView | undefined, frame: { pos: number; node: PMNode }): void {
  const $box = state.doc.resolve(frame.pos);
  const para = $box.parent, paraPos = $box.before();
  const table = frame.node.firstChild!;
  const el = view?.nodeDOM(paraPos);
  const column = el instanceof HTMLElement ? ((parseFloat(getComputedStyle(el).width) || 0) + pageRoomExtra(el)) / PX_PER_CM : 0;
  const width = (Number(frame.node.attrs.width) || 0) / PX_PER_CM;
  const offset = typeof frame.node.attrs.wrapOffset === 'number' ? frame.node.attrs.wrapOffset : null;
  const right = frame.node.attrs.wrap === 'right' && offset == null;
  const attrs: Record<string, unknown> = { ...table.attrs, marginLeft: null, marginRight: null, align: null };
  if (column > 0 && width > 0 && column - width > 0.05) {
    const ml = right ? column - width : Math.max(0, Math.min(column - width, offset ?? 0));
    if (ml > 0.005) attrs.marginLeft = round2(ml);
    if (column - width - ml > 0.005) attrs.marginRight = round2(column - width - ml);
    if (right) attrs.align = 'right';
  }
  const out = table.type.create(attrs, table.content, table.marks);
  if (para.childCount === 1 && para.type.name === 'paragraph') {
    tr.replaceWith(paraPos, paraPos + para.nodeSize, out);
  } else {
    tr.delete(frame.pos, frame.pos + frame.node.nodeSize);
    tr.insert(paraPos, out);
  }
  moveSelection(state, tr, paraPos - frame.pos - 1);
}

export const TableFloat = Extension.create({
  name: 'tableFloat',

  addCommands() {
    return {
      setTableWrap:
        (around: boolean) =>
        ({ state, tr, dispatch, view }: CommandProps) => {
          const frame = floatingFrameOf(state);
          if (around) {
            const pos = frame ? null : bodyTablePos(state);
            if (pos == null) return false;
            if (dispatch) wrapAround(state, tr, view, pos);
            return true;
          }
          if (!frame) return false;
          if (dispatch) unwrap(state, tr, view, frame);
          return true;
        },
    };
  },
});
