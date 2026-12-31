<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { t } from '../i18n/i18n.svelte';

  // A short word after a save that did not block it: what the chosen format leaves out.
  // `action` adds one button that does what the message suggests, then closes it.
  let { message, onClose, action = null }: { message: string; onClose: () => void; action?: { label: string; run: () => void } | null } = $props();

  $effect(() => {
    void message;
    const timer = setTimeout(onClose, 8000);
    return () => clearTimeout(timer);
  });
</script>

<div class="save-notice ui-zoom" role="status">
  <span>{message}</span>
  {#if action}<button type="button" class="action" onclick={() => { action.run(); onClose(); }}>{action.label}</button>{/if}
  <button type="button" title={t().common.close} aria-label={t().common.close} onclick={onClose}>×</button>
</div>

<style>
  .save-notice {
    position: fixed;
    left: 50%;
    bottom: 40px;
    transform: translateX(-50%);
    z-index: 400;
    display: flex;
    align-items: center;
    gap: 12px;
    width: max-content;
    max-width: min(700px, calc(100vw / var(--zoomed, 1) - 32px));
    padding-block: 8px;
    padding-inline: 14px 8px;
    background: var(--w-surface);
    color: var(--w-text);
    border: 1px solid var(--w-border-strong);
    border-radius: 6px;
    box-shadow: var(--w-menu-shadow);
    font-family: var(--w-font);
    font-size: 13px;
  }

  button {
    border: none;
    background: none;
    color: var(--w-text-dim);
    font-size: 16px;
    line-height: 1;
    padding: 2px 6px;
    border-radius: 4px;
    cursor: pointer;
  }

  button:hover { background: var(--w-hover); }
  .action { font-size: 13px; font-family: inherit; color: var(--w-accent); }
</style>
