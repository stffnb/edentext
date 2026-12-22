// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { loadFont } from '../fonts/loadFont';
import { holdSplash, splashShown } from './splash';

// The default document's faces (body regular, bold, italic; Arial for the headings; the
// list markers' symbols): the start screen waits for them, so no text changes face after it.
const FACES = ['400 12pt "Liberation Serif"', '700 12pt "Liberation Serif"', 'italic 400 12pt "Liberation Serif"',
  'italic 700 12pt "Liberation Serif"', '400 12pt Arial', '700 12pt Arial', '12pt "EdenText Symbols"'];

let faces: Promise<unknown> = Promise.resolve();

/** Loads behind the start screen what the first minutes ask for; nothing where it is not shown
 *  (automated runs, a build without it), which load as they always did. */
export function warmUp(): void {
  if (!splashShown()) return;
  faces = fonts();
  holdSplash(faces);
  // Opening a file is a first action as often as typing: its readers come in after.
  void afterFonts().then(() => Promise.all([import('../import/odt'), import('../import/docx')])).catch(() => {});
}

/** Settles once the faces are in, or a few seconds on, so other loads do not slow them down. */
export function afterFonts(): Promise<unknown> {
  return Promise.race([faces.catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
}

async function fonts(): Promise<void> {
  // WebKit can run this module before the stylesheet holding the @font-face rules is in.
  await Promise.all([...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
    .filter((link) => !link.sheet)
    .map((link) => new Promise((r) => { link.addEventListener('load', r, { once: true }); link.addEventListener('error', r, { once: true }); })));
  const loads = FACES.map((face) => loadFont(face));
  // A right-to-left interface is most likely typed in Arabic script.
  if (document.documentElement.dir === 'rtl') loads.push(loadFont('12pt "Noto Naskh Arabic"', 'ا'));
  await Promise.allSettled(loads);
  await document.fonts.ready;
}
