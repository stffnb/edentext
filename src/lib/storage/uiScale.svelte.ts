// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { prefs, onRestored } from './prefs';

// The interface size: a CSS zoom on the ribbon, panes, status bar and windows (global.css),
// never on the page, which keeps its own zoom. 1 is stored as nothing.

const KEY = 'edentext-ui-scale';
export const UI_SCALES = [0.9, 1, 1.1, 1.25, 1.5, 1.75] as const;

function load(): number {
  const n = Number(prefs.getItem(KEY));
  return (UI_SCALES as readonly number[]).includes(n) ? n : 1;
}

let current = $state(load());

export function uiScale(): number { return current; }

export function setUiScale(scale: number): void {
  current = scale;
  if (scale === 1) prefs.removeItem(KEY);
  else prefs.setItem(KEY, String(scale));
  applyUiScale();
}

export function applyUiScale(): void {
  const root = document.documentElement;
  if (current === 1) root.style.removeProperty('--ui-zoom');
  else root.style.setProperty('--ui-zoom', String(current));
}

// The zoom an element is drawn at: viewport coordinates written to its style divide by it.
export const zoomOf = (el: Element | null | undefined): number => el?.currentCSSZoom || 1;

onRestored(KEY, () => { current = load(); applyUiScale(); });
