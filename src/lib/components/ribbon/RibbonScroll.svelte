<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import Icon from './Icon.svelte';
  import { t } from '../../i18n/i18n.svelte';
  import { zoomOf } from '../../storage/uiScale.svelte';
  import { openMenu } from './menu.svelte';

  // A ribbon row's way to its hidden ends (the band, the tab strip): a chevron on each side
  // that has more, the wheel turned sideways, and a keyboard-focused control kept clear of
  // the chevrons. `band` is the scroller; the chevrons and the wheel listener sit on its
  // parent, which does not scroll.
  let { band }: { band: HTMLElement | undefined } = $props();

  let back = $state(false);
  let more = $state(false);
  const EDGE = 36; // a chevron and its fade, in CSS px

  function edges(): void {
    if (!band) return;
    const max = band.scrollWidth - band.clientWidth;
    // scrollLeft runs negative towards the end in a right-to-left scroller, in every engine.
    const pos = Math.abs(band.scrollLeft);
    back = max > 1 && pos > 1;
    more = max > 1 && pos < max - 1;
  }

  const forward = (): number => (band && getComputedStyle(band).direction === 'rtl' ? -1 : 1);

  function page(dir: 1 | -1): void {
    if (!band) return;
    stopGlide();
    const w = band.clientWidth;
    band.scrollBy({ left: dir * forward() * Math.max(w - 2 * EDGE - 40, w / 2), behavior: 'smooth' });
  }

  // Held down, the band keeps gliding after the first page until released or at its end, at a
  // speed in px per second, so a 120 Hz screen glides as fast as a 60 Hz one, only finer.
  const HOLD_SPEED = 840;
  let holdTimer = 0, holdFrame = 0;
  function release(): void {
    clearTimeout(holdTimer);
    cancelAnimationFrame(holdFrame);
    holdTimer = holdFrame = 0;
  }
  function press(e: PointerEvent, dir: 1 | -1): void {
    if (e.button !== 0) return;
    e.preventDefault(); // keeps the focus where it is, in the page or a field
    release();
    page(dir);
    holdTimer = window.setTimeout(() => {
      if (!band) return;
      // Its own fractional position: an engine rounding scrollLeft would stall a slow step.
      let at = band.scrollLeft, last = performance.now();
      const glide = (now: number) => {
        if (!band || !(dir > 0 ? more : back)) return release();
        at += dir * forward() * HOLD_SPEED * Math.min(now - last, 50) / 1000;
        last = now;
        band.scrollLeft = at;
        holdFrame = requestAnimationFrame(glide);
      };
      holdFrame = requestAnimationFrame(glide);
    }, 380);
    window.addEventListener('pointerup', release, { once: true });
    window.addEventListener('pointercancel', release, { once: true });
  }

  // The wheel stays with what uses it: a panel or anything else that scrolls itself, a
  // dialog, and a focused number field or list, which a turn of the wheel changes.
  function ownsWheel(target: EventTarget | null): boolean {
    for (let el = target instanceof Element ? target : null; el && el !== band; el = el.parentElement) {
      if (el.matches('dialog, [popover], .ribbon-menu, [role="menu"], [role="listbox"]')) return true;
      if (el === document.activeElement && el.matches('input[type="number"], select')) return true;
      const cs = getComputedStyle(el);
      if (cs.position === 'fixed') return true;
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(cs.overflowY)) return true;
    }
    return false;
  }

  // A notched wheel's steps glide to a target that each step moves on (`WHEEL_MS`, easing
  // out from the current position, so fast spinning keeps up and never overshoots); a
  // trackpad's or fine wheel's small pixel steps are already smooth and move at once.
  const WHEEL_MS = 160;
  const NOTCH_PX = 32, FINE_STREAM_MS = 80;
  let target = 0, from = 0, start = 0, set = 0, wheelFrame = 0, lastFine = -Infinity;

  function stopGlide(): void {
    cancelAnimationFrame(wheelFrame);
    wheelFrame = 0;
  }

  // Lines or pages, or pixel steps of a notch's size (Chromium 40–120, Safari and Firefox about
  // 40–100; a trackpad's are mostly below 30) unless they follow a fine step within 80 ms, as
  // the large ones of a trackpad fling do.
  function notched(e: WheelEvent, now: number): boolean {
    if (e.deltaMode !== 0) return true;
    if (Math.abs(e.deltaY) < NOTCH_PX) { lastFine = now; return false; }
    if (now - lastFine < FINE_STREAM_MS) { lastFine = now; return false; }
    return true;
  }

  function clampLeft(left: number): number {
    if (!band) return left;
    const max = band.scrollWidth - band.clientWidth;
    return forward() < 0 ? Math.min(0, Math.max(-max, left)) : Math.max(0, Math.min(max, left));
  }

  function glideFrame(now: number): void {
    if (!band) return stopGlide();
    // Anything else that moved the row (a chevron, the keyboard, a scrollbar) wins.
    if (Math.abs(band.scrollLeft - set) > 2) return stopGlide();
    // A frame stamped before the step that started the glide counts as its start.
    const k = Math.min(1, Math.max(0, now - start) / WHEEL_MS);
    set = from + (target - from) * (1 - (1 - k) ** 3);
    band.scrollLeft = set;
    wheelFrame = k < 1 ? requestAnimationFrame(glideFrame) : 0;
  }

  function wheel(e: WheelEvent): void {
    if (!band || e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    // An open menu is pinned under its button, so the band holds still under it.
    if (band.scrollWidth - band.clientWidth <= 1 || openMenu() !== null || ownsWheel(e.target)) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? band.clientWidth : 1;
    const step = e.deltaY * unit * forward(), now = performance.now();
    const gliding = wheelFrame !== 0 && Math.abs(band.scrollLeft - set) <= 2;
    if (!gliding) stopGlide();
    if (!notched(e, now) || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // At once; a glide still under way shifts along with it.
      if (gliding) { target = clampLeft(target + step); from = clampLeft(from + step); }
      band.scrollLeft = set = clampLeft((gliding ? set : band.scrollLeft) + step);
      return;
    }
    from = gliding ? set : band.scrollLeft;
    target = clampLeft((gliding ? target : from) + step);
    start = now;
    set = band.scrollLeft;
    if (!wheelFrame) wheelFrame = requestAnimationFrame(glideFrame);
  }

  /** Scrolls `el` into the row clear of the chevrons (the strip's active tab, a focused control). */
  export function reveal(el: Element | null | undefined): void {
    if (!band || !el || !band.contains(el)) return;
    stopGlide();
    const z = zoomOf(band), r = el.getBoundingClientRect(), b = band.getBoundingClientRect();
    const pad = EDGE * z;
    if (r.width && r.width <= b.width - 2 * pad) {
      if (r.left < b.left + pad) band.scrollBy({ left: (r.left - b.left - pad) / z });
      else if (r.right > b.right - pad) band.scrollBy({ left: (r.right - b.right + pad) / z });
    }
    edges();
  }

  // The browser scrolls a focused control into the band, but perhaps under a chevron.
  function focused(e: FocusEvent): void {
    const el = e.target;
    if (el instanceof Element && el.matches(':focus-visible') && !ownsWheel(el)) reveal(el);
  }

  $effect(() => {
    const el = band, host = el?.parentElement;
    if (!el || !host) return;
    const sizes = new ResizeObserver(edges);
    // A `display: contents` child (the strip's tab list) has no box: its own children count.
    const kids = new MutationObserver(() => watch());
    const watch = () => {
      sizes.disconnect();
      kids.disconnect();
      sizes.observe(el);
      kids.observe(el, { childList: true });
      for (const child of el.children) {
        if (getComputedStyle(child).display !== 'contents') { sizes.observe(child); continue; }
        kids.observe(child, { childList: true });
        for (const c of child.children) sizes.observe(c);
      }
      edges();
    };
    watch();
    el.addEventListener('scroll', edges, { passive: true });
    el.addEventListener('focusin', focused);
    host.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('resize', edges);
    return () => {
      release();
      stopGlide();
      sizes.disconnect();
      kids.disconnect();
      el.removeEventListener('scroll', edges);
      el.removeEventListener('focusin', focused);
      host.removeEventListener('wheel', wheel);
      window.removeEventListener('resize', edges);
    };
  });
</script>

<!-- Out of the tab order: Tab already brings every control of the band into view. -->
{#if back}
  <button class="rb-scroll rb-scroll-back" tabindex="-1" title={t().ribbon.scrollBack} aria-label={t().ribbon.scrollBack}
    onpointerdown={(e) => press(e, -1)} onclick={(e) => { if (e.detail === 0) page(-1); }}>
    <Icon name="chevronLeft" size={14} />
  </button>
{/if}
{#if more}
  <button class="rb-scroll rb-scroll-more" tabindex="-1" title={t().ribbon.scrollMore} aria-label={t().ribbon.scrollMore}
    onpointerdown={(e) => press(e, 1)} onclick={(e) => { if (e.detail === 0) page(1); }}>
    <Icon name="chevronRight" size={14} />
  </button>
{/if}

<style>
  /* An opaque face on the band's own colour, and a fade beyond it saying the band goes on. */
  .rb-scroll {
    position: absolute;
    inset-block: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    padding: 0;
    border: none;
    background: var(--w-chrome);
    color: var(--w-text);
    cursor: pointer;
  }
  .rb-scroll-back { inset-inline-start: 0; border-inline-end: 1px solid var(--w-border); }
  .rb-scroll-more { inset-inline-end: 0; border-inline-start: 1px solid var(--w-border); }
  .rb-scroll:hover { background: var(--w-hover); }
  .rb-scroll:active { background: var(--w-pressed); }
  .rb-scroll::after {
    content: '';
    position: absolute;
    inset-block: 0;
    width: 16px;
    pointer-events: none;
  }
  .rb-scroll-back::after { inset-inline-start: 100%; background: linear-gradient(to right, var(--w-chrome), transparent); }
  .rb-scroll-more::after { inset-inline-end: 100%; background: linear-gradient(to left, var(--w-chrome), transparent); }
  :global(html[dir='rtl']) .rb-scroll-back::after { background: linear-gradient(to left, var(--w-chrome), transparent); }
  :global(html[dir='rtl']) .rb-scroll-more::after { background: linear-gradient(to right, var(--w-chrome), transparent); }
  @media (forced-colors: active) {
    .rb-scroll { border-color: CanvasText; }
    .rb-scroll::after { display: none; }
  }
</style>
