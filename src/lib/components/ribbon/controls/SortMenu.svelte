<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import RibbonButton from '../RibbonButton.svelte';
  import TableSortDialog from '../../TableSortDialog.svelte';
  import { anchored, clickOutside, isMenuOpen, toggleMenu, closeMenu } from '../menu.svelte';
  import { sortScope } from '../../../editor/extensions/paragraphSort';
  import { hasHeaderRow, type TableSortOptions } from '../../../editor/extensions/tableSort';
  import { selectedRect } from '../../../editor/extensions/tableSelection';
  import { wholeState } from '../../../editor/extensions/tableParts';
  import { t } from '../../../i18n/i18n.svelte';
  import { focusInPlace } from '../../../editor/extensions/overlay';

  // Sorts the selected paragraphs or the list; in a table its rows, as the Table tab does.
  let { editor, tick }: { editor: Editor | null; tick: number } = $props();

  let asking = $state(false);
  const kind = $derived(tick >= 0 && editor ? sortScope(editor.state)?.kind ?? null : null);
  const title = $derived(kind === 'table' ? t().table.sortDialogLabel : t().sort.title);

  function sort(descending: boolean) {
    closeMenu();
    editor?.chain().focus().sortParagraphs({ descending }).run();
  }

  function cancel() {
    closeMenu();
    if (editor) focusInPlace(editor.view);
  }

  function apply(options: TableSortOptions) {
    closeMenu();
    const [{ type, descending }] = options.keys;
    if (kind === 'table') editor?.chain().focus().sortTable(options).run();
    else editor?.chain().focus().sortParagraphs({ type, descending, header: options.headerRow }).run();
  }
</script>

<div class="rb-menu-wrap" use:clickOutside={'sort'}>
  <RibbonButton cmd="sortParagraphs" icon="sortRows" title={kind ? title : t().sort.needs} caret active={isMenuOpen('sort')} disabled={!kind} onclick={() => { asking = false; toggleMenu('sort'); }} />
  {#if isMenuOpen('sort') && kind && editor}
    {#if asking}
      <div class="sort-panel" use:anchored>
        {#if kind === 'table'}
          {@const rect = selectedRect(wholeState(editor.state))}
          <TableSortDialog columns={rect.map.width} column={rect.left} headerRow={hasHeaderRow(rect.table)} onApply={apply} onClose={cancel} />
        {:else}
          <TableSortDialog paragraphs onApply={apply} onClose={cancel} />
        {/if}
      </div>
    {:else}
      <div class="ribbon-menu" use:anchored role="menu">
        <button data-cmd="sort-asc" onclick={() => sort(false)}>{t().sort.asc}</button>
        <button data-cmd="sort-desc" onclick={() => sort(true)}>{t().sort.desc}</button>
        <hr />
        <button data-cmd="sort-options" onclick={() => (asking = true)}>{t().table.sort}</button>
      </div>
    {/if}
  {/if}
</div>

<style>
  .rb-menu-wrap { position: relative; }
  .sort-panel { position: absolute; z-index: 300; width: max-content; }
</style>
