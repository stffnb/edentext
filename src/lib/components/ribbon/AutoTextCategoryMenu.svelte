<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { insertAutoTextEntry } from '../../editor/autoTextContent';
  import { autoTextPreview } from '../../storage/autoText';
  import { autoTextEntries } from '../../storage/autoText.svelte';
  import { categoryCommand } from '../../storage/autoTextCategories';
  import { t } from '../../i18n/i18n.svelte';
  import { anchored, clickOutside, closeMenu } from './menu.svelte';

  // The menu of an AutoText category's button on the quick access bar or in the Favorites tab,
  // which lends it the place; as many entries as a menu can hold, the rest in the manager.
  let { category, editor, onAutoText }: { category: string; editor: Editor | null; onAutoText?: () => void } = $props();

  const MENU_ENTRIES = 100;
  const entries = $derived(autoTextEntries().filter((e) => e.category === category));
</script>

<div use:clickOutside={categoryCommand(category)}>
  <div class="ribbon-menu category-menu" use:anchored role="menu" aria-label={category}>
    {#each entries.slice(0, MENU_ENTRIES) as entry (entry.id)}
      <button role="menuitem" title={autoTextPreview(entry)} onclick={() => { closeMenu(); if (!insertAutoTextEntry(editor, entry)) alert(t().autoText.cannotInsert); }}>
        <span class="name" dir="auto">{entry.name}</span>{#if entry.shortcut}<bdi class="menu-key">{entry.shortcut}</bdi>{/if}
      </button>
    {/each}
    {#if entries.length > MENU_ENTRIES && onAutoText}
      <hr />
      <button role="menuitem" onclick={() => { closeMenu(); onAutoText(); }}>{t().autoText.allEntries(autoTextEntries().length)}</button>
    {/if}
  </div>
</div>

<style>
  .category-menu { max-width: 340px; }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
</style>
