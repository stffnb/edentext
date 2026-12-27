<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import Icon from './Icon.svelte';
  import CommandButton from './CommandButton.svelte';
  import RibbonScroll from './RibbonScroll.svelte';
  import type { RibbonCommand } from './commands';
  import type { CommandState } from './commandStates.svelte';
  import { categoryOfCommand } from '../../storage/autoTextCategories';
  import { t } from '../../i18n/i18n.svelte';

  // The user's own commands in one row, above the tabs or below the band. It scrolls
  // sideways as the band does; Tab enters it once and the arrows walk it.
  let { commands, stateOf, onRun, onMenu, place }: {
    commands: readonly RibbonCommand[];
    stateOf: (id: string) => CommandState;
    onRun: (cmd: RibbonCommand, button: HTMLElement) => Promise<void>;
    onMenu: (anchor: HTMLElement) => void;
    place: 'above' | 'below';
  } = $props();

  let row = $state<HTMLElement>();
  let stop = $state('');
  // The one button Tab reaches: the last one used, while it is there.
  const at = $derived(commands.some((c) => c.id === stop) || stop === 'options' ? stop : commands[0]?.id ?? 'options');
  const idOf = (el: HTMLElement) => el.dataset.pin ?? 'options';

  function onkeydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const all = [...(row?.querySelectorAll<HTMLElement>('button') ?? [])];
    const i = all.indexOf(e.target as HTMLElement);
    const rtl = !!row && getComputedStyle(row).direction === 'rtl';
    const step = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0;
    const next = step ? all[(i + step + all.length) % all.length] : e.key === 'Home' ? all[0] : e.key === 'End' ? all[all.length - 1] : null;
    if (i < 0 || !next) return;
    e.preventDefault();
    next.focus();
  }
</script>

<div class="quick-bar {place}">
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div class="quick-row" role="toolbar" aria-label={t().quickAccess.title} bind:this={row} {onkeydown}
    onfocusin={(e) => { if (e.target instanceof HTMLButtonElement) stop = idOf(e.target); }}>
    {#each commands as cmd (cmd.id)}
      <CommandButton {cmd} state={stateOf(cmd.id)} {onRun} tabindex={at === cmd.id ? 0 : -1} named={categoryOfCommand(cmd.id) !== null} />
    {:else}
      <span class="hint">{t().quickAccess.empty}</span>
    {/each}
    <button class="options" data-quick-options tabindex={at === 'options' ? 0 : -1} aria-haspopup="menu"
      title={t().quickAccess.customize} aria-label={t().quickAccess.customize} onclick={(e) => onMenu(e.currentTarget)}>
      <Icon name="chevronDown" size={12} />
    </button>
  </div>
  <RibbonScroll band={row} />
</div>

<style>
  .quick-bar { position: relative; }
  .quick-bar.above { border-bottom: 1px solid var(--w-border); }
  .quick-bar.below { border-top: 1px solid var(--w-border); }
  .quick-row { display: flex; align-items: center; gap: 2px; height: 32px; padding-inline: 10px; overflow-x: auto; scrollbar-width: none; }
  .quick-row::-webkit-scrollbar { display: none; }
  .hint { flex-shrink: 0; padding-inline: 4px; color: var(--w-text-dim); font-size: 12px; white-space: nowrap; }
  .options { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 20px; height: 26px; border: none; border-radius: 4px; background: none; color: var(--w-text-dim); cursor: pointer; }
  .options:hover { background: var(--w-hover); }
</style>
