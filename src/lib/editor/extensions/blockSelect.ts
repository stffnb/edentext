import { Extension } from '@tiptap/core';
import { Plugin, TextSelection, type EditorState, type Selection, type Transaction } from '@tiptap/pm/state';
import type { Node as PmNode } from '@tiptap/pm/model';
import type { Mappable } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';
import { MultiRangeSelection } from '../multiSelection';
import { featureOn } from '../../features';

// Block (column) selection, Alt+drag (Option+drag on a Mac) as in both word processors: the
// rectangle dragged takes, on every rendered line it crosses, the text between its two
// edges. It is a multi-range selection, so formatting acts on each slice; copy gives the
// slices line by line, Delete removes them and typing replaces each with the text typed.
export class BlockSelection extends MultiRangeSelection {
  map(doc: PmNode, mapping: Mappable): Selection {
    const s = super.map(doc, mapping);
    return s instanceof MultiRangeSelection ? new BlockSelection([...s.ranges]) : s;
  }

  eq(other: Selection): boolean {
    return other instanceof BlockSelection && super.eq(other);
  }

  static from(doc: PmNode, spans: readonly (readonly [number, number])[]): Selection | null {
    const s = MultiRangeSelection.of(doc, spans);
    return s instanceof MultiRangeSelection ? new BlockSelection([...s.ranges]) : s;
  }
}

/** The slices' text, one line each, as a column copy gives it. */
export function blockText(state: EditorState): string | null {
  const sel = state.selection;
  if (!(sel instanceof BlockSelection)) return null;
  return sel.ranges.map((r) => state.doc.textBetween(r.$from.pos, r.$to.pos, ' ', ' ')).join('\n');
}

/** Every slice replaced by `text` (Delete: by nothing), the caret after the last one. */
export function replaceBlock(state: EditorState, text: string): Transaction | null {
  const sel = state.selection;
  if (!(sel instanceof BlockSelection)) return null;
  const tr = state.tr;
  const ranges = [...sel.ranges].sort((a, b) => b.$from.pos - a.$from.pos);
  for (const r of ranges) {
    if (text) tr.insertText(text, r.$from.pos, r.$to.pos);
    else tr.delete(r.$from.pos, r.$to.pos);
  }
  const last = ranges[0];
  tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(last.$to.pos)));
  return tr.scrollIntoView();
}

type Line = { top: number; bottom: number; left: number; right: number };

// The rendered lines of one textblock's DOM, from its text's client rects.
function linesOf(dom: Node): Line[] {
  const range = document.createRange();
  range.selectNodeContents(dom);
  const lines: Line[] = [];
  for (const r of Array.from(range.getClientRects())) {
    if (!r.width && !r.height) continue;
    const mid = (r.top + r.bottom) / 2;
    const line = lines.find((l) => mid >= l.top && mid <= l.bottom);
    if (line) {
      line.left = Math.min(line.left, r.left);
      line.right = Math.max(line.right, r.right);
    } else lines.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
  }
  return lines;
}

/** The block selection of the rectangle from (x0, y0) to (x1, y1), in client coordinates. */
export function blockSelectionAt(view: EditorView, x0: number, y0: number, x1: number, y1: number): Selection | null {
  const a = view.posAtCoords({ left: x0, top: y0 }), b = view.posAtCoords({ left: x1, top: y1 });
  if (!a || !b) return null;
  const [left, right] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [top, bottom] = [Math.min(y0, y1), Math.max(y0, y1)];
  const { doc } = view.state;
  const spans: [number, number][] = [];
  doc.nodesBetween(Math.min(a.pos, b.pos), Math.max(a.pos, b.pos), (node, pos) => {
    if (!node.isTextblock) return true;
    const dom = view.nodeDOM(pos);
    if (!dom) return false;
    const start = pos + 1, end = pos + 1 + node.content.size;
    for (const line of linesOf(dom)) {
      // A line the rectangle reaches into counts, as a drag ending on a line means it.
      if (line.bottom <= top || line.top >= bottom) continue;
      const mid = (line.top + line.bottom) / 2;
      const l = Math.max(left, line.left), r = Math.min(right, line.right);
      if (r <= l) continue;
      const at = (x: number) => Math.max(start, Math.min(end, view.posAtCoords({ left: x, top: mid })?.pos ?? start));
      const p = at(l), q = at(r);
      if (p !== q) spans.push([Math.min(p, q), Math.max(p, q)]);
    }
    return false;
  });
  spans.sort((p, q) => p[0] - q[0]);
  return spans.length ? BlockSelection.from(doc, spans) : TextSelection.create(doc, a.pos);
}

export const BlockSelect = Extension.create({
  name: 'blockSelect',
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        handleKeyDown(view, event) {
          if (!(view.state.selection instanceof BlockSelection)) return false;
          if (event.key !== 'Backspace' && event.key !== 'Delete') return false;
          const tr = replaceBlock(view.state, '');
          if (tr) view.dispatch(tr);
          return !!tr;
        },
        handleTextInput(view, _from, _to, text) {
          const tr = replaceBlock(view.state, text);
          if (tr) view.dispatch(tr);
          return !!tr;
        },
        handleDOMEvents: {
          mousedown(view, event) {
            if (event.button !== 0 || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !featureOn('blockSelect')) return false;
            // A picture, a box or a field keeps its own Alt/Option drag (a copy on a Mac).
            if ((event.target as HTMLElement | null)?.closest?.('[contenteditable="false"], img')) return false;
            const x0 = event.clientX, y0 = event.clientY;
            const start = view.posAtCoords({ left: x0, top: y0 });
            if (!start) return false;
            event.preventDefault();
            view.focus();
            view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start.pos)));
            const move = (e: MouseEvent) => {
              if (view.isDestroyed) return;
              const sel = blockSelectionAt(view, x0, y0, e.clientX, e.clientY);
              if (sel && !sel.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(sel));
            };
            const up = () => {
              window.removeEventListener('mousemove', move);
              window.removeEventListener('mouseup', up);
            };
            window.addEventListener('mousemove', move);
            window.addEventListener('mouseup', up);
            return true;
          },
          copy: (view, event) => copyBlock(view, event as ClipboardEvent, false),
          cut: (view, event) => copyBlock(view, event as ClipboardEvent, true),
        },
      },
    })];
  },
});

// A column copy is plain text, a line per slice: what both word processors paste back.
function copyBlock(view: EditorView, event: ClipboardEvent, cut: boolean): boolean {
  const text = blockText(view.state);
  if (text == null || !event.clipboardData) return false;
  event.preventDefault();
  event.clipboardData.clearData();
  event.clipboardData.setData('text/plain', text);
  if (cut && view.editable) {
    const tr = replaceBlock(view.state, '');
    if (tr) view.dispatch(tr.setMeta('uiEvent', 'cut'));
  }
  return true;
}
