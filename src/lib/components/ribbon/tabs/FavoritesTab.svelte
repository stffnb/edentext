<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import CommandButton from '../CommandButton.svelte';
  import RibbonGroup from '../RibbonGroup.svelte';
  import type { RibbonCommand } from '../commands';
  import type { CommandState } from '../commandStates.svelte';

  // The user's own groups, three commands to a column. The groups are never greyed as a
  // whole: each button shows whether its own control may be used.
  let { groups, stateOf, onRun }: {
    groups: readonly { at: number; name: string; commands: readonly RibbonCommand[] }[];
    stateOf: (id: string) => CommandState;
    onRun: (cmd: RibbonCommand, button: HTMLElement) => Promise<void>;
  } = $props();
</script>

{#each groups as g, i (g.at)}
  {#if i}<div class="ribbon-sep"></div>{/if}
  <RibbonGroup label={g.name} reads>
    <div class="columns">
      {#each g.commands as cmd (cmd.id)}
        <CommandButton {cmd} state={stateOf(cmd.id)} {onRun} named />
      {/each}
    </div>
  </RibbonGroup>
{/each}

<style>
  .columns { display: grid; grid-template-rows: repeat(3, auto); grid-auto-flow: column; justify-items: stretch; gap: 1px 2px; }
</style>
