// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { t } from '../../i18n/i18n.svelte';

// Less than half a line past the edge is a descent or a rounding, no text.
const LEAST_HIDDEN_PX = 6;

// Whether a box of a fixed height, or cut at its page's end, clips lines of its text; empty
// paragraphs past the edge are no loss.
function hidesText(box: HTMLElement): boolean {
  const text = box.querySelector<HTMLElement>('.textbox-content');
  if (!text || (text.style.overflow !== 'clip' && box.dataset.frameCut === undefined)) return false;
  if (text.style.display === 'none' || box.dataset.warp !== undefined) return false;
  if (text.style.writingMode) return text.scrollWidth > text.clientWidth + LEAST_HIDDEN_PX;
  const edge = text.clientHeight + LEAST_HIDDEN_PX;
  if (text.scrollHeight <= edge) return false;
  const last = Array.from(text.children).reverse().find((b): b is HTMLElement => b instanceof HTMLElement && (!!b.textContent?.trim() || !!b.querySelector('img')));
  if (!last) return false;
  return last.offsetTop - (last.offsetParent === text ? 0 : text.offsetTop) + last.offsetHeight > edge;
}

// Cuts a header's or footer's box whose text runs off its sheet there, as cutTallFrames does
// the body's: it would go on over the next page. Its zone stands on one sheet of `paper`.
function cutZoneBoxes(boxes: readonly HTMLElement[]): void {
  if (!boxes.length) return;
  const sheets = Array.from(boxes[0].closest('.paper')?.querySelectorAll('.page-sheet') ?? [], (s) => s.getBoundingClientRect());
  const caps = boxes.map((box) => {
    const rotor = box.querySelector<HTMLElement>(':scope > .textbox-rotor'), text = box.querySelector<HTMLElement>('.textbox-content');
    if (!rotor || !text?.textContent || !box.offsetHeight) return null;
    const r = box.getBoundingClientRect(), sheet = sheets.filter((s) => s.top <= r.top + 1).at(-1);
    if (!sheet) return null;
    const cap = Math.floor((sheet.bottom - r.top) * box.offsetHeight / r.height);
    const whole = parseFloat(rotor.style.height) || rotor.offsetHeight + text.scrollHeight - text.clientHeight;
    return whole > cap + 1 ? cap : null;
  });
  boxes.forEach((box, i) => {
    if (caps[i] == null) { delete box.dataset.frameCut; return; }
    box.dataset.frameCut = '';
    box.style.setProperty('--frame-cap', `${caps[i]}px`);
    // A page's copy of the zone has no node view to fit the frame to it.
    box.style.height = `${caps[i]}px`;
  });
}

// Cuts the paragraph frames of a page's copy of a zone at the end of its sheet.
export function cutZoneFrames(zone: HTMLElement): void {
  const els = Array.from(zone.querySelectorAll<HTMLElement>('[data-frame-place]'));
  if (!els.length) return;
  const { top, width } = zone.getBoundingClientRect(), scale = width / (zone.offsetWidth || 1) || 1;
  const sheet = Array.from(zone.closest('.paper')?.querySelectorAll('.page-sheet') ?? [], (s) => s.getBoundingClientRect()).filter((s) => s.top <= top + 1).at(-1);
  if (!sheet) return;
  const past = els.map((el) => (el.getBoundingClientRect().bottom - sheet.bottom) / scale);
  els.forEach((el, i) => { if (past[i] > 0.5) el.style.clipPath = `inset(0 0 ${Math.ceil(past[i])}px 0)`; });
}

// Marks the text boxes that clip their text, and clears the mark on the others.
export function markHiddenText(boxes: readonly HTMLElement[]): void {
  cutZoneBoxes(boxes.filter((box) => box.closest('.hf-zone')));
  const seen = Array.from(boxes, (box) => [box, hidesText(box)] as const);
  for (const [box, hidden] of seen) {
    let mark = box.querySelector<HTMLElement>(':scope > .textbox-rotor > .textbox-hidden-mark');
    if (!hidden) { mark?.remove(); continue; }
    if (!mark) {
      mark = document.createElement('span');
      mark.className = 'textbox-hidden-mark';
      mark.contentEditable = 'false';
      mark.setAttribute('role', 'img');
      box.querySelector(':scope > .textbox-rotor')!.appendChild(mark);
    }
    mark.title = t().textBox.textHidden;
    mark.setAttribute('aria-label', t().textBox.textHidden);
  }
}
