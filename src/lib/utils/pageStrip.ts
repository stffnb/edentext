// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A copy of a `.paper` holding only some of its parts, for the PDF strips and the
// navigator's page thumbnails: the chain above them is copied shallowly, so a page's
// copy costs one page however long the document is.

const flowOf = (paper: HTMLElement) => paper.querySelector('.tiptap') as HTMLElement;

/**
 * Copies `paper` with, of each holder's children, only those in `keep`; `other` decides
 * whether the paper's remaining children come along whole. The flow above `first` folds
 * into a stand-in that `alignStrip` sizes so `first` lands at `firstTop` (paper px).
 */
export function stripOf(
  paper: HTMLElement, holders: Set<Node | null>, keep: Set<Node>,
  first: Element | null, firstTop: number, other = true,
): HTMLElement {
  const flow = flowOf(paper);
  const copies = new Map<Node, Node>();
  const copyOf = (node: Node): Node => {
    if (!(node instanceof Element) || !(node.contains(flow) || holders.has(node))) {
      const c = node.cloneNode(true);
      copies.set(node, c);
      return c;
    }
    const c = node.cloneNode(false);
    for (const child of Array.from(node.childNodes)) {
      const el = child instanceof Element ? child : null;
      if (el?.hasAttribute('data-overlay')) continue;
      const wanted = holders.has(node)
        ? !el || keep.has(el)
        : other || !el || el.contains(flow) || holders.has(el);
      if (wanted) c.appendChild(copyOf(child));
    }
    return c;
  };
  const copy = copyOf(paper) as HTMLElement;
  // A copy is the page as printed: clipped at the sheet, whatever the selection shows.
  copy.removeAttribute('data-frame-out');
  const at = first && (copies.get(first) as HTMLElement | undefined);
  if (!at) return copy;
  const standIn = document.createElement('div');
  standIn.style.cssText = 'display:block !important; margin:0 !important; padding:0 !important; border:0 !important; height:0 !important;';
  standIn.dataset.stripTop = String(firstTop);
  at.before(standIn);
  return copy;
}

/**
 * Keeps what a page shows from blocks standing pages away, as far as `reaches` finds it there: its
 * footnotes, in a bare notes' section where the copy lacks that, and the frames a file holds to it.
 * Returns the notes and the blocks of the frames.
 */
export function keepPlaced(
  paper: HTMLElement, holders: Set<Node | null>, keep: Set<Node>, reaches: (el: HTMLElement) => boolean,
): { notes: HTMLElement[]; blocks: HTMLElement[] } {
  const flow = flowOf(paper);
  const frames = Array.from(flow.querySelectorAll<HTMLElement>(':scope > p > [data-anchor-page], :scope > p > a > [data-anchor-page]'));
  const blocks = [...new Set(frames.filter(reaches).map((f) => f.closest('p')!))].filter((p) => !keep.has(p));
  for (const p of blocks) keep.add(p);
  const section = flow.querySelector<HTMLElement>(':scope > .note-section');
  if (!section || keep.has(section)) return { notes: [], blocks };
  const notes = (Array.from(section.children) as HTMLElement[]).filter((el) => el.matches('.note') && reaches(el));
  if (notes.length) for (const el of [section, ...notes]) keep.add(el);
  holders.add(section);
  return { notes, blocks };
}

/** Sizes the stand-in of an attached copy, at whatever scale it is drawn. */
export function alignStrip(copy: HTMLElement): void {
  const standIn = copy.querySelector<HTMLElement>('[data-strip-top]');
  const block = standIn?.nextElementSibling;
  if (!standIn || !block) return;
  // A copy not laid out yet (in a dialog about to open, a hidden tab) measures zero
  // everywhere: it is sized once it gets a box.
  if (!copy.getClientRects().length) {
    const seen = new ResizeObserver(() => {
      if (!copy.getClientRects().length) return;
      seen.disconnect();
      alignStrip(copy);
    });
    seen.observe(copy);
    return;
  }
  const box = copy.getBoundingClientRect();
  const scale = copy.offsetWidth ? box.width / copy.offsetWidth : 1;
  const now = (block.getBoundingClientRect().top - box.top) / (scale || 1);
  standIn.style.setProperty('height', `${Math.max(0, Number(standIn.dataset.stripTop) - now)}px`, 'important');
}

/**
 * The flow's top-level blocks reaching into [top, bottom) of the live paper, found by
 * bisection (they stand in document order), with the first one's paper top.
 */
export function flowRange(paper: HTMLElement, top: number, bottom: number): { blocks: HTMLElement[]; firstTop: number } {
  const flow = flowOf(paper);
  const kids = flow.children;
  const base = flow.offsetTop;
  const topOf = (el: HTMLElement) => base + el.offsetTop;
  // A block the review view hides has no box, so no place: the search asks the one before it.
  const drawn = (i: number) => (kids[i] as HTMLElement).offsetParent !== null;
  let lo = 0, hi = kids.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    let at = mid;
    while (at > lo && !drawn(at)) at--;
    const el = kids[at] as HTMLElement;
    if (!drawn(at) || topOf(el) + el.offsetHeight <= top) lo = mid + 1; else hi = mid;
  }
  const blocks: HTMLElement[] = [];
  for (let i = lo; i < kids.length; i++) {
    const el = kids[i] as HTMLElement;
    if (!drawn(i)) continue;
    if (topOf(el) >= bottom) break;
    blocks.push(el);
  }
  return { blocks, firstTop: blocks.length ? topOf(blocks[0]) : 0 };
}

/** The first block that starts on the page, else the one running into it from above. */
export function pageStartBlock(paper: HTMLElement, top: number, bottom: number): HTMLElement | null {
  const { blocks } = flowRange(paper, top, bottom);
  const base = flowOf(paper).offsetTop;
  const real = blocks.filter((el) => !el.matches('[data-page-break-spacer], [data-page-hole]'));
  return real.find((el) => base + el.offsetTop >= top) ?? real[0] ?? null;
}

/** One sheet as the editor lays it out, in unscaled document px. */
export type PageBox = { top: number; left: number; height: number; width: number; section: number };
