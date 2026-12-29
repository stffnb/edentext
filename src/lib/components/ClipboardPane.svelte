<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import Icon from './ribbon/Icon.svelte';
  import PaneResize from './PaneResize.svelte';
  import PaneOptions, { layoutItems } from './PaneOptions.svelte';
  import { pasteClip, pasteClips } from '../editor/clipboardHistory.svelte';
  import { clearClips, clipboardHistory, clipsKeepable, clipTrouble, keepClips, removeClip, setKeepClips, type ClipItem } from '../storage/clips.svelte';
  import Toggle from './Toggle.svelte';
  import { autoTextFromClip } from '../editor/autoTextContent';
  import { askAutoText } from './AutoTextSaveDialog.svelte';
  import { editsHeld } from '../collab/reading.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { clampPaneWidth, dockSide, paneLayout, setPaneLayout, REVIEW_PANE_WIDTH, type PaneLayout } from '../storage/panes.svelte';

  // What was copied or cut, newest first: a click pastes an item at the caret
  // with its formatting, through the editor's own paste. Docked as the reviewing panes.
  // `bodyEditor` reads an item to save as AutoText: a header's editor knows no notes.
  let { editor, bodyEditor, tick, onClose }: { editor: Editor | null; bodyEditor: Editor | null; tick: number; onClose: () => void } = $props();

  const MIN_WIDTH = 200;
  const layout = $derived(paneLayout('clipboard'));
  const left = $derived(dockSide(layout.side) === 'left');
  const width = $derived(clampPaneWidth(layout.width, MIN_WIDTH));
  const setLayout = (patch: Partial<PaneLayout>) => setPaneLayout('clipboard', patch);
  const setWidth = (w: number) => setLayout({ width: clampPaneWidth(w, MIN_WIDTH) });

  const m = () => t().clipboardHistory;
  const items = $derived(clipboardHistory());
  const editable = $derived(tick >= 0 && !!editor?.isEditable && !editsHeld());
  let list = $state<HTMLUListElement>();
  let query = $state('');
  // Every word typed, case and accents aside, in the text or in what a picture or table is called.
  const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const shown = $derived.by(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return words.length ? items.filter((i) => { const text = fold(`${i.text}\n${preview(i)}`); return words.every((w) => text.includes(w)); }) : items;
  });

  function preview(item: ClipItem): string {
    const text = item.text.replace(/\s+/g, ' ').trim();
    if (text) return text.length > 160 ? `${text.slice(0, 160)}…` : text;
    return item.kind === 'table' ? m().table : m().picture;
  }

  function paste(item: ClipItem) {
    if (editor && editable) void pasteClip(editor.view, item);
  }

  function saveItem(item: ClipItem) {
    if (bodyEditor) void askAutoText(autoTextFromClip(bodyEditor, item));
  }

  function pasteAll() {
    if (!editor || !editable) return;
    // Oldest first, in the order they were copied, each after the one before; one undo step.
    void pasteClips(editor.view, [...items].reverse());
  }

  function remove(item: ClipItem, i: number) {
    removeClip(item.id);
    // Keep the keys in the list: the next item, else the one before, else the pane's heading.
    queueMicrotask(() => {
      const buttons = list?.querySelectorAll<HTMLButtonElement>('button.item');
      (buttons?.[Math.min(i, buttons.length - 1)] ?? heading)?.focus();
    });
  }
  let heading = $state<HTMLHeadingElement>();

  function onkeydown(e: KeyboardEvent, item: ClipItem, i: number) {
    const buttons = [...(list?.querySelectorAll<HTMLButtonElement>('button.item') ?? [])];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      buttons[e.key === 'Home' ? 0 : buttons.length - 1]?.focus();
    } else if (e.key === 'Delete') {
      e.preventDefault();
      remove(item, i);
    }
  }
</script>

<aside class="clip-pane ui-zoom size-{layout.size}" class:left aria-labelledby="clip-pane-title" style:flex-basis="{width}px">
  <PaneResize {width} min={MIN_WIDTH} {left} label={m().paneWidth} onWidth={setWidth} onReset={() => setWidth(REVIEW_PANE_WIDTH)} />
  <header>
    <h2 class="title" id="clip-pane-title" tabindex="-1" bind:this={heading}>{m().title}</h2>
    <span class="count">{items.length}</span>
    <PaneOptions label={m().options} {left} items={() => layoutItems(layout, setLayout)} />
    <button class="close" onclick={onClose} aria-label={t().common.close} title={t().common.close}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
    </button>
  </header>
  <div class="actions">
    <button data-clip="pasteAll" disabled={!items.length || !editable} onclick={pasteAll}>{m().pasteAll}</button>
    <button data-clip="clearAll" disabled={!items.length} onclick={() => { clearClips(); heading?.focus(); }}>{m().clearAll}</button>
  </div>

  {#if clipsKeepable}
    <div class="keep">
      <span>{m().keep}</span>
      <Toggle label={m().keep} checked={keepClips()} onchange={setKeepClips} />
    </div>
    <p class="trouble" role="status">{clipTrouble() === 'store' ? m().keepFailed : clipTrouble() ? m().deleteFailed : ''}</p>
  {/if}

  {#if items.length}
    <input class="search" type="search" bind:value={query} dir="auto" placeholder={m().search} aria-label={m().search} />
  {/if}

  <div class="body">
    {#if !shown.length}
      <p class="empty">{items.length ? m().noMatch : m().empty}</p>
    {:else}
      <ul bind:this={list} aria-label={m().list}>
        {#each shown as item, i (item.id)}
          <li>
            <button class="item" disabled={!editable} aria-label={m().pasteItem(preview(item))} title={m().paste} onclick={() => paste(item)} onkeydown={(e) => onkeydown(e, item, i)}>
              {#if item.thumb}
                <img class="thumb" src={item.thumb} alt="" />
              {:else}
                <span class="kind"><Icon name={item.kind === 'table' ? 'selectTable' : item.kind === 'text' ? 'doc' : 'image'} size={16} /></span>
              {/if}
              <span class="preview doc-quote" dir="auto">{preview(item)}</span>
            </button>
            <button class="del" data-clip="save" disabled={!bodyEditor} aria-label={`${t().autoText.saveAs}: ${preview(item)}`} title={`${t().autoText.saveAs}…`} onclick={() => saveItem(item)}>
              <Icon name="quickParts" size={14} />
            </button>
            <button class="del" data-clip="delete" aria-label={m().deleteItem(preview(item))} title={m().delete} onclick={() => remove(item, i)}>
              <Icon name="trash" size={14} />
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    <p class="note">{keepClips() ? m().privacyKept : m().privacy}</p>
  </div>
</aside>

<style>
  .clip-pane {
    display: flex;
    flex-direction: column;
    position: relative;
    flex: 0 0 260px;
    min-width: 0;
    border-left: 1px solid var(--color-border);
    background: var(--color-surface);
    font-family: var(--font-sans);
    font-size: 0.8rem;
    --pane-text: 0.8rem;
    margin-top: calc(var(--toolbar-overlay-h, 0px) / var(--zoomed, 1));
  }
  /* Docked left it sits beside the navigator, the reviewing panes stay nearest the page. */
  .clip-pane.left { order: -2; border-left: none; border-right: 1px solid var(--color-border); }
  .size-small { --pane-text: 0.72rem; }
  .size-large { --pane-text: 1rem; }

  header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-block: 6px;
    padding-inline: 10px 6px;
    border-bottom: 1px solid var(--color-border);
  }
  .title { flex: 1; margin: 0; font-size: inherit; font-weight: 600; outline: none; }
  .count { color: var(--color-text-muted); }
  .close {
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: none;
    color: var(--color-text-muted);
    padding: 2px 6px;
    font: inherit;
    cursor: pointer;
  }
  .close:hover { background: var(--color-btn-hover); color: var(--color-text); }

  .actions { display: flex; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--color-border); }
  .actions button, .del {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: none;
    color: inherit;
    padding: 2px 8px;
    font: inherit;
    cursor: pointer;
  }
  .actions button:hover:not(:disabled), .del:hover { background: var(--color-btn-hover); }
  .actions button:disabled { opacity: 0.5; cursor: default; }

  .keep { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--color-border); }
  .trouble { margin: 0; padding: 6px 10px 0; color: var(--color-text-muted); font-size: 0.92em; }
  .trouble:empty { display: none; }

  .search { margin: 6px 10px; height: 26px; border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 0 6px; font: inherit; }

  .body { flex: 1; min-height: 0; overflow-y: auto; font-size: var(--pane-text); }
  .empty, .note { margin: 0; padding: 10px; color: var(--color-text-muted); }
  .note { font-size: 0.92em; }

  ul { list-style: none; margin: 0; padding: 0; }
  li {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    padding: 4px 6px 4px 4px;
    border-bottom: 1px solid var(--color-border);
  }
  .item {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: none;
    color: inherit;
    text-align: start;
    font: inherit;
    padding: 4px 6px;
    cursor: pointer;
  }
  .item:hover:not(:disabled) { background: var(--color-btn-hover); border-color: var(--color-border); }
  .item:disabled { cursor: default; }
  .item:focus-visible, .del:focus-visible, .actions button:focus-visible { outline: 2px solid var(--color-primary); outline-offset: -1px; }
  .thumb { width: 32px; height: 32px; object-fit: contain; flex: none; background: #fff; border: 1px solid var(--color-border); }
  .kind { flex: none; display: inline-flex; width: 32px; justify-content: center; color: var(--color-text-muted); padding-top: 1px; }
  .preview {
    min-width: 0;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
  }
  .del { flex: none; padding: 3px 5px; color: var(--color-text-muted); border-color: transparent; }
  .del:hover { color: var(--color-text); }
</style>
