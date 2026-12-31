// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Editor } from '@tiptap/core';
import { headingNumbers, hiddenHeadings } from '../editor/extensions/outline';
import { styleSheet } from '../styles/sheet.svelte';
import { flowRange, keepPlaced, stripOf, type PageBox } from '../utils/pageStrip';

// A live page's small copy, for the navigator's thumbnails and the print preview: only the
// page's own blocks, sheet, header/footer and decoration layers, positioned so the page
// sits at the copy's top left. The caller places it and runs `alignStrip` once attached.

const HEADS = Array.from({ length: 10 }, (_, i) => `h${i + 1}:not([data-page-break-spacer] *)`).join(', ');

/** The chapter labels of the whole document by heading position, as text a copy can show; what the
 *  view hides does not count, as on the page. */
export function chapterLabels(editor: Editor): Map<number, string> {
  const labels = new Map<number, string>();
  for (const [pos, n] of headingNumbers(editor.state.doc, styleSheet().outline, hiddenHeadings(editor.state.doc))) {
    const label = n.bullet ?? n.label;
    if (label) labels.set(pos, JSON.stringify(label.replace(/ /g, ' ')));
  }
  return labels;
}

export function copyPage(
  editor: Editor, pages: PageBox[], page: number, labels: Map<number, string>,
): { el: HTMLElement; blocks: HTMLElement[]; notes: HTMLElement[] } | null {
  const paper = editor.view.dom.closest<HTMLElement>('.paper');
  const box = pages[page - 1];
  if (!paper || !box) return null;
  const top = box.top, bottom = box.top + box.height;
  const { blocks: flowing, firstTop } = flowRange(paper, top, bottom);
  const keep = new Set<Node>(flowing);
  const holders = new Set<Node | null>([editor.view.dom]);
  const flowTop = editor.view.dom.offsetTop;
  const placed = keepPlaced(paper, holders, keep, (el) => el.offsetParent !== null
    && flowTop + el.offsetTop < bottom && flowTop + el.offsetTop + el.offsetHeight > top);
  const blocks = [...placed.blocks, ...flowing].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const sheets = paper.querySelector(':scope > .page-sheet-layer');
  if (sheets?.children[page - 1]) { holders.add(sheets); keep.add(sheets.children[page - 1]); }
  for (const layer of paper.querySelectorAll<HTMLElement>(':scope > .hf-layer, :scope > .hf-bg-layer, :scope > .page-decor-layer, :scope > .line-number-layer')) {
    holders.add(layer);
    for (const el of layer.children as HTMLCollectionOf<HTMLElement>) {
      if (el.offsetTop < bottom && el.offsetTop + el.offsetHeight > top) keep.add(el);
    }
  }
  const copy = stripOf(paper, holders, keep, flowing[0] ?? null, firstTop, false);
  const heads = copy.querySelector('.tiptap')!.querySelectorAll<HTMLElement>(HEADS);
  if (heads.length && labels.size) {
    const live = blocks.flatMap((b) => (/^H\d+$/.test(b.tagName) ? [b] : Array.from(b.querySelectorAll<HTMLElement>(HEADS))));
    live.forEach((h, i) => {
      const label = labels.get(editor.view.posAtDOM(h, 0) - 1);
      if (label && heads[i]) heads[i].style.setProperty('--thumb-outline', label);
    });
  }
  copy.classList.remove('settling', 'hf-editing');
  copy.style.position = 'absolute';
  copy.style.transform = `translate(${-box.left}px, ${-top}px)`;
  copy.querySelectorAll('[contenteditable]').forEach((el) => el.setAttribute('contenteditable', 'false'));
  copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  return { el: copy, blocks, notes: placed.notes };
}
