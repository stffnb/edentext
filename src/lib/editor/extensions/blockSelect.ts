import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection, type EditorState, type Selection, type SelectionBookmark, type Transaction } from '@tiptap/pm/state';
import type { Node as PmNode } from '@tiptap/pm/model';
import type { Mappable } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';
import { MultiRangeSelection } from '../multiSelection';

// Block (column) selection, Alt+drag (Option+drag on a Mac) as in both word processors: the
// rectangle dragged takes, on every rendered line it crosses, the text between its two
// edges. It is a multi-range selection, so formatting acts on each slice; copy gives the
// slices line by line, Delete removes them and typing (an IME's too) replaces each with the
// text typed, and the keys after it type and Backspace on every line until the caret moves.
// A pasted column fills the slices row by row; Enter clears them and breaks the last.
export class BlockSelection extends MultiRangeSelection {
  map(doc: PmNode, mapping: Mappable): Selection {
    const s = super.map(doc, mapping);
    return s instanceof MultiRangeSelection ? new BlockSelection([...s.ranges]) : s;
  }

  eq(other: Selection): boolean {
    return other instanceof BlockSelection && super.eq(other);
  }

  // Undo and redo put a block back, not a plain multi-range selection.
  getBookmark(): SelectionBookmark {
    return new BlockBookmark(this.ranges.map((r) => [r.$from.pos, r.$to.pos]));
  }

  static from(doc: PmNode, spans: readonly (readonly [number, number])[]): Selection | null {
    const s = MultiRangeSelection.of(doc, spans);
    return s instanceof MultiRangeSelection ? new BlockSelection([...s.ranges]) : s;
  }
}

class BlockBookmark implements SelectionBookmark {
  constructor(readonly spans: [number, number][]) {}
  map(mapping: Mappable): SelectionBookmark {
    return new BlockBookmark(this.spans.map(([a, b]) => [mapping.map(a, 1), mapping.map(b, -1)]));
  }
  resolve(doc: PmNode): Selection {
    return BlockSelection.from(doc, this.spans) ?? TextSelection.near(doc.resolve(0));
  }
}

/** The slices' text, one line each, as a column copy gives it. */
export function blockText(state: EditorState): string | null {
  const sel = state.selection;
  if (!(sel instanceof BlockSelection)) return null;
  // Each slice's own content: the document's text would open a box's paragraph with a separator.
  return sel.ranges.map((r) => {
    const { content } = state.doc.slice(r.$from.pos, r.$to.pos);
    return content.textBetween(0, content.size, ' ', ' ');
  }).join('\n');
}

/** Every slice replaced by `text` (Delete: by nothing), the caret after the last one.
 *  An array gives each slice its own line, top to bottom; slices past its end are cleared. */
export function replaceBlock(state: EditorState, text: string | readonly string[]): Transaction | null {
  const sel = state.selection;
  if (!(sel instanceof BlockSelection)) return null;
  const tr = state.tr;
  const ranges = [...sel.ranges].sort((a, b) => b.$from.pos - a.$from.pos);
  ranges.forEach((r, i) => {
    const t = typeof text === 'string' ? text : text[ranges.length - 1 - i] ?? '';
    if (t) tr.insertText(t, r.$from.pos, r.$to.pos);
    else tr.delete(r.$from.pos, r.$to.pos);
  });
  const last = ranges[0];
  tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(last.$to.pos)));
  return tr.scrollIntoView();
}

// The carets typing goes on at once text went into a block: the last one is the selection's.
// A typed edit is keyed by the document it starts from, as recording drops it and applies
// a replay of its own from that same document; either one's mapping places the carets.
// `lead` is the caret the edit's last step ended at: the next edit starts there, as both
// undo backends join an edit to the one before only where its first step touches it.
type Carets = { at: number[]; head: number; lead: number };
const caretsKey = new PluginKey<Carets | null>('blockCarets');
const typedAt = new WeakMap<PmNode, number[]>();

function typeAt(view: EditorView, tr: Transaction, ends: number[]): boolean {
  typedAt.set(view.state.doc, ends);
  view.dispatch(tr);
  return true;
}

// Where the transaction's last step that moved text ends (a mark step moves none).
function lastEdit(tr: Transaction): number {
  for (let i = tr.steps.length - 1; i >= 0; i--) {
    let end = -1;
    tr.steps[i].getMap().forEach((_a, _b, _from, to) => { end = to; });
    if (end >= 0) return tr.mapping.slice(i + 1).map(end);
  }
  return -1;
}

function caretsAfter(tr: Transaction, carets: Carets | null, state: EditorState): Carets | null {
  const ends = typedAt.get(tr.before);
  let next: Carets | null = null;
  if (ends && tr.docChanged) {
    const at = ends.map((p) => tr.mapping.map(p, 1)).sort((a, b) => a - b);
    const last = lastEdit(tr);
    const lead = at.reduce((a, b) => (Math.abs(b - last) < Math.abs(a - last) ? b : a));
    next = { at, head: at[at.length - 1], lead };
  } else if (carets) {
    const map = (p: number) => tr.mapping.map(p, -1);
    next = { at: carets.at.map(map), head: map(carets.head), lead: map(carets.lead) };
  }
  const sel = state.selection;
  return next && next.at.length > 1 && sel.empty && sel.head === next.head ? next : null;
}

// Every caret, the lead first, then bottom to top; null where one has left its textblock.
function caretsHere(state: EditorState, from: number, to: number): number[] | null {
  const carets = caretsKey.getState(state);
  if (!carets || from !== carets.head || to !== from) return null;
  const all = [carets.lead, ...carets.at.filter((p) => p !== carets.lead).reverse()];
  return all.every((p) => state.doc.resolve(p).parent.isTextblock) ? all : null;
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
  // From the node holding both ends, so a drag inside a text box (an inline node in its
  // paragraph) reaches the box's own textblocks.
  const lo = Math.min(a.pos, b.pos), hi = Math.max(a.pos, b.pos), $lo = doc.resolve(lo);
  let depth = $lo.sharedDepth(hi);
  if (depth && $lo.node(depth).isTextblock) depth--;
  $lo.node(depth).nodesBetween(lo - $lo.start(depth), hi - $lo.start(depth), (node, pos) => {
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
  }, $lo.start(depth));
  spans.sort((p, q) => p[0] - q[0]);
  return spans.length ? BlockSelection.from(doc, spans) : TextSelection.create(doc, a.pos);
}

export const BlockSelect = Extension.create({
  name: 'blockSelect',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: caretsKey,
      state: {
        init: (): Carets | null => null,
        apply: (tr, carets, _old, state) => caretsAfter(tr, carets, state),
      },
      view: () => ({ update: (view) => flushComposition(view) }),
      // The other slices' places, kept mapped through the composition's own steps.
      appendTransaction: (trs) => {
        if (composing) for (const tr of trs) composing.at = composing.at.map((p) => tr.mapping.map(p, -1));
        return null;
      },
      props: {
        handleKeyDown(view, event) {
          if (event.isComposing) return false;
          if (event.key === 'Backspace' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            const { from, to } = view.state.selection;
            const all = caretsHere(view.state, from, to);
            const doc = view.state.doc;
            // One character back on every line, a surrogate pair whole; none at a line's start.
            const back = all?.map((p) => {
              const t = doc.resolve(p).nodeBefore;
              return t?.isText ? (/[\uDC00-\uDFFF]$/.test(t.text!) ? 2 : 1) : 0;
            });
            if (all && back!.every((n) => n > 0)) {
              const tr = view.state.tr;
              all.forEach((p, i) => tr.delete(tr.mapping.map(p - back![i]), tr.mapping.map(p)));
              return typeAt(view, tr.scrollIntoView(), all.map((p, i) => p - back![i]));
            }
          }
          if (!(view.state.selection instanceof BlockSelection)) return false;
          const enter = event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey;
          if (event.key !== 'Backspace' && event.key !== 'Delete' && !enter) return false;
          const tr = replaceBlock(view.state, '');
          if (tr && enter) tr.split(tr.selection.from).scrollIntoView();
          if (tr) view.dispatch(tr);
          return !!tr;
        },
        // A column pasted line by line; a single line goes into every slice, as typing does.
        handlePaste(view, event) {
          if (!(view.state.selection instanceof BlockSelection)) return false;
          const text = event.clipboardData?.getData('text/plain');
          if (!text) return false;
          const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
          const tr = replaceBlock(view.state, lines.length === 1 ? lines[0] : lines);
          if (tr) view.dispatch(tr.setMeta('uiEvent', 'paste'));
          return !!tr;
        },
        handleTextInput(view, from, to, text) {
          const sel = view.state.selection;
          if (sel instanceof BlockSelection) return typeAt(view, replaceBlock(view.state, text)!, sel.ranges.map((r) => r.$to.pos));
          const all = caretsHere(view.state, from, to);
          if (!all) return false;
          const tr = view.state.tr;
          for (const p of all) tr.insertText(text, tr.mapping.map(p));
          return typeAt(view, tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(to))).scrollIntoView(), all);
        },
        handleDOMEvents: {
          // An IME composes in the last slice once all are cleared; the text it commits
          // goes into the others when the composition ends (the plugin view's update).
          compositionstart(view) {
            const sel = view.state.selection;
            if (!(sel instanceof BlockSelection)) return false;
            const others = [...sel.ranges].sort((a, b) => a.$from.pos - b.$from.pos).slice(0, -1);
            const tr = replaceBlock(view.state, '')!;
            const at = others.map((r) => tr.mapping.map(r.$from.pos));
            const last = sel.ranges.reduce((a, b) => (b.$from.pos > a.$from.pos ? b : a));
            tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(last.$from.pos)));
            view.dispatch(tr);
            composing = { at, data: null };
            return false;
          },
          compositionend(view, event) {
            if (composing) composing.data = (event as CompositionEvent).data;
            setTimeout(() => flushComposition(view));
            return false;
          },
          mousedown(view, event) {
            if (event.button !== 0 || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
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

let composing: { at: number[]; data: string | null } | null = null;
function flushComposition(view: EditorView): void {
  if (!composing || composing.data == null || view.composing) return;
  const { at, data } = composing;
  composing = null;
  if (!data) return;
  const tr = view.state.tr;
  for (const p of [...at].sort((a, b) => b - a)) tr.insertText(data, p);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(view.state.selection.from))));
}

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
