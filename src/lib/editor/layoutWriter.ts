import type { EditorView } from '@tiptap/pm/view';

// In a shared session one client writes the layout's rewrites of the text (the columns flow
// splitting at a page): each client measures its own pages, and two rewriting one text at
// once leave it twice. The others draw what that client wrote (yjsRepair.ts sets who).
const writers = new WeakMap<EditorView, () => boolean>();

/** Whether this view writes layout rewrites: alone always, in a session only the repairer. */
export const writesLayout = (view: EditorView): boolean => writers.get(view)?.() ?? true;

export function setLayoutWriter(view: EditorView, fn: (() => boolean) | null): void {
  if (fn) writers.set(view, fn);
  else writers.delete(view);
}
