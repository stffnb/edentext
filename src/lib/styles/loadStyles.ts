// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { StyleSheet } from './styleSheet';

// The style sheet of a document or template file (.odt/.ott/.docx/.dotx/.docm/.dotm), read by content:
// a file whose extension lies is tried as the other format, as opening one is.
export async function stylesOfFile(bytes: Uint8Array, name: string): Promise<StyleSheet> {
  const [{ importOdt }, { importDocx }] = await Promise.all([import('../import/odt'), import('../import/docx')]);
  const docx = /\.do[ct][xm]$/i.test(name);
  try {
    return (docx ? importDocx(bytes) : importOdt(bytes)).styles;
  } catch (err) {
    try {
      return (docx ? importOdt(bytes) : importDocx(bytes)).styles;
    } catch { throw err; }
  }
}
