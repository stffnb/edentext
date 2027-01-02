// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// One open menu at a time, keyed by a string id. Opening any ribbon menu closes
// whichever was open, so no control has to know about its siblings.

import { uiRtl } from '../../i18n/i18n.svelte';
import { zoomOf } from '../../storage/uiScale.svelte';
import { viewHeight } from '../../utils/visibleHeight';

let current = $state<string | null>(null);

export function openMenu(): string | null {
  return current;
}

export function isMenuOpen(id: string): boolean {
  return current === id;
}

export function toggleMenu(id: string): void {
  current = current === id ? null : id;
}

export function showMenu(id: string): void {
  current = id;
}

export function closeMenu(): void {
  current = null;
}

// A command run from a button elsewhere (quick access bar, Favorites tab) opens its panel at that
// button: until the next press or key, a panel mounting in the ribbon belongs to it.
let lender: HTMLElement | null = null;
let pressed: HTMLElement | null = null;
const lent = new WeakMap<HTMLElement, HTMLElement>();
const panelAt = new WeakMap<HTMLElement, HTMLElement>();

export function lendAnchor(button: HTMLElement): void {
  lender = button;
  pressed = null;
  const end = (e: Event) => {
    // Seen ahead of the panel's own listeners, which close it on this press.
    if (button.contains(e.target as Node) && panelOf(button)) pressed = button;
    window.removeEventListener('pointerdown', end, true);
    window.removeEventListener('keydown', end, true);
    if (lender === button) lender = null;
  };
  window.addEventListener('pointerdown', end, true);
  window.addEventListener('keydown', end, true);
}

/** The open panel a command run from `button` brought up. */
export function panelOf(button: HTMLElement): HTMLElement | null {
  const panel = panelAt.get(button);
  return panel?.isConnected && (!panel.popover || panel.matches(':popover-open')) ? panel : null;
}

/** A modeless window shown just now: placed at the button elsewhere it was opened from, and
 *  closed by that button; opened otherwise it keeps `pos`, where it was dragged to. */
export function windowPlace(win: HTMLElement, pos: { left: number; top: number } | null): { left: number; top: number } | null {
  if (!lender) return lent.delete(win) ? null : pos;
  const { box, bottom } = pickerAnchor(null)!;
  lent.set(win, lender);
  panelAt.set(lender, win);
  const { width, height } = win.getBoundingClientRect();
  const z = zoomOf(win);
  const left = uiRtl() ? box.right - width : box.left;
  return {
    left: Math.max(8, Math.min(left, window.innerWidth - width - 8)) / z,
    top: Math.max(8, Math.min(bottom + 3, viewHeight() - height - 8)) / z,
  };
}

/** Closes the window `button` opened, as Escape in it does, which gives the text the keys back;
 *  a panel closes on the press by itself. */
export function closePanel(button: HTMLElement): void {
  panelOf(button)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
}

/** Whether the press now on `button` found its panel open, and so only closes it. */
export const pressCloses = (button: HTMLElement): boolean => pressed === button || !!panelOf(button);

/** Makes `panel` that of the button elsewhere its command was run from, if there is one. */
export function borrowAnchor(panel: HTMLElement): void {
  if (!lender || lent.has(panel) || panelOf(lender)?.contains(panel)) return;
  lent.set(panel, lender);
  panelAt.set(lender, panel);
  // Its own control may be in a tab rendered out of sight.
  panel.style.visibility = 'visible';
}

/** For a picker that places its own panel: the box to put it at and the height it starts from,
 *  below the whole band, or at the button elsewhere the command was run from. */
export function pickerAnchor(own: HTMLElement | null | undefined): { box: DOMRect; bottom: number } | null {
  const box = (lender ?? own)?.getBoundingClientRect();
  if (!box) return null;
  const band = (lender ?? own)?.closest('.ribbon-body')?.getBoundingClientRect();
  return { box, bottom: Math.max(box.bottom, band?.bottom ?? 0) };
}

/** Such a panel in the top layer; attach to a `popover="manual"`. */
export function topLayer(panel: HTMLElement): void {
  panel.showPopover();
  borrowAnchor(panel);
}

const anchorOf = (panel: HTMLElement): HTMLElement | null => {
  const button = lent.get(panel);
  return button?.isConnected ? button : panel.parentElement;
};

// A panel drops below the whole band, not just below its own button: opened
// inside the band it would cover the controls and group labels underneath.
// A panel taller than the room below scrolls rather than running off the window.
// Viewport coordinates go into the style in the panel's own, zoomed pixels.
function dropBelow(anchor: DOMRect, panel: HTMLElement): void {
  const z = zoomOf(panel);
  const band = (lent.get(panel) ?? panel).closest('.ribbon-body')?.getBoundingClientRect();
  let top = Math.max(anchor.bottom, band?.bottom ?? 0) + 3;
  // One with submenus cannot scroll (global.css), so it rises over the band instead.
  if (panel.querySelector(':scope > .rb-sub-wrap')) top = Math.max(8, Math.min(top, viewHeight() - panel.scrollHeight * z - 8));
  panel.style.top = `${top / z}px`;
  panel.style.maxHeight = `${(viewHeight() - top - 8) / z}px`;
  panel.style.overflowY = 'auto';
}

// Pins a panel's start edge to its anchor's (`right`: the end edges), kept inside the
// window. Start is the left edge, or the right one in a right-to-left interface.
function pinInline(anchor: DOMRect, panel: HTMLElement, align: 'left' | 'right' = 'left'): void {
  const z = zoomOf(panel);
  const rtl = uiRtl();
  const [start, end] = rtl ? (['right', 'left'] as const) : (['left', 'right'] as const);
  const startGap = rtl ? window.innerWidth - anchor.right : anchor.left;
  const endGap = rtl ? anchor.left : window.innerWidth - anchor.right;
  // Its full width shows only at the window's edge: what stands further in is squeezed.
  panel.style[end] = 'auto';
  panel.style[start] = '0px';
  const most = window.innerWidth - panel.offsetWidth * z - 8;
  if (align === 'right') {
    panel.style[start] = 'auto';
    panel.style[end] = `${Math.max(8, Math.min(endGap, most)) / z}px`;
  } else {
    panel.style[start] = `${Math.max(8, Math.min(startGap, most)) / z}px`;
  }
}

// The ribbon band clips its own overflow, so a panel inside it has to leave the
// flow: this pins the menu under its wrapper in viewport coordinates and keeps it
// inside the window. Attach to the panel; its parent is the anchor.
export function anchored(node: HTMLElement, align: 'left' | 'right' = 'left') {
  borrowAnchor(node);
  function place() {
    const anchor = anchorOf(node);
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    node.style.position = 'fixed';
    dropBelow(r, node);
    pinInline(r, node, align);
  }
  place();
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  return {
    destroy() {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    },
  };
}

// A reused picker positions its panel against its own trigger, so the band clips
// it to a sliver. Attach to the band: whatever panel opens inside gets the same
// pinning `anchored` gives the ribbon's own menus, with no prop threading.
export function pinPanels(node: HTMLElement) {
  let panel: HTMLElement | null = null;

  function place() {
    const anchor = panel?.isConnected ? anchorOf(panel) : null;
    if (!panel || !anchor) return void (panel = null);
    const r = anchor.getBoundingClientRect();
    panel.style.position = 'fixed';
    // A push into view it got at its own place does not belong to this one.
    panel.style.translate = '';
    dropBelow(r, panel);
    pinInline(r, panel);
  }

  // Only what a picker just mounted, so a permanently absolute element in the
  // band (the hidden file input) is never mistaken for a panel.
  function classify(records: MutationRecord[]) {
    for (const record of records) {
      for (const added of record.addedNodes) {
        if (!(added instanceof HTMLElement)) continue;
        if (getComputedStyle(added).position !== 'absolute') continue;
        panel = added;
        borrowAnchor(added);
        return place();
      }
    }
  }

  // Reading a position computes the style of the whole document, and the band rebuilds
  // its galleries whenever one is opened — 300 ms there, for 40 buttons and no panel.
  // A panel mounts from a click in the band; the rest waits for the style to be there.
  let acted = -Infinity;
  const act = () => { acted = performance.now(); };
  const observer = new MutationObserver((records) => {
    if (lender || performance.now() - acted < 1000) classify(records);
    else setTimeout(() => classify(records), 0);
  });
  observer.observe(node, { childList: true, subtree: true });
  node.addEventListener('pointerdown', act, true);
  node.addEventListener('keydown', act, true);
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  return {
    destroy() {
      observer.disconnect();
      node.removeEventListener('pointerdown', act, true);
      node.removeEventListener('keydown', act, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    },
  };
}

// Closes the menu on Escape or when a mousedown lands outside `node`. Attach to the element
// wrapping a trigger and its panel, and name the menu it owns: every wrapper sees
// every mousedown, so without the id each would close a sibling's open menu — and
// the panel would be gone before the click on one of its rows ever fired. The ribbon and
// the floating toolbar may both hold a menu of one id; a click inside either keeps it open.
const owners = new Map<string, Set<HTMLElement>>();

export function clickOutside(node: HTMLElement, id?: string) {
  if (id !== undefined) owners.set(id, (owners.get(id) ?? new Set()).add(node));
  const inside = (e: Event) => id !== undefined && [...owners.get(id)!].some((n) => n.contains(e.target as Node));
  const handle = popover(node, () => {
    if (id === undefined || isMenuOpen(id)) closeMenu();
  }, inside);
  return {
    destroy() {
      handle.destroy();
      if (id !== undefined) owners.get(id)?.delete(node);
    },
  };
}

// Runs `close` on a mousedown outside `node` and on Escape anywhere: WebKit does not
// focus a clicked button, so a key handler on a trigger or its panel never gets the key.
export function popover(node: HTMLElement, close: () => void, inside = (e: Event) => node.contains(e.target as Node)) {
  const onDown = (e: MouseEvent) => { if (!inside(e)) close(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  window.addEventListener('mousedown', onDown);
  window.addEventListener('keydown', onKey);
  return {
    update(next: () => void) { close = next; },
    destroy() {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    },
  };
}

// A reused picker keeps its trigger inside its own component, so the caption the
// ribbon sets beside it belongs to no button. Forwards a click that missed every
// button to the first one, so glyph and caption act as the one control they look like.
export function captionClicks(node: HTMLElement) {
  function handler(e: MouseEvent) {
    // A field in the picker's own panel is no click on the caption.
    const hit = (e.target as HTMLElement).closest('button, select, input, label, [popover]');
    if (hit && node.contains(hit)) return;
    node.querySelector('button')?.click();
  }
  node.addEventListener('click', handler);
  return { destroy() { node.removeEventListener('click', handler); } };
}
