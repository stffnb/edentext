// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Web view lays the text out as wide as the window, but a size that is stored is the page's.
// What reads a width off the screen to store it adds what these say.

const num = (cs: CSSStyleDeclaration, name: string) => parseFloat(cs.getPropertyValue(name)) || 0;
const textWidth = (el: HTMLElement) => {
  const cs = getComputedStyle(el);
  return el.clientWidth - num(cs, 'padding-left') - num(cs, 'padding-right');
};

/** How much wider (px, less than 0 where narrower) the box `el` stands in is on the page
 *  than web view shows it; 0 in any other view and in a text box, which has its own width. */
export function pageRoomExtra(el: Element | null | undefined): number {
  const paper = el?.closest('.paper[data-view="web"]');
  const box = paper && el!.closest<HTMLElement>('td, th, .textbox-content, .columns-node, .tiptap');
  if (!box || box.matches('.textbox-content')) return 0;
  const table = box.matches('td, th') ? box.closest('table') : null;
  if (table) return table.offsetWidth ? (box.offsetWidth / table.offsetWidth) * (pageTableWidth(table) - table.offsetWidth) : 0;
  if (box.matches('.columns-node')) return pageRoomExtra(box.parentElement) / (parseInt(getComputedStyle(box).columnCount) || 1);
  const cs = getComputedStyle(paper!), shown = textWidth(box);
  const page = num(cs, '--user-page-width') - num(cs, '--user-margin-left') - num(cs, '--user-margin-right');
  return page > 0 && shown > 0 ? page - shown : 0;
}

/** The width (px) a table has on the page. */
export function pageTableWidth(table: HTMLElement): number {
  const wrapper = table.parentElement!, cs = getComputedStyle(wrapper);
  const width = num(cs, 'width');
  if (!width || !wrapper.closest('.paper[data-view="web"]')) return width;
  // A phone shows no margins wider than half the screen (editor.css).
  const sides = num(cs, '--table-sides'), most = num(cs, '--web-text') / 2;
  return Math.max(1, width + pageRoomExtra(wrapper) - (most ? Math.max(0, sides - most) : 0));
}

/** The table's own margins on its wrapper, as `css` and as numbers for editor.css. */
export function setSideMargins(wrapper: HTMLElement, leftPx: number, rightPx: number, css: [string, string]): void {
  wrapper.style.marginLeft = css[0];
  wrapper.style.marginRight = css[1];
  const sides = Math.round((leftPx + rightPx) * 100) / 100;
  if (sides > 0) {
    wrapper.style.setProperty('--table-left', String(leftPx));
    wrapper.style.setProperty('--table-right', String(rightPx));
    wrapper.style.setProperty('--table-sides', String(sides));
  } else for (const v of ['--table-left', '--table-right', '--table-sides']) wrapper.style.removeProperty(v);
}

/** `read` with the wrappers of `tables` as wide as on the page, their content laid out so. */
export function laidOutOnPage<T>(tables: HTMLElement[], read: () => T): T {
  if (!tables[0]?.closest('.paper[data-view="web"]')) return read();
  const widths = tables.map(pageTableWidth);
  const styled = tables.flatMap((el) => [el.parentElement!, el]);
  const kept = styled.map((el) => el.getAttribute('style'));
  tables.forEach((el, i) => {
    el.parentElement!.style.width = `${widths[i]}px`;
    el.parentElement!.style.setProperty('--web-text', '100000');
    el.style.minWidth = '0';
  });
  try { return read(); } finally {
    styled.forEach((el, i) => (kept[i] == null ? el.removeAttribute('style') : el.setAttribute('style', kept[i]!)));
  }
}
