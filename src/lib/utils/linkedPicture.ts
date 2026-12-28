// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The address of a picture a file only links to (`linked` on an image node): kept for the
// next save, never loaded. Relative ones count from the document's folder, as in a DOCX.
import { isAllowedUri } from '@tiptap/extension-link';

const MAX_LENGTH = 4096;
// Control, line-separator and private-use characters (the exports' own marks), and what XML cannot hold.
// eslint-disable-next-line no-control-regex
const UNFIT = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ue000-\uf8ff\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** `v` where it may be written as a picture's address (http, https, file or relative), else null. */
export function linkedPicture(v: unknown): string | null {
  if (typeof v !== 'string' || !v || v.length > MAX_LENGTH || v.startsWith('#') || UNFIT.test(v)) return null;
  // The links' own check drops javascript: and its kind, spaced ones too, but takes mailto: and ftp:.
  return isAllowedUri(v, ['file']) && (/^(?:https?|file):/i.test(v) || !/^[a-z][a-z0-9+.-]*:/i.test(v)) ? v : null;
}

/** The address an ODF xlink:href names outside its package, or null for a part of it. */
export function linkedPictureOfOdf(href: string): string | null {
  // LibreOffice saves a Windows drive as a path up from the document (linkedSections.ts).
  const drive = /^(?:\.\.\/)+([a-z]:\/.*)$/i.exec(href);
  if (drive) return linkedPicture(`file:///${drive[1]}`);
  if (href.startsWith('../')) return linkedPicture(href.slice(3));
  return /^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(href) ? linkedPicture(href) : null;
}

/** A checked address as ODF writes it: a relative one starts at the package, a level deeper. */
export function odfPictureHref(address: string): string {
  if (address.startsWith('\\\\')) return `file:${address.replace(/\\/g, '/')}`;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(address)) return address;
  return `../${address.replace(/\\/g, '/')}`;
}
