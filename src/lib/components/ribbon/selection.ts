// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { onDestroy } from 'svelte';
import { holdMenu, type MenuHold } from '../../editor/held';

export type Range = { from: number; to: number };

/** What a popover opened from the toolbar writes into: the selection at its opening, wherever
 *  others move it meanwhile. `take` gives its place now, null (and a line) once it is gone. */
export function heldRange() {
  let hold: MenuHold | null = null;
  const release = () => { hold?.release(); hold = null; };
  onDestroy(release);
  return {
    open(editor: Editor | null) { release(); if (editor) hold = holdMenu(editor); },
    take(editor: Editor): Range | null {
      const there = hold?.there() ?? true;
      release();
      const { from, to } = editor.state.selection;
      return there ? { from, to } : null;
    },
    release,
  };
}
