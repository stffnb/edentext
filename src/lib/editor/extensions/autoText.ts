// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension, type Editor } from '@tiptap/core';
import { wordBefore } from '../../utils/wordCompletion';
import { typedText } from './trackChanges';
import { closeGroup } from '../undo';
import { t } from '../../i18n/i18n.svelte';
import { entryForShortcut, type AutoTextEntry } from '../../storage/autoText';
import { autoTextEntries } from '../../storage/autoText.svelte';
import { insertableAutoText } from '../autoTextContent';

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

export const AutoText = Extension.create({
  name: 'autoText',

  addCommands() {
    return {
      insertAutoText: (entry) => ({ tr, state, commands }) => {
        const content = insertableAutoText(entry.content, tr, state);
        return !!content && commands.insertContent(content);
      },
      expandAutoText: () => ({ editor, chain, tr, state }) => {
        const hit = shortcutAt(editor);
        if (!hit || !insertableAutoText(hit.entry.content, tr, state)) return false;
        return chain().focus().command(({ tr }) => { closeGroup(tr); return true; }).deleteRange({ from: hit.from, to: hit.to }).insertAutoText(hit.entry).run();
      },
    };
  },

  addKeyboardShortcuts() {
    return {
      F3: () => {
        const { editor } = this;
        if (!editor.isEditable || !shortcutAt(editor)) return false;
        const before = editor.state.doc;
        editor.commands.expandAutoText();
        if (editor.state.doc.eq(before)) alert(t().autoText.cannotInsert);
        return true;
      },
    };
  },
});
