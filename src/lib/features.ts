// Features whose code ships but whose entry points stay hidden until they are tested
// (docs/architecture/features.md). Only the UI, the command search and the assistant are
// gated: documents carrying such content still open, render and save as before.

export const FEATURES = [
  'charts', 'shapes', 'wordArt', 'multiFrame',
  'mailMerge', 'masterDocs', 'variables', 'restrictEditing',
  'sourceLibrary', 'drawTable', 'fontFeatures', 'exportFormats',
  'coverPage', 'versionHistory', 'signatures', 'macros',
  'languageTool', 'blockSelect', 'printOptions', 'textFiles',
  'iconAccents',
] as const;
export type Feature = (typeof FEATURES)[number];

/** `localStorage['edentext-features']`: `all`, or a comma list of feature ids. */
export const FEATURES_KEY = 'edentext-features';

/** Ribbon/island command ids (`ribbon/commands.ts`) each feature hides. */
export const FEATURE_COMMANDS: Record<Feature, readonly string[]> = {
  charts: ['chart'],
  shapes: ['shapes', 'shape'],
  wordArt: ['wordArt', 'textWarp'],
  multiFrame: ['alignObjects', 'groupObjects'],
  mailMerge: ['mailMergeSource', 'mailMergeField', 'mailMergePreview', 'mailMergeNext', 'mailMergePrevious', 'mailMergeToDocument'],
  masterDocs: [],
  variables: ['userVariables', 'conditionalText', 'hiddenParagraph'],
  restrictEditing: ['restrictEditing'],
  sourceLibrary: ['importSources'],
  drawTable: ['drawTable', 'tableEraser'],
  fontFeatures: [],
  exportFormats: ['exportRtf', 'exportEpub'],
  coverPage: ['coverPage'],
  versionHistory: ['versionHistory'],
  signatures: [],
  // Save As offers .docm/.dotm only with the feature on (SaveFormatDialog's `macros`).
  macros: [],
  languageTool: [],
  blockSelect: [],
  printOptions: [],
  textFiles: ['exportText', 'exportMarkdown', 'exportHtml'],
  iconAccents: [],
};

/** CSS the assistant may write only while its feature is on (`ai/dialect.ts` strips it). */
export const FEATURE_CSS: Partial<Record<Feature, readonly string[]>> = {
  shapes: ['border-radius', 'shape'],
  fontFeatures: ['font-feature-settings'],
};

let host: readonly string[] = [];

/** The CSS properties of the hidden features, which the assistant neither reads of nor writes. */
export function hiddenCss(): string[] {
  return FEATURES.filter((f) => !featureOn(f)).flatMap((f) => FEATURE_CSS[f] ?? []);
}

/** The installation's `features` list (`edentext.config.json`), read before the app mounts. */
export function setHostFeatures(v: unknown): void {
  host = v === 'all' ? ['all'] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function stored(): string[] {
  try {
    return (globalThis.localStorage?.getItem(FEATURES_KEY) ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  } catch { return []; }
}

export function featureOn(id: Feature): boolean {
  const on = [...host, ...stored()];
  return on.includes('all') || on.includes(id);
}

/** Whether a command id belongs to a hidden feature: an id or `<id>-<key>` from its list. */
export function commandHidden(cmd: string): boolean {
  return FEATURES.some((f) => !featureOn(f) && FEATURE_COMMANDS[f].some((id) => cmd === id || cmd.startsWith(`${id}-`)));
}
