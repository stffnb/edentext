<script lang="ts">
  import { effectCss, presetAttrs, type TextEffectPreset } from '../editor/extensions/textEffects';
  import { WORDART_STYLES } from '../editor/wordArt';
  import { t, startEdge, uiRtl } from '../i18n/i18n.svelte';

  // Insert ▸ WordArt's gallery, in the ribbon and the island: each tile is drawn with the
  // same effects the inserted text gets. Placed in the top layer, as the shape gallery.
  let { onPick, disabled = false, compact = false }: {
    onPick: (style: TextEffectPreset) => void;
    disabled?: boolean;
    compact?: boolean;
  } = $props();

  let open = $state(false);
  let host = $state<HTMLElement | null>(null);
  let btn = $state<HTMLElement | null>(null);
  let pos = $state({ top: 0, left: 0 });
  const topLayer = (node: HTMLElement) => node.showPopover();

  function place() {
    const r = btn?.getBoundingClientRect();
    if (!r) return;
    const band = host?.closest('.ribbon-body')?.getBoundingClientRect();
    pos = { top: Math.max(r.bottom, band?.bottom ?? 0) + 4, left: Math.max(8, Math.min(startEdge(r).offset, window.innerWidth - 240)) };
  }
  function onWindowClick(e: MouseEvent) {
    if (open && host && !host.contains(e.target as HTMLElement)) open = false;
  }
  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && open) { e.stopPropagation(); open = false; btn?.focus(); }
  }
</script>

<svelte:window onclick={onWindowClick} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="wordart-picker" bind:this={host} onkeydown={onKeydown}>
  <button class="wordart-btn" class:compact bind:this={btn} {disabled} title={t().ribbon.wordArtTip} aria-label={t().ribbon.wordArtTip}
    aria-haspopup="true" aria-expanded={open} onclick={() => { open = !open; if (open) place(); }}>
    <span class="wordart-icon" aria-hidden="true" style={effectCss(presetAttrs(WORDART_STYLES[0]))}>A</span>
    <svg class="chevron" width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
      <path d="M1 2.5l3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </button>
  {#if open}
    <div class="wordart-menu" role="menu" popover="manual" use:topLayer style="top: calc({pos.top}px / var(--zoomed, 1)); {uiRtl() ? 'right' : 'left'}: calc({pos.left}px / var(--zoomed, 1))">
      {#each WORDART_STYLES as style, i}
        {@const attrs = presetAttrs(style)}
        <button class="wordart-tile" role="menuitem" data-cmd={`wordArt-${i + 1}`} title={t().ribbon.wordArtStyle(i + 1)} aria-label={t().ribbon.wordArtStyle(i + 1)}
          onclick={() => { open = false; onPick(style); }}>
          <span class="fx-sample" style="color: {style.color}; {effectCss(attrs)}">A</span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .wordart-picker { position: relative; display: inline-flex; }
  .wordart-btn {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 3px 4px;
    border: none;
    border-radius: 4px;
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .wordart-btn:hover:not(:disabled) { background: var(--w-hover, rgba(0, 0, 0, 0.08)); }
  .wordart-btn:disabled { opacity: 0.45; cursor: default; }
  .wordart-icon { font: bold 24px/1 'Liberation Serif', serif; color: #4472c4; }
  .compact .wordart-icon { font-size: 18px; }
  .chevron { width: 8px; height: 8px; flex: none; }
  .wordart-menu {
    position: fixed;
    inset: auto;
    margin: 0;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
    padding: 8px;
    border: 1px solid var(--w-border, #d0d0d0);
    border-radius: 6px;
    background: var(--w-surface, #fff);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
  }
  .wordart-tile {
    width: 48px;
    height: 48px;
    border: 1px solid var(--w-border, #d0d0d0);
    border-radius: 4px;
    background: #fff;
    cursor: pointer;
    font: bold 30px/1 'Liberation Sans', sans-serif;
  }
  .wordart-tile:hover, .wordart-tile:focus-visible { border-color: var(--accent, #3b82f6); }
</style>
