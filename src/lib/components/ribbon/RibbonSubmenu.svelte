<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts" module>
  // One submenu open at a time across a ribbon menu, so moving from one row to the next
  // never leaves the first standing beside the second.
  let openKey = $state<string | null>(null);
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onDestroy } from 'svelte';
  import { zoomOf } from '../../storage/uiScale.svelte';
  import { viewHeight } from '../../utils/visibleHeight';

  // A ribbon menu row opening its items beside the menu: on hover, on click (never closing what
  // the hover opened) or the arrow towards the end side, Enter and Space; the other arrow or Escape
  // goes back. The panel is always there, hidden, so the command search can click its items.
  let { key, label, cmd, children }: { key: string; label: string; cmd?: string; children: Snippet } = $props();

  let panel = $state<HTMLElement | null>(null);
  let trigger = $state<HTMLElement | null>(null);
  let flip = $state(false);
  const open = $derived(openKey === key);

  // The pointer may cross a hair of gap on its way into the panel: leaving waits a moment.
  let leaving: ReturnType<typeof setTimeout> | undefined;
  function hover(on: boolean) {
    clearTimeout(leaving);
    if (on) openKey = key;
    else leaving = setTimeout(() => { if (openKey === key) openKey = null; }, 200);
  }
  onDestroy(() => { clearTimeout(leaving); if (openKey === key) openKey = null; });

  // Opens on the other side where the window has no room on the end side, and under its row,
  // moved into the window, where neither side has.
  let shift = $state<number | null>(null);
  // Its place down: moved up, or short and scrolling, where a low window would cut it off.
  let down = $state('');
  $effect(() => {
    if (!open || !panel) return;
    flip = false;
    shift = null;
    down = '';
    requestAnimationFrame(() => {
      const r = panel?.getBoundingClientRect(), row = trigger?.getBoundingClientRect();
      if (!r || !row) return;
      const low = viewHeight() - 8, z = zoomOf(panel);
      if (r.right <= window.innerWidth - 4 && r.left >= 4) return void (down = beside(r, row, low, z));
      const gap = 4 * zoomOf(panel), other = r.left < row.left ? row.right + gap : row.left - gap - r.width;
      flip = other >= 4 && other + r.width <= window.innerWidth - 4;
      const below = low - row.bottom, above = row.top - 8;
      if (flip) down = beside(r, row, low, z);
      else if (r.height > below) down = above > below ? `top: auto; bottom: 100%; max-height: ${above / z}px;` : `max-height: ${below / z}px;`;
      if (!flip) shift = (Math.max(8, Math.min(row.left, window.innerWidth - r.width - 8)) - row.left) / zoomOf(panel);
    });
  });

  function beside(r: DOMRect, row: DOMRect, low: number, z: number): string {
    if (r.bottom <= low) return '';
    const top = Math.max(8, low - r.height);
    return `top: ${(top - row.top) / z}px; max-height: ${(low - top) / z}px;`;
  }

  const rtl = (el: Element) => getComputedStyle(el).direction === 'rtl';
  const towardsEnd = (e: KeyboardEvent) => e.key === (rtl(e.currentTarget as Element) ? 'ArrowLeft' : 'ArrowRight');
  const towardsStart = (e: KeyboardEvent) => e.key === (rtl(e.currentTarget as Element) ? 'ArrowRight' : 'ArrowLeft');
  const items = () => [...(panel?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];

  function triggerKey(e: KeyboardEvent) {
    if (!towardsEnd(e) && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    openKey = key;
    requestAnimationFrame(() => items()[0]?.focus());
  }

  // Up and down walk the items; Escape or the arrow back returns to the row.
  function panelKey(e: KeyboardEvent) {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus();
    } else if (e.key === 'Escape' || towardsStart(e)) {
      e.preventDefault();
      e.stopPropagation();
      openKey = null;
      trigger?.focus();
    }
  }
</script>

<div class="rb-sub-wrap" role="none" onmouseenter={() => hover(true)} onmouseleave={() => hover(false)}>
  <button bind:this={trigger} class="rb-sub-trigger" role="menuitem" data-cmd={cmd} aria-haspopup="menu" aria-expanded={open}
    onclick={() => (openKey = key)} onkeydown={triggerKey}>
    {label}<span class="rb-sub-arrow icon-flip" aria-hidden="true">›</span>
  </button>
  <div bind:this={panel} class="ribbon-menu rb-submenu" class:flip role="menu" tabindex="-1" aria-label={label}
    style={shift === null ? down || undefined : `inset-inline: auto; top: 100%; left: ${shift}px; right: auto; ${down}`} hidden={!open} onkeydown={panelKey}>
    {@render children()}
  </div>
</div>
