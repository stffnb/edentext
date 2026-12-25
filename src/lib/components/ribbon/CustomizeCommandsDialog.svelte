<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { tick, untrack } from 'svelte';
  import CommandListEditor from './CommandListEditor.svelte';
  import type { CustomTarget, RibbonCommand } from './commands';
  import { BAR_POSITIONS, mergedGroups, mergedIds, type BarPosition, type CommandGroup } from './commandLists';
  import { favorites, changeFavorites } from '../../storage/favorites.svelte';
  import { quickAccess, changeQuickAccess, type QuickAccess } from '../../storage/quickAccess.svelte';
  import { t } from '../../i18n/i18n.svelte';

  // Fills the quick access bar and the Favorites tab, `target` naming the one in view while
  // the dialog is open: works on copies, both kept with OK.
  let { target = $bindable(null), available }: { target?: CustomTarget | null; available: readonly RibbonCommand[] } = $props();
  const open = $derived(target !== null);
  const close = () => (target = null);
  const title = $derived((target === 'favorites' ? t().favorites : t().quickAccess).customize.replace('…', ''));
  const titleOf = (x: CustomTarget) => (x === 'bar' ? t().quickAccess.title : t().ribbon.tabs.favorites);

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let commands = $state.raw<string[]>([]);
  let position = $state<BarPosition>('off');
  let groups = $state.raw<CommandGroup[]>([]);
  // Both as they were when the dialog opened.
  let bar: QuickAccess = { commands: [], position: 'off' };
  let tab: CommandGroup[] = [];

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) {
      untrack(() => {
        ({ commands, position } = bar = quickAccess());
        groups = tab = favorites();
      });
      el.showModal();
      el.querySelector<HTMLElement>('input[type="search"]')?.focus();
    } else if (!open && el.open) el.close();
  });

  function choose(next: string[]) {
    // The first command chosen switches the bar on, as adding one by right click does.
    if (position === 'off' && !commands.length && next.length) position = 'above';
    commands = next;
  }

  const TARGETS = ['bar', 'favorites'] as const;
  async function switchKeys(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    target = target === 'bar' ? 'favorites' : 'bar';
    await tick();
    dialogEl?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }

  function save() {
    // What was changed here goes over what is stored by now: another tab may have set either list meanwhile.
    if (commands !== bar.commands || position !== bar.position) {
      changeQuickAccess((now) => ({ commands: mergedIds(bar.commands, commands, now.commands), ...(position !== bar.position && { position }) }));
    }
    if (groups !== tab) changeFavorites((now) => mergedGroups(tab, groups.map((g) => ({ ...g, name: g.name.trim() })), now));
    close();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && close()}
  onclick={(e) => e.target === dialogEl && close()}
  aria-label={title}
>
  <div class="body">
    <h2>{title}</h2>
    {#if target}
      <div class="tabs" role="tablist" tabindex="-1" onkeydown={switchKeys}>
        {#each TARGETS as x (x)}
          <button role="tab" data-target={x} class:active={target === x} aria-selected={target === x} tabindex={target === x ? 0 : -1} onclick={() => (target = x)}>{titleOf(x)}</button>
        {/each}
      </div>
      {#if target === 'bar'}
      <label class="place">{t().quickAccess.position}
        <select bind:value={position} data-customize="position">
          {#each BAR_POSITIONS as p (p)}<option value={p}>{t().quickAccess[p]}</option>{/each}
        </select>
      </label>
      <CommandListEditor {available} groups={[{ name: '', commands }]} onChange={(next) => choose(next[0]?.commands ?? [])} heading={t().quickAccess.chosen} full={t().quickAccess.full} />
      {:else}
      <p class="place">{t().favorites.hint}</p>
      <CommandListEditor {available} {groups} onChange={(next) => (groups = next)} heading={t().favorites.chosen} full={t().favorites.full} named />
      {/if}
    {/if}
    <div class="actions">
      <button data-customize="cancel" onclick={close}>{t().common.cancel}</button>
      <button class="primary" data-customize="ok" onclick={save}>{t().common.ok}</button>
    </div>
  </div>
</dialog>

<style>
  .body { display: flex; flex-direction: column; gap: 10px; width: 760px; max-width: 92vw; padding: 18px 20px 16px; font-family: var(--font-sans); font-size: 0.85rem; }
  h2 { font-size: 1rem; }
  .tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--color-border); }
  .tabs button { border: none; background: none; padding: 6px 12px; border-bottom: 2px solid transparent; color: var(--color-text-muted); font: inherit; cursor: pointer; }
  .tabs button.active { color: var(--color-text); border-bottom-color: var(--color-primary); }
  .place { display: flex; align-items: center; gap: 8px; min-height: 28px; margin: 0; }
  select { height: 28px; border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 0 6px; font: inherit; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
  .actions button { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 5px 14px; font: inherit; cursor: pointer; }
  .actions button:hover { background: var(--color-btn-hover); }
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
