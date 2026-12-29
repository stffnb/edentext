// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { prefs } from './prefs';
import { hostDefaults } from './hostConfig.svelte';
import { isPhone, PHONE_VIEW } from '../utils/phone';
import { clampZoom } from '../utils/zoom';
import { hostStart } from '../embed/mode';

export type ThemeMode = 'light' | 'dark' | 'allBlack' | 'auto';

// Which chrome mounts above the document: the floating command island, or the
// Word-style ribbon. Both drive the same editor; only one is mounted at a time.
export type ChromeMode = 'modern' | 'ribbon';

// The modern chrome (floating island) is unfinished: only a development build offers it;
// elsewhere a stored choice or a host's `chrome: 'modern'` gives the ribbon.
export const modernChromeAvailable = import.meta.env.DEV;

const THEME_KEY = 'edentext-theme';
const ACCENT_KEY = 'edentext-accent';
const TOOLBAR_KEY = 'edentext-toolbar-expanded';
const TOOLBAR_CATEGORY_KEY = 'edentext-toolbar-category';
const CHROME_KEY = 'edentext-chrome';
const RIBBON_COLLAPSED_KEY = 'edentext-ribbon-collapsed';
const FORMATTING_MARKS_KEY = 'edentext-formatting-marks';
const FIELD_SHADING_KEY = 'edentext-field-shading';
const PAGE_LABELS_KEY = 'edentext-page-labels';
const RULER_KEY = 'edentext-ruler';
const SPLIT_KEY = 'edentext-split';
const PAGE_COLUMNS_KEY = 'edentext-page-columns';
const RECENT_COMMANDS_KEY = 'edentext-recent-commands';
const VIEW_MODE_KEY = 'edentext-view-mode';
// A phone's own choices: its view, and the zoom of web view there.
const PHONE_VIEW_KEY = 'edentext-phone-view';
const PHONE_ZOOM_KEY = 'edentext-phone-zoom';
const FOCUS_DIM_KEY = 'edentext-focus-dim';

// How the document is laid out on screen (docs/architecture/views.md): pages, one
// window-wide flow without pages, a flow at the page's text width, or its headings alone.
export type ViewMode = 'print' | 'web' | 'draft' | 'outline';
export const VIEW_MODES: readonly ViewMode[] = ['print', 'web', 'draft', 'outline'];

// Pages side by side. Each column is a live view of the whole document, so the
// count is capped — LibreOffice's own spinner goes further.
export const MAX_PAGE_COLUMNS = 4;

const isMode = (m: string | null): m is ThemeMode => m === 'light' || m === 'dark' || m === 'allBlack' || m === 'auto';

/** The theme to start in: a host's from the frame's address (not stored), else the reader's. */
export function loadTheme(): ThemeMode {
  if (isMode(hostStart.theme)) return hostStart.theme;
  const saved = prefs.getItem(THEME_KEY);
  if (isMode(saved)) return saved;
  return hostDefaults().theme ?? 'auto';
}

/** Whether the user has picked a theme themselves. */
export const themeStored = (): boolean => prefs.getItem(THEME_KEY) !== null;

export function saveTheme(mode: ThemeMode): void {
    prefs.setItem(THEME_KEY, mode);
}

export function loadToolbarExpanded(): boolean {
    return prefs.getItem(TOOLBAR_KEY) === 'true';
}

export function saveToolbarExpanded(expanded: boolean): void {
    prefs.setItem(TOOLBAR_KEY, String(expanded));
}

// The island's Tools category; the caller checks it is one it knows.
export function loadToolbarCategory(): string | null {
    return prefs.getItem(TOOLBAR_CATEGORY_KEY);
}

export function saveToolbarCategory(category: string): void {
    prefs.setItem(TOOLBAR_CATEGORY_KEY, category);
}

export function loadChromeMode(): ChromeMode {
    if (!modernChromeAvailable) return 'ribbon';
    const stored = prefs.getItem(CHROME_KEY);
    // 'classic' is the floating island's legacy stored name, kept readable.
    return stored === 'modern' || stored === 'classic' ? 'modern' : 'ribbon';
}

export function saveChromeMode(mode: ChromeMode): void {
    prefs.setItem(CHROME_KEY, mode);
}

export function loadRibbonCollapsed(): boolean {
    return prefs.getItem(RIBBON_COLLAPSED_KEY) === 'true';
}

export function saveRibbonCollapsed(collapsed: boolean): void {
    prefs.setItem(RIBBON_COLLAPSED_KEY, String(collapsed));
}

// The command search's ids, most recent first.
export function loadRecentCommands(): string[] {
    try {
        const ids = JSON.parse(prefs.getItem(RECENT_COMMANDS_KEY) ?? '[]');
        return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
    } catch {
        return [];
    }
}

export function saveRecentCommands(ids: string[]): void {
    prefs.setItem(RECENT_COMMANDS_KEY, JSON.stringify(ids));
}

export function loadFormattingMarks(): boolean {
    return prefs.getItem(FORMATTING_MARKS_KEY) === 'true';
}

export function saveFormattingMarks(enabled: boolean): void {
    prefs.setItem(FORMATTING_MARKS_KEY, String(enabled));
}

// LibreOffice draws its field shadings by default, and so does this.
export function loadFieldShading(): boolean {
    return prefs.getItem(FIELD_SHADING_KEY) !== 'false';
}

export function saveFieldShading(enabled: boolean): void {
    prefs.setItem(FIELD_SHADING_KEY, String(enabled));
}

// The sheet number beside each page's bottom right corner; on unless switched off.
export function loadPageLabels(): boolean {
    return prefs.getItem(PAGE_LABELS_KEY) !== 'false';
}

export function savePageLabels(enabled: boolean): void {
    prefs.setItem(PAGE_LABELS_KEY, String(enabled));
}

/** Whether the user has shown or hidden the ruler themselves. */
export const rulerStored = (): boolean => prefs.getItem(RULER_KEY) !== null;

// Unset, the installation's default; else on, except on a phone-wide window, where it only costs a row.
export function loadRuler(): boolean {
    const v = prefs.getItem(RULER_KEY);
    return v === null ? hostDefaults().ruler ?? !(isPhone() || window.matchMedia('(max-width: 600px)').matches) : v === 'true';
}

export function saveRuler(enabled: boolean): void {
    prefs.setItem(RULER_KEY, String(enabled));
}

// The split is off unless it was switched on; the divider's position is not kept,
// as neither word processor restores one either.
export function loadSplitView(): boolean {
    return prefs.getItem(SPLIT_KEY) === 'true';
}

export function saveSplitView(enabled: boolean): void {
    prefs.setItem(SPLIT_KEY, String(enabled));
}

export function loadViewMode(): ViewMode {
  const saved = prefs.getItem(VIEW_MODE_KEY);
  if (PHONE_VIEW) {
    // Print layout under the common key was never chosen here: it was stored on every start.
    const chosen = prefs.getItem(PHONE_VIEW_KEY) ?? (saved === 'print' ? null : saved);
    return VIEW_MODES.includes(chosen as ViewMode) ? (chosen as ViewMode) : 'web';
  }
  return VIEW_MODES.includes(saved as ViewMode) ? (saved as ViewMode) : 'print';
}

export function saveViewMode(mode: ViewMode): void {
  prefs.setItem(PHONE_VIEW ? PHONE_VIEW_KEY : VIEW_MODE_KEY, mode);
}

/** Web view's zoom on a phone: the text at its normal size until another is chosen. */
export function loadPhoneZoom(): number {
  const saved = parseInt(prefs.getItem(PHONE_ZOOM_KEY) ?? '', 10), preset = hostDefaults().zoom;
  return clampZoom(saved || (typeof preset === 'number' ? preset : 100));
}

export function savePhoneZoom(zoom: number): void {
  prefs.setItem(PHONE_ZOOM_KEY, String(zoom));
}

// Focus mode dims every paragraph but the caret's; the mode itself is never kept.
export function loadFocusDim(): boolean {
  return prefs.getItem(FOCUS_DIM_KEY) === 'true';
}

export function saveFocusDim(enabled: boolean): void {
  prefs.setItem(FOCUS_DIM_KEY, String(enabled));
}

export function loadPageColumns(): number {
    const n = parseInt(prefs.getItem(PAGE_COLUMNS_KEY) ?? '1', 10);
  return Number.isFinite(n) ? Math.min(MAX_PAGE_COLUMNS, Math.max(1, n)) : 1;
}

export function savePageColumns(columns: number): void {
    prefs.setItem(PAGE_COLUMNS_KEY, String(columns));
}

function resolveMode(mode: ThemeMode): 'light' | 'dark' | 'allBlack' {
  if (mode === 'auto') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return mode;
}

// Each theme's --color-bg (global.css), for the browser's own bar.
const THEME_BG = { light: '#e6e9eb', dark: '#2f2f31', allBlack: '#0d1117' };

// The mode last applied, which a change of the system's scheme re-resolves when it is 'auto'.
let applied: ThemeMode = 'auto';
export const appliedTheme = (): ThemeMode => applied;

export function applyTheme(mode: ThemeMode): void {
  applied = mode;
  const resolved = resolveMode(mode);
  document.documentElement.setAttribute('data-theme', resolved);
  // The bar follows the picked theme, not the system scheme the tags' media query names.
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', THEME_BG[resolved]));
}

// The chrome's accent colour; 'slate' is the logo's and stays the stored-nothing default.
// A custom accent is stored as its own '#rrggbb'.
export const ACCENTS = ['slate', 'blue', 'teal', 'green', 'violet', 'berry', 'graphite'] as const;
export type Accent = (typeof ACCENTS)[number] | `#${string}`;

const HEX_ACCENT = /^#[0-9a-f]{6}$/;

// A '#rgb' or '#rrggbb' (the '#' optional) as the stored lowercase form, else null.
export function parseAccentHex(text: string): `#${string}` | null {
  let hex = text.trim().toLowerCase().replace(/^#?/, '#');
  if (/^#[0-9a-f]{3}$/.test(hex)) hex = '#' + [...hex.slice(1)].map((c) => c + c).join('');
  return HEX_ACCENT.test(hex) ? (hex as `#${string}`) : null;
}

export function isCustomAccent(accent: Accent): accent is `#${string}` {
  return accent.startsWith('#');
}

export function loadAccent(): Accent {
  const saved = prefs.getItem(ACCENT_KEY) ?? '';
  if (HEX_ACCENT.test(saved)) return saved as Accent;
  return (ACCENTS as readonly string[]).includes(saved) ? (saved as Accent) : 'slate';
}

export function saveAccent(accent: Accent): void {
  if (accent === 'slate') prefs.removeItem(ACCENT_KEY);
  else prefs.setItem(ACCENT_KEY, accent);
}

// A custom accent goes on <html> inline, where it outranks every theme's own slate.
export function applyAccent(accent: Accent): void {
  const root = document.documentElement;
  if (isCustomAccent(accent)) root.style.setProperty('--brand-slate', accent);
  else root.style.removeProperty('--brand-slate');
  if (accent === 'slate') root.removeAttribute('data-accent');
  else root.setAttribute('data-accent', isCustomAccent(accent) ? 'custom' : accent);
}
