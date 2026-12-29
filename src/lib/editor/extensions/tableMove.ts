// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { NodeSelection, Plugin, PluginKey, Selection, type EditorState, type PluginView, type Transaction } from '@tiptap/pm/state';
import { Mapping } from '@tiptap/pm/transform';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { isUndoRedo } from '../undo';
import { selectedTableNode } from './tableSelection';
import { onWholeTable, partsAt } from './tableParts';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { FLOW_TX } from './columnsFlow';
import { focusInPlace, onInnerScroll, placeOver } from './overlay';
import { listCut, splitListAt } from './listStyle';
import { t } from '../../i18n/i18n.svelte';

// The move handle at a table's top corner, the one both word processors draw: a click
// selects the table as a node, a drag moves it through ProseMirror's own drop. It is an
// overlay (`overlay.ts`), so it is no part of the document, its lines or its PDF strips.

export const tableMoveKey = new PluginKey('tableMove');

// Over a paragraph of the body a dragged table goes above or below it by the pointer's
// height on it; ProseMirror's drop goes by text position, so a drop just under a table
// past a short line's end landed after that line. null where the rule does not apply.
function besideParagraph(view: EditorView, pos: number, clientY: number): number | null {
  const $drop = view.state.doc.resolve(pos);
  if ($drop.depth !== 1 || !$drop.parent.isTextblock) return null;
  const r = (view.nodeDOM($drop.before(1)) as HTMLElement | null)?.getBoundingClientRect();
  return r ? (clientY < r.top + r.height / 2 ? $drop.before(1) : $drop.after(1)) : null;
}

// In a list item: where the drop cuts the list (`splitListAt`), behind the item's text.
function inListCut(view: EditorView, pos: number): number | null {
  const $pos = view.state.doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === 'listItem') return listCut($pos, d)?.pos ?? null;
  return null;
}

// Over the gap between two list items the pointer finds a position in the list itself,
// where nothing can go: read it as the end of the item above, so the cut follows that item.
function outOfListGap(view: EditorView, pos: number): number {
  const $pos = view.state.doc.resolve(pos);
  if ($pos.parent.firstChild?.type.name !== 'listItem' || $pos.index() === 0) return pos;
  return Selection.findFrom($pos, -1, true)?.head ?? pos;
}

const draggingTable = (view: EditorView): boolean => {
  const slice = view.dragging?.slice;
  return !!slice && slice.openStart === 0 && slice.content.childCount === 1 && slice.content.firstChild!.type.name === 'table';
};

/** The drop cursor's bar where a dragged table will land (`besideParagraph`), not where
 *  the text position puts it. Wraps prosemirror-dropcursor's `computeTarget`. */
export function withTableDropBar(plugin: Plugin): Plugin {
  const make = plugin.spec.view;
  if (!make) return plugin;
  (plugin.spec as { view: typeof make }).view = (view) => {
    const cursor = make(view) as PluginView & { computeTarget?: (e: DragEvent) => number | null };
    const own = cursor.computeTarget?.bind(cursor);
    if (own) {
      cursor.computeTarget = (e) => {
        const found = draggingTable(view) ? view.posAtCoords({ left: e.clientX, top: e.clientY }) : null;
        const at = found && outOfListGap(view, found.pos);
        return (at == null ? null : besideParagraph(view, at, e.clientY) ?? inListCut(view, at)) ?? own(e);
      };
    }
    return cursor;
  };
  return plugin;
}

const ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1 5.5 3.5h1.75v3.75H3.5V5.5L1 8l2.5 2.5V8.75h3.75v3.75H5.5L8 15l2.5-2.5H8.75V8.75h3.75v1.75L15 8l-2.5-2.5v1.75H8.75V3.5h1.75z"/></svg>';

// The table a rendered element belongs to, as the position before it; copies a page
// break draws of a header row are no node and give none.
export function tableOf(view: EditorView, el: Element | null): number | null {
  const wrapper = el?.closest('.tableWrapper');
  const body = wrapper?.querySelector(':scope > table > tbody');
  if (!wrapper || !body || !view.dom.contains(wrapper)) return null;
  try {
    const $in = view.state.doc.resolve(view.posAtDOM(body, 0));
    for (let d = $in.depth; d > 0; d--) {
      if ($in.node(d).type.name === 'table') return view.nodeDOM($in.before(d)) === wrapper ? $in.before(d) : null;
    }
  } catch { /* a stale element */ }
  return null;
}

// The innermost table the selection lies in, or the table it selects.
export function selectedTable(view: EditorView): number | null {
  const sel = view.state.selection;
  if (sel instanceof NodeSelection && sel.node.type.name === 'table') return sel.from;
  const { $from } = sel;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'table') return $from.before(d);
  return null;
}

// An IME composes over the DOM selection, which a table selected whole spans.
function intoFirstCell(view: EditorView): void {
  const pos = selectedTableNode(view.state.selection);
  if (pos != null) view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(pos + 1))));
}

const dragCopies = (e: MouseEvent) => (/Mac|iP(hone|ad)/.test(navigator.platform) ? e.altKey : e.ctrlKey);

// A table selected whole stays so when the pages cut it anew: its first part keeps its start.
function stillSelected(trs: readonly Transaction[], old: EditorState, state: EditorState): Transaction | null {
  const at = selectedTableNode(old.selection);
  if (at == null || selectedTableNode(state.selection) != null || !trs.some((t) => t.docChanged) || !trs.every((t) => t.getMeta(FLOW_TX))) return null;
  const pos = new Mapping(trs.flatMap((t) => t.mapping.maps)).map(partsAt(old.doc, at)?.[0].pos ?? at);
  return state.doc.nodeAt(pos)?.type.name === 'table' ? state.tr.setSelection(NodeSelection.create(state.doc, pos)).setMeta('addToHistory', false) : null;
}

// Content put in place of a selected table replaces every part of it, not only the one the
// selection holds; a section left without a block goes with its part.
function replacedParts(trs: readonly Transaction[], old: EditorState, state: EditorState): Transaction | null {
  const at = selectedTableNode(old.selection);
  if (at == null || !trs.some((t) => t.docChanged) || trs.some((t) => isUndoRedo(t) || t.getMeta(ySyncPluginKey) || t.getMeta('addToHistory') === false)) return null;
  const parts = partsAt(old.doc, at);
  if (!parts) return null;
  const map = new Mapping(trs.flatMap((t) => t.mapping.maps));
  const size = parts.find((p) => p.pos === at)!.node.nodeSize;
  if (!map.mapResult(at, 1).deletedAfter || !map.mapResult(at + size, -1).deletedBefore) return null;
  const tr = state.tr;
  for (const { pos, node } of parts.reverse()) {
    const now = map.mapResult(pos, 1);
    if (pos === at || now.deleted || !state.doc.nodeAt(now.pos)?.eq(node)) continue;
    const $at = state.doc.resolve(now.pos);
    if ($at.depth && $at.parent.childCount === 1) tr.delete($at.before(), $at.after());
    else tr.delete(now.pos, now.pos + node.nodeSize);
  }
  return tr.docChanged ? tr : null;
}

export function tableMovePlugin(): Plugin {
  return new Plugin({
    key: tableMoveKey,
    appendTransaction: (trs, old, state) => stillSelected(trs, old, state) ?? replacedParts(trs, old, state),
    props: {
      // Every part of a table selected whole shows as selected, not only the one it holds.
      decorations(state) {
        const pos = selectedTableNode(state.selection);
        const others = pos == null ? undefined : partsAt(state.doc, pos)?.filter((p) => p.pos !== pos);
        return others && DecorationSet.create(state.doc, others.map((p) => Decoration.node(p.pos, p.pos + p.node.nodeSize, { class: 'ProseMirror-selectednode' })));
      },
      // A table selected whole stays on a stray keystroke or pasted text, as in both word
      // processors; Delete, Backspace and Cut still take it. An IME cannot be refused its
      // text, so its composition starts in the first cell instead.
      handleTextInput: (view) => selectedTableNode(view.state.selection) != null,
      handlePaste(view, _event, slice) {
        if (selectedTableNode(view.state.selection) == null) return false;
        let text = true;
        slice.content.forEach((n) => { if (!n.isInline && !n.isTextblock) text = false; });
        return text;
      },
      handleKeyDown(view, event) {
        if (event.keyCode === 229) intoFirstCell(view);
        return false;
      },
      handleDOMEvents: {
        compositionstart(view) {
          intoFirstCell(view);
          return false;
        },
        beforeinput(view, event) {
          if (selectedTableNode(view.state.selection) == null || !/^insert(Text|ReplacementText)?$/.test(event.inputType)) return false;
          event.preventDefault();
          return true;
        },
      },
      handleDrop(view, event, slice, moved) {
        const node = (view.dragging as { node?: NodeSelection } | null)?.node;
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (!at) return false;
        // A table put down inside itself stays where it is.
        if (moved && node instanceof NodeSelection && node.node.type.name === 'table' && (partsAt(view.state.doc, node.from) ?? [{ pos: node.from, node: node.node }]).some((p) => at.pos > p.pos && at.pos < p.pos + p.node.nodeSize)) return true;
        // One put into a list cuts the list behind the item's text, as Insert Table does.
        const table = slice.openStart === 0 && slice.content.childCount === 1 ? slice.content.firstChild : null;
        if (table?.type.name !== 'table') return false;
        const tr = view.state.tr;
        if (moved && node instanceof NodeSelection && partsAt(tr.doc, node.from)) onWholeTable(tr, node.from, ({ tr: whole, pos }) => { whole.delete(pos, pos + whole.doc.nodeAt(pos)!.nodeSize); });
        else if (moved) node instanceof NodeSelection ? node.replace(tr) : tr.deleteSelection();
        const over = outOfListGap(view, at.pos);
        const beside = besideParagraph(view, over, event.clientY);
        const $at = tr.doc.resolve(tr.mapping.map(beside ?? over));
        let item = 0;
        for (let d = $at.depth; d > 0 && !item; d--) if ($at.node(d).type.name === 'listItem') item = d;
        const pos = item ? splitListAt(tr, $at, item) : beside != null ? $at.pos : null;
        if (pos == null) return false;
        tr.insert(pos, table).setSelection(NodeSelection.create(tr.doc, pos));
        view.focus();
        view.dispatch(tr.setMeta('uiEvent', 'drop'));
        return true;
      },
    },
    view(view) {
      const handle = document.createElement('div');
      handle.className = 'table-move-handle';
      handle.draggable = true;
      handle.innerHTML = ICON;
      handle.tabIndex = 0;
      handle.setAttribute('role', 'button');
      let hovered: number | null = null;
      let shown: number | null = null;

      const place = () => {
        shown = view.editable ? hovered ?? selectedTable(view) : null;
        const wrapper = shown == null ? null : (view.nodeDOM(shown) as HTMLElement | null);
        const table = wrapper?.querySelector(':scope > table');
        const box = table?.getBoundingClientRect();
        if (!table || !box || !box.height || !placeOver(view, handle, { left: box.left, top: box.top, bottom: box.top })) {
          handle.remove();
          return;
        }
        // Outside the corner where the table's first column starts.
        const rtl = getComputedStyle(table).direction === 'rtl';
        if (rtl) placeOver(view, handle, { left: box.right, top: box.top, bottom: box.top });
        handle.classList.toggle('rtl', rtl);
        handle.style.height = '';
        handle.title = t().table.moveHandle;
        handle.setAttribute('aria-label', t().table.moveHandle);
      };
      const hover = (e: MouseEvent) => {
        const at = tableOf(view, e.target as Element);
        if (at !== hovered) { hovered = at; place(); }
      };
      const leave = (e: MouseEvent) => {
        const to = e.relatedTarget as Node | null;
        if (to && (handle.contains(to) || view.dom.contains(to))) return;
        if (hovered != null) { hovered = null; place(); }
      };
      const select = (e: MouseEvent) => {
        if (e.button !== 0 || shown == null) return;
        const sel = NodeSelection.create(view.state.doc, shown);
        if (!view.state.selection.eq(sel)) view.dispatch(view.state.tr.setSelection(sel));
      };
      let dragging: EditorView['dragging'] = null;
      const dragStart = (e: DragEvent) => {
        if (shown == null || !e.dataTransfer) return;
        const sel = NodeSelection.create(view.state.doc, shown);
        if (!view.state.selection.eq(sel)) view.dispatch(view.state.tr.setSelection(sel));
        const { dom, text, slice } = view.serializeForClipboard(sel.content());
        e.dataTransfer.clearData();
        e.dataTransfer.setData('text/html', dom.innerHTML);
        e.dataTransfer.setData('text/plain', text);
        e.dataTransfer.effectAllowed = 'copyMove';
        const table = (view.nodeDOM(shown) as HTMLElement | null)?.querySelector(':scope > table');
        if (table) e.dataTransfer.setDragImage(table, 0, 0);
        // The header zone lies over the first page's top margin: let a drop through to the page.
        document.documentElement.classList.add('table-dragging');
        // ProseMirror's drop deletes `node` for a move, wherever the selection is by then.
        dragging = view.dragging = { slice, move: !dragCopies(e), node: sel } as EditorView['dragging'];
      };
      const dragEnd = () => {
        document.documentElement.classList.remove('table-dragging');
        const was = dragging;
        setTimeout(() => { if (view.dragging === was) view.dragging = null; }, 50);
      };
      const click = () => focusInPlace(view);
      // Enter or Space on the focused handle selects the table, as its click does.
      const key = (e: KeyboardEvent) => {
        if ((e.key !== 'Enter' && e.key !== ' ') || shown == null) return;
        e.preventDefault();
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, shown)));
        focusInPlace(view);
      };
      view.dom.addEventListener('mousemove', hover);
      view.dom.addEventListener('mouseleave', leave);
      handle.addEventListener('mouseleave', leave);
      handle.addEventListener('mousedown', select);
      handle.addEventListener('click', click);
      handle.addEventListener('keydown', key);
      handle.addEventListener('dragstart', dragStart);
      handle.addEventListener('dragend', dragEnd);
      const stop = onInnerScroll(view, place);
      return {
        update(_view, prev) {
          if (hovered != null && !view.state.doc.eq(prev.doc)) hovered = null;
          place();
        },
        destroy() {
          stop();
          view.dom.removeEventListener('mousemove', hover);
          view.dom.removeEventListener('mouseleave', leave);
          handle.remove();
        },
      };
    },
  });
}
