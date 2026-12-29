// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The height a screen keyboard leaves. Firefox and Chrome (`interactive-widget` in index.html)
// shrink the window; iOS shrinks only the visual viewport, so there `--visible-h` cuts the app
// to it (global.css). A mouse as the main pointer leaves all of this alone.

/** Less than this is an address bar coming back, not a keyboard. */
const KEYBOARD_PX = 120;

const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
let covered = false;

/** How high the part of the window is that shows: what menus and dialogs have to fit. */
export const viewHeight = (): number => (covered ? visualViewport!.height : window.innerHeight);

/** Follows the keyboard; `onOpen` runs after each step that took height away. */
export function watchKeyboard(onOpen: () => void): () => void {
  const vv = window.visualViewport;
  const root = document.documentElement;
  let width = 0, tallest = 0, last = 0;
  const follow = (e?: Event) => {
    if (!coarse()) return;
    // A page pinched larger shows less of itself without a keyboard.
    covered = !!vv && Math.abs(vv.scale - 1) < 0.01 && window.innerHeight - vv.height > KEYBOARD_PX;
    if (covered) root.style.setProperty('--visible-h', `${vv!.height}px`);
    else root.style.removeProperty('--visible-h');
    root.toggleAttribute('data-keyboard', covered);
    // iOS pans the page up to a caret it thinks covered; the app shows it by itself. A
    // dialog's field keeps the pan.
    if (covered && vv!.offsetTop > 0 && !document.querySelector('dialog[open]')) window.scrollTo(0, 0);
    const h = viewHeight();
    if (window.innerWidth !== width) { width = window.innerWidth; tallest = 0; last = h; }
    tallest = Math.max(tallest, h, window.innerHeight);
    const was = last;
    last = h;
    // Open menus place themselves anew as the window's size changes, which iOS leaves alone.
    if (h !== was && e?.currentTarget === vv) window.dispatchEvent(new Event('resize'));
    if (h < was && tallest - h > KEYBOARD_PX) onOpen();
  };
  follow();
  window.addEventListener('resize', follow);
  vv?.addEventListener('resize', follow);
  vv?.addEventListener('scroll', follow);
  return () => {
    window.removeEventListener('resize', follow);
    vv?.removeEventListener('resize', follow);
    vv?.removeEventListener('scroll', follow);
  };
}
