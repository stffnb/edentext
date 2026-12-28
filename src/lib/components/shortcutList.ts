// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { Messages } from '../i18n/locales/en';
import { sameKeys, shortcut, type ShortcutId } from '../editor/shortcuts';

// The keyboard overview (Ctrl+/): every id of DEFAULT_SHORTCUTS under one group, beside
// TipTap's own keys, which the table does not hold. `tests/unit/shortcuts.test.ts`
// checks that no id is left out.

type Label = (m: Messages) => string;
export type ShortcutRow = { label: Label; id?: ShortcutId; combo?: string };
export type ShortcutGroup = { title: Label; rows: ShortcutRow[] };

const r = (id: ShortcutId, label: Label): ShortcutRow => ({ id, label });
const own = (combo: string, label: Label): ShortcutRow => ({ combo, label });
const heading = (n: number): ShortcutRow => r(`heading${n}` as ShortcutId, (m) => m.keys.heading(n));

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  { title: (m) => m.keys.groups.file, rows: [
    r('newDocument', (m) => m.app.newDocument),
    r('open', (m) => m.app.open),
    r('save', (m) => m.app.save),
    r('saveAs', (m) => m.keys.saveAs),
    r('print', (m) => m.app.print),
    r('commandSearch', (m) => m.keys.commandSearch),
    r('shortcutsHelp', (m) => m.keys.title),
  ] },
  { title: (m) => m.keys.groups.edit, rows: [
    own('Mod-z', (m) => m.history.undo),
    own('Mod-y', (m) => m.history.redo),
    r('repeat', (m) => m.keys.repeat),
    r('pastePlain', (m) => m.contextMenu.pasteWithoutFormatting),
    r('overwriteMode', (m) => m.keys.overwrite),
    own('Alt', (m) => m.keys.blockSelect),
    r('find', (m) => m.ribbon.find),
    r('replace', (m) => m.ribbon.replace),
    r('findNext', (m) => m.keys.findNext),
    r('findPrevious', (m) => m.keys.findPrevious),
    r('goToPage', (m) => m.keys.goToPage),
    r('nextSpellingError', (m) => m.keys.nextSpellingError),
    r('thesaurus', (m) => m.thesaurus.title),
    r('newComment', (m) => m.toolbarExpanded.newComment),
    r('recordChanges', (m) => m.keys.recordChanges),
    r('updateFields', (m) => m.ribbon.updateFields),
    r('fieldCodes', (m) => m.view.fieldCodes),
    r('aiDraft', (m) => m.ai.draftHeading),
    r('dictate', (m) => m.dictation.dictate),
  ] },
  { title: (m) => m.keys.groups.character, rows: [
    own('Mod-b', (m) => m.toolbar.bold),
    own('Mod-i', (m) => m.toolbar.italic),
    own('Mod-u', (m) => m.toolbar.underline),
    r('doubleUnderline', (m) => m.keys.doubleUnderline),
    own('Mod-Shift-s', (m) => m.toolbar.strikethrough),
    r('superscript', (m) => m.toolbarExpanded.superscript),
    r('subscript', (m) => m.toolbarExpanded.subscript),
    r('allCaps', (m) => m.ribbon.case.upper),
    r('smallCaps', (m) => m.characterDialog.caseSmallCaps),
    r('changeCase', (m) => m.ribbon.case.title),
    own('Mod-Shift-h', (m) => m.toolbarExpanded.highlightColor),
    r('fontGrow', (m) => m.toolbarExpanded.growFont),
    r('fontShrink', (m) => m.toolbarExpanded.shrinkFont),
    r('fontGrow1', (m) => m.keys.fontGrow1),
    r('fontShrink1', (m) => m.keys.fontShrink1),
    r('characterDialog', (m) => m.characterDialog.title),
    r('clearFormatting', (m) => m.toolbarExpanded.clearFormatting),
    r('clearCharFormatting', (m) => m.keys.clearCharFormatting),
  ] },
  { title: (m) => m.keys.groups.paragraph, rows: [
    r('alignLeft', (m) => m.align.alignTo(m.align.left)),
    r('alignCenter', (m) => m.align.alignTo(m.align.center)),
    r('alignRight', (m) => m.align.alignTo(m.align.right)),
    r('alignJustify', (m) => m.align.justify),
    r('lineHeight1', (m) => m.keys.lineHeight(1)),
    r('lineHeight15', (m) => m.keys.lineHeight(1.5)),
    r('lineHeight2', (m) => m.keys.lineHeight(2)),
    r('indentMore', (m) => m.toolbarExpanded.increaseIndent),
    r('indentLess', (m) => m.toolbarExpanded.decreaseIndent),
    own('Mod-Shift-8', (m) => m.toolbar.bulletList),
    own('Mod-Shift-7', (m) => m.toolbar.orderedList),
    r('styleStandard', (m) => m.keys.styleStandard),
    heading(1), heading(2), heading(3), heading(4), heading(5), heading(6),
    r('resetParagraph', (m) => m.keys.resetParagraph),
    r('textDirLtr', (m) => m.keys.textDirLtr),
    r('textDirRtl', (m) => m.keys.textDirRtl),
    r('moveBlockUp', (m) => m.navigator.moveUp),
    r('moveBlockDown', (m) => m.navigator.moveDown),
    r('outlinePromote', (m) => m.navigator.promote),
    r('outlineDemote', (m) => m.navigator.demote),
  ] },
  { title: (m) => m.keys.groups.insert, rows: [
    r('link', (m) => m.toolbarExpanded.insertLink),
    r('pageBreak', (m) => m.ribbon.pageBreak),
    r('splitTable', (m) => `${m.table.splitTable} / ${m.ribbon.columnBreak}`),
    r('footnote', (m) => m.toolbarExpanded.insertFootnote),
    r('endnote', (m) => m.toolbarExpanded.insertEndnote),
    r('noteJump', (m) => m.contextMenu.goToFootnote),
    r('nbsp', (m) => m.keys.nbsp),
    r('softHyphen', (m) => m.keys.softHyphen),
    r('tabCharacter', (m) => m.keys.tabCharacter),
    r('nbHyphen', (m) => m.keys.nbHyphen),
    r('enDash', (m) => m.keys.enDash),
    r('emDash', (m) => m.keys.emDash),
    r('dateField', (m) => m.keys.dateField),
    r('timeField', (m) => m.keys.timeField),
  ] },
  { title: (m) => m.keys.groups.view, rows: [
    r('zoomIn', (m) => m.status.zoomIn),
    r('zoomOut', (m) => m.status.zoomOut),
    r('zoomReset', (m) => m.status.resetZoom),
    r('formattingMarks', (m) => m.toolbarExpanded.formattingMarks),
    r('navigator', (m) => m.navigator.title),
    r('selectObject', (m) => m.keys.selectObject),
    r('splitView', (m) => m.keys.splitView),
    r('nextRegion', (m) => m.keys.nextRegion),
    r('previousRegion', (m) => m.keys.previousRegion),
    r('focusRibbon', (m) => m.keys.focusRibbon),
  ] },
];

// A control that runs one of the window's keys (go to page, the overview, next spelling
// error) asks App.svelte through this event, so both chromes share the one action.
export const RUN_SHORTCUT_EVENT = 'odf-run-shortcut';
export const runShortcut = (id: ShortcutId) => window.dispatchEvent(new CustomEvent(RUN_SHORTCUT_EVENT, { detail: id }));

export const rowCombo = (row: ShortcutRow): string => row.combo ?? shortcut(row.id!);
/** A row's name in Settings' search and on its element (`data-setting`): unique, as no two rows share a key. */
export const rowSetting = (row: ShortcutRow): string => `key-${row.id ?? row.combo}`;

const ROWS = SHORTCUT_GROUPS.flatMap((g) => g.rows);
export const shortcutLabel = (id: ShortcutId, m: Messages): string => ROWS.find((r) => r.id === id)?.label(m) ?? id;
/** What the editor's own key on `combo` does (bold, undo), where it has one. */
export const ownKeyLabel = (combo: string, m: Messages): string | undefined => ROWS.find((r) => r.combo && sameKeys(r.combo, combo))?.label(m);
