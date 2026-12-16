// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The text a document shows, for "no word is lost" checks of the exporters and of what
// LibreOffice reads back: runs, every field by the text it shows, notes optional.
import type { Node as PMNode } from '@tiptap/pm/model';
import { leafShown } from '../src/lib/export/textExport';

export function shownText(doc: PMNode, notes = true): string {
  let s = '';
  doc.descendants((n) => {
    if (!notes && (n.type.name === 'note' || n.type.name === 'noteSection')) return false;
    if (n.isTextblock) s += '\n';
    if (n.isText) s += n.text;
    // A leaf stands apart: a reader may set its text off from the run beside it.
    else if (n.isLeaf && n.type.name !== 'noteRef') s += ` ${leafShown(n)} `;
    if (n.type.name === 'tableOfContents') s += ` ${(n.attrs.entries ?? []).map((e: { text: string }) => e.text).join(' ')} `;
    return true;
  });
  return s;
}

export const words = (text: string) => new Set(text.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));

/** The words of `want` that `got` lacks; markup and punctuation in `got` may split or join
 *  words (`<sup>hoch</sup><sub>tief</sub>`), so a word found in its letters alone counts. */
export function lostWords(want: string, got: string): string[] {
  const have = words(got);
  const flat = got.replace(/<[^>]*>|\\[a-z]+-?\d* ?|[^\p{L}\p{N}]/gu, '');
  return [...words(want)].filter((w) => !have.has(w) && !flat.includes(w));
}
