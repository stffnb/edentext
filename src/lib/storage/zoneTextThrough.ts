// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { docKey, docStore } from './docScope';

// LibreOffice's UseFormerTextWrapping (settings.xml) switched off: a header's or footer's own
// text runs through the frames anchored in it. Missing or true, it wraps round them (probed).

const KEY = docKey('edentext-zone-text-through');

export function loadZoneTextThrough(): boolean {
  return docStore.getItem(KEY) === 'true';
}

export function saveZoneTextThrough(on: boolean): void {
  if (on) docStore.setItem(KEY, 'true');
  else docStore.removeItem(KEY);
}
