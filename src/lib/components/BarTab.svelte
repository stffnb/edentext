<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<!-- Stands beside a table or text box for its floating bar where the bar would lie over text. -->
<script lang="ts">
  import Icon from './ribbon/Icon.svelte';
  import { keepEditorFocus, keepInView } from './toolbar/island';

  let { left, top, label, open, onOpen }: {
    left: number;
    top: number;
    label: string;
    open: boolean;
    onOpen: (e: MouseEvent) => void;
  } = $props();
</script>

<button
  type="button"
  class="bar-tab ui-zoom"
  use:keepInView={{ left, top }}
  style:top="calc({top}px / var(--zoomed, 1))"
  style:left="calc({left}px / var(--zoomed, 1))"
  aria-label={label}
  title={label}
  aria-expanded={open}
  onmousedown={(e) => keepEditorFocus(e)}
  onclick={onOpen}
><Icon name="chevronRight" size={12} /></button>

<style>
  /* As wide as `besideObject` (toolbar/island.ts) leaves room for. */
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
    .bar-tab::after { content: ''; position: absolute; inset: -6px; }
  }
  .bar-tab:hover, .bar-tab[aria-expanded='true'] { background: var(--color-btn-hover); }
</style>
