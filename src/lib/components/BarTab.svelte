<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<!-- The arrow beside a table, picture or text box that opens and closes its floating bar: where the
     bar would lie over text, and on a phone always. It points to where the bar comes or folds away. -->
<script lang="ts">
  import Icon from './ribbon/Icon.svelte';
  import { keepEditorFocus, keepInView } from './toolbar/island';

  let { left, top, kind, label, up, placed = false, open, onToggle }: {
    left: number;
    top: number;
    kind: string;
    label: string;
    /** The bar stands above the object. */
    up: boolean;
    /** Put where it is in view already. */
    placed?: boolean;
    open: boolean;
    onToggle: (e: MouseEvent) => void;
  } = $props();
</script>

<button
  type="button"
  class="bar-tab ui-zoom"
  class:up={up !== open}
  data-bar={kind}
  use:keepInView={{ left, top, placed }}
  style:top="calc({top}px / var(--zoomed, 1))"
  style:left="calc({left}px / var(--zoomed, 1))"
  aria-label={label}
  title={label}
  aria-expanded={open}
  onmousedown={(e) => keepEditorFocus(e)}
  onclick={onToggle}
><Icon name="chevronDown" size={12} /></button>

<style>
  /* As wide as `besideObject` (toolbar/island.ts) and `TAB_TOUCH` leave room for. */
  .bar-tab {
    position: absolute;
    z-index: 149;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    min-width: 0;
    padding: 0;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    color: var(--color-text);
    cursor: pointer;
  }
  @media (pointer: coarse) {
    .bar-tab { width: 28px; height: 28px; }
    .bar-tab :global(svg) { width: 16px; height: 16px; }
    .bar-tab::after { content: ''; position: absolute; inset: -6px; }
  }
  .bar-tab :global(svg) { transition: rotate 0.15s; }
  .bar-tab.up :global(svg) { rotate: 180deg; }
  @media (prefers-reduced-motion: reduce) {
    .bar-tab :global(svg) { transition: none; }
  }
  .bar-tab:hover, .bar-tab[aria-expanded='true'] { background: var(--color-btn-hover); }
</style>
