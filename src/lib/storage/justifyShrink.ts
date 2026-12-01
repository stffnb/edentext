import { docKey, docStore } from './docScope';

// LibreOffice's JustifyLinesWithShrinking (settings.xml), which it sets for a DOCX in
// compatibilityMode 15: justified lines may shrink their spaces (extensions/justifyShrink.ts).
// Off for a new document, as in LibreOffice.

const KEY = docKey('edentext-justify-shrink');

export function loadJustifyShrink(): boolean {
  return docStore.getItem(KEY) === 'true';
}

export function saveJustifyShrink(on: boolean): void {
  if (on) docStore.setItem(KEY, 'true');
  else docStore.removeItem(KEY);
}
