import { withShortcut } from '../i18n/shortcut';
import { t } from '../i18n/i18n.svelte';

// A Mac takes Option+Shift+arrow for selecting by word and paragraph, so the outline keys
// move to Control there, as the Mac's own word processors have them.
const MAC = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform);
const OUTLINE = MAC ? 'Ctrl-Shift' : 'Alt-Shift';

// Every shortcut this app binds itself, in ProseMirror keymap syntax ('Mod' = Ctrl/Cmd).
// Ids are stable so a later remapping UI only overrides this map. TipTap's own defaults
// (Mod-b/i/u, Mod-Shift-s/h, Mod-z, Mod-Shift-7/8, …) are not ours to bind and not listed.

export const DEFAULT_SHORTCUTS = {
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
  clearCharFormatting: MAC ? 'Ctrl-Space' : 'Mod-Space',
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
  resetParagraph: MAC ? 'Ctrl-q' : 'Mod-q',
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
  // A tab where Tab moves on (a table cell): Word's Ctrl+Tab, which browsers keep for
  // their tabs (it works in the desktop app); a Mac's Word takes Option+Tab.
  tabCharacter: MAC ? 'Alt-Tab' : 'Ctrl-Tab',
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
  goToPage: MAC ? 'Mod-Alt-g' : 'Mod-g',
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

export type ShortcutId = keyof typeof DEFAULT_SHORTCUTS;

type Parsed = { mod: boolean; shift: boolean; alt: boolean; key: string };

// Split like ProseMirror does: a trailing '-' is the key, not a separator.
function parse(combo: string): Parsed {
  const parts = combo.split(/-(?!$)/);
  const key = parts.pop() ?? '';
  return {
    mod: parts.includes('Mod'),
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

// For the window-level handler in App.svelte, which has no ProseMirror keymap.
// Digits and function keys match by code so keyboard layouts can't break them.
export function matchesEvent(e: KeyboardEvent, combo: string): boolean {
  const { mod, shift, alt, key } = parse(combo);
  if (mod !== (e.ctrlKey || e.metaKey) || shift !== e.shiftKey || alt !== e.altKey) return false;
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
  return e.key.toLowerCase() === key.toLowerCase();
}

const ARROWS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
const IS_MAC = MAC;

const SHIFT_SIDE: Record<string, 'shiftLeft' | 'shiftRight'> = { ShiftLeft: 'shiftLeft', ShiftRight: 'shiftRight' };

// Tooltip hint: 'Mod-Alt-1' → 'Strg+Alt+1' (or '⌘+⌥+1' on Mac).
export function shortcutHint(id: ShortcutId): string {
  // Callers build ids from a level or a style name, so an unbound one is ordinary.
  const combo0 = DEFAULT_SHORTCUTS[id];
  return combo0 ? comboHint(combo0) : '';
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
