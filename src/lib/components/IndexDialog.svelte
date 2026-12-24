<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { indexTitle, levelLeaders, pagelessLevels, tocRange, tocSourceStyles } from '../editor/extensions/tableOfContents';
  import { styleSheet } from '../styles/sheet.svelte';
  import { MAX_HEADING_LEVEL } from '../styles/headings';
  import { setIndexAttrs } from './referenceState';
  import { SEQ_CATEGORIES, docSeqCategories, indexSeqCategory } from '../editor/extensions/caption';
  import { styleLabel, t } from '../i18n/i18n.svelte';

  // Edit Field on an index (a double-click on it, its context menu, the ribbon's options):
  // its title, the levels a table of contents lists, the page numbers and the character
  // filling the gap to them — for the index at `pos`, whichever of several it is.
  let { open = $bindable(false), editor, pos }: { open?: boolean; editor: Editor | null; pos: number | null } = $props();

  const LEADERS = ['.', '-', '_', ''] as const;
  const leaderName = (l: string) => t().indexDialog.leaders[l === '.' ? 'dots' : l === '-' ? 'dashes' : l === '_' ? 'line' : 'none'];

  let dialogEl = $state<HTMLDialogElement | null>(null);
  let kind = $state('toc');
  let title = $state('');
  let maxLevel = $state(5);
  let pageNumbers = $state(true);
  // A contents' entry parts per level, as LibreOffice's entry templates set them: the page
  // number, the fill to it ('*' the index's own) and the heading's chapter number.
  type Level = { page: boolean; leader: string; number: boolean };
  let levels = $state<Level[]>([]);
  let leader = $state<string>('.');
  // A contents' links and its additional styles, each feeding entries at its level.
  let links = $state(true);
  let sourceStyles = $state<{ style: string; level: number; name?: string }[]>([]);
  // With styles of its own a contents may list no heading level, as may a file's index of
  // entry fields alone; the rows reach the deepest.
  let entryFields = $state(false);
  const leastLevel = $derived(sourceStyles.length || entryFields ? 0 : 1);
  const depth = $derived(tocRange({ maxLevel: Math.max(leastLevel, Math.round(maxLevel) || 0), sourceStyles }).depth);
  const paraStyles = $derived(Object.keys(styleSheet().paragraph).filter((n) => !/^Heading \d+$/.test(n)));
  // A list of captions picks its category: figures, tables, equations, a user's own.
  let seqCategory = $state('figure');
  let categories = $state<string[]>([]);
  const nameOf = (c: string) => (t().caption.categories as Record<string, string>)[c] ?? c;

  $effect(() => {
    const el = dialogEl;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  });

  $effect(() => {
    if (!open || !editor || pos === null) return;
    const node = editor.state.doc.nodeAt(pos);
    if (node?.type.name !== 'tableOfContents') { open = false; return; }
    const family = String(node.attrs.index ?? 'toc');
    kind = family;
    title = node.attrs.title ?? indexTitle(family as Parameters<typeof indexTitle>[0]);
    maxLevel = Number(node.attrs.maxLevel ?? 5);
    pageNumbers = node.attrs.pageNumbers !== false;
    const pageless = pagelessLevels(node.attrs.pagelessLevels) ?? [];
    const numberless = pagelessLevels(node.attrs.numberlessLevels) ?? [];
    const leaders = levelLeaders(node.attrs.levelLeaders);
    levels = Array.from({ length: MAX_HEADING_LEVEL }, (_, i) => ({
      page: !pageless.includes(i + 1), leader: leaders?.[i] ?? '*', number: !numberless.includes(i + 1),
    }));
    leader = node.attrs.leader ?? '';
    links = node.attrs.links !== false;
    sourceStyles = tocSourceStyles(node.attrs.sourceStyles);
    entryFields = node.attrs.maxLevel === 0 && !node.attrs.sourceStyles?.length;
    seqCategory = indexSeqCategory(family, node.attrs.seqCategory);
    const own = docSeqCategories(editor.state.doc);
    categories = [...SEQ_CATEGORIES, ...own.filter((c) => !SEQ_CATEGORIES.includes(c))];
  });

  function apply() {
    if (!editor || pos === null || editor.state.doc.nodeAt(pos)?.type.name !== 'tableOfContents') return;
    const attrs: Record<string, unknown> = { title: title.trim() };
    if (kind === 'toc') {
      attrs.maxLevel = Math.min(10, Math.max(leastLevel, Math.round(maxLevel) || leastLevel));
      attrs.links = links;
      const styles = tocSourceStyles(sourceStyles);
      attrs.sourceStyles = styles.length ? styles : null;
      const shown = levels.slice(0, depth);
      const off = (key: 'page' | 'number') => shown.flatMap((l, i) => (l[key] ? [] : [i + 1]));
      attrs.pagelessLevels = pageNumbers && off('page').length ? off('page') : null;
      attrs.numberlessLevels = off('number').length ? off('number') : null;
      attrs.levelLeaders = levelLeaders(shown.map((l) => (l.leader === '*' ? null : l.leader)));
    }
    if (kind !== 'bibliography') Object.assign(attrs, { pageNumbers, leader: leader || null });
    // A table's captions are the tables family (ODF's table index); every other counter
    // is a figures index naming its own.
    if (kind === 'figures' || kind === 'tables') {
      attrs.index = seqCategory === 'table' ? 'tables' : 'figures';
      attrs.seqCategory = seqCategory === 'table' || seqCategory === 'figure' ? null : seqCategory;
    }
    setIndexAttrs(editor, pos, attrs);
    open = false;
  }
</script>

<dialog
  bind:this={dialogEl}
  onclose={() => !dialogEl?.open && (open = false)}
  onclick={(e) => e.target === dialogEl && (open = false)}
  aria-label={t().indexDialog.title}
>
  <div class="body">
    <h2>{t().indexDialog.title}</h2>
    <label class="row">
      <span>{t().indexDialog.heading}</span>
      <input bind:value={title} placeholder={t().indexDialog.noHeading} />
    </label>
    {#if kind === 'figures' || kind === 'tables'}
      <label class="row">
        <span>{t().caption.category}</span>
        <select bind:value={seqCategory}>
          {#each categories as c (c)}<option value={c}>{nameOf(c)}</option>{/each}
        </select>
      </label>
    {/if}
    {#if kind === 'toc'}
      <label class="row">
        <span>{t().ribbon.tocMaxLevel}</span>
        <input class="num" type="number" min={leastLevel} max="10" step="1" bind:value={maxLevel} />
      </label>
      <label class="check"><input type="checkbox" bind:checked={links} />{t().indexDialog.links}</label>
      <div class="styles">
        <span class="muted">{t().indexDialog.moreStyles}</span>
        {#each sourceStyles as s, i (i)}
          <div class="style-row">
            <select bind:value={s.style} onchange={() => { s.name = undefined; }} aria-label={t().indexDialog.style}>
              {#each paraStyles as name (name)}<option value={name}>{styleLabel(name)}</option>{/each}
              {#if !paraStyles.includes(s.style)}<option value={s.style}>{s.style}</option>{/if}
            </select>
            <input class="num" type="number" min="1" max={MAX_HEADING_LEVEL} step="1" bind:value={s.level} aria-label={t().indexDialog.styleLevel} />
            <button class="remove" title={t().indexDialog.removeStyle} aria-label={t().indexDialog.removeStyle} onclick={() => (sourceStyles = sourceStyles.filter((_, j) => j !== i))}>×</button>
          </div>
        {/each}
        <button class="add" disabled={!paraStyles.length} onclick={() => (sourceStyles = [...sourceStyles, { style: paraStyles[0], level: 1 }])}>+ {t().indexDialog.addStyle}</button>
      </div>
    {/if}
    {#if kind !== 'bibliography'}
      <label class="check"><input type="checkbox" bind:checked={pageNumbers} />{t().ribbon.tocPageNumbers}</label>
      <label class="row">
        <span>{t().indexDialog.leader}</span>
        <select bind:value={leader} disabled={!pageNumbers}>
          {#each LEADERS as l (l)}<option value={l}>{leaderName(l)}</option>{/each}
        </select>
      </label>
      {#if kind === 'toc'}
        <div class="levels" role="group" aria-label={t().indexDialog.perLevel}>
          <span class="muted">{t().indexDialog.perLevel}</span>
          <div class="grid">
            <span class="muted">{t().indexDialog.styleLevel}</span>
            <span class="muted">{t().indexDialog.pageNumber}</span>
            <span class="muted">{t().indexDialog.leader}</span>
            <span class="muted">{t().indexDialog.chapterNumber}</span>
            {#each levels.slice(0, depth) as l, i (i)}
              <span>{i + 1}</span>
              <input type="checkbox" bind:checked={l.page} disabled={!pageNumbers} aria-label={`${t().indexDialog.pageNumber} ${i + 1}`} data-field="page-{i + 1}" />
              <select bind:value={l.leader} disabled={!pageNumbers || !l.page} aria-label={`${t().indexDialog.leader} ${i + 1}`} data-field="leader-{i + 1}">
                <option value="*">{t().indexDialog.leaderSame}</option>
                {#each LEADERS as c (c)}<option value={c}>{leaderName(c)}</option>{/each}
              </select>
              <input type="checkbox" bind:checked={l.number} aria-label={`${t().indexDialog.chapterNumber} ${i + 1}`} data-field="number-{i + 1}" />
            {/each}
          </div>
          <span class="muted note">{t().indexDialog.docxLimit}</span>
        </div>
      {/if}
    {/if}
    <div class="actions">
      <span class="spacer"></span>
      <button onclick={() => (open = false)}>{t().common.cancel}</button>
      <button class="primary" onclick={apply}>{t().common.ok}</button>
    </div>
  </div>
</dialog>

<style>
  .body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 380px;
    max-height: calc(85vh / var(--zoomed, 1));
    overflow-y: auto;
    padding: 18px 20px 16px;
    font-family: var(--font-sans);
    font-size: 0.85rem;
  }
  h2 { font-size: 1rem; margin-bottom: 4px; }
  .row { display: flex; align-items: center; gap: 8px; }
  .row > span { flex: 1; color: var(--color-text-muted); }
  .check { display: flex; align-items: center; gap: 6px; }
  input:not([type='checkbox']), select {
    height: 26px;
    width: 200px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 0 6px;
    font: inherit;
  }
  input.num { width: 72px; }
  .levels { display: flex; flex-direction: column; gap: 4px; }
  .grid { display: grid; grid-template-columns: auto auto 1fr auto; gap: 4px 10px; align-items: center; justify-items: start; }
  .grid select { width: 100%; }
  .note { font-size: 0.75rem; }
  .styles { display: flex; flex-direction: column; gap: 4px; }
  .muted { color: var(--color-text-muted); }
  .style-row { display: flex; align-items: center; gap: 6px; }
  .style-row select { flex: 1; width: auto; }
  .styles button { border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); font: inherit; cursor: pointer; }
  .styles .remove { width: 26px; height: 26px; }
  .styles .add { align-self: flex-start; padding: 3px 10px; }
  .actions { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
  .spacer { flex: 1; }
  .actions button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 5px 14px;
    font: inherit;
    cursor: pointer;
  }
  .actions button:hover { background: var(--color-btn-hover); }
  .actions .primary { border-color: var(--color-primary); background: var(--color-primary); color: #fff; }
  .actions .primary:hover { background: color-mix(in srgb, var(--color-primary) 85%, #000); color: #fff; }
</style>
