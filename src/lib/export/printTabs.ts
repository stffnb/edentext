// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The tab stops on the vector PDF's print page. The editor measures each tab's way to its
// stop and decorates the tab with it (tabStops.ts); the static page has the bare characters,
// which only reach the default grid, so each takes over what its tab in the editor carries.

import { livePage } from './printPlaces';
import { pairTexts, spotIn, textNodes, textOf } from './printNumbers';

type El = HTMLElement;

const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10';
const LOOK = ['class', 'style', 'data-leader'];

function wrapped(node: Text, from: number, to: number): El {
  const part = from ? node.splitText(from) : node;
  if (part.length > to - from) part.splitText(to - from);
  const span = document.createElement('span');
  part.replaceWith(span);
  span.append(part);
  return span;
}

export function placeTabs(host: El): void {
  const live = livePage();
  // An index draws the same rows in both, tab for tab (tableOfContents.ts layOutRowTabs).
  const rows = (root: El | null) => Array.from(root?.querySelectorAll<El>('.toc-tab') ?? []);
  const drawn = rows(live), copies = rows(host);
  if (drawn.length === copies.length) copies.forEach((tab, i) => { tab.style.width = drawn[i].style.width; });
  if (!live?.querySelector('.tab-set, br.ProseMirror-widget, [data-label-gap], [data-band-led]')) return;
  for (const boxed of [false, true]) {
    const of = (root: El) => Array.from(root.querySelectorAll<El>(BLOCKS)).filter((b) => !!b.closest('.textbox-node, [data-textbox]') === boxed);
    for (const [block, copy] of pairTexts(of(live), of(host))) {
      if (copy) placeIn(block, copy);
    }
  }
}

function placeIn(block: El, copy: El): void {
  if (block.hasAttribute('data-label-gap')) {
    copy.setAttribute('data-label-gap', block.getAttribute('data-label-gap')!);
    copy.style.setProperty('--label-gap', block.style.getPropertyValue('--label-gap'));
  }
  if (block.hasAttribute('data-band-led')) {
    copy.setAttribute('data-band-led', block.getAttribute('data-band-led')!);
    copy.style.setProperty('--label-drop', block.style.getPropertyValue('--label-drop'));
  }
  const nodes = textNodes(block), text = textOf(nodes);
  const before = (el: Node) => {
    let at = 0;
    for (const n of nodes) if (n.compareDocumentPosition(el) & (Node.DOCUMENT_POSITION_FOLLOWING | Node.DOCUMENT_POSITION_CONTAINS) && !el.contains(n)) at += n.length;
    return at;
  };
  // A tab the line can't hold starts the next one.
  for (const br of Array.from(block.querySelectorAll('br.ProseMirror-widget'))) {
    if (br.closest(BLOCKS) !== block) continue;
    const spot = spotIn(copy, text, before(br));
    if (spot) (spot.at ? spot.node.splitText(spot.at) : spot.node).before(document.createElement('br'));
  }
  for (const tab of Array.from(block.querySelectorAll<El>('.tab-set'))) {
    if (tab.closest(BLOCKS) !== block) continue;
    const at = before(tab), spot = spotIn(copy, text, at);
    if (!spot || spot.node.data[spot.at] !== '\t') continue;
    const span = wrapped(spot.node, spot.at, spot.at + 1);
    for (const a of LOOK) if (tab.hasAttribute(a)) span.setAttribute(a, tab.getAttribute(a)!);
    // A segment reaching past the line's end is laid out short of it and drawn further on.
    const over = tab.style.marginRight.startsWith('-') ? tab.style.marginRight.slice(1) : '';
    if (!over) continue;
    const into = textNodes(copy);
    for (const n of into.slice(into.indexOf(span.firstChild as Text) + 1)) {
      const stop = n.data.indexOf('\t');
      if (stop !== 0 && n.length) wrapped(n, 0, stop < 0 ? n.length : stop).style.cssText = `position:relative;left:${over}`;
      if (stop >= 0) break;
    }
  }
}
