<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { COVER_DESIGNS, buildCover, type CoverGeometry } from '../../templates/coverPages';
  import { hasCoverPage, insertCoverPage, removeCoverPage } from '../../editor/coverPage';
  import { coverPreviewSvg } from '../coverPreview';
  import { closeMenu } from '../ribbon/menu.svelte';
  import { t } from '../../i18n/i18n.svelte';

  // Insert ▸ Cover Page's menu body, in both chromes: one thumbnail per design, drawn from
  // the blocks it inserts on this document's page, and Remove Cover Page.
  let { editor, tick, geometry }: { editor: Editor | null; tick: number; geometry: CoverGeometry } = $props();

  let hasCover = $derived(tick >= 0 && !!editor && hasCoverPage(editor.state.doc));
  // Built in the UI language, so the bars are as long as the labels the cover shows.
  let previews = $derived(t() && COVER_DESIGNS.map((d) => coverPreviewSvg(buildCover(d, geometry), geometry)));
</script>

<div class="cover-grid">
  {#each COVER_DESIGNS as design, i (design)}
    <button role="menuitem" class="cover-item" data-cmd={`coverPage-${design}`} onclick={() => { closeMenu(); insertCoverPage(editor, design, geometry); }}>
      <span class="cover-thumb" style:aspect-ratio={`${geometry.w} / ${geometry.h}`}>{@html previews[i]}</span>
      <span>{t().coverPage.designs[design]}</span>
    </button>
  {/each}
</div>
{#if hasCover}<div class="cover-note">{t().coverPage.replaces}</div>{/if}
<hr />
<button role="menuitem" data-cmd="coverPage-remove" disabled={!hasCover} onclick={() => { closeMenu(); removeCoverPage(editor); }}>{t().coverPage.remove}</button>

<style>
  .cover-grid { display: grid; grid-template-columns: repeat(3, 92px); gap: 4px; padding: 2px; }
  .cover-grid .cover-item { display: flex; flex-direction: column; align-items: stretch; gap: 4px; padding: 6px; font-size: 12px; text-align: center; }
  .cover-thumb { display: block; border: 1px solid var(--w-border-strong); background: #fff; }
  .cover-thumb :global(svg) { display: block; width: 100%; height: 100%; }
  .cover-note { padding: 4px 8px 0; font-size: 12px; color: var(--w-text-dim); }
</style>
