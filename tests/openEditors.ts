// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Editor } from '@tiptap/core';

const mounted = new Set<Editor>();
const { mount } = Editor.prototype;
Editor.prototype.mount = function (el) { mounted.add(this); mount.call(this, el); };

/** Closes every editor still open. tests/setup.ts calls it at the end of each file; a file
 *  that opens hundreds calls it after each test, as closing them all at once takes seconds,
 *  and awaits it: only a turn of the event loop lets go of what their short timers hold. */
export async function closeEditors() {
  for (const editor of mounted) if (!editor.isDestroyed) editor.destroy();
  mounted.clear();
  await new Promise((resolve) => setTimeout(resolve));
}
