// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';

// Whether a justified line ending in a manual line break is justified too: on in Word and
// LibreOffice unless the file says otherwise (DOCX w:doNotExpandShiftReturn, ODF
// DoNotJustifyLinesWithManualBreak). CSS never does it; extensions/justifyShrink.ts does.

const KEY = docKey('edentext-justify-before-break');

export function loadJustifyBeforeBreak(): boolean {
  return docStore.getItem(KEY) !== 'false';
}

export function saveJustifyBeforeBreak(on: boolean): void {
  if (on) docStore.removeItem(KEY);
  else docStore.setItem(KEY, 'false');
}
