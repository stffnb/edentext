<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { insertAutoTextEntry } from '../../editor/autoTextContent';
  import { SvelteSet } from 'svelte/reactivity';
  import { autoTextPreview, folderOf, type AutoTextEntry } from '../../storage/autoText';
  import { autoTextEntries, autoTextFolders } from '../../storage/autoText.svelte';
  import { folderCommand } from '../../storage/autoTextCategories';
  import { folderKey, folderLabel, inFolder, type FolderPath } from '../../storage/folders';
  import { t, uiRtl } from '../../i18n/i18n.svelte';
  import { anchored, clickOutside, closeMenu } from './menu.svelte';

  // The menu of an AutoText folder's button on the quick access bar or in the Favorites tab,
  // which lends it the place: its subfolders, unfolded in place, then its entries; as many
  // rows as a menu can hold, the rest in the manager.
  let { folder, editor, onAutoText }: { folder: FolderPath; editor: Editor | null; onAutoText?: () => void } = $props();

  const MENU_ENTRIES = 100;
  const open = new SvelteSet<string>();
  type Row = { key: string; level: number; path?: FolderPath; entry?: AutoTextEntry };
  const rows = $derived.by(() => {
    const byFolder = new Map<string, AutoTextEntry[]>();
    for (const e of autoTextEntries()) {
      const path = folderOf(e), key = folderKey(path);
      if (inFolder(path, folder)) byFolder.set(key, [...(byFolder.get(key) ?? []), e]);
    }
    const out: Row[] = [];
    const add = (path: FolderPath, level: number) => {
      for (const sub of autoTextFolders()) {
        if (sub.length !== path.length + 1 || !inFolder(sub, path)) continue;
        out.push({ key: folderKey(sub), level, path: sub });
        if (open.has(folderKey(sub))) add(sub, level + 1);
      }
      for (const entry of byFolder.get(folderKey(path)) ?? []) out.push({ key: entry.id, level, entry });
    };
    add(folder, 0);
    return out;
  });
  const toggle = (key: string) => { if (!open.delete(key)) open.add(key); };

  // Up and down walk the entries, Home and End go to the ends.
  function onkeydown(e: KeyboardEvent) {
    const all = [...(e.currentTarget as HTMLElement).querySelectorAll('button')];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const key = all[i]?.dataset.folder;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      // Towards the end a folder unfolds, back it folds.
      if (key === undefined || open.has(key) === ((e.key === 'ArrowRight') !== uiRtl())) return;
      e.preventDefault();
      return toggle(key);
    }
    const next = ({ ArrowDown: (i + 1) % all.length, ArrowUp: (i > 0 ? i : all.length) - 1, Home: 0, End: all.length - 1 } as Record<string, number>)[e.key];
    if (next === undefined) return;
    e.preventDefault();
    all[next].focus();
  }
</script>

<div use:clickOutside={folderCommand(folder)}>
  <div class="ribbon-menu category-menu" use:anchored role="menu" tabindex="-1" aria-label={folderLabel(folder)} {onkeydown}>
    {#each rows.slice(0, MENU_ENTRIES) as { key, level, path, entry } (key)}
      {#if entry}
        <button role="menuitem" class:deep={level} style:--level={level} title={autoTextPreview(entry)} onclick={() => { closeMenu(); if (!insertAutoTextEntry(editor, entry)) alert(t().autoText.cannotInsert); }}>
          <span class="name" dir="auto">{entry.name}</span>{#if entry.shortcut}<bdi class="menu-key">{entry.shortcut}</bdi>{/if}
        </button>
      {:else if path}
        <button role="menuitem" class="folder" class:deep={level} style:--level={level} data-folder={key} aria-expanded={open.has(key)} onclick={() => toggle(key)}>
          <svg class="icon-flip" class:open={open.has(key)} width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M3.5 2l3 3-3 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" /></svg>
          <span class="name" dir="auto">{path.at(-1)}</span>
        </button>
      {/if}
    {:else}
      <div class="rb-menu-label rb-menu-empty">{t().folders.empty}</div>
    {/each}
    {#if rows.length > MENU_ENTRIES && onAutoText}
      <hr />
      <button role="menuitem" onclick={() => { closeMenu(); onAutoText(); }}>{t().autoText.allEntries(autoTextEntries().length)}</button>
    {/if}
  </div>
</div>

<style>
  .category-menu { max-width: 340px; }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .deep { padding-inline-start: calc(10px + 14px * var(--level)); }
  .folder { font-weight: 600; }
  .folder svg.open { transform: rotate(90deg); }
</style>
