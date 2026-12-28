// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The Navigator's own view settings, per browser like the other panes' layout:
// whether it is open, which side it docks on, its width, text size, tab and wrapping.
import { validLayout, type PaneLayout } from './panes.svelte';
import { prefs, onRestored } from './prefs';

export type NavigatorTab = 'headings' | 'pages' | 'results' | 'bookmarks' | 'objects';
export type NavigatorSettings = PaneLayout & { open: boolean; wrap: boolean; tab: NavigatorTab };

const KEY = 'edentext-navigator';
export const NAVIGATOR_WIDTH = 240;
export const NAVIGATOR_TABS: NavigatorTab[] = ['headings', 'pages', 'results', 'bookmarks', 'objects'];
const DEFAULTS: NavigatorSettings = { open: false, size: 'medium', width: NAVIGATOR_WIDTH, wrap: false, tab: 'headings' };

export function loadNavigator(): NavigatorSettings {
  try {
    const raw = JSON.parse(prefs.getItem(KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return { ...DEFAULTS };
    return {
      ...validLayout(raw, NAVIGATOR_WIDTH),
      open: raw.open === true,
      wrap: raw.wrap === true,
      tab: NAVIGATOR_TABS.includes(raw.tab) ? raw.tab : DEFAULTS.tab,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

let current = $state(loadNavigator());

export function navigatorSettings(): NavigatorSettings { return current; }

export function setNavigator(patch: Partial<NavigatorSettings>): void {
  current = { ...current, ...patch };
  try { prefs.setItem(KEY, JSON.stringify(current)); } catch { /* not kept */ }
}

onRestored(KEY, () => { current = loadNavigator(); });
