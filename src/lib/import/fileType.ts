// What a file that is no ODF or OOXML package is, told by its content (the extension
// only parts Markdown from plain text), so opening it can name the format it has.

import { cfbStreamNames } from '../crypto/protect';
import en from '../i18n/locales/en';

export type UnsupportedType = 'doc' | 'office' | 'rtf' | 'pdf' | 'fodt' | 'html' | 'markdown' | 'text';

const MESSAGES: Record<UnsupportedType, string> = {
  doc: en.importError.unsupportedDoc,
  office: en.importError.unsupportedOffice,
  rtf: en.importError.unsupportedRtf,
  pdf: en.importError.unsupportedPdf,
  fodt: en.importError.unsupportedFodt,
  html: en.importError.unsupportedHtml,
  markdown: en.importError.unsupportedMarkdown,
  text: en.importError.unsupportedText,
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
    return null;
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
  return /\.(?:md|markdown)$/i.test(name) ? 'markdown' : 'text';
}

/** The error opening such a file throws: the English text, localized where it is shown. */
export function unsupportedError(type: UnsupportedType): Error {
  return new Error(MESSAGES[type]);
}

// What File ▸ Open takes: the file input's `accept` and a dropped file's test.
const DOCUMENT_EXTENSIONS = ['.odt', '.ott', '.docx', '.dotx'];
const DOCUMENT_MIMES = [
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.text-template',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
];

export const OPEN_ACCEPT = [...DOCUMENT_EXTENSIONS, ...DOCUMENT_MIMES].join(',');

export function isDocumentFile(file: { name: string; type: string }): boolean {
  const name = file.name.toLowerCase();
  return DOCUMENT_EXTENSIONS.some((ext) => name.endsWith(ext)) || DOCUMENT_MIMES.includes(file.type);
}

export function isPictureFile(file: { type: string }): boolean {
  return file.type.startsWith('image/');
}
