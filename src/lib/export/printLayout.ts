// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What File ▸ Print puts on paper: which of the editor's pages, in which order, how many
// to a sheet and where each sits on it. Pure, shared by the print preview and `printRaster`.
import { parsePageRange } from './pdfNav';

export type PrintPages = 'all' | 'current' | 'list';
export type PrintParity = 'all' | 'odd' | 'even';
export type PerSheet = 1 | 2 | 4;

export interface PrintSettings {
  pages: PrintPages;
  /** The typed range, such as "1-3, 5", read when `pages` is 'list'. */
  list: string;
  parity: PrintParity;
  reverse: boolean;
  perSheet: PerSheet;
  grayscale: boolean;
  /** Prints hidden text where the page lays it out (formatting marks on). */
  hiddenText: boolean;
}

export const DEFAULT_PRINT: PrintSettings = {
  pages: 'all', list: '', parity: 'all', reverse: false, perSheet: 1, grayscale: false, hiddenText: false,
};

/** The 0-based pages to print, ascending; null where the range names none, or the odd or
 *  even filter leaves none. Odd and even count the page numbers from 1, as printers do. */
export function printedPages(s: PrintSettings, count: number, current: number): number[] | null {
  let pages: number[] | null;
  if (s.pages === 'current') pages = [Math.min(count, Math.max(1, current)) - 1];
  else if (s.pages === 'list') pages = parsePageRange(s.list, count);
  else pages = Array.from({ length: count }, (_, i) => i);
  if (!pages) return null;
  if (s.parity !== 'all') pages = pages.filter((i) => (i % 2 === 0) === (s.parity === 'odd'));
  return pages.length ? pages : null;
}

/** The printed items (pages, then any comment pages) grouped into sheets, in print order:
 *  reversed, the stack comes out last sheet first, each sheet's pages still in reading order. */
export function sheetGroups(items: number, perSheet: PerSheet, reverse: boolean): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < items; i += perSheet) {
    out.push(Array.from({ length: Math.min(perSheet, items - i) }, (_, k) => i + k));
  }
  return reverse ? out.reverse() : out;
}

export type Rect = { x: number; y: number; width: number; height: number };
export interface SheetLayout { width: number; height: number; cells: Rect[] }

/** A sheet of the first printed page's paper and the cells its pages go into: two pages
 *  side by side on the paper turned, four in a grid on it as it is. */
export function sheetLayout(page: { width: number; height: number }, perSheet: PerSheet): SheetLayout {
  const { width, height } = page;
  if (perSheet === 1) return { width, height, cells: [{ x: 0, y: 0, width, height }] };
  if (perSheet === 2) {
    const w = height, h = width;
    const cells = w >= h
      ? [{ x: 0, y: 0, width: w / 2, height: h }, { x: w / 2, y: 0, width: w / 2, height: h }]
      : [{ x: 0, y: 0, width: w, height: h / 2 }, { x: 0, y: h / 2, width: w, height: h / 2 }];
    return { width: w, height: h, cells };
  }
  const cw = width / 2, ch = height / 2;
  return {
    width, height,
    cells: [0, 1, 2, 3].map((i) => ({ x: (i % 2) * cw, y: Math.floor(i / 2) * ch, width: cw, height: ch })),
  };
}

/** A page scaled to fit its cell whole and centred there. */
export function fitInCell(page: { width: number; height: number }, cell: Rect): Rect {
  const k = Math.min(cell.width / page.width, cell.height / page.height);
  const width = page.width * k, height = page.height * k;
  return { x: cell.x + (cell.width - width) / 2, y: cell.y + (cell.height - height) / 2, width, height };
}

/**
 * Lets a copy of a page that shows hidden text (the formatting marks were on, so the layout
 * holds it) keep it once the marks are taken off: the run and block classes that hide it go,
 * and a hiding style's element gets the shown run its rule spares (`styleSheet.ts`).
 */
export function keepHiddenText(root: HTMLElement, hidingStyles: { paragraph: string[]; character: string[] }): void {
  root.querySelectorAll('.pm-hidden, .pm-hidden-block, .pm-hidden-item')
    .forEach((el) => el.classList.remove('pm-hidden', 'pm-hidden-block', 'pm-hidden-item'));
  root.querySelectorAll('[data-hidden="true"]').forEach((el) => el.setAttribute('data-hidden', 'false'));
  const sel = [
    ...hidingStyles.paragraph.map((n) => `[data-style="${CSS.escape(n)}"]`),
    ...hidingStyles.character.map((n) => `[data-char-style="${CSS.escape(n)}"]`),
  ].join(',');
  if (!sel) return;
  root.querySelectorAll(sel).forEach((el) => {
    const keep = document.createElement('span');
    keep.setAttribute('data-hidden', 'false');
    el.appendChild(keep);
  });
}
