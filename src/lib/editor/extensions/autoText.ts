// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, type Editor, type JSONContent } from '@tiptap/core';
import { wordBefore } from '../../utils/wordCompletion';
import { typedText } from './trackChanges';
import { entryForShortcut, type AutoTextEntry } from '../../storage/autoText';
import { autoTextEntries } from '../../storage/autoText.svelte';
import { withNoteBodies } from './notes';

// LibreOffice's AutoText: a named block of text, inserted by name or by typing its
// shortcut and pressing F3. The entries live in storage/autoText.svelte.ts — they
// belong to the app, not to a document, exactly as they do in both products.

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    autoText: {
      insertAutoText: (entry: Pick<AutoTextEntry, 'content'>) => ReturnType;
      expandAutoText: () => ReturnType;
    };
  }
}

/** The shortcut typed at the caret and the range it occupies, if it names an entry. */
function shortcutAt(editor: Editor): { entry: AutoTextEntry; from: number; to: number } | null {
  const { empty, $from } = editor.state.selection;
  if (!empty || !$from.parent.isTextblock) return null;
  const word = wordBefore(typedText($from));
  const entry = word ? entryForShortcut(autoTextEntries(), word) : null;
  return entry ? { entry, from: $from.pos - word.length, to: $from.pos } : null;
}

/** The selection as an entry's content, or null without one. The nodes themselves, not
 *  HTML: a text box holds blocks, which an HTML string would break out of its <p>. A note
 *  anchor takes its note's text along, as a copy does. */
export function autoTextFromSelection(editor: Editor | null | undefined): JSONContent[] | null {
  if (!editor || editor.state.selection.empty) return null;
  const slice = withNoteBodies(editor.state.selection.content(), editor.state.doc);
  return (slice.content.toJSON() ?? []) as JSONContent[];
}

export const AutoText = Extension.create({
  name: 'autoText',

  addCommands() {
    return {
      insertAutoText: (entry) => ({ commands }) => commands.insertContent(entry.content),
      expandAutoText: () => ({ editor, chain }) => {
        const hit = shortcutAt(editor);
        if (!hit) return false;
        return chain().focus().deleteRange({ from: hit.from, to: hit.to }).insertContent(hit.entry.content).run();
      },
    };
  },

  addKeyboardShortcuts() {
    return { F3: () => this.editor.commands.expandAutoText() };
  },
});
