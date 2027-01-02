// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Document zoom (the CSS scale on .paper, Editor.svelte) — bounds and the
// wheel-gesture → scale-factor conversion.

export const MIN_ZOOM = 20;
export const MAX_ZOOM = 300;
// Both word processors' fit modes; while one is on, the zoom follows the window.
export type ZoomFit = 'none' | 'pageWidth' | 'wholePage';

export function clampZoom(value: number): number {
  return Math.round(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value)));
}

// The zoom at which a row of `columns` whole pages fills the window. Both word
// processors re-zoom when the view layout changes. `page` is one grid cell in document
// px, gaps included: the width to the next column, the cycle to the next row.
export function fitPagesZoom(
  box: { width: number; height: number },
  page: { width: number; cycle: number },
  columns: number,
): number {
  const n = Math.max(1, columns);
  return clampZoom(Math.floor(Math.min(box.width / n / page.width, box.height / page.cycle) * 100));
}

// Gesture feel, tune here: sensitivity per wheel unit and the per-event cap that
// keeps one mouse notch (deltaY ±100) from jumping several hundred percent.
const SENSITIVITY = 1 / 200;
const DELTA_CAP = 30;
const LINE_HEIGHT_PX = 16; // Firefox reports wheel deltas in lines (deltaMode 1)

// Multiplicative, so a step feels the same at 30% as at 250% — a touchpad
// two-finger zoom is a scale gesture, and the browser derives deltaY from it.
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * LINE_HEIGHT_PX : deltaY;
  const capped = Math.max(-DELTA_CAP, Math.min(DELTA_CAP, px));
  return Math.exp(-capped * SENSITIVITY);
}

// The zoom an element is drawn at: its painted height over its laid-out one, read from the
// computed height with its fraction. offsetHeight rounds to whole px, which skewed the ratio
// with the content's height, so a pass measured a line at a page end fitting or not by turns.
export function drawnZoom(el: Element): number {
  const painted = el.getBoundingClientRect().height;
  if (!(painted > 0)) return 1;
  const cs = getComputedStyle(el);
  let laid = parseFloat(cs.height);
  if (cs.boxSizing !== 'border-box') {
    laid += (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
      + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
  }
  if (laid > 0) {
    // Whole percents, as the zoom is set: a painted height is a 32-bit float, and its last digit
    // moves a block hundreds of pages down by enough to fit its page or not by turns.
    const zoom = painted / laid, set = Math.round(zoom * 100) / 100;
    return Math.abs(zoom - set) < 1e-4 ? set : zoom;
  }
  const whole = (el as HTMLElement).offsetHeight;
  return whole ? painted / whole : 1;
}

/** The scale a phone's web view draws a frame wider than its text at (editor.css); its own
 *  sizes and offsets count in it. */
export const frameFit = (el: Element): number => Number(getComputedStyle(el).zoom) || 1;
