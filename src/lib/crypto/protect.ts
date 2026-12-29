// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Password protection of the saved file: the one module the app and saveFile.ts see.
// The format modules and their crypto libraries load only when a password is in play.

import { ImportLimitError, unzipWithinLimits } from '../import/importLimits';
import { isCfb, readCfb } from './cfb';
import { encryptionError, UNSUPPORTED_ENCRYPTION, WRONG_PASSWORD } from './errors';

export { UNSUPPORTED_ENCRYPTION, WRONG_PASSWORD };

export type Protection = 'odf' | 'ooxml' | null;

/** The stream names of a compound file, null when it is none or cannot be read. */
export function cfbStreamNames(bytes: Uint8Array): string[] | null {
  if (!isCfb(bytes)) return null;
  const names: string[] = [];
  try {
    readCfb(bytes, (name) => { names.push(name); return false; });
  } catch {
    return null;
  }
  return names;
}

// An encrypted OOXML file is not a zip at all but a compound file holding the encrypted
// package. So is a legacy binary document (.doc, .xls), which has no such stream.
export function isProtected(bytes: Uint8Array): Protection {
  if (isCfb(bytes)) return cfbStreamNames(bytes)?.includes('EncryptedPackage') ? 'ooxml' : null;
  return isEncryptedOdfSync(bytes) ? 'odf' : null;
}

// Kept here rather than imported from ./odf so that the check itself pulls in no crypto.
function isEncryptedOdfSync(bytes: Uint8Array): boolean {
  try {
    // The first manifest only: a repeated name must not be inflated again and again.
    let found = false;
    const manifest = unzipWithinLimits(bytes, (name) => name === 'META-INF/manifest.xml' && !found && (found = true))['META-INF/manifest.xml'];
    return manifest !== undefined && new TextDecoder().decode(manifest).includes('encryption-data');
  } catch {
    return false;
  }
}

function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b;
}

// Which format to write is decided by the package we are handed, not by a file name.
function containerOf(bytes: Uint8Array): Protection {
  if (!isZip(bytes)) return null;
  try {
    const files = unzipWithinLimits(bytes, (name) => name === 'mimetype' || name === '[Content_Types].xml');
    if (files['mimetype']) return 'odf';
    if (files['[Content_Types].xml']) return 'ooxml';
  } catch { /* not a package we can protect */ }
  return null;
}

export async function encryptPackage(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const container = containerOf(bytes);
  if (container === 'odf') {
    const { encryptOdf } = await import('./odf');
    return encryptOdf(bytes, password);
  }
  if (container === 'ooxml') {
    const { encryptOoxml } = await import('./ooxml');
    return encryptOoxml(bytes, password);
  }
  throw encryptionError(UNSUPPORTED_ENCRYPTION);
}

export async function decryptPackage(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const decrypt = isProtected(bytes) === 'odf' ? (await import('./odf')).decryptOdf
    : isCfb(bytes) ? (await import('./ooxml')).decryptOoxml
      : null;
  if (!decrypt) throw encryptionError(UNSUPPORTED_ENCRYPTION);
  try {
    return await decrypt(bytes, password);
  } catch (e) {
    if (e instanceof ImportLimitError || (e as Error)?.name === 'EncryptionError') throw e;
    // A size the ciphers refuse, from a damaged file: their own text would reach the user.
    throw encryptionError(UNSUPPORTED_ENCRYPTION);
  }
}

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

/** The hash LibreOffice keeps of the password guarding recording: plain SHA-256 of UTF-8. */
export async function recordKey(password: string): Promise<string> {
  const { sha256 } = await import('@noble/hashes/sha2.js');
  return base64(sha256(new TextEncoder().encode(password)));
}

/** Whether `password` opens `key`; a key of 20 bytes is an older file's SHA-1, in one of three spellings. */
export async function recordKeyMatches(key: string, password: string): Promise<boolean> {
  let raw: string;
  try { raw = atob(key); } catch { return false; }
  if (raw.length !== 20) return key === await recordKey(password);
  const { sha1 } = await import('@noble/hashes/legacy.js');
  const utf16 = (high: number) => Uint8Array.from([...Array(password.length).keys()].flatMap((i) => {
    const unit = password.charCodeAt(i);
    return high ? [unit >> 8, unit & 255] : [unit & 255, unit >> 8];
  }));
  return [new TextEncoder().encode(password), utf16(0), utf16(1)].some((bytes) => base64(sha1(bytes)) === key);
}

/** Whether `password` lifts a protection: its own key, else a DOCX hash; one with neither needs none. */
export async function protectionOpens(p: { key?: string; word?: string }, password: string): Promise<boolean> {
  if (p.key) return recordKeyMatches(p.key, password);
  const { wordHasHash, wordPasswordMatches } = await import('./wordProtection');
  return !p.word || !wordHasHash(p.word) || wordPasswordMatches(p.word, password);
}

