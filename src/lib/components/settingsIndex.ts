// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import en, { type Messages } from '../i18n/locales/en';
import { comboHint } from '../editor/shortcuts';
import { norm, score } from './ribbon/commands';
import { SHORTCUT_GROUPS, rowCombo, rowSetting } from './shortcutList';

export type Section = 'general' | 'editing' | 'view' | 'review' | 'collab' | 'ai' | 'storage' | 'shortcuts';

// Settings' search index: one entry per row of SettingsDialog.svelte, which carries the id
// as `data-setting`; `tests/unit/settings-search.test.ts` keeps both in step. `terms` are
// the row's choices (Dark finds the theme), `aside` what a hit shows at its end.
type Text = (m: Messages) => string;
export type SettingEntry = { id: string; section: Section; label: Text; hint?: Text; terms?: (m: Messages) => string[]; aside?: () => string };

const s = (id: string, section: Section, label: Text, hint?: Text, terms?: (m: Messages) => string[]): SettingEntry => ({ id, section, label, hint, terms });

export const SETTINGS: SettingEntry[] = [
  s('language', 'general', (m) => m.appearance.language, (m) => m.settings.languageHint),
  s('dateFormat', 'general', (m) => m.settings.dateFormat, (m) => m.settings.dateFormatHint),
  s('theme', 'general', (m) => m.appearance.title, (m) => m.settings.themeHint, (m) => [m.appearance.light, m.appearance.dark, m.appearance.allBlack, m.appearance.auto]),
  s('accent', 'general', (m) => m.settings.accent, (m) => m.settings.accentHint),
  s('iconColors', 'general', (m) => m.settings.iconColors, (m) => m.settings.iconColorsHint),
  s('uiScale', 'general', (m) => m.settings.uiScale, (m) => m.settings.uiScaleHint),
  s('quickAccess', 'general', (m) => m.quickAccess.title, (m) => m.quickAccess.hint, (m) => [m.quickAccess.above, m.quickAccess.below]),
  s('quickAccessCommands', 'general', (m) => m.quickAccess.customize.replace('…', '')),
  s('favorites', 'general', (m) => m.ribbon.tabs.favorites, (m) => m.favorites.hint, (m) => [m.favorites.customize]),
  s('chrome', 'general', (m) => m.ribbon.chrome.title, undefined, (m) => [m.ribbon.chrome.ribbon, m.ribbon.chrome.modern]),

  s('wordCompletion', 'editing', (m) => m.wordCompletion.enabled, (m) => m.wordCompletion.hint),
  s('wordSpace', 'editing', (m) => m.wordCompletion.appendSpace, (m) => m.wordCompletion.appendSpaceHint),
  s('wordLength', 'editing', (m) => m.wordCompletion.minLength, (m) => m.wordCompletion.minLengthHint),
  s('wordClear', 'editing', (m) => m.wordCompletion.clear),
  s('dictation', 'editing', (m) => m.dictation.enable, (m) => m.dictation.enableHint),
  s('dictationService', 'editing', (m) => m.dictation.service, (m) => m.dictation.serviceHint),
  s('dictationConsent', 'editing', (m) => m.dictation.consent, (m) => m.dictation.consentHint),
  s('dictationServer', 'editing', (m) => m.dictation.server, (m) => m.dictation.serverHint),
  s('dictationModel', 'editing', (m) => m.dictation.serverModel, (m) => m.dictation.serverModelHint),
  s('defaultFont', 'editing', (m) => m.settings.defaultFont, (m) => m.settings.defaultFontHint),
  s('numberRecognition', 'editing', (m) => m.table.numberRecognition, (m) => m.table.numberRecognitionHint),
  s('autoCorrect', 'editing', (m) => m.ribbon.autoCorrect, (m) => m.settings.autoCorrectHint),

  s('ruler', 'view', (m) => m.ruler.show, (m) => m.settings.rulerHint),
  s('lengthUnit', 'view', (m) => m.ruler.unit, (m) => m.ruler.unitHint),
  s('formattingMarks', 'view', (m) => m.toolbarExpanded.formattingMarks, (m) => m.settings.formattingMarksHint),
  s('fieldShading', 'view', (m) => m.view.fieldShadings, (m) => m.view.fieldShadingsTitle),
  s('pageLabels', 'view', (m) => m.settings.pageLabels, (m) => m.settings.pageLabelsHint),
  s('floatingToolbars', 'view', (m) => m.settings.floatingToolbars, (m) => m.settings.floatingToolbarsHint),

  s('spelling', 'review', (m) => m.settings.spelling, (m) => m.settings.spellingHint),
  s('spellLanguage', 'review', (m) => m.spellPicker.label, (m) => m.settings.spellLanguageHint),
  s('autoLanguage', 'review', (m) => m.spellPicker.autoDetect, (m) => m.spellPicker.autoDetectHint),
  s('grammar', 'review', (m) => m.settings.grammar, (m) => m.grammar.hint),
  s('grammarServer', 'review', (m) => m.grammar.server, (m) => m.grammar.serverHint),
  s('grammarServerAll', 'review', (m) => m.grammar.serverAll, (m) => m.grammar.serverAllHint),
  s('userName', 'review', (m) => m.settings.userName, (m) => m.settings.userNameHint),
  s('showComments', 'review', (m) => m.comments.showPane, (m) => m.settings.commentsHint),
  s('commentPlace', 'review', (m) => m.settings.commentPlace, (m) => m.settings.placeHint),
  s('showResolved', 'review', (m) => m.comments.showResolved, (m) => m.settings.resolvedHint),
  s('showChanges', 'review', (m) => m.revisions.showPane, (m) => m.settings.changesHint),
  s('changePlace', 'review', (m) => m.settings.changePlace, (m) => m.settings.placeHint),

  s('collabOffer', 'collab', (m) => m.settings.collabOffer, (m) => m.settings.collabOfferHint),
  s('chatPreviews', 'collab', (m) => m.settings.chatPreviews, (m) => m.settings.chatPreviewsHint),
  s('titleCount', 'collab', (m) => m.settings.titleCount, (m) => m.settings.titleCountHint),
  s('chatOnJoin', 'collab', (m) => m.settings.chatOnJoin, (m) => m.settings.chatOnJoinHint),
  s('arrivals', 'collab', (m) => m.settings.arrivals, (m) => m.settings.arrivalsHint),

  s('aiEnable', 'ai', (m) => m.ai.enable, (m) => m.ai.enableHint),
  s('aiSide', 'ai', (m) => m.ai.side, (m) => m.ai.sideHint),
  s('aiProvider', 'ai', (m) => m.ai.provider, (m) => m.ai.providerHint),
  s('aiEndpoint', 'ai', (m) => m.ai.endpoint, (m) => m.ai.endpointHint),
  s('aiModel', 'ai', (m) => m.ai.model, (m) => m.ai.modelHint),
  s('aiContext', 'ai', (m) => m.ai.contextSize, (m) => m.ai.contextSizeHint),
  s('aiApiKey', 'ai', (m) => m.ai.apiKey, (m) => m.ai.apiKeyHint),
  s('aiCommands', 'ai', (m) => m.ai.customCommands, (m) => m.ai.customCommandsHint),

  s('documents', 'storage', (m) => m.settings.documents, (m) => m.settings.autosaveHint),
  s('keepClips', 'storage', (m) => m.clipboardHistory.keep, (m) => m.clipboardHistory.keepHint),
  s('backup', 'storage', (m) => m.backup.title, (m) => m.backup.hint, (m) => [m.backup.backupTitle, m.backup.restoreTitle, m.backup.aliases]),
  s('recentFiles', 'storage', (m) => m.app.recentFiles, (m) => m.settings.recentFilesHint),
];

/** The Keyboard shortcuts section's rows, as listed now. */
export const shortcutEntries = (): SettingEntry[] => SHORTCUT_GROUPS.flatMap((g) => g.rows
  .map((r) => ({ id: rowSetting(r), section: 'shortcuts' as const, label: r.label, hint: g.title, aside: () => comboHint(rowCombo(r)) })));

// A label match first (the English one too, so "dark" works in every UI language), then a
// choice's name, then the hint's words; case and accents fold away.
export function searchSettings(query: string, entries: SettingEntry[], m: Messages, limit = 12): SettingEntry[] {
  const q = norm(query.trim());
  if (!q) return [];
  const best = (texts: string[]) => Math.max(0, ...texts.map((x) => score(q, x)));
  const rate = (e: SettingEntry) => {
    const label = best([e.label(m), e.label(en)]);
    if (label) return 10 + label;
    const terms = best([...(e.terms?.(m) ?? []), ...(e.terms?.(en) ?? [])]);
    if (terms) return 5 + terms;
    return e.hint && norm(e.hint(m)).includes(q) ? 1 : 0;
  };
  return entries
    .map((e, i) => ({ e, i, s: rate(e) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((r) => r.e);
}
