// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Tables from a spreadsheet, a word processor or a web page: their cell formats, lines and
// widths in the shape the schema reads, before `localPastedHtml` hands the HTML on.
import { normalizeColor } from '../utils/color';
import type { RuleSide } from './extensions/tableCellBorders';

const SIDES = [['borderTop', 'top'], ['borderRight', 'right'], ['borderBottom', 'bottom'], ['borderLeft', 'left']] as const;
const LINES: Record<string, string> = { double: 'double', dotted: 'dotted', dashed: 'dashed' };
const WIDTH_PT: Record<string, number> = { thin: 0.75, medium: 1.5, thick: 2.25 };
const PT_PER: Record<string, number> = { px: 0.75, pt: 1, pc: 12, in: 72, cm: 72 / 2.54, mm: 72 / 25.4 };
const lengthPt = (value: string): number | null => {
  const m = /^([\d.]+)(px|pt|pc|in|cm|mm)$/i.exec(value.trim());
  return m ? Number(m[1]) * PT_PER[m[2].toLowerCase()] : null;
};

// Excel's own line kinds, which a CSS parser drops with the whole declaration.
const knownLines = (css: string) => css.replace(/\bhairline\b/gi, 'solid').replace(/\bdot(?:-dot)?-dash(?:-slanted)?\b/gi, 'dashed');

/** Excel keeps a cell's format in its class (`.xl65`), the style block saying what that is:
 *  each cell gets its class's declarations under its own. True = any. */
export function sheetClasses(doc: Document): boolean {
  const css = Array.from(doc.querySelectorAll('style'), (s) => s.textContent ?? '').join('\n');
  const rules = new Map(Array.from(css.matchAll(/\.(xl\d+)\s*\{([^}]*)\}/g), ([, name, body]) => [name, body.replace(/\s+/g, ' ')]));
  const cells = Array.from(doc.querySelectorAll<HTMLElement>('td[class], th[class]')).filter((c) => rules.has(c.className));
  for (const cell of cells) cell.setAttribute('style', knownLines(`${rules.get(cell.className)}; ${cell.getAttribute('style') ?? ''}`));
  return cells.length > 0;
}

type Line = string | null; // the border attribute's value, null where the side states none

function lineOf(el: HTMLElement, side: string): Line {
  const style = el.style.getPropertyValue(`border-${side}-style`);
  if (!style || /^(none|hidden|initial|unset|revert)$/.test(style)) return null;
  const width = el.style.getPropertyValue(`border-${side}-width`);
  // Word rounds a hairline up for browsers and keeps the real width beside it.
  const real = new RegExp(`mso-border(?:-${side})?-alt:[^;]*?([\\d.]+)pt`, 'i').exec(el.getAttribute('style') ?? '');
  const pt = (real && Number(real[1])) || (WIDTH_PT[width] ?? lengthPt(width) ?? WIDTH_PT.medium);
  if (!(pt > 0)) return null;
  const color = normalizeColor(el.style.getPropertyValue(`border-${side}-color`));
  return `${Math.round(Math.min(pt, 12) * 100) / 100}pt ${LINES[style] ?? 'solid'} ${color && /^#[0-9A-F]{6}$/.test(color) ? color : '#000000'}`;
}

/** The table's cells by row and column, a spanning one in each place it covers. */
function gridOf(table: HTMLTableElement): HTMLTableCellElement[][] {
  const grid: HTMLTableCellElement[][] = Array.from(table.rows, () => []);
  Array.from(table.rows).forEach((row, r) => {
    let c = 0;
    for (const cell of Array.from(row.cells)) {
      while (grid[r][c]) c++;
      for (let y = r; y < Math.min(grid.length, r + (cell.rowSpan || 1)); y++) {
        for (let x = c; x < c + Math.min(cell.colSpan || 1, 1000); x++) grid[y][x] = cell;
      }
    }
  });
  return grid;
}

/** The lines a table states, on its cells; one that states them has no grid beside them,
 *  one saying nothing of lines keeps the editor's. */
function tableLines(table: HTMLTableElement, grid: HTMLTableCellElement[][]): boolean {
  const cells = [...new Set(grid.flat())];
  const framed = Number(table.getAttribute('border') ?? 0) > 0;
  const states = (el: HTMLElement) => /(?:^|;)\s*border(?!-(?:collapse|spacing|radius))/i.test(el.getAttribute('style') ?? '');
  if (!table.hasAttribute('border') && !cells.some(states) && !lineOf(table, 'top')) return false;
  const lines = new Map(cells.map((cell) => [cell, Object.fromEntries(SIDES.map(([side, css]) => [side, lineOf(cell, css)])) as Record<RuleSide, Line>]));
  // Neighbours share a line, which either of the two may state.
  const share = (a: HTMLTableCellElement | undefined, sideA: RuleSide, b: HTMLTableCellElement | undefined, sideB: RuleSide) => {
    if (!a || !b || a === b) return;
    const one = lines.get(a)!, two = lines.get(b)!;
    one[sideA] ??= two[sideB];
    two[sideB] ??= one[sideA];
  };
  grid.forEach((row, r) => row.forEach((cell, c) => {
    share(cell, 'borderRight', row[c + 1], 'borderLeft');
    share(cell, 'borderBottom', grid[r + 1]?.[c], 'borderTop');
    if (!r) lines.get(cell)!.borderTop ??= lineOf(table, 'top');
    if (r === grid.length - 1) lines.get(cell)!.borderBottom ??= lineOf(table, 'bottom');
    if (!c) lines.get(cell)!.borderLeft ??= lineOf(table, 'left');
    if (c === row.length - 1) lines.get(cell)!.borderRight ??= lineOf(table, 'right');
  }));
  for (const [cell, own] of lines) {
    // `border="1"` rules every cell that says nothing itself.
    if (framed && !states(cell)) continue;
    for (const [side, css] of SIDES) cell.setAttribute(`data-border-${css}`, own[side] ?? 'none');
  }
  return true;
}

const statedPt = (el: HTMLElement): number | null => {
  const css = lengthPt(el.style.width), attr = el.getAttribute('width')?.trim() ?? '';
  return css || (/^\d+(\.\d+)?$/.test(attr) && Number(attr) ? Number(attr) * PT_PER.px : null);
};

/** The columns' stated widths, as a `col` each; with every one known, a table narrower than
 *  the line (`roomPx`) keeps its width. */
function tableWidths(table: HTMLTableElement, grid: HTMLTableCellElement[][], roomPx: number | undefined): boolean {
  const count = Math.max(0, ...grid.map((row) => row.length));
  const cols = Array.from(table.querySelectorAll<HTMLElement>(':scope > colgroup, :scope > colgroup > col, :scope > col'))
    .filter((c) => c.tagName === 'COL' || !c.firstElementChild);
  let widths = cols.map(statedPt), added = false;
  if (widths.length !== count || widths.includes(null)) {
    // A word processor states them on the cells of a row instead.
    const row = grid.find((r) => r.length === count && new Set(r).size === count && r.every(statedPt));
    if (!row) return false;
    widths = row.map(statedPt);
  }
  if (cols.length !== count || cols.some((c) => c.tagName !== 'COL')) {
    for (const old of Array.from(table.querySelectorAll(':scope > colgroup, :scope > col'))) old.remove();
    const group = table.ownerDocument.createElement('colgroup');
    for (const pt of widths) group.appendChild(table.ownerDocument.createElement('col')).setAttribute('width', String(Math.max(1, Math.round(pt! / PT_PER.px))));
    table.prepend(group);
    added = true;
  }
  const px = widths.reduce<number>((sum, pt) => sum + pt! / PT_PER.px, 0);
  if (!roomPx || roomPx - px < 2 || /%$/.test(table.style.width || (table.getAttribute('width') ?? '')) || table.style.marginLeft || table.style.marginRight) return added;
  const cm = Math.round(((roomPx - px) * 2.54 / 96) * 1000) / 1000;
  const rtl = table.closest('[dir]')?.getAttribute('dir')?.toLowerCase() === 'rtl';
  table.style[rtl ? 'marginLeft' : 'marginRight'] = `${cm}cm`;
  return true;
}

/** The leading rows a foreign table heads itself with, in a `<thead>` or all of `<th>` and
 *  with the rows a spanning one of them covers, repeat as in any other. True = some. */
export function tableHeads(table: HTMLTableElement, grid = gridOf(table)): boolean {
  const heads = (r: number) => table.rows[r].parentElement?.tagName === 'THEAD' || (grid[r].length > 0 && grid[r].every((cell) => cell.tagName === 'TH'));
  let n = 0;
  while (n < grid.length && (heads(n) || (n > 0 && grid[n].some((cell) => grid[n - 1].includes(cell))))) n++;
  if (!n || n >= grid.length || table.hasAttribute('data-repeat-header')) return false;
  table.setAttribute('data-repeat-header', String(n));
  return true;
}

const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, pre, div, ul, ol, table, blockquote, hr';
const alignOf = (el: HTMLElement): string => el.style.textAlign || (el.getAttribute('align') ?? '').toLowerCase();

/** A cell's alignment goes to the text in it: its own, its row's or its table's. A `<th>` is
 *  bold and centred as browsers and word processors show it, where neither the cell, those
 *  around it nor the page's rules for `th` say another. True = any. */
function cellLooks(table: HTMLTableElement, grid: HTMLTableCellElement[][]): boolean {
  const css = Array.from(table.ownerDocument.querySelectorAll('style'), (s) => s.textContent ?? '').join('\n');
  const rules = Array.from(css.matchAll(/([^{}]*)\{([^{}]*)\}/g)).filter(([, names]) => /(^|[\s,>])th\b/i.test(names)).map(([, , body]) => body).join(';');
  let changed = false;
  for (const cell of new Set(grid.flat())) {
    const head = cell.tagName === 'TH' && !cell.hasAttribute('data-plain'), row = cell.parentElement as HTMLElement;
    const bold = head && !cell.style.fontWeight && !row.style.fontWeight && !/\bfont(-weight)?\s*:/i.test(rules);
    if (head && /^(normal|400)$/.test(cell.style.fontWeight)) cell.style.fontWeight = ''; // The text's own default.
    const stated = [cell, row, row.parentElement as HTMLElement, table].map(alignOf).find(Boolean) ?? (head && !/\btext-align\s*:/i.test(rules) ? 'center' : '');
    const align = stated === 'end' ? 'right' : /(center|right|justify)$/.exec(stated)?.[0];
    if (!align && !bold) continue;
    const inCell = (el: Element) => el.closest('td, th') === cell;
    // Text straight in the cell or a box of it gets a paragraph to carry both.
    for (const box of [cell, ...Array.from(cell.querySelectorAll<HTMLElement>('div, li')).filter(inCell)]) {
      if (!box.textContent?.trim() || Array.from(box.children).some((c) => c.matches(BLOCKS))) continue;
      const p = table.ownerDocument.createElement('p');
      p.append(...Array.from(box.childNodes));
      box.append(p);
    }
    for (const block of Array.from(cell.querySelectorAll<HTMLElement>('p, h1, h2, h3, h4, h5, h6')).filter(inCell)) {
      if (bold && block.textContent?.trim()) {
        const strong = table.ownerDocument.createElement('strong');
        strong.append(...Array.from(block.childNodes));
        block.append(strong);
        changed = true;
      }
      if (!align) continue;
      let own = '';
      for (let el: HTMLElement | null = block; el && el !== cell && !own; el = el.parentElement) own = alignOf(el);
      if (!own) { block.style.textAlign = align; changed = true; }
    }
  }
  return changed;
}

/** Each table's header rows and cells, lines and widths as it states them; cells going into a table
 *  (`inTable`) keep that one's lines. True = any. */
export function pastedTables(doc: Document, room?: () => number, inTable = false): boolean {
  let changed = false;
  for (const table of Array.from(doc.querySelectorAll('table'))) {
    const grid = gridOf(table);
    if (!grid.length) continue;
    const nested = !!table.parentElement?.closest('table');
    changed = tableHeads(table, grid) || changed;
    changed = cellLooks(table, grid) || changed;
    changed = (!inTable && tableLines(table, grid)) || changed;
    changed = tableWidths(table, grid, nested ? undefined : room?.()) || changed;
  }
  return changed;
}
