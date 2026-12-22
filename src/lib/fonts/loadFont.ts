// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

const ASK_AGAIN_MS = 500;
const LIMIT_MS = 30_000;

/**
 * `document.fonts.load` for a face of the stylesheets that always settles. Firefox can replace
 * the page's FontFace objects early in its run; a load under way on an old one stays pending
 * for good, and asking again reaches the new one. Empty when nothing came within LIMIT_MS.
 */
export function loadFont(font: string, text?: string): Promise<FontFace[]> {
  return new Promise<FontFace[]>((resolve, reject) => {
    const ask = () => void document.fonts.load(font, text).then(resolve, reject).finally(stop);
    ask();
    const again = setInterval(ask, ASK_AGAIN_MS);
    const limit = setTimeout(() => { stop(); resolve([]); }, LIMIT_MS);
    function stop() {
      clearInterval(again);
      clearTimeout(limit);
    }
  });
}
