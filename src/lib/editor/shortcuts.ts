// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { withShortcut } from '../i18n/shortcut';
import { t } from '../i18n/i18n.svelte';
import { shortcutOverrides } from '../storage/shortcuts.svelte';

// A Mac takes Option+Shift+arrow for selecting by word and paragraph, so the outline keys
// move to Control there, as the Mac's own word processors have them.
const MAC = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform);

// Every shortcut this app binds itself, in ProseMirror keymap syntax ('Mod' = Ctrl/Cmd).
// Ids are stable: the user's own keys (`storage/shortcuts.svelte.ts`) override this map alone.
// TipTap's own defaults (Mod-b/i/u, Mod-Shift-s/h, Mod-z, Mod-Shift-7/8, …) are not listed.
// Per platform, so a changed key can be checked against both.
export function defaultShortcuts(mac: boolean) {
  const OUTLINE = mac ? 'Ctrl-Shift' : 'Alt-Shift';
  return {
    // Character formatting — LibreOffice's sub/superscript keys; Word's Ctrl+= pair
    // would collide with zoom. Mod-Shift-b deliberately shadows TipTap's Mod-B bold alias.
    superscript: 'Mod-Shift-p',
    subscript: 'Mod-Shift-b',
    // Word's Font dialog key; LibreOffice's double underline (window keydown in App.svelte).
    characterDialog: 'Mod-d',
    fontGrow: 'Mod-Shift-.',
    fontShrink: 'Mod-Shift-,',
    // Word's key: cycles the selection (the word at the caret) through the cases it rewrites.
    changeCase: 'Shift-F3',
    clearFormatting: 'Mod-m',
    // Word's Ctrl+Space: the character formatting alone (Ctrl+Q the paragraph's); on a Mac
    // Cmd+Space is Spotlight, so Word's Mac key, Control+Space.
    clearCharFormatting: mac ? 'Ctrl-Space' : 'Mod-Space',
    // Word's keys for all caps, small caps, double underline and a size step of 1 pt.
    allCaps: 'Mod-Shift-a',
    smallCaps: 'Mod-Shift-k',
    doubleUnderline: 'Mod-Shift-d',
    fontGrow1: 'Mod-]',
    fontShrink1: 'Mod-[',
    // Word's F4; Ctrl+Y does it too where there is nothing to redo (stateHistory.ts).
    repeat: 'F4',

    // Paragraph
    alignLeft: 'Mod-l',
    alignCenter: 'Mod-e',
    alignRight: 'Mod-r',
    alignJustify: 'Mod-j',
    lineHeight1: 'Mod-1',
    lineHeight2: 'Mod-2',
    lineHeight15: 'Mod-5',
    heading1: 'Mod-Alt-1',
    heading2: 'Mod-Alt-2',
    heading3: 'Mod-Alt-3',
    heading4: 'Mod-Alt-4',
    heading5: 'Mod-Alt-5',
    heading6: 'Mod-Alt-6',
    styleStandard: 'Mod-Shift-n',
    // Word's Ctrl+Q; a Mac quits the browser on Cmd+Q, so there it is Control+Q.
    resetParagraph: mac ? 'Ctrl-q' : 'Mod-q',
    indentMore: 'Tab',
    indentLess: 'Shift-Tab',
    // Word's keys: Ctrl with one Shift key alone, released, runs the paragraph from that side.
    // No keymap can bind a modifier, so the Shortcuts extension watches the chord itself.
    textDirLtr: 'Mod-ShiftLeft',
    textDirRtl: 'Mod-ShiftRight',
    // The paragraphs, list items or table rows past the block before/after; headings and
    // list items a level up or down.
    moveBlockUp: `${OUTLINE}-ArrowUp`,
    moveBlockDown: `${OUTLINE}-ArrowDown`,
    outlinePromote: `${OUTLINE}-ArrowLeft`,
    outlineDemote: `${OUTLINE}-ArrowRight`,

    // Both word processors' Insert key: typing replaces the text after the caret.
    overwriteMode: 'Insert',

    // Paste without formatting: native in Chromium and Firefox off the Mac as Ctrl+Shift+V,
    // where it stays unbound; a Mac browser has no such key, so the editor reads the clipboard.
    pastePlain: 'Mod-Shift-v',

    // Insert
    link: 'Mod-k',
    pageBreak: 'Mod-Enter',
    // Word's Split Table key; Ctrl+Enter in a table splits it with a page break.
    splitTable: 'Mod-Shift-Enter',
    nbsp: 'Mod-Shift-Space',
    // Both word processors' no-break hyphen. Their soft hyphen key, Ctrl+-, stays the zoom
    // out every browser has, so the soft hyphen takes Option/Alt as well.
    nbHyphen: 'Mod-Shift--',
    softHyphen: 'Mod-Alt--',
    // What a Mac types with Option itself. Word's Ctrl+Num- is the browser's zoom, and a
    // keyboard without a number pad has neither of its dash keys.
    enDash: 'Alt--',
    emDash: 'Alt-Shift--',
    // A tab where Tab moves on (a table cell): Word's Ctrl+Tab, which browsers keep for
    // their tabs (it works in the desktop app); a Mac's Word takes Option+Tab.
    tabCharacter: mac ? 'Alt-Tab' : 'Ctrl-Tab',
    dateField: 'Alt-Shift-d',
    timeField: 'Alt-Shift-t',
    // Word's own note keys. Letters, not digits: the AltGr collision only affects
    // Mod-Alt-<digit> (see editor/CLAUDE.md).
    footnote: 'Mod-Alt-f',
    endnote: 'Mod-Alt-d',
    // From an anchor to its note and back; neither word processor has a key for it.
    noteJump: 'Mod-Alt-Shift-g',
    // Both word processors' Update Fields key.
    updateFields: 'F9',
    // Both word processors' field codes view (Word: Alt+F9, LibreOffice: Ctrl+F9).
    fieldCodes: 'Alt-F9',

    // Application (window keydown in App.svelte)
    open: 'Mod-o',
    // Browsers keep Ctrl+N for a new window, so a new document takes Ctrl+Alt+N.
    newDocument: 'Mod-Alt-n',
    save: 'Mod-s',
    // Word's Save As key; Ctrl+Shift+S is strikethrough here.
    saveAs: 'F12',
    print: 'Mod-p',
    find: 'Mod-f',
    replace: 'Mod-h',
    findNext: 'F3',
    // Shift+F3 is Change Case; the find bar also takes Shift+Enter, as LibreOffice's does.
    findPrevious: 'Mod-Shift-g',
    // Word's Go To; a Mac's Cmd+G is find next, so there it takes Option as well.
    goToPage: mac ? 'Mod-Alt-g' : 'Mod-g',
    // Both word processors' spelling key: the next misspelt word and its suggestions.
    nextSpellingError: 'F7',
    // Region keys (components/regions.ts): F6 cycles, F10 and a lone Alt reach the ribbon.
    nextRegion: 'F6',
    previousRegion: 'Shift-F6',
    focusRibbon: 'F10',
    // The overview of these keys.
    shortcutsHelp: 'Mod-/',
    formattingMarks: 'Mod-F10',
    // LibreOffice's Navigator key; Word has none for its Navigation pane.
    navigator: 'F5',
    // LibreOffice's key for the next object; with one selected, Tab goes on (frameSelect.ts).
    selectObject: 'Shift-F4',
    // LibreOffice's Thesaurus key; Word's Shift+F7 is free but its own find-previous is F3's.
    thesaurus: 'Mod-F7',
    // Word's own key for View ▸ Split; LibreOffice's split has none.
    splitView: 'Mod-Alt-s',
    zoomIn: 'Mod-+',
    zoomOut: 'Mod--',
    zoomReset: 'Mod-0',
    // LibreOffice's key: Word's Ctrl+Shift+E is the centring TipTap binds.
    recordChanges: 'Mod-Shift-c',
    // Word's key for a new comment, on the selection or the word at the caret.
    newComment: 'Mod-Alt-m',
    // Word's key for its command search.
    commandSearch: 'Alt-q',
    // Copilot's key for drafting at the cursor.
    aiDraft: 'Alt-i',
    // Word's key for Dictate, matched by the physical key: on a Mac Option+` is a dead key.
    dictate: 'Alt-`',
  } as const;
}

export const DEFAULT_SHORTCUTS = defaultShortcuts(MAC);

export type ShortcutId = keyof typeof DEFAULT_SHORTCUTS;

export const SHORTCUT_IDS = Object.keys(DEFAULT_SHORTCUTS) as ShortcutId[];

// Ctrl with one Shift key alone is a chord no key press can enter, so it keeps its key.
export const FIXED_SHORTCUTS: ReadonlySet<ShortcutId> = new Set(['textDirLtr', 'textDirRtl']);

/** The key an id runs on now: the user's own (`storage/shortcuts.svelte.ts`), else the default. */
export function shortcut(id: ShortcutId): string {
  const own = FIXED_SHORTCUTS.has(id) ? undefined : shortcutOverrides()[id];
  return own || DEFAULT_SHORTCUTS[id];
}

// Keys TipTap and the clipboard bind for themselves; no id may take one.
export const RESERVED_COMBOS = [
  'Mod-a', 'Mod-c', 'Mod-v', 'Mod-x', 'Mod-z', 'Mod-Shift-z', 'Mod-y', 'Mod-b', 'Mod-i', 'Mod-u',
  'Mod-Shift-s', 'Mod-Shift-h', 'Mod-,', 'Mod-.', 'Mod-Shift-7', 'Mod-Shift-8',
  'Mod-Shift-l', 'Mod-Shift-e', 'Mod-Shift-r', 'Mod-Shift-j',
];

type Parsed = { mod: boolean; ctrl: boolean; shift: boolean; alt: boolean; key: string };

// Split like ProseMirror does: a trailing '-' is the key, not a separator.
function parse(combo: string): Parsed {
  const parts = combo.split(/-(?!$)/);
  const key = parts.pop() ?? '';
  return {
    mod: parts.includes('Mod'),
    ctrl: parts.includes('Ctrl'),
    shift: parts.includes('Shift'),
    alt: parts.includes('Alt'),
    key,
  };
}

// Layouts put these on different keys; accept every spelling of the same intent.
const KEY_ALIASES: Record<string, string[]> = {
  '+': ['+', '=', 'NumpadAdd'],
  '-': ['-', 'NumpadSubtract'],
};

// The character a punctuation key has without Shift, by its place (a US layout's).
const CODE_CHARS: Record<string, string> = {
  Period: '.', Comma: ',', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']',
  Semicolon: ';', Quote: "'", Minus: '-', Equal: '=', Backquote: '`',
};

// For the window-level handler in App.svelte, which has no ProseMirror keymap.
// Digits and function keys match by code so keyboard layouts can't break them.
export function matchesEvent(e: KeyboardEvent, combo: string): boolean {
  const { mod, ctrl, shift, alt, key } = parse(combo);
  // A Mac's literal Control is its own key beside Command; elsewhere it is Mod.
  if (IS_MAC && ctrl) {
    if (!e.ctrlKey || mod !== e.metaKey) return false;
  } else if ((mod || ctrl) !== (e.ctrlKey || e.metaKey)) return false;
  if (shift !== e.shiftKey || alt !== e.altKey) return false;
  const aliases = KEY_ALIASES[key];
  if (aliases) return aliases.includes(e.key) || aliases.includes(e.code);
  if (/^\d$/.test(key)) return e.code === `Digit${key}` || e.code === `Numpad${key}`;
  if (/^F\d+$/.test(key) || key === 'Enter' || key === 'Tab') return e.key === key;
  if (key === 'Space') return e.code === 'Space';
  if (key === '`') return e.code === 'Backquote';
  // Ctrl+Alt is AltGr on Windows: where the layout types a character there (German µ,
  // Polish ś), the key is that character's, not a shortcut's.
  if (alt && e.ctrlKey && !e.metaKey && e.key.length === 1 && e.key.toLowerCase() !== key.toLowerCase()) return false;
  // macOS turns Option+letter into another character (Option+Q types œ).
  if (alt && /^[a-z]$/i.test(key) && e.code === `Key${key.toUpperCase()}`) return true;
  // Shift turns a punctuation key into another character (Shift+. types >).
  if (shift && CODE_CHARS[e.code] === key) return true;
  return e.key.toLowerCase() === key.toLowerCase();
}

// Undo/redo while the focus is on the chrome (a ribbon tab, a button, a menu), which the
// editors' keymaps never see. A text field keeps its own undo; a key inside an editor is its own.
type KeyTarget = { isContentEditable?: boolean; tagName?: string; closest?(sel: string): unknown } | null;
export function chromeHistoryKey(e: KeyboardEvent, target: KeyTarget): 'undo' | 'redo' | null {
  const dir = matchesEvent(e, 'Mod-z') ? 'undo'
    : matchesEvent(e, 'Mod-Shift-z') || matchesEvent(e, 'Mod-y') ? 'redo' : null;
  if (!dir || !target) return dir;
  if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName ?? '')) return null;
  if (target.closest?.('.ProseMirror, [contenteditable]:not([contenteditable="false"])')) return null;
  return dir;
}

// One spelling per key press on one platform: Mod is Command on a Mac and Ctrl elsewhere.
function canonical(combo: string, mac: boolean): string {
  const parts = combo.split(/-(?!$)/);
  let key = parts.pop() ?? '';
  const mods = new Set(parts.map((p) => (p === 'Mod' ? (mac ? 'Meta' : 'Ctrl') : p === 'Cmd' ? 'Meta' : p)));
  if (key.length === 1) key = key.toLowerCase();
  if (key === '=') key = '+';
  return [...[...mods].sort(), key].join('-');
}

/** Whether two combos are one key press on a Mac or elsewhere. */
export function sameKeys(a: string, b: string): boolean {
  return canonical(a, true) === canonical(b, true) || canonical(a, false) === canonical(b, false);
}

export type ShortcutConflict = { id: ShortcutId } | { reserved: string } | null;

/** What already runs on `combo`, on any platform, if `id` took it with these overrides. */
export function shortcutConflict(id: ShortcutId, combo: string, overrides: Readonly<Record<string, string>> = shortcutOverrides()): ShortcutConflict {
  for (const mac of [false, true]) {
    const defaults: Record<string, string> = defaultShortcuts(mac);
    const want = canonical(combo, mac);
    for (const other of SHORTCUT_IDS) {
      const have = (!FIXED_SHORTCUTS.has(other) && overrides[other]) || defaults[other];
      if (other !== id && canonical(have, mac) === want) return { id: other };
    }
    const reserved = RESERVED_COMBOS.find((r) => canonical(r, mac) === want);
    if (reserved) return { reserved };
  }
  return null;
}

/** The overrides with `id` on `combo` (none where that is its default). */
export function withBinding(overrides: Readonly<Record<string, string>>, id: ShortcutId, combo: string): Record<string, string> {
  const next = { ...overrides };
  if (combo === DEFAULT_SHORTCUTS[id]) delete next[id];
  else next[id] = combo;
  return next;
}

/** The overrides with `id` on `combo` and `other`, which had it, on `id`'s old key. */
export function withSwap(overrides: Readonly<Record<string, string>>, id: ShortcutId, combo: string, other: ShortcutId): Record<string, string> {
  const old = overrides[id] || DEFAULT_SHORTCUTS[id];
  return withBinding(withBinding(overrides, id, combo), other, old);
}

export type CaptureRefusal = 'modifierOnly' | 'needsModifier' | 'browser' | 'altGr' | 'unknown';

const MODIFIER_KEYS = ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS', 'Fn'];
const NAMED_KEYS = new Set(['Enter', 'Tab', 'Insert', 'Delete', 'Backspace', 'Home', 'End', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
// The browser acts on these before a page sees them (new window, new tab, close tab), and a
// Mac's system on these (quit, Spotlight, app switcher).
const BROWSER_KEYS = ['Mod-n', 'Mod-t', 'Mod-w', 'Mod-Shift-n', 'Mod-Shift-t', 'Mod-Shift-w'];
const MAC_SYSTEM_KEYS = ['Mod-q', 'Mod-Space', 'Mod-Tab'];

/**
 * The combo a key press stands for, in keymap syntax, or why it can be none: a modifier
 * alone (wait for the key), a plain key that types, a browser's or the system's own key,
 * or AltGr typing a character.
 */
export function comboFromEvent(e: KeyboardEvent, mac = IS_MAC): { combo: string } | { refused: CaptureRefusal } {
  if (MODIFIER_KEYS.includes(e.key)) return { refused: 'modifierOnly' };
  if (!mac && e.metaKey) return { refused: 'unknown' };
  let key: string | undefined;
  if (e.code === 'Space') key = 'Space';
  else if (/^F\d{1,2}$/.test(e.key)) key = e.key;
  else if (/^(Digit|Numpad)\d$/.test(e.code)) key = e.code.slice(-1);
  else if (/^Key[A-Z]$/.test(e.code)) key = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.slice(3).toLowerCase();
  else if (NAMED_KEYS.has(e.key)) key = e.key;
  else if (e.code === 'NumpadAdd' || e.code === 'NumpadSubtract') key = e.code === 'NumpadAdd' ? '+' : '-';
  // Option+- types a dash on a Mac.
  else if (e.altKey && /^[\u2013\u2014]$/.test(e.key)) key = '-';
  // A punctuation key: its own character, or its unshifted one under Shift.
  else if (e.key.length === 1) key = e.shiftKey ? (CODE_CHARS[e.code] ?? e.key) : e.key.toLowerCase();
  if (!key) return { refused: 'unknown' };
  if (key === '=') key = '+';
  // Ctrl+Alt is AltGr on Windows and Linux: a character typed there is no shortcut.
  const typed = e.key.length === 1 && e.key.toLowerCase() !== key && !/^\d$/.test(key) && !(e.shiftKey && CODE_CHARS[e.code]);
  if (!mac && e.ctrlKey && e.altKey && typed) return { refused: 'altGr' };
  const mods = [
    ...((mac ? e.metaKey : e.ctrlKey) ? ['Mod'] : []),
    ...(mac && e.ctrlKey ? ['Ctrl'] : []),
    ...(e.altKey ? ['Alt'] : []),
    ...(e.shiftKey ? ['Shift'] : []),
  ];
  if (!mods.some((m) => m !== 'Shift') && !/^F\d+$/.test(key) && key !== 'Insert') return { refused: 'needsModifier' };
  const combo = [...mods, key].join('-');
  const refusedKeys = mac ? [...BROWSER_KEYS, ...MAC_SYSTEM_KEYS] : BROWSER_KEYS;
  if (refusedKeys.some((k) => canonical(k, mac) === canonical(combo, mac))) return { refused: 'browser' };
  return { combo };
}

const ARROWS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
const IS_MAC = MAC;

const SHIFT_SIDE: Record<string, 'shiftLeft' | 'shiftRight'> = { ShiftLeft: 'shiftLeft', ShiftRight: 'shiftRight' };

// Tooltip hint: 'Mod-Alt-1' → 'Strg+Alt+1' (or '⌘+⌥+1' on Mac), the user's own key if set.
export function shortcutHint(id: ShortcutId): string {
  // Callers build ids from a level or a style name, so an unbound one is ordinary.
  return id in DEFAULT_SHORTCUTS ? comboHint(shortcut(id)) : '';
}

/** The hint for any combo in keymap syntax, TipTap's own included. */
export function comboHint(combo0: string): string {
  const parts = combo0.split(/-(?!$)/);
  const key = parts.pop() ?? '';
  const side = SHIFT_SIDE[key];
  if (side) return withShortcut(`Ctrl+${t().shortcut[side]}`);
  const combo = [
    // A literal Control on a Mac is ⌃, its Command (Mod) being what reads as Ctrl here.
    ...parts.map((p) => (p === 'Mod' ? 'Ctrl' : p === 'Ctrl' && IS_MAC ? '⌃' : p)),
    ARROWS[key] ?? (key.length === 1 ? key.toUpperCase() : key),
  ].join('+');
  return withShortcut(combo);
}
