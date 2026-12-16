// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { keydownHandler } from '@tiptap/pm/keymap';
import type { EditorView } from '@tiptap/pm/view';
import { matchesEvent, shortcut, type ShortcutId } from './shortcuts';
import { shortcutOverridesVersion } from '../storage/shortcuts.svelte';

type Run = (editor: Editor) => boolean;

/**
 * A keymap over shortcut ids that follows the user's keys: rebuilt on the next key after
 * they change. An extension returns it first from `addProseMirrorPlugins`, so it sits right
 * after the extension's own keymap and keeps that extension's place among the others.
 */
export function shortcutKeymap(editor: Editor, bindings: Partial<Record<ShortcutId, Run>>): Plugin {
  let built = -1;
  let handler: (view: EditorView, event: KeyboardEvent) => boolean = () => false;
  let byCode: [string, Run][] = [];
  const build = () => {
    built = shortcutOverridesVersion();
    const entries = Object.entries(bindings) as [ShortcutId, Run][];
    handler = keydownHandler(Object.fromEntries(entries.map(([id, run]) => [shortcut(id), () => run(editor)])));
    // Ctrl+Alt+digit reads as AltGr on Windows, where event.key is the layout's character
    // and the keymap skips its keyCode fallback: those match by the key's code instead.
    byCode = entries.map(([id, run]): [string, Run] => [shortcut(id), run]).filter(([combo]) => /Alt-\d$/.test(combo));
  };
  return new Plugin({
    props: {
      handleKeyDown(view, event) {
        if (built !== shortcutOverridesVersion()) build();
        if (handler(view, event)) return true;
        // A digit the keymap saw already had its chance.
        if (/^\d$/.test(event.key)) return false;
        for (const [combo, run] of byCode) {
          if (matchesEvent(event, combo) && run(editor)) {
            event.preventDefault();
            return true;
          }
        }
        return false;
      },
    },
  });
}
