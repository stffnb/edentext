// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor, JSONContent } from '@tiptap/core';
import type { Mark, Node as PMNode } from '@tiptap/pm/model';
import type { HfZone } from '../../storage/headerFooter';
import { inCaretFormat } from '../../editor/caretFormat';
import { emptyMarkOf } from '../../editor/emptyMark';
import { whenZoneOpens } from '../../editor/extensions/pageField';
import { t } from '../../i18n/i18n.svelte';

// Insert ▸ Page Number, shared by the ribbon and the island: a page number at the top or
// bottom of every page, aligned, alone or as "Page X of Y"; or a field at the cursor.

export type PageNumberAlign = 'left' | 'center' | 'right';
export const PAGE_NUMBER_ALIGNS: readonly PageNumberAlign[] = ['left', 'center', 'right'];

// The line's content: the number alone, or the language's "Page X of Y" with both fields.
export function pageNumberLine(ofTotal: boolean): JSONContent[] {
  if (!ofTotal) return [{ type: 'pageNumber' }];
  return t().hf.pageOfTotalText.split(/(\{pages?\})/).filter(Boolean).map((part) =>
    part === '{page}' ? { type: 'pageNumber' } : part === '{pages}' ? { type: 'pageCount' } : { type: 'text', text: part });
}

// Into an open zone: over the paragraph that already shows a page number (picking another
// preset moves it, in its format, rather than adding a second), else an empty zone's paragraph, else a new
// last paragraph — the zone's own text stays.
export function placePageNumber(zone: Editor, align: PageNumberAlign, ofTotal: boolean): void {
  const { state } = zone;
  let target: { pos: number; node: PMNode } | null = null;
  let marks: readonly Mark[] = [];
  state.doc.forEach((block, pos) => {
    if (target || !block.isTextblock) return;
    let numbered = false;
    block.descendants((n) => {
      if (numbered || (n.type.name !== 'pageNumber' && n.type.name !== 'pageCount')) return;
      numbered = true;
      marks = n.marks.filter((m) => m.type.spec.inclusive !== false);
    });
    if (numbered) target = { pos, node: block };
  });
  const only = state.doc.childCount === 1 ? state.doc.firstChild : null;
  if (!target && only?.isTextblock && !only.content.size) {
    target = { pos: 0, node: only };
    marks = emptyMarkOf(only);
  }
  const content = pageNumberLine(ofTotal).map((json) => state.schema.nodeFromJSON(json).mark(marks));
  const tr = state.tr;
  if (target) {
    const { pos, node } = target as { pos: number; node: PMNode };
    tr.replaceWith(pos + 1, pos + node.nodeSize - 1, content);
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, textAlign: align });
  } else {
    tr.insert(state.doc.content.size, state.schema.nodes.paragraph.create({ textAlign: align }, content));
  }
  zone.view.dispatch(tr.scrollIntoView());
  zone.commands.focus();
}

// A preset into the header or footer: at once where that zone is the one open (`editor` is
// then its editor), else once `openZone` has opened it.
export function pageNumberPreset(
  editor: Editor | null, hfActive: HfZone | null, openZone: ((zone: HfZone) => void) | undefined,
  zone: HfZone, align: PageNumberAlign, ofTotal: boolean,
): void {
  const run = (ed: Editor) => placePageNumber(ed, align, ofTotal);
  if (editor && hfActive === zone) return run(editor);
  whenZoneOpens(zone, run);
  openZone?.(zone);
}

// A page number, count or chapter where the cursor is, in the body or in the open zone alike.
export function insertPageField(editor: Editor | null, type: 'pageNumber' | 'pageCount' | 'chapterField'): void {
  editor?.chain().focus().command(({ state, commands }) => commands.insertContent(inCaretFormat(state, { type }))).run();
}
