<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { unseenMentions } from '../collab/mentions.svelte';
  import type { Editor } from '@tiptap/core';
  import { commentDraft, commentIdAt, type CommentRange } from '../editor/extensions/comment';
  import { deleteComments, filterComments, resolveComments, selectRange, type CommentFilter } from './reviewItems';
  import { comments } from '../editor/extensions/comment';
  import { editsHeld } from '../collab/reading.svelte';
  import CommentCard from './CommentCard.svelte';
  import CommentComposer from './CommentComposer.svelte';
  import { authorColor, authorColors } from '../editor/authorColors';
  import PaneResize from './PaneResize.svelte';
  import PaneOptions, { layoutItems } from './PaneOptions.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { clampPaneWidth, paneLayout, setPaneLayout, REVIEW_PANE_WIDTH, type PaneLayout, dockSide } from '../storage/panes.svelte';

  // Word's Reviewing Pane: every comment in document order, click to jump to the text it
  // annotates. The balloons beside the page are the other view (ReviewMarginLayer); both
  // are open at once in Word too, and both build their card from CommentCard.
  let { editor, tick, author, onClose }: {
    editor: Editor | null;
    tick: number;
    author: string;
    onClose: () => void;
  } = $props();

  // Docked either side at the width and text size the reader set, as the navigator is.
  const MIN_WIDTH = 200;
  const layout = $derived(paneLayout('comments'));
  const left = $derived(dockSide(layout.side) === 'left');
  const width = $derived(clampPaneWidth(layout.width, MIN_WIDTH));
  const setLayout = (patch: Partial<PaneLayout>) => setPaneLayout('comments', patch);
  const setWidth = (w: number) => setLayout({ width: clampPaneWidth(w, MIN_WIDTH) });

  // The comment the caret sits in: its card is marked and pulled into view, the other
  // half of the heavier tint the document draws on the annotated text.
  let activeId = $derived.by<string | null>(() => {
    if (tick < 0 || !editor) return null;
    return commentIdAt(editor.state);
  });

  let filter = $state<CommentFilter>({ author: null, state: null });
  let filtered = $derived(filter.author != null || filter.state != null);

  let all = $derived.by<CommentRange[]>(() => (tick < 0 || !editor ? [] : comments(editor.state.doc)));
  // The author asked for stays an option after their last comment went.
  let authors = $derived([...new Set([...all.map((c) => c.author), ...(filter.author == null ? [] : [filter.author])])]);

  let list = $derived.by<CommentRange[]>(() => {
    if (tick < 0 || !editor) return [];
    return filterComments(editor.state.doc, filter, activeId);
  });
  let open = $derived(list.filter((c) => !c.resolved));

  let draft = $derived(tick < 0 || !editor ? null : commentDraft(editor.state));

  let colors = $derived.by(() => (tick < 0 || !editor ? new Map<string, string>() : authorColors(editor.state.doc)));

  let cards: Record<string, HTMLElement | null> = {};
  $effect(() => {
    if (activeId) cards[activeId]?.scrollIntoView({ block: 'nearest' });
  });

  function jumpTo(c: CommentRange) {
    if (editor) selectRange(editor, c.from, c.to, true, c.id);
  }
</script>

<aside class="comments-pane ui-zoom size-{layout.size}" class:left aria-label={t().comments.title} style:flex-basis="{width}px">
  <PaneResize {width} min={MIN_WIDTH} {left} label={t().comments.paneWidth} onWidth={setWidth} onReset={() => setWidth(REVIEW_PANE_WIDTH)} />
  <header>
    <span class="title">{t().comments.title}</span>
    <span class="count">{list.length}</span>
    <PaneOptions label={t().comments.options} {left} items={() => layoutItems(layout, setLayout)} />
    <button class="close" onclick={onClose} aria-label={t().common.close} title={t().common.close}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
    </button>
  </header>

  {#if all.length || filtered}
    <div class="filter">
      <label>{t().comments.filterState}
        <select bind:value={filter.state}>
          <option value={null}>{t().revisions.filterAny}</option>
          <option value="open">{t().comments.filterOpen}</option>
          <option value="resolved">{t().comments.filterResolved}</option>
        </select>
      </label>
      <label>{t().revisions.filterAuthor}
        <select bind:value={filter.author}>
          <option value={null}>{t().revisions.filterAny}</option>
          {#each authors as a}<option value={a}>{a || t().revisions.unknownAuthor}</option>{/each}
        </select>
      </label>
      {#if list.length && !editsHeld(true)}
        <div class="settle">
          <button disabled={!open.length} onclick={() => editor && resolveComments(editor, open)}>{filtered ? t().comments.resolveShown : t().comments.resolveAll}</button>
          <button onclick={() => editor && deleteComments(editor, list)}>{filtered ? t().comments.deleteShown : t().comments.deleteAll}</button>
        </div>
      {/if}
    </div>
  {/if}

  <div class="body">
  {#if !list.length && !draft}
    <p class="empty">{filtered ? t().comments.noMatch : t().comments.empty}</p>
  {/if}

  <ul>
    {#if draft}
      <li><CommentComposer {editor} {draft} {author} /></li>
    {/if}
    {#each list as c (c.id)}
      <li bind:this={cards[c.id]} class:resolved={c.resolved} class:active={c.id === activeId} class:mentioned={unseenMentions().includes(c.id)}
        style:box-shadow={c.id === activeId ? `inset 3px 0 0 ${authorColor(colors, c.author)}` : null}>
        <CommentCard {editor} {c} {author} {colors} onSelect={() => jumpTo(c)} />
      </li>
    {/each}
  </ul>
  </div>
</aside>

<style>
  /* Names this user and was not looked at yet (collab/mentions.svelte.ts). */
  li.mentioned { outline: 2px solid var(--color-primary); outline-offset: -2px; }
  .comments-pane {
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
    /* As the Navigator: the modern chrome's island overlays the top of the row. */
    margin-top: calc(var(--toolbar-overlay-h, 0px) / var(--zoomed, 1));
  }
  /* Docked left, the reviewing panes sit nearest the page, as they do on the right. */
  .comments-pane.left { order: -1; border-left: none; border-right: 1px solid var(--color-border); }
  .size-small { --pane-text: 0.72rem; }
  .size-large { --pane-text: 1rem; }

  .body { flex: 1; min-height: 0; overflow-y: auto; font-size: var(--pane-text); }

  header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-block: 6px;
    padding-inline: 10px 6px;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-surface);
  }
  .title { flex: 1; font-weight: 600; }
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

  .filter { display: grid; gap: 4px; font-size: var(--pane-text); padding: 8px 10px; border-bottom: 1px solid var(--color-border); }
  .filter label { display: grid; grid-template-columns: 4.5rem minmax(0, 1fr); align-items: center; color: var(--color-text-muted); }
  .filter select { min-width: 0; font: inherit; }
  .settle { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; }
  .settle button {
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: none;
    color: inherit;
    padding: 2px 6px;
    font: inherit;
    cursor: pointer;
  }
  .settle button:hover:not(:disabled) { background: var(--color-btn-hover); }
  .settle button:disabled { opacity: 0.5; cursor: default; }

  .empty { padding: 12px 10px; color: var(--color-text-muted); }

  ul { list-style: none; margin: 0; padding: 0; }

  li {
    padding: 8px 10px;
    border-bottom: 1px solid var(--color-border);
  }
  li.resolved { opacity: 0.55; }
  li.active { background: var(--color-btn-hover); }
</style>
