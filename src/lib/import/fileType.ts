// What a file that is no ODF or OOXML package is, told by its content (the extension
// only parts Markdown from plain text, and an HTML fragment from text), so opening it can name the format it has.

import { cfbStreamNames } from '../crypto/protect';
import en from '../i18n/locales/en';
import type { TextFormat } from './textFormats';
import { featureOn, type Feature } from '../features';

export type UnsupportedType = 'doc' | 'office' | 'rtf' | 'pdf' | 'fodt' | 'html' | 'markdown' | 'text';

const MESSAGES: Record<Exclude<UnsupportedType, 'rtf'>, string> = {
  doc: en.importError.unsupportedDoc,
  office: en.importError.unsupportedOffice,
  pdf: en.importError.unsupportedPdf,
  fodt: en.importError.unsupportedFodt,
  // Only thrown while the `textFiles` feature is hidden (`textFormatOf`).
  text: en.importError.unsupportedText,
  markdown: en.importError.unsupportedText,
  html: en.importError.unsupportedText,
};

function head(bytes: Uint8Array): string | null {
  const sample = bytes.subarray(0, 4096);
  if (sample[0] === 0xff && sample[1] === 0xfe) return new TextDecoder('utf-16le').decode(sample.subarray(2));
  if (sample[0] === 0xfe && sample[1] === 0xff) return new TextDecoder('utf-16be').decode(sample.subarray(2));
  if (sample.includes(0)) return null;
  try {
    // Streamed: a sample ending inside a character is no invalid sequence.
    return new TextDecoder('utf-8', { fatal: true }).decode(sample, { stream: true });
  } catch {
    // Text in a single-byte code page has no control bytes but tab, line ends and form feed.
    return sample.some((b) => b < 0x20 && b !== 9 && b !== 10 && b !== 12 && b !== 13) ? null : new TextDecoder('windows-1252').decode(sample);
  }
}

/** The unsupported format the bytes hold, or null for a package (or unknown binary). */
export function unsupportedType(bytes: Uint8Array, name = ''): UnsupportedType | null {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return null;
  const streams = cfbStreamNames(bytes);
  if (streams) return streams.includes('WordDocument') ? 'doc' : streams.includes('EncryptedPackage') ? null : 'office';
  if (bytes.length >= 5 && String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-') return 'pdf';
  const text = head(bytes)?.trimStart();
  if (text == null) return null;
  if (text.startsWith('{\\rtf')) return 'rtf';
  if (/^<\?xml/.test(text) && /<office:document[\s>]/.test(text)) return 'fodt';
  if (/^<!doctype html|^<html[\s>]|<(?:html|head|body)[\s>]/i.test(text)) return 'html';
  // A page fragment (no html, head or body) is HTML by its name and a tag.
  if (/\.html?$/i.test(name) && /<[a-z][\w-]*[\s/>]/i.test(text)) return 'html';
  return /\.(?:md|markdown)$/i.test(name) ? 'markdown' : 'text';
}

/** The error opening such a file throws: the English text, localized where it is shown. */
export function unsupportedError(type: Exclude<UnsupportedType, 'rtf'>): Error {
  return new Error(MESSAGES[type]);
}

/** A text, Markdown or HTML file, which opens as a new document bound to no file; null
 *  while the `textFiles` feature is hidden, so opening one throws `unsupportedError`. */
export function textFormatOf(type: UnsupportedType | null): TextFormat | null {
  if (!featureOn('textFiles')) return null;
  return type === 'text' || type === 'markdown' || type === 'html' ? type : null;
}

// What File ▸ Open takes: the file input's `accept` and a dropped file's test. The
// formats it cannot open (.doc) are offered too, so opening one says what to do with it.
const DOCUMENT_EXTENSIONS = ['.odt', '.ott', '.odm', '.docx', '.dotx', '.docm', '.dotm', '.txt', '.md', '.markdown', '.html', '.htm', '.rtf', '.doc'];
const DOCUMENT_MIMES = [
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.text-template',
  'application/vnd.oasis.opendocument.text-master',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  'application/vnd.ms-word.document.macroEnabled.12', 'application/vnd.ms-word.template.macroEnabled.12',
  'text/plain', 'text/markdown', 'text/html', 'application/rtf', 'text/rtf', 'application/msword',
];

// A master document (.odm), a macro-enabled one (.docm, .dotm) and text, Markdown and HTML
// only while their feature shows (`features.ts`): without it a .docm's macros would be dropped under its name.
const GATED: Record<string, Feature> = {
  '.txt': 'textFiles', '.md': 'textFiles', '.markdown': 'textFiles', '.html': 'textFiles', '.htm': 'textFiles',
  'text/plain': 'textFiles', 'text/markdown': 'textFiles', 'text/html': 'textFiles',
  '.odm': 'masterDocs', 'application/vnd.oasis.opendocument.text-master': 'masterDocs',
  '.docm': 'macros', '.dotm': 'macros', 'application/vnd.ms-word.document.macroEnabled.12': 'macros', 'application/vnd.ms-word.template.macroEnabled.12': 'macros',
};
const offered = (list: string[]) => list.filter((x) => !(x in GATED) || featureOn(GATED[x]));

export function openAccept(): string {
  return [...offered(DOCUMENT_EXTENSIONS), ...offered(DOCUMENT_MIMES)].join(',');
}

export function isDocumentFile(file: { name: string; type: string }): boolean {
  const name = file.name.toLowerCase();
  return offered(DOCUMENT_EXTENSIONS).some((ext) => name.endsWith(ext)) || offered(DOCUMENT_MIMES).includes(file.type);
}

export function isPictureFile(file: { type: string }): boolean {
  return file.type.startsWith('image/');
}
