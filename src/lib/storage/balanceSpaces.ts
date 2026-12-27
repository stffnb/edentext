// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';

// ODF's BalanceSpacesAndIdeographicSpaces (settings.xml): every space is set at half the
// font size (probed in LibreOffice). The DOCX switch it is saved as,
// w:balanceSingleByteDoubleByteWidth, changes no space in Word: carried, never drawn.

const KEY = docKey('edentext-balance-spaces');

export function loadBalanceSpaces(): boolean {
  return docStore.getItem(KEY) === 'true';
}

export function saveBalanceSpaces(on: boolean): void {
  if (on) docStore.setItem(KEY, 'true');
  else docStore.removeItem(KEY);
}
