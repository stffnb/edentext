// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { RibbonCommand, Tab } from '../ribbon/commands';
import { zoomOf } from '../../storage/uiScale.svelte';
import { uiRtl } from '../../i18n/i18n.svelte';
import { shownPane, shownWindow } from './phoneBar';

// The island's Tools row shows one category at a time; they carry the ribbon's fixed tab
// names, so the command search says the same "where it lives" under both chromes.
export const CATEGORIES = ['home', 'insert', 'layout', 'references', 'review', 'view'] as const;
export type Category = (typeof CATEGORIES)[number];

export function isCategory(v: unknown): v is Category {
  return (CATEGORIES as readonly unknown[]).includes(v);
}

// Commands the island keeps somewhere other than the ribbon does: the category that
// holds them (null: a floating toolbar) and the control that opens their menu. The
// rest follow the ribbon's tab.
export const ISLAND_PLACE: Record<string, { tab: Category | null; via?: string }> = {
  indentLeft: { tab: 'layout', via: 'paragraphFields' },
  indentRight: { tab: 'layout', via: 'paragraphFields' },
  spaceBefore: { tab: 'layout', via: 'paragraphFields' },
  spaceAfter: { tab: 'layout', via: 'paragraphFields' },
  differentFirstPage: { tab: 'insert', via: 'hfOptions' },
  differentOddEven: { tab: 'insert', via: 'hfOptions' },
  hfTabs: { tab: 'insert', via: 'hfOptions' },
  // The island keeps emphasis marks as a button of their own, not in the text effects menu.
  emphasis: { tab: 'home' },
  // The island keeps dimming as a button of its own, not in the Focus button's menu.
  focusDim: { tab: 'view' },
  acceptAll: { tab: 'review', via: 'acceptMenu' },
  rejectAll: { tab: 'review', via: 'rejectMenu' },
  ...Object.fromEntries(['forward', 'backward', 'front', 'back'].map((o) => [`order-${o}`, { tab: null, via: 'orderMenu' }])),
  altText: { tab: null, via: 'altTextMenu' },
  'picture-originalSize': { tab: null, via: 'pictureSizeMenu' },
  // The picture's floating toolbar turns left with a button of its own.
  'picture-rotateLeft': { tab: null },
  'picture-rotation': { tab: null, via: 'pictureSizeMenu' },
  'picture-scale': { tab: null, via: 'pictureSizeMenu' },
  // The text box toolbar shows the line width, the text direction and the alignment as controls of their own.
  ...Object.fromEntries(['borderWidth', 'verticalText', 'verticalTextUp', 'textAlign-Top', 'textAlign-Middle', 'textAlign-Bottom'].map((id) => [id, { tab: null }])),
  // The picker itself, not a list in the ribbon's Spelling menu.
  spellLanguage: { tab: 'review' },
  // The fit modes sit in the status bar's zoom menu.
  zoomPageWidth: { tab: null, via: 'zoomMenu' },
  zoomWholePage: { tab: null, via: 'zoomMenu' },
  ...Object.fromEntries([
    'tableProperties', 'sort', 'tableFormula', 'tableToText', 'headerRow', 'repeatHeaderRow',
    'distributeColumns', 'distributeRows', 'autofitWindow', 'autofitContent', 'fixedColumnWidth',
    ...['cell', 'row', 'column', 'table'].map((k) => `tableSelect-${k}`),
  ].map((id) => [id, { tab: null, via: 'tableMore' }])),
  ...Object.fromEntries(['Top', 'Middle', 'Bottom'].flatMap((v) => ['Left', 'Center', 'Right'].map((h) => [`cellAlign-${v}${h}`, { tab: null, via: 'cellAlignMenu' }]))),
};

// The ribbon's Remove menu: the floating table toolbar shows its three entries as buttons;
// its Select menu is a submenu of the toolbar's More menu. The table's rarer switches and
// placement (split, number recognition, first column, row break, move, text direction,
// alignment, cell margins) stay in the context menu, Table Properties and the style gallery.
// A shape's exact size, angle and dash type, and a table's width, indent, row height and
// column width, are fields the compact frame and table toolbars have no room for (the table
// properties dialog in the More menu holds the table's).
// In front of or behind the text is the frame toolbar's wrap menu there, not its order menu.
// Quick Parts' save and manage rows: the island's button opens the AutoText dialog, which does both.
// The spell check's own switch is the ribbon's Spelling menu's; the picker has "No spell check".
// Sorting paragraphs is the ribbon's; the table toolbar's More menu sorts a table.
export const RIBBON_ONLY = new Set(['checkSpelling', 'customizeQuickAccess', 'customizeFavorites', 'backupSettings', 'restoreSettings', 'clipboardHistory', 'textLibrary', 'autoTextSave', 'autoTextManage', 'sortParagraphs', 'sort-asc', 'sort-desc', 'sort-options', 'order-textFront', 'order-textBehind', 'tableDelete', 'tableSelect', 'tableMove',
  'splitTable', 'numberRecognition', 'firstColumn', 'rowBreak', 'cellTextFlow', 'cellMargins',
  ...['textDirectionNone', 'textDirection', 'textDirectionUp'].map((k) => `cellTextFlow-${k}`),
  ...['Left', 'Center', 'Right'].map((k) => `tableAlign-${k}`),
  ...['rowUp', 'rowDown', 'columnLeft', 'columnRight'].map((k) => `tableMove-${k}`),
  'shapeWidth', 'shapeHeight', 'shapeRotation', 'borderDash', 'tableWidth', 'tableIndent', 'rowHeight', 'columnWidth',
  'pictureCorrections', 'pictureTransparency', 'picture-brightness', 'picture-contrast', 'picture-transparency', 'picture-colorMode', 'picture-borderColor', 'picture-borderWidth', 'picture-borderDash', 'picture-shadow',
  'shapeGradient', 'shapeAltText', 'shapeTextDirection', 'shapeAlignText', 'shapeFlip-flipVertical', 'shapeFlip-flipHorizontal', 'shapeArrows', 'shapeTransparency', 'shapeShadow', 'shapePadding', 'shapeGrow']);

/** The control that opens a command's menu in the island, if it sits in one: a style
 *  in the first row's gallery, an alignment or text direction in the alignment menu. */
export function islandVia(cmd: RibbonCommand): string | undefined {
  if (cmd.id in ISLAND_PLACE) return ISLAND_PLACE[cmd.id].via;
  if (cmd.id.startsWith('style-')) return 'styleGallery';
  if (cmd.id.startsWith('align-') || cmd.id.startsWith('textDir-')) return 'alignMenu';
  if (cmd.id.startsWith('tableDelete-')) return undefined;
  return cmd.via;
}

/** The category a ribbon tab's command lands in; null for a contextual tab, whose
 *  controls ride the floating toolbars instead. */
export function categoryOf(tab: Tab): Category | null {
  return isCategory(tab) ? tab : null;
}

// A frame's toolbar sits above the frame, so one at the top of the pane would hide under
// its sticky ruler or out of the pane, under the ribbon: it moves down to the first line
// the pane shows (over the frame's top), probing what lies at its left edge; null, too far.
function belowChrome(node: HTMLElement, r: { top: number; left: number; right: number; height: number }): number | null {
  const pane = node.closest('.editor');
  if (!pane || typeof document.elementsFromPoint !== 'function') return 0;
  const x = Math.max(r.left, 0) + 4;
  const hidden = (y: number) => {
    const hit = document.elementsFromPoint(x, y).find((el) => !node.contains(el));
    return !hit || !pane.contains(hit) || !!hit.closest('.ruler');
  };
  let y = r.top;
  while (y < r.top + 400 && y < window.innerHeight && hidden(y)) y += 2;
  if (y >= r.top + 400) return null;
  // Nor over the sticky ruler, which it would cover.
  const ruler = pane.querySelector('.ruler')?.getBoundingClientRect();
  if (ruler && ruler.height && y < ruler.bottom && y + r.height > ruler.top && x >= ruler.left && x <= ruler.right) y = ruler.bottom + 2;
  return y - r.top;
}

/** A height range in the pane's scrolled content, px. */
export type Span = { top: number; bottom: number };
/** Where a toolbar is put, and what it stays off there: the first of `clear` it can. `placed`: it stands as it is. */
export type Placing = { left: number; top: number; clear?: Span[]; frame?: Span; placed?: boolean };

// How far down a frame's toolbar goes that has no room above the frame, or stands on the
// header's or footer's bar there: past that bar, below the frame, else inside it under its grip.
function offFrame(node: HTMLElement, r: DOMRect, chrome: number, frame: Span): number {
  const pane = node.closest('.editor');
  if (!pane) return chrome;
  const box = pane.getBoundingClientRect(), origin = box.top - pane.scrollTop;
  const bar = pane.querySelector('.hf-bar')?.getBoundingClientRect();
  // A line to spare: the bar moves by one as the zone's last line fills, the toolbar must not.
  const free = (top: number) => !bar || top >= bar.bottom || top + r.height + 24 <= bar.top || r.left >= bar.right || r.right <= bar.left;
  const shown = (top: number) => belowChrome(node, { top, left: r.left, right: r.right, height: r.height }) === 0;
  if (!chrome && free(r.top)) return 0;
  const over = bar ? bar.top - 6 - r.height : r.top;
  if (!chrome && over <= r.top && shown(over)) return over - r.top;
  const under = origin + frame.bottom + 6, past = free(under) ? under : bar!.bottom + 6;
  if (past + r.height <= Math.min(box.bottom, window.innerHeight) && shown(past)) return past - r.top;
  const grip = 40;
  return Math.max(r.top + chrome, origin + frame.top + grip) - r.top;
}

// Down (or up) from `down` to a place that leaves the caret's cell free, or else its line.
function offCaret(node: HTMLElement, r: DOMRect, down: number, clear: Span[]): number {
  const pane = node.closest('.editor');
  if (!pane) return down;
  const box = pane.getBoundingClientRect();
  const origin = box.top - pane.scrollTop;
  for (const span of clear) {
    const [top, bottom] = [origin + span.top, origin + span.bottom];
    if (r.top + down >= bottom || r.bottom + down <= top) return down;
    if (bottom + 6 + r.height <= box.bottom) return bottom + 6 - r.top;
    const above = top - 6 - r.height;
    if (belowChrome(node, { top: above, left: r.left, right: r.right, height: r.height }) === 0) return above - r.top;
  }
  return down;
}

/** A place in the pane's scrolled content, px. */
export type Spot = { left: number; top: number };

// Where the tab of an object's bar stands (client px): beside its top, left or `right`
// of it, on the other side where text runs beside the object on that one alone. For a `finger`
// clear of the handle at a low table's corner, which it takes from some way off.
export function besideObject(r: DOMRect, right: boolean, finger: boolean): Spot {
  const size = (finger ? 28 : 20) * zoomOf(document.querySelector('.ui-zoom') ?? document.body);
  const top = Math.min(r.top + 2, finger ? r.bottom - size - 22 : Infinity);
  const taken = (left: number) => document.elementsFromPoint(left + size / 2, top + size / 2).some((el) => {
    if (!el.matches('.tiptap :is(p, h1, h2, h3, h4, h5, h6, pre)')) return false;
    const text = document.createRange();
    text.selectNodeContents(el);
    return [...text.getClientRects()].some((q) => q.left < left + size && q.right > left && q.top < top + size && q.bottom > top);
  });
  const sides = [r.left - 8 - size, r.right + 8];
  if (right) sides.reverse();
  return { left: sides.find((left) => !taken(left)) ?? sides[0], top };
}

// The island clips its overflow sideways, so a panel near the window's edge would be cut
// off: it slides back inside, keeping 8px to the edge. A changed parameter places it again.
export function keepInView(node: HTMLElement, at?: Placing) {
  const pane = node.closest('.editor');
  // The scroll offset a toolbar moved under the chrome was placed at; null, in its own place.
  let pushedAt: number | null = null;
  function place() {
    node.style.translate = '';
    pushedAt = null;
    if (at?.placed) return;
    const r = node.getBoundingClientRect();
    const over = r.right - (window.innerWidth - 8);
    const shift = over > 0 ? -Math.min(over, Math.max(0, r.left - 8)) : Math.max(0, 8 - r.left);
    const moved = new DOMRect(r.left + shift, r.top, r.width, r.height);
    const chrome = at?.frame ? offFrame(node, moved, belowChrome(node, moved) ?? 0, at.frame) : belowChrome(node, r) ?? 0;
    pushedAt = chrome && pane ? pane.scrollTop : null;
    const down = at?.clear ? offCaret(node, r, chrome, at.clear) : chrome;
    if (shift || down) node.style.translate = `${shift / zoomOf(node)}px ${down / zoomOf(node)}px`;
  }
  // Once more a frame after a resize: the page's own layout settles after the event.
  const resized = () => { place(); requestAnimationFrame(place); };
  // Scrolled back up, a toolbar that had moved down returns towards its own place.
  const scrolled = () => { if (pushedAt !== null && pane!.scrollTop < pushedAt) place(); };
  place();
  // The open zone's bar moves as the zone grows, after the frame in it has been measured.
  const zone = at?.frame && typeof ResizeObserver === 'function' ? pane?.querySelector('.hf-active') : null;
  const grown = zone ? new ResizeObserver(() => place()) : null;
  if (zone) grown!.observe(zone);
  window.addEventListener('resize', resized);
  pane?.addEventListener('scroll', scrolled, { passive: true });
  return {
    update(next?: Placing) {
      if (JSON.stringify(next) === JSON.stringify(at)) return;
      at = next;
      place();
    },
    destroy() {
      grown?.disconnect();
      window.removeEventListener('resize', resized);
      pane?.removeEventListener('scroll', scrolled);
    },
  };
}

// A panel of a floating toolbar that the pane would cut off goes into the top layer: below its
// button, above it or beside the nearer edge, whole on the screen, or scrolling where too tall.
export function fitPanel(node: HTMLElement) {
  const pane = node.closest<HTMLElement>('.editor'), anchor = node.parentElement;
  const kept = keepInView(node);
  if (!pane || !anchor) return kept;
  let lifted = false;
  function place() {
    if (!lifted) {
      const r = node.getBoundingClientRect(), seen = shownPane(pane!);
      if (r.left >= seen.left - 1 && r.right <= seen.right + 1 && r.top >= seen.top - 1 && r.bottom <= seen.bottom + 1) return;
      kept.destroy();
      lifted = true;
      node.popover = 'manual';
      Object.assign(node.style, { translate: 'none', position: 'fixed', margin: '0' });
      node.showPopover();
    }
    const z = zoomOf(node), a = anchor!.getBoundingClientRect(), seen = shownWindow(), gap = 3, edge = 8;
    const [left, top, right, bottom] = [seen.left + edge, seen.top + edge, seen.right - edge, seen.bottom - edge];
    Object.assign(node.style, { maxWidth: `${(right - left) / z}px`, maxHeight: `${(bottom - top) / z}px` });
    if (node.scrollHeight > node.clientHeight + 1) node.style.overflowY = 'auto';
    const w = node.offsetWidth * z, h = node.offsetHeight * z;
    const x = uiRtl() === node.classList.contains('right') ? a.left : a.right - w;
    const y = a.bottom + gap + h <= bottom ? a.bottom + gap : a.top - gap - h >= top ? a.top - gap - h : bottom - h;
    node.style.inset = `${Math.max(top, y) / z}px auto auto ${Math.max(left, Math.min(x, right - w)) / z}px`;
  }
  place();
  // The bar moves with its object, and a phone's bar finds itself a new place.
  const moved = new MutationObserver(place), bar = node.closest('.ui-zoom');
  if (bar) moved.observe(bar, { attributes: true, attributeFilter: ['style'] });
  const grown = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
  grown?.observe(node);
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  for (const e of ['resize', 'scroll']) window.visualViewport?.addEventListener(e, place);
  return {
    destroy() {
      if (!lifted) kept.destroy();
      moved.disconnect();
      grown?.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      for (const e of ['resize', 'scroll']) window.visualViewport?.removeEventListener(e, place);
    },
  };
}

// A floating toolbar keeps the editor's selection by refusing a press its focus, but a field
// needs it: a list would not open, a box would take no caret. `also` adds what else needs it.
export function keepEditorFocus(e: MouseEvent, also = ''): void {
  if (!(e.target as HTMLElement).closest(`input, select, textarea${also}`)) e.preventDefault();
}
