<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { backCloses } from '../utils/backButton.svelte';
  import { SHAPES, shapePath, linePaths, isLineKind, type ShapeKind } from '../utils/shapes';
  import { t, startEdge, uiRtl } from '../i18n/i18n.svelte';
  import { pickerAnchor, topLayer } from './ribbon/menu.svelte';

  // The shape gallery, shared by the floating box toolbar and the ribbon's Shape tab.
  // Every tile is drawn from the same preset the editor and both exports use, so a
  // shape added to `utils/shapes.ts` needs no icon of its own.
  let { value, onPick, compact = false }: {
    value: ShapeKind;
    onPick: (k: ShapeKind) => void;
    compact?: boolean;
  } = $props();

  const KINDS = Object.keys(SHAPES) as ShapeKind[];
  let open = $state(false);
  backCloses(() => open, () => (open = false));
  let host = $state<HTMLElement | null>(null);
  let btn = $state<HTMLElement | null>(null);
  // The ribbon band clips its overflow and the floating box toolbar stacks above it,
  // so the menu is placed from the button's rect and shown in the top layer.
  // `left` runs from the window's start side (`startEdge`).
  let pos = $state({ top: 0, left: 0 });

  function place() {
    const at = pickerAnchor(btn);
    if (!at) return;
    const left = Math.min(startEdge(at.box).offset, window.innerWidth - 220);
    pos = { top: at.bottom + 4, left: Math.max(8, left) };
  }

  const label = (k: ShapeKind) => t().textBox.shapes[k];

  function onWindowClick(e: MouseEvent) {
    if (open && host && !host.contains(e.target as HTMLElement)) open = false;
  }
  // Escape anywhere: WebKit does not focus a clicked button, so the keys may be in the page.
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open) return;
    const inside = !!host?.contains(document.activeElement);
    open = false;
    if (inside) btn?.focus();
  }
</script>

<svelte:window onclick={onWindowClick} onkeydown={onKeydown} />

<div class="shape-picker" bind:this={host}>
  <button
    class="shape-btn"
    class:compact
    title={t().textBox.chooseShape}
    aria-label={t().textBox.chooseShape}
    aria-haspopup="true"
    aria-expanded={open}
    bind:this={btn}
    onclick={() => { open = !open; if (open) place(); }}
  >
    {@render tile(value, true)}
    <svg class="chevron" width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
      <path d="M1 2.5l3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </button>

  {#if open}
    <div class="shape-menu" role="menu" popover="manual" use:topLayer style="top: calc({pos.top}px / var(--zoomed, 1)); {uiRtl() ? 'right' : 'left'}: calc({pos.left}px / var(--zoomed, 1))">
      {#each KINDS as k}
        <button
          class="shape-tile"
          class:active={value === k}
          role="menuitemradio"
          aria-checked={value === k}
          title={label(k)}
          aria-label={label(k)}
          onclick={() => { onPick(k); open = false; }}
        >
          {@render tile(k)}
        </button>
      {/each}
    </div>
  {/if}
</div>
<!-- The button's own tile takes the shapes' accent (TINT_OF in ribbon/icons.ts). -->

{#snippet tile(k: ShapeKind, tinted = false)}
  {@const line = tinted ? 'tint-s tint-blue' : undefined}
  <svg viewBox="0 0 100 100" fill="none" aria-hidden="true">
    {#if isLineKind(k)}
      <!-- The tile's box is square, so the heads keep their shape as drawn. -->
      {@const p = linePaths(k, 76, 76, true, 26)}
      <path class={line} d={p?.line} stroke="currentColor" stroke-width="7" transform="translate(12,12)" />
      {#each p?.heads ?? [] as d}
        <path class={tinted ? 'tint-f tint-blue' : undefined} {d} fill="currentColor" transform="translate(12,12)" />
      {/each}
    {:else if k === 'ellipse'}
      <ellipse class={line} cx="50" cy="50" rx="45" ry="35" stroke="currentColor" stroke-width="7" />
    {:else if k === 'roundRect'}
      <rect class={line} x="5" y="15" width="90" height="70" rx="18" stroke="currentColor" stroke-width="7" />
    {:else if k === 'textbox'}
      <rect class={line} x="5" y="15" width="90" height="70" stroke="currentColor" stroke-width="7" />
    {:else}
      <path class={line} d={shapePath(k)} stroke="currentColor" stroke-width="7" stroke-linejoin="round" />
    {/if}
  </svg>
{/snippet}

<style>
  .shape-picker { position: relative; display: inline-flex; }

  .shape-btn {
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
  .shape-btn:hover { background: var(--w-hover, rgba(0, 0, 0, 0.08)); }
  /* Kept below the ribbon's own 28px rule for a captioned picker, so the tile grows
     there and stays compact in the floating toolbar. */
  :where(.shape-btn) svg:first-of-type { width: 22px; height: 22px; }
  :where(.shape-btn.compact) svg:first-of-type { width: 18px; height: 18px; }
  .chevron { width: 8px; height: 8px; flex: none; }

  .shape-menu {
    position: fixed;
    inset: auto;
    margin: 0;
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 2px;
    padding: 6px;
    border: 1px solid var(--w-border, #d0d0d0);
    border-radius: 6px;
    background: var(--w-surface, #fff);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
  }

  .shape-tile {
    display: inline-flex;
    padding: 5px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .shape-tile svg { width: 22px; height: 22px; }
  .shape-tile:hover { background: var(--w-hover, rgba(0, 0, 0, 0.08)); }
  .shape-tile.active { border-color: var(--accent, #3b82f6); }
</style>
