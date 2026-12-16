// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, TextSelection, type EditorState } from '@tiptap/pm/state';

const MAC = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform);

// The sentence around `pos` in its textblock, its trailing spaces included, as Word selects
// it; the language's own sentence rules (Intl.Segmenter), else a full stop, ? or ! ends one.
export function sentenceRangeAt(state: EditorState, pos: number): { from: number; to: number } | null {
  const $pos = state.doc.resolve(pos);
  const block = $pos.parent;
  if (!block.isTextblock || !block.content.size) return null;
  const start = $pos.start();
  // Leaf nodes are one character wide, so the offsets stay the document's.
  const text = block.textBetween(0, block.content.size, undefined, '￼');
  const at = pos - start;
  const lang = typeof block.attrs.lang === 'string' ? block.attrs.lang : undefined;
  const bounds: number[] = [0];
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    for (const s of new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(text)) if (s.index) bounds.push(s.index);
  } else {
    for (const m of text.matchAll(/[.!?…]+["'’”»)\]]*\s+/g)) bounds.push(m.index! + m[0].length);
  }
  bounds.push(text.length);
  let i = 0;
  while (i < bounds.length - 2 && bounds[i + 1] <= at) i++;
  return { from: start + bounds[i], to: start + bounds[i + 1] };
}

// Ctrl+click (Cmd+click on a Mac) selects the sentence, where ProseMirror would select the
// paragraph as a node. A link, a cross-reference or an object keeps its own click.
export const SentenceSelect = Extension.create({
  name: 'sentenceSelect',
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        handleClick(view, pos, event) {
          if (!(MAC ? event.metaKey : event.ctrlKey) || event.shiftKey || event.altKey) return false;
          const target = event.target as HTMLElement | null;
          if (target?.closest?.('a[href], .cross-ref, [contenteditable="false"]')) return false;
          const range = sentenceRangeAt(view.state, pos);
          if (!range) return false;
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, range.from, range.to)));
          return true;
        },
      },
    })];
  },
});
