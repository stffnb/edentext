// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';

// Whether a section counting anew opens on the next sheet whatever its number, as Word lays
// out a DOCX or RTF (measured). LibreOffice, and so an ODT, leaves a sheet blank for the
// number's side. An ODT made of such a document keeps it in settings.xml, which LibreOffice drops.

const KEY = docKey('edentext-restarts-any-side');

export function loadRestartsAnySide(): boolean {
  return docStore.getItem(KEY) === 'true';
}

export function saveRestartsAnySide(on: boolean): void {
  if (on) docStore.setItem(KEY, 'true');
  else docStore.removeItem(KEY);
}
