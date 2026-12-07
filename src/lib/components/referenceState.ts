import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, type Selection } from '@tiptap/pm/state';
import { isCitationStyle, type CitationStyle } from '../utils/citationStyle';
import { shownRange } from '../editor/extensions/trackChanges';
import { askText } from './PromptDialog.svelte';
import { t } from '../i18n/i18n.svelte';

// The indexes both chromes read and set: of several, the one selected, else the last
// one before the caret, else the first, so each of them can be set in turn.

export type TocInfo = { pos: number; maxLevel: number; pageNumbers: boolean };

function indexAt(doc: PMNode, sel: Selection | null, kind: string): { pos: number; node: PMNode } | null {
  let first: { pos: number; node: PMNode } | null = null;
  let before: { pos: number; node: PMNode } | null = null;
  doc.descendants((node, pos) => {
    if (node.type.name !== 'tableOfContents') return true;
    if (node.attrs.index === kind) {
      first ??= { pos, node };
      if (sel && pos < sel.from) before = { pos, node };
    }
    return false;
  });
  const picked = sel instanceof NodeSelection && sel.node.type.name === 'tableOfContents' && sel.node.attrs.index === kind
    ? { pos: sel.from, node: sel.node } : null;
  return picked ?? before ?? first;
}

/** The table of contents: a caption index has one level, so only this one has levels. */
export function findToc(doc: PMNode, sel: Selection | null = null): TocInfo | null {
  const hit = indexAt(doc, sel, 'toc');
  return hit && { pos: hit.pos, maxLevel: (hit.node.attrs.maxLevel ?? 5) as number, pageNumbers: hit.node.attrs.pageNumbers !== false };
}

export function hasIndex(doc: PMNode): boolean {
  let found = false;
  doc.descendants((node) => { if (node.type.name === 'tableOfContents') found = true; return !found; });
  return found;
}

/** The bibliography holds the citation style in both formats, so without one citations
 *  read by key and there is no style to pick. */
export function findBibliography(doc: PMNode, sel: Selection | null = null): { pos: number; style: CitationStyle } | null {
  const hit = indexAt(doc, sel, 'bibliography');
  return hit && { pos: hit.pos, style: isCitationStyle(hit.node.attrs.citationStyle) ? hit.node.attrs.citationStyle : 'key' };
}

/** Sets an attribute of the index node at `pos`. */
export function setIndexAttrs(editor: Editor, pos: number, attrs: Record<string, unknown>): void {
  editor.chain().focus().setNodeSelection(pos).updateAttributes('tableOfContents', attrs).run();
}

/** The selected text is the term unless the reader gives another — the prompt both word
 *  processors open, filled from the selection. */
export async function markIndexEntry(editor: Editor): Promise<void> {
  const { from, to } = editor.state.selection;
  const term = await askText(t().ribbon.indexEntryPrompt, shownRange(editor.state.doc, from, to, ' '));
  if (term?.trim()) editor.chain().focus().setTextSelection(to).insertIndexEntry(term).run();
}
