// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { EditorView } from '@tiptap/pm/view';

// In a shared session one client writes what the layout derives (the columns flow splitting
// at a page, a reference's page): each client measures its own pages, and two writing at once
// leave a text twice or rewrite each other's. The others draw what it wrote (yjsRepair.ts).
const writers = new WeakMap<EditorView, () => boolean>();

/** Whether this view writes layout rewrites: alone always, in a session only the repairer. */
export const writesLayout = (view: EditorView): boolean => writers.get(view)?.() ?? true;

export function setLayoutWriter(view: EditorView, fn: (() => boolean) | null): void {
  if (fn) writers.set(view, fn);
  else writers.delete(view);
}
