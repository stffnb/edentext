<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { effectCss, presetAttrs } from '../editor/extensions/textEffects';
  import { WORDART_STYLES, pickWordArt, restylesWordArt } from '../editor/wordArt';
  import { t, startEdge, uiRtl } from '../i18n/i18n.svelte';
  import Icon from './ribbon/Icon.svelte';
  import TextEffectsMenu from './toolbar/TextEffectsMenu.svelte';

  // Insert ▸ WordArt, in the ribbon and the island: the gallery, each tile drawn with the
  // effects it applies, then the text effects' pages for the selection, so a WordArt's
  // outline, shadow, glow and relief are set where it came from. Placed in the top layer.
  let { editor, tick, canInsert, onDone, compact = false }: {
    editor: Editor | null;
    tick: number;
    canInsert: boolean;
    onDone?: () => void;
    compact?: boolean;
  } = $props();

  let open = $state(false);
  let page = $state<'main' | 'outline' | 'shadow' | 'glow' | 'relief' | 'color'>('main');
  let host = $state<HTMLElement | null>(null);
  let btn = $state<HTMLElement | null>(null);
  let pos = $state({ top: 0, left: 0 });
  const topLayer = (node: HTMLElement) => node.showPopover();
  // A tile restyles text selected in a box, else inserts a new WordArt where boxes may go.
  let tilesOn = $derived(tick >= 0 && !!editor && (canInsert || restylesWordArt(editor)));

  function place() {
    const r = btn?.getBoundingClientRect();
    if (!r) return;
    const band = host?.closest('.ribbon-body')?.getBoundingClientRect();
    pos = { top: Math.max(r.bottom, band?.bottom ?? 0) + 4, left: Math.max(8, Math.min(startEdge(r).offset, window.innerWidth - 260)) };
  }
  function close() { open = false; page = 'main'; }
  // The path, not `contains`: a row that opens a page is gone from the panel by now.
  function onWindowClick(e: MouseEvent) {
    if (open && host && !e.composedPath().includes(host)) close();
  }
  // Escape anywhere: WebKit does not focus a clicked button, so the keys may be in the page.
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open) return;
    const inside = !!host?.contains(document.activeElement);
    e.stopPropagation();
    close();
    if (inside) btn?.focus();
  }
</script>

<svelte:window onclick={onWindowClick} onkeydown={onKeydown} />

<div class="wordart-picker" bind:this={host}>
  <button class="wordart-btn" class:compact bind:this={btn} disabled={!editor} title={t().ribbon.wordArtTip} aria-label={t().ribbon.wordArtTip}
    aria-haspopup="true" aria-expanded={open} onclick={() => { if (open) close(); else { open = true; place(); } }}>
    <span class="wordart-icon" aria-hidden="true">A</span>
    <Icon name="chevronDown" size={10} />
  </button>
  {#if open}
    <div class="wordart-menu {compact ? 'island-menu' : 'ribbon-menu'}" role="menu" popover="manual" use:topLayer style="top: calc({pos.top}px / var(--zoomed, 1)); {uiRtl() ? 'right' : 'left'}: calc({pos.left}px / var(--zoomed, 1))">
      {#if page === 'main'}
        <div class="wordart-grid">
          {#each WORDART_STYLES as style, i}
            {@const attrs = presetAttrs(style)}
            <button class="wordart-tile" role="menuitem" data-cmd={`wordArt-${i + 1}`} disabled={!tilesOn} title={t().ribbon.wordArtStyle(i + 1)} aria-label={t().ribbon.wordArtStyle(i + 1)}
              onclick={() => { close(); onDone?.(); if (editor) pickWordArt(editor, style, t().ribbon.wordArtText); }}>
              <span class="fx-sample" style="color: {style.color}; {effectCss(attrs)}">A</span>
            </button>
          {/each}
        </div>
        <div class={compact ? 'im-label' : 'rb-menu-label'}>{t().ribbon.textEffects.title}</div>
      {/if}
      <TextEffectsMenu {editor} {tick} gallery={false} bind:page onDone={() => { close(); onDone?.(); }} />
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
  .wordart-icon { font: bold 24px/1 'Liberation Serif', serif; color: var(--fx-icon-line); }
  .wordart-btn:disabled .wordart-icon { color: inherit; }
  .compact .wordart-icon { font-size: 18px; }
  .wordart-menu {
    position: fixed;
    inset: auto;
    margin: 0;
    padding: 8px;
    max-height: calc(100vh / var(--zoomed, 1) - 160px);
    overflow-y: auto;
  }
  .wordart-grid {
    display: grid;
    grid-template-columns: repeat(4, 48px);
    gap: 4px;
    justify-content: center;
    margin-bottom: 4px;
  }
  .wordart-tile {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    padding: 0;
    border: 1px solid var(--w-border, #d0d0d0);
    border-radius: 4px;
    background: #fff;
    cursor: pointer;
    font: bold 30px/1 'Liberation Sans', sans-serif;
  }
  .wordart-tile:disabled { opacity: 0.45; cursor: default; }
  .wordart-tile:hover:not(:disabled), .wordart-tile:focus-visible { border-color: var(--accent, #3b82f6); }
</style>
