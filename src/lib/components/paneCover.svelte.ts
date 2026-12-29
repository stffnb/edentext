// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Where a docked pane would leave the document no room, it lies over it instead, one pane at a
// time, a strip of the document beside it (global.css, `.editor-row.cover`).

import { MediaQuery } from 'svelte/reactivity';
import { isPhone } from '../utils/phone';

const narrow = new MediaQuery('(max-width: 700px)');
const phone = isPhone();

export const panesCover = (): boolean => phone || narrow.current;

/**
 * On `.editor-row`: a pane opened over the document takes the focus, so the screen keyboard goes
 * and a screen reader is in it; Escape closes it; a field stays in sight above the keyboard.
 */
export function coverPanes(row: HTMLElement, close: () => void) {
  const paneOf = (el: Element | null) => el?.closest<HTMLElement>('.editor-row > aside') ?? null;
  const added = new MutationObserver((records) => {
    if (!panesCover()) return;
    const pane = records.flatMap((r) => [...r.addedNodes]).find((n): n is HTMLElement => n instanceof HTMLElement && n.matches('aside'));
    if (!pane) return;
    // What opened it may put the focus on a field of its own (a comment being written).
    requestAnimationFrame(() => {
      if (!pane.isConnected || pane.contains(document.activeElement)) return;
      pane.tabIndex = -1;
      pane.focus({ preventScroll: true });
    });
  });
  added.observe(row, { childList: true });
  const resized = new ResizeObserver(() => {
    const at = document.activeElement;
    if (panesCover() && paneOf(at) !== at && paneOf(at)) at!.scrollIntoView({ block: 'nearest' });
  });
  resized.observe(row);
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !panesCover() || !paneOf(e.target as Element)) return;
    e.preventDefault();
    close();
  };
  row.addEventListener('keydown', onKey);
  return { destroy: () => { added.disconnect(); resized.disconnect(); row.removeEventListener('keydown', onKey); } };
}
