// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The status bar compacts, then scrolls sideways once its items no longer fit, as the ribbon's strip does.
// A scroller clips what opens above it, so every absolute panel mounted inside is fixed
// where it was laid out, beside its parent, and follows it as the bar scrolls.

import { zoomOf } from '../storage/uiScale.svelte';

type Offset = { dx: number; db: number };
const STEPS = 5;

export function statusStrip(node: HTMLElement) {
  const pinned = new Map<HTMLElement, Offset>();

  // The fewest compaction steps (`c1`…`c5`, cumulative) that fit; scrolling only past the
  // last, since a scroller would also clip the session group's pulse ring.
  function fit() {
    const over = () => node.scrollWidth > node.clientWidth + 1;
    for (let level = 0; level <= STEPS; level++) {
      for (let i = 1; i <= STEPS; i++) node.classList.toggle(`c${i}`, i <= level);
      if (!over()) break;
    }
    node.classList.toggle('scrolls', over());
  }

  function place() {
    for (const [el, o] of pinned) {
      const anchor = el.isConnected ? el.parentElement : null;
      if (!anchor) { pinned.delete(el); continue; }
      const r = anchor.getBoundingClientRect();
      const z = zoomOf(el);
      el.style.bottom = `${(window.innerHeight - (r.top + o.db)) / z}px`;
      el.style.left = `${Math.max(8, Math.min(r.left + o.dx, window.innerWidth - el.offsetWidth * z - 8)) / z}px`;
    }
  }

  function pin(el: HTMLElement) {
    if (pinned.has(el) || [...pinned.keys()].some((p) => p.contains(el))) return;
    if (getComputedStyle(el).position !== 'absolute' || !el.parentElement) return;
    // A panel in a fixed layer of its own (the language menu) already escapes the scroller.
    for (let up: HTMLElement | null = el.parentElement; up && up !== node; up = up.parentElement) if (getComputedStyle(up).position === 'fixed') return;
    const a = el.parentElement.getBoundingClientRect(), r = el.getBoundingClientRect();
    pinned.set(el, { dx: r.left - a.left, db: r.bottom - a.top });
    Object.assign(el.style, { position: 'fixed', top: 'auto', right: 'auto' });
  }

  function scan(records: MutationRecord[]) {
    for (const record of records) {
      for (const added of record.addedNodes) {
        if (!(added instanceof HTMLElement)) continue;
        pin(added);
        for (const inner of added.querySelectorAll<HTMLElement>('*')) pin(inner);
      }
    }
    fit();
    place();
  }

  const observer = new MutationObserver(scan);
  observer.observe(node, { childList: true, subtree: true, characterData: true });
  const resize = new ResizeObserver(() => { fit(); place(); });
  resize.observe(node);
  const onResize = () => { fit(); place(); };
  window.addEventListener('resize', onResize);
  window.addEventListener('scroll', place, true);
  fit();
  return {
    destroy() {
      observer.disconnect();
      resize.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', place, true);
    },
  };
}
