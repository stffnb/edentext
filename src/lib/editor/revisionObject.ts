// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Node as PMNode } from '@tiptap/pm/model';
import { objectOf, type A11yObject } from '../utils/accessibility';

/** What a recorded change without text is of, as its card names it (`objectLabel`, RevisionCard.svelte). */
export type RevisionObject = A11yObject | 'equation' | 'footnote' | 'endnote' | 'lineBreak' | 'pageBreak' | 'columnBreak' | 'horizontalLine'
  | 'pageNumber' | 'pageCount' | 'indexEntry' | 'citation' | 'crossRef' | 'hiddenParagraph' | 'field';

const FRAMES = new Set(['image', 'textBox', 'frameGroup']);
const NAMED: Record<string, RevisionObject> = {
  formula: 'equation', hardBreak: 'lineBreak', pageNumber: 'pageNumber', pageCount: 'pageCount', indexEntry: 'indexEntry',
  bibliographyEntry: 'citation', crossRef: 'crossRef', hiddenParagraph: 'hiddenParagraph',
};

/** The name of an inline node that says nothing itself. */
export function inlineObject(node: PMNode): RevisionObject | undefined {
  if (node.isText) return undefined;
  if (FRAMES.has(node.type.name)) return objectOf(node);
  if (node.type.name === 'noteRef') return node.attrs.kind === 'endnote' ? 'endnote' : 'footnote';
  return NAMED[node.type.name] ?? 'field';
}

/** What a recorded paragraph mark brings or takes besides an empty paragraph: the break the
 *  block behind it opens with, or the line an empty paragraph draws. */
export function markObject(doc: PMNode, pos: number, struck: boolean): RevisionObject | undefined {
  const block = doc.nodeAt(pos)!, next = doc.resolve(pos + block.nodeSize).nodeAfter;
  if (!block.content.size && block.attrs.borderBottom && !block.attrs.borderTop) return 'horizontalLine';
  // An empty block struck out goes by itself, the break behind it stays.
  if (struck && !block.content.size) return undefined;
  const kind = next?.attrs.breakBefore;
  return kind === 'page' ? 'pageBreak' : kind === 'column' ? 'columnBreak' : undefined;
}
