<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { untrack } from 'svelte';
  import CommandListEditor from './CommandListEditor.svelte';
  import type { RibbonCommand } from './commands';
  import { BAR_POSITIONS, type BarPosition } from './commandLists';
  import { quickAccess, setQuickAccess } from '../../storage/quickAccess.svelte';
  import { t } from '../../i18n/i18n.svelte';

  // Fills the quick access bar: works on a copy, kept with OK.
  let { open = $bindable(false), available }: { open?: boolean; available: readonly RibbonCommand[] } = $props();

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let commands = $state.raw<string[]>([]);
  let position = $state<BarPosition>('off');

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) {
      untrack(() => ({ commands, position } = quickAccess()));
      el.showModal();
      el.querySelector<HTMLElement>('input')?.focus();
    } else if (!open && el.open) el.close();
  });

  function choose(next: string[]) {
    // The first command chosen switches the bar on, as adding one by right click does.
    if (position === 'off' && !commands.length && next.length) position = 'above';
    commands = next;
  }

  function save() {
    setQuickAccess({ commands, position });
    open = false;
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().quickAccess.title}
>
  <div class="body">
    <h2>{t().quickAccess.title}</h2>
    {#if open}
      <label class="place">{t().quickAccess.position}
        <select bind:value={position} data-customize="position">
          {#each BAR_POSITIONS as p (p)}<option value={p}>{t().quickAccess[p]}</option>{/each}
        </select>
      </label>
      <CommandListEditor {available} {commands} onChange={choose} heading={t().quickAccess.chosen} />
    {/if}
    <div class="actions">
      <button data-customize="cancel" onclick={() => (open = false)}>{t().common.cancel}</button>
      <button class="primary" data-customize="ok" onclick={save}>{t().common.ok}</button>
    </div>
  </div>
</dialog>

<style>
  .body { display: flex; flex-direction: column; gap: 10px; width: 760px; max-width: 92vw; padding: 18px 20px 16px; font-family: var(--font-sans); font-size: 0.85rem; }
  h2 { font-size: 1rem; }
  .place { display: flex; align-items: center; gap: 8px; }
  select { height: 28px; border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 0 6px; font: inherit; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
  .actions button { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 5px 14px; font: inherit; cursor: pointer; }
  .actions button:hover { background: var(--color-btn-hover); }
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
