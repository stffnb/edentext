// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { EditorView } from '@tiptap/pm/view';
import { focusInPlace } from '../editor/extensions/overlay';
import { openMenu } from './ribbon/menu.svelte';
import { matchesEvent, shortcut } from '../editor/shortcuts';

// The keyboard's way between the window's regions, as both word processors have it:
// F6 / Shift+F6 cycle document → ribbon → open side panes → status bar; F10 (and a lone
// Alt off the Mac) puts the focus on the ribbon's active tab; Escape in any of them
// hands the keys back to the document at its old selection.

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform);
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), a[href]';

const chromeRoot = (): HTMLElement | null => document.querySelector('.ribbon') ?? document.querySelector('header:has(.toolbar)');

function firstFocusable(root: Element | null): HTMLElement | null {
  if (!root) return null;
  for (const el of root.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    if (el.closest('fieldset[disabled]') || !el.getClientRects().length) continue;
    return el;
  }
  return null;
}

/** Focuses the ribbon's active tab, or the island toolbar's first control. */
export function focusRibbon(): boolean {
  const target = document.querySelector<HTMLElement>('.ribbon [role="tab"][aria-selected="true"]') ?? firstFocusable(chromeRoot());
  target?.focus();
  return !!target;
}

type Region = { root: Element | null; focus: () => boolean };

function regions(view: EditorView | null | undefined): Region[] {
  const list: Region[] = [
    { root: null, focus: () => { if (!view || view.isDestroyed) return false; focusInPlace(view); return true; } },
    { root: chromeRoot(), focus: focusRibbon },
  ];
  for (const pane of document.querySelectorAll('.editor-row > aside')) {
    list.push({ root: pane, focus: () => { const el = firstFocusable(pane); el?.focus(); return !!el; } });
  }
  const bar = document.querySelector('footer.statusbar');
  list.push({ root: bar, focus: () => { const el = firstFocusable(bar); el?.focus(); return !!el; } });
  return list;
}

function regionOf(list: Region[], el: Element | null): number {
  if (!el) return 0;
  const i = list.findIndex((r) => r.root?.contains(el));
  return i < 0 ? 0 : i;
}

/** Moves the focus to the next (previous) region that can take it. */
export function cycleRegion(view: EditorView | null | undefined, dir: 1 | -1): void {
  const list = regions(view);
  const from = regionOf(list, document.activeElement);
  for (let step = 1; step < list.length; step++) {
    if (list[(from + dir * step + list.length * step) % list.length].focus()) return;
  }
}

const inChrome = (el: Element | null) => !!el && regions(null).slice(1).some((r) => r.root?.contains(el));
const plain = (e: KeyboardEvent) => !e.ctrlKey && !e.metaKey && !e.altKey;

/** Binds F6, F10, a lone Alt and Escape on the window; returns the unbinding. */
export function bindRegionKeys(getView: () => EditorView | null | undefined): () => void {
  let altAlone = false;
  // Capture: a menu's own Escape (bubbling, on the window) must not have closed it yet.
  const onKeyCapture = (e: KeyboardEvent) => {
    // A held Alt repeats its keydown: that must not arm it again after a press disarmed it.
    if (!(e.repeat && e.key === 'Alt')) altAlone = e.key === 'Alt' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !IS_MAC;
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && plain(e) && !e.shiftKey && inChrome(document.activeElement)) {
      if (openMenu() || document.querySelector('[aria-haspopup][aria-expanded="true"]')) return;
      const view = getView();
      if (view && !view.isDestroyed) focusInPlace(view);
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
    const step = matchesEvent(e, shortcut('nextRegion')) ? 1 : matchesEvent(e, shortcut('previousRegion')) ? -1 : 0;
    if (step) {
      e.preventDefault();
      cycleRegion(getView(), step);
    } else if (matchesEvent(e, shortcut('focusRibbon'))) {
      e.preventDefault();
      focusRibbon();
    }
  };
  // A lone Alt, pressed and released with nothing between, toggles between ribbon and text.
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key !== 'Alt' || !altAlone) return;
    altAlone = false;
    if (document.querySelector('dialog[open]')) return;
    e.preventDefault();
    if (inChrome(document.activeElement)) {
      const view = getView();
      if (view && !view.isDestroyed) focusInPlace(view);
    } else focusRibbon();
  };
  const disarm = () => (altAlone = false);
  window.addEventListener('keydown', onKeyCapture, true);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('mousedown', disarm, true);
  window.addEventListener('blur', disarm);
  return () => {
    window.removeEventListener('keydown', onKeyCapture, true);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('mousedown', disarm, true);
    window.removeEventListener('blur', disarm);
  };
}
