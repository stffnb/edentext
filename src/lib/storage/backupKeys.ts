// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Every name the app stores something under in the browser, and whether a backup file takes it
// (docs/architecture/backup.md). A name missing here fails tests/unit/backup.test.ts; one that
// is not a `setting` never reaches a file and is never written from one.

export type StorageClass =
  /** A preference, or what the user typed in: in the file, read back by `backupSettings.ts`. */
  | 'setting'
  /** AutoText and the own templates, which the file holds as documents of their own. */
  | 'library'
  /** Addresses, keys, and every switch or consent by which text or speech leaves the computer. */
  | 'service'
  /** What this one browser keeps or runs: decided on each computer, never by a file. */
  | 'local'
  /** What working leaves behind. */
  | 'trace'
  /** One document's, or an open tab's. */
  | 'document';

const names = (kind: StorageClass, list: string) => list.split(/\s+/).filter(Boolean).map((name) => [`edentext-${name}`, kind] as const);

export const STORAGE_KEYS: ReadonlyMap<string, StorageClass> = new Map([
  ...names('setting', `accent app-language auto-language autocorrect autocorrect-entries autocorrect-lists collab
    date-format default-font favorites field-shading floating-toolbars focus-dim formatting-marks icon-colors
    length-unit markup-change-place markup-changes markup-comment-place markup-comments markup-mode markup-resolved
    navigator number-recognition page-columns page-labels panes phone-view phone-zoom print-markup quick-access ribbon-collapsed ruler
    shortcuts source-library spell-check split text-library theme ui-scale user-dictionary user-name view-mode zoom zoom-fit`),
  // Without the words collected from documents; of the assistant's, only the user's own commands.
  ...names('setting', 'word-completion ai'),
  ...names('library', 'autotext own-templates'),
  ...names('service', 'dictation grammar-check grammar-server'),
  ...names('local', 'ai-width chrome clipboard-keep download-hint features keep-documents toolbar-category toolbar-expanded'),
  ...names('trace', 'clipboard recent recent-chars recent-commands recent-files recent-fonts share'),
  ...names('document', `app-doc balance-spaces caret comment-drafts doc doc-app doc-behind doc-broken doc-file doc-format doc-language doc-language-other
    doc-language-tag doc-loading doc-name doc-properties doc-protected doc-unsaved docx-compat docx-protection docx-section
    edit-restriction fold-marks fonts footer footer-even footer-first header header-even header-first hf-different-first
    hf-distances hf-frames hf-odd-even hf-sections hyphenation images justify-before-break justify-shrink line-grid
    line-numbering live macros mail-merge notes opening page-decor page-format page-margins page-numbering
    page-orientation page-rtl page-valign record-changes record-lock restarts-any-side rules-outside session-pictures snapshots
    spacing-at-page-start spacing-model styles tab-doc tab-interval unkept unstored-taken zone-text-through`),
]);

/** The keys a file may hold. */
export const SETTING_KEYS: readonly string[] = [...STORAGE_KEYS].filter(([, kind]) => kind === 'setting').map(([key]) => key);
