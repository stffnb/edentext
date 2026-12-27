// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Steffen Becker
// Types for embed.js, the EdenText embed helper; see docs/architecture/embed.md.

/** Presets the AI provider; the same fields as `ai` in edentext.config.json. Never a key:
 *  point `endpoint` at a proxy that adds it. `locked` keeps the reader from changing it. */
export interface EdenTextAi {
  enabled?: boolean;
  provider?: 'openai' | 'anthropic';
  endpoint?: string;
  model?: string;
  contextTokens?: number;
  locked?: boolean;
}

/** Presets the grammar check's LanguageTool server; the same fields as `grammar` in edentext.config.json. */
export interface EdenTextGrammar {
  /** A LanguageTool server's address, e.g. '/lt' behind the installation's proxy; /v2/check is appended. */
  server?: string;
  /** true keeps the reader from using a server of their own. */
  locked?: boolean;
}

/** Presets the speech server for dictation; the same fields as `dictation` in edentext.config.json. */
export interface EdenTextDictation {
  enabled?: boolean;
  /** An OpenAI-compatible transcription route, e.g. '/stt/v1' behind the installation's proxy. */
  server?: string;
  model?: string;
  /** true keeps the reader from using a speech server of their own. */
  locked?: boolean;
  /** false takes the browser's own speech recognition off the list of services. */
  webSpeech?: boolean;
}

/** Starting values for the reader's own settings, used only where the reader has chosen
 *  nothing; their choice is stored and wins. The same fields as `defaults` in edentext.config.json. */
export interface EdenTextDefaults {
  /** The spell check's waves and suggestions (Settings ▸ Editing). */
  spelling?: boolean;
  grammar?: boolean;
  /** false starts every AutoCorrect option off. */
  autoCorrect?: boolean;
  unit?: 'cm' | 'mm' | 'in' | 'pt' | 'pc';
  ruler?: boolean;
  /** A percentage from 20 to 300, or a fit that follows the window. */
  zoom?: number | 'pageWidth' | 'wholePage';
  theme?: 'light' | 'dark' | 'allBlack' | 'auto';
  /** A UI language code, e.g. 'de'. */
  locale?: string;
}

/** A template New from Template offers: a file by address, or its bytes with a file name. */
export interface EdenTextTemplate {
  /** Kept across a reload; derived from the address or file name when absent. */
  id?: string;
  /** A text, or one per language tag ('de', 'pt-BR'); the file name when absent. */
  name?: string | Record<string, string>;
  description?: string | Record<string, string>;
  /** An .ott, .odt, .dotx or .docx file; relative to the editor's page. */
  url?: string;
  bytes?: ArrayBuffer;
  fileName?: string;
  /** A picture of the first page; fetched, so another origin must allow CORS. */
  preview?: string;
}

/** The same fields as `templates` in edentext.config.json, plus entries by bytes. */
export interface EdenTextTemplates {
  enabled?: boolean;
  /** true adds the built-in templates, which an embedded editor leaves out by default. */
  builtIn?: boolean;
  /** Up to 50. */
  items?: EdenTextTemplate[];
}

/** Every setting holds for the page it was sent to and is never stored: send them with each `init`. */
export interface EdenTextSettings {
  /** The name on comments and recorded changes. */
  user?: string;
  /** A UI language code, e.g. 'en' or 'de'. Given to the constructor, the frame starts in it. */
  locale?: string;
  /** Given to the constructor, the start screen and the first frame are already in it. */
  theme?: 'light' | 'dark' | 'allBlack' | 'auto';
  /** 'modern' (the floating toolbar) is unfinished and ignored outside a development build. */
  chrome?: 'ribbon' | 'modern';
  /** false hides the horizontal and vertical ruler, true shows them; the reader can still toggle them. */
  ruler?: boolean;
  /** The host's file name for the document; not an edit. */
  name?: string;
  /** 'slate' | 'blue' | 'teal' | 'green' | 'violet' | 'berry' | 'graphite', or a '#rrggbb' colour. */
  accent?: string;
  /**
   * false hides the AI assistant and its settings; true leaves the choice to the user.
   * The assistant is on by default and sends document text to a provider the user enters,
   * so a host that must keep documents in-house sends `ai: false` with every `init`,
   * or an object that presets (and with `locked`, fixes) its own provider.
   */
  ai?: boolean | EdenTextAi;
  /**
   * false hides dictation; an object presets its speech server. The frame is allowed the
   * microphone unless the constructor's options say `dictation: false`.
   */
  dictation?: boolean | EdenTextDictation;
  /** Presets the LanguageTool server that checks grammar in languages other than English. */
  grammar?: EdenTextGrammar;
  /** false switches the spell check off, above the reader's own setting; no dictionary is loaded. */
  spelling?: boolean | { enabled?: boolean };
  /** Starting values for the reader's settings; unlike the options above, the reader's own choice wins. */
  defaults?: EdenTextDefaults;
  /**
   * New from Template shows only for an object with `items` or `builtIn: true`; false
   * hides it. Save as Template never shows, as the host keeps the files.
   */
  templates?: boolean | EdenTextTemplates;
  /**
   * true shows the document without letting the reader change it; they still scroll, zoom,
   * search, copy and print, and `load` and `export` work as before. false (default) hands it
   * back. It locks the interface and is no access control: check the rights where you save.
   */
  readOnly?: boolean;
}

export interface EdenTextOptions extends EdenTextSettings {
  /** The EdenText instance, by default the one serving embed.js. */
  url?: string;
  /**
   * 'lazy' (default): the iframe loads once it nears the viewport, so `ready` waits until
   * then. 'eager': it loads with the host page.
   */
  loading?: 'lazy' | 'eager';
  /**
   * true: the host calls `load` once `ready` resolves, and the start screen stays up until
   * that document is laid out and painted (or `newDocument` is called), so the
   * reader never sees an empty document first. A `load` not sent within 10 s of `ready` no longer
   * holds it, and one sent is waited for 30 s at most. Without it the start screen goes when the editor is up.
   */
  awaitLoad?: boolean;
}

export interface EdenTextEvents {
  /** Sent with the first unsaved change, and before a `saveRequest`. */
  dirty: { type: 'dirty'; dirty: boolean };
  /** The reader pressed Save or Ctrl+S. */
  saveRequest: { type: 'saveRequest' };
  warning: { type: 'warning'; warnings: string[] };
  /** The reader started a new, unsaved document from a template: it has no file of the host's yet. */
  template: { type: 'template'; template: string; name: string };
}

export class EdenTextFrame {
  constructor(container: HTMLElement, options?: EdenTextOptions);
  /** Resolves once the editor is up and has taken the settings. */
  readonly ready: Promise<EdenTextFrame>;
  /** The EdenText version, set once `ready` resolves. */
  version?: string;
  configure(settings: EdenTextSettings): Promise<void>;
  /** Resolves false when the reader backed out, e.g. at a password prompt. */
  load(data: Blob | ArrayBuffer | Uint8Array, name?: string): Promise<boolean>;
  newDocument(name?: string): Promise<void>;
  /** The document stays changed until `markSaved(file)`. */
  export(format: 'odt' | 'docx' | 'pdf'): Promise<File>;
  /**
   * The file is stored: what the reader changed after its export still counts as unsaved.
   * Pass the `File` that `export` returned. Without it, the latest `odt` or `docx` export
   * of this document is meant (a `pdf` only where there is no other).
   */
  markSaved(file?: File): Promise<void>;
  /**
   * A message of a type this helper has no method for, which a module compiled into the
   * instance answers; an instance without it rejects.
   */
  send(type: string, data?: Record<string, unknown>): Promise<unknown>;
  on<K extends keyof EdenTextEvents>(type: K, fn: (message: EdenTextEvents[K]) => void): () => void;
  /** An event of a module compiled into the instance. */
  on(type: string, fn: (message: Record<string, unknown>) => void): () => void;
  destroy(): void;
}
