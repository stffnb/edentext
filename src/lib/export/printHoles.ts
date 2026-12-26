// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The floats that keep the text clear of a header's or footer's frames (zoneHoles.ts), taken
// over from the editor's pages to the vector PDF's print page.

import { livePage } from './printPlaces';
import { readVerticalMargins } from '../editor/extensions/pageBreaks';
import { drawnZoom } from '../utils/zoom';
import { pairTexts, textNodes, textOf } from './printNumbers';

type El = HTMLElement;
const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10';
const SPACER = '[data-page-break-spacer]';

export function placeHoles(host: El): void {
  const live = livePage(), holes = Array.from(live?.querySelectorAll<El>('[data-page-hole]') ?? []);
  if (!live || !holes.length) return;
  const of = (root: El) => Array.from(root.querySelectorAll<El>(BLOCKS)).filter((b) => !b.closest('.textbox-node, [data-textbox]'));
  const texts = pairTexts(of(live), of(host));
  const { grid } = readVerticalMargins(live), base = live.getBoundingClientRect().top, k = drawnZoom(live);
  // A spacer that ends its page, not one that only moves a table below a hole.
  const opensPage = (el: Element | null) => {
    if (!el?.matches(SPACER)) return false;
    const { top, bottom } = el.getBoundingClientRect();
    return grid.pageAt((bottom - base) / k + 1) > grid.pageAt((top - base) / k - 1);
  };
  const tables = [live, host].map((root) => Array.from(root.querySelectorAll<El>('table')));
  // From the last one up: a place counted in a text holds until its own float is in.
  for (const hole of holes.reverse()) {
    const copy = hole.cloneNode(true) as El;
    copy.className = '';
    copy.style.cssText = 'break-inside:avoid';
    const inside = hole.closest<El>(BLOCKS);
    if (inside) {
      const into = texts.get(inside), nodes = textNodes(inside);
      const at = nodes.filter((n) => n.compareDocumentPosition(hole) & Node.DOCUMENT_POSITION_FOLLOWING).reduce((n, t) => n + t.length, 0);
      const own = into ? textNodes(into) : [];
      if (!into || textOf(own) !== textOf(nodes)) continue;
      let rest = at;
      for (const n of own) {
        if (rest < n.length) { (rest ? n.splitText(rest) : n).before(copy); break; }
        rest -= n.length;
      }
      continue;
    }
    let next = hole.nextElementSibling as El | null;
    while (next?.matches('.ProseMirror-widget')) next = next.nextElementSibling as El | null;
    const table = next?.matches('.tableWrapper') ? next.querySelector<El>('table') : null;
    const block = table ? null : next?.matches(BLOCKS) ? next : next?.querySelector<El>(BLOCKS);
    const target = table ? tables[0].length === tables[1].length ? tables[1][tables[0].indexOf(table)] : null : block ? texts.get(block) : null;
    if (!target) continue;
    const opens = opensPage(hole.previousElementSibling), forced = getComputedStyle(target).breakBefore === 'page';
    if (block && (forced || target.closest('li'))) { target.prepend(copy); continue; }
    copy.style.cssText += `;display:block;height:0${opens && !forced ? ';break-before:page' : ''}`;
    (target.closest('.tableWrapper') ?? target).before(copy);
  }
  for (const f of host.querySelectorAll<El>('[data-page-hole] > span')) f.style.display = '';
}
